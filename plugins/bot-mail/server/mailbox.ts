import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, closeSync, openSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import {
  actions,
  botKey,
  pending,
  replyText,
  request,
  running,
  terminal,
  type Change,
  type Request,
  type Stage,
  type Ticket,
} from "../shared/mail";

const DAY = 86_400_000;
export const MAX_RUN = 180_000;

/** One database per broker, never opened across a network share. Each state change
 * reads the current row under the write lock. No lock spans a network request. */
export class Mailbox {
  private db: DatabaseSync;
  constructor(
    Database: typeof DatabaseSync,
    folder: string,
    private now = Date.now,
  ) {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const file = join(folder, "bot-mail.sqlite");
    closeSync(openSync(file, "a", 0o600));
    this.db = new Database(file);
    this.db.exec(`PRAGMA busy_timeout=3000;
      PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS batches(root TEXT PRIMARY KEY, fingerprint TEXT, created INTEGER);
      CREATE TABLE IF NOT EXISTS tickets(id TEXT PRIMARY KEY, root TEXT, body TEXT, hidden INTEGER DEFAULT 0);
      CREATE INDEX IF NOT EXISTS mail_state ON tickets(json_extract(body,'$.state'));`);
  }

  close() {
    this.db.close();
  }

  private write<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const value = fn();
      this.db.exec("COMMIT");
      return value;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  private rows(includeHidden = false): Ticket[] {
    const rows = this.db
      .prepare("SELECT body FROM tickets" + (includeHidden ? "" : " WHERE hidden=0") + " ORDER BY rowid DESC")
      .all();
    return rows.map((row) => JSON.parse(String(row.body)));
  }

  get(id: string): Ticket | undefined {
    const row = this.db.prepare("SELECT body FROM tickets WHERE id=? AND hidden=0").get(id);
    return row && JSON.parse(String(row.body));
  }

  list() {
    return this.rows();
  }

  work(): Ticket[] {
    return this.db
      .prepare(
        `SELECT body FROM tickets WHERE hidden=0 AND json_extract(body,'$.state')
      IN ('starting','running','stopping','queued','offline','busy') ORDER BY rowid DESC`,
      )
      .all()
      .map((row) => JSON.parse(String(row.body)));
  }

  ask(raw: Request, fromBot = false): Ticket[] {
    const { targets, ...base } = request(raw);
    const hash = createHash("sha256")
      .update(JSON.stringify([fromBot, base, targets]))
      .digest("hex");
    return this.write(() => {
      const now = this.now();
      const previous = this.db.prepare("SELECT fingerprint FROM batches WHERE root=?").get(base.root);
      const rows = this.rows(true);
      if (previous) {
        if (previous.fingerprint !== hash) throw Error("Question changed. Start a new request.");
        return rows.filter((t) => t.root === base.root);
      }
      const live = rows.filter((t) => !terminal(t.state));
      if (
        live.length + targets.length > 64 ||
        targets.some((a) => live.filter((t) => botKey(t.target) === botKey(a)).length >= 8)
      )
        throw Error("Bot inbox is full. Finish or cancel a pending question.");
      if (
        fromBot &&
        (!base.source.bot ||
          targets.length !== 1 ||
          rows.filter((t) => t.fromBot && botKey(t.source) === botKey(base.source) && t.created > now - 3600000)
            .length >= 8)
      )
        throw Error("Bot question limit reached");
      this.db.prepare("INSERT INTO batches VALUES(?,?,?)").run(base.root, hash, now);
      return targets.map((target) => {
        const state = fromBot ? "review" : "queued";
        const ticket: Ticket = {
          ...base,
          target,
          id: randomUUID(),
          fromBot,
          state,
          created: now,
          expires: now + DAY,
          revision: 1,
          trace: [{ at: now, state }],
        };
        this.db
          .prepare("INSERT INTO tickets(id,root,body) VALUES(?,?,?)")
          .run(ticket.id, base.root, JSON.stringify(ticket));
        return ticket;
      });
    });
  }

  private update(t: Ticket, state: Stage, patch: Partial<Ticket> = {}) {
    const trace = [...t.trace.slice(-31), { at: this.now(), state }];
    const next = { ...t, reason: undefined, ...patch, state, trace, revision: t.revision + 1 };
    this.db.prepare("UPDATE tickets SET body=? WHERE id=?").run(JSON.stringify(next), t.id);
    return next;
  }

  change(change: Change) {
    return this.write(() => {
      const t = this.get(change.id);
      if (!t || t.revision !== change.revision || !actions(t.state).includes(change.action))
        throw Error("This question changed. Review its latest state.");
      switch (change.action) {
        case "dismiss":
          this.db.prepare("UPDATE tickets SET hidden=1 WHERE id=?").run(t.id);
          return;
        case "approve":
        case "resume":
          if (this.now() >= t.expires) throw Error("This question expired");
          return this.update(t, "queued");
        case "pause":
          return this.update(t, "paused");
        case "cancel":
          return this.update(t, running(t.state) ? "stopping" : "cancelled");
        case "decline":
          return this.update(t, "declined");
        case "answer":
          return this.update(t, "answered", { answer: replyText(change.answer), manual: true });
      }
    });
  }

  /** Only one worker can move a queued item past the irreversible dispatch boundary. */
  advance(expected: Ticket, state: Stage, patch: Partial<Ticket> = {}) {
    return this.write(() => {
      const t = this.get(expected.id);
      if (!t || t.revision !== expected.revision || t.state === state || terminal(t.state)) return;
      if (state === "starting") {
        if (!pending(t.state) || t.expires <= this.now()) return;
        const active = this.rows().filter((row) => running(row.state));
        if (active.length >= 4 || active.some((row) => botKey(row.target) === botKey(t.target))) return;
        patch = { started: this.now() };
      }
      return this.update(t, state, patch);
    });
  }

  /** The user may have pressed Stop while createAgent was in flight. */
  created(id: string, worker: string) {
    return this.write(() => {
      const t = this.get(id);
      if (!t || t.worker || (t.state !== "starting" && t.state !== "stopping")) return;
      return this.update(t, t.state === "stopping" ? "stopping" : "running", { worker });
    });
  }

  sweep() {
    const now = this.now();
    this.write(() => {
      for (const t of this.rows(true)) {
        if (terminal(t.state)) {
          if (now - t.created > 30 * DAY) this.db.prepare("DELETE FROM tickets WHERE id=?").run(t.id);
        } else if (!running(t.state) && t.expires <= now) this.update(t, "expired");
        else if (running(t.state) && now - (t.started ?? now) > MAX_RUN) {
          if (!t.worker)
            this.update(t, "unknown", { reason: "Start could not be confirmed. Check the host before asking again." });
          else if (t.state !== "stopping") this.update(t, "stopping", { reason: "Time limit reached." });
        }
      }
      this.db.exec(`DELETE FROM tickets WHERE rowid IN (SELECT rowid FROM tickets
        WHERE json_extract(body,'$.state') IN ('answered','declined','cancelled','expired','failed','unknown')
        ORDER BY rowid DESC LIMIT -1 OFFSET 250)`);
      this.db
        .prepare("DELETE FROM batches WHERE created<? AND root NOT IN (SELECT root FROM tickets)")
        .run(now - 31 * DAY);
    });
  }
}
