/**
 * "Archive finished subagents", as the Paseo app's subagent dropdown does it
 * (its `createArchiveFinishedSubagents`), for one parent agent:
 *
 * - A hidden daemon child (an agent labelled `paseo.parent-agent-id`) that is
 *   idle or in error is archived with the daemon's own agent archive request
 *   (`archive_agent_request`, the SDK's `archiveAgent`).
 * - A provider subagent (in-process, inside the parent's turn) that
 *   completed, failed or was canceled has no daemon request at all: the
 *   daemon keeps it until the parent goes, and the Paseo app only hides it
 *   from its own dropdown (`hideFromTrack`). This app hides it the same way,
 *   in a small file in its data directory (`archived-subagents.json`), so
 *   the browser and native app agree, and a
 *   reload keeps it hidden. A hidden one that runs again shows again, as in
 *   the Paseo app.
 *
 * Running subagents are never touched, nor a finished hidden child with
 * anything running under it.
 */
import {
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  unwatchFile,
  watchFile,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { archivePlan } from "../.blood/engine";
import { FORK_LABEL } from "../src/forks/types";
import type { AgentRecord } from "./live/client";
import {
  archivedAgent,
  backgroundHelperAgent,
  backgroundHelperSubagent,
  agentForest,
  rootAgent,
  unarchivedAgents,
} from "./live/hostRows";
import {
  finishedSubagent,
  runningSubagent,
  subagentOf,
  type SubagentRecord,
} from "./live/subagents";
import type { AgentEntry } from "./live/client";

// ── The hidden provider subagents ──────────────────────────────────────────
/** This app's data directory: `PASEO_COMMAND_DATA`, else the checkout's `.paseo-command`. */
export const dataDir = () =>
  process.env.PASEO_COMMAND_DATA ||
  join(process.env.PASEO_COMMAND_REPO || process.cwd(), ".paseo-command");
export const archiveFile = () => join(dataDir(), "archived-subagents.json");

type Entry = { host: string; owner: string; id: string; at: string };
/** Entries kept at most; the oldest go first. */
const MAX_ENTRIES = 5000;
const keyOf = (host: string, owner: string, id: string) =>
  `${host}\u0000${owner}\u0000${id}`;

/**
 * Provider subagents archived (hidden) here, per host ("local" or a remote's
 * server id) and owning agent. Re-read when the file changes (another
 * process, such as the CLI, wrote it), checked at most every `recheckMs`.
 */
export class ArchivedSubagents {
  private entries = new Map<string, Entry>();
  private stamp = "";
  private checkedAt = 0;
  recheckMs = 500;
  constructor(readonly file: string) {}
  private signature() {
    try {
      const s = statSync(this.file);
      return `${s.mtimeMs}:${s.size}`;
    } catch {
      return "";
    }
  }
  /** Re-read the file if it changed; true if what is held changed. */
  refresh(force = false) {
    const now = Date.now();
    if (!force && now - this.checkedAt < this.recheckMs) return false;
    this.checkedAt = now;
    const stamp = this.signature();
    if (stamp === this.stamp) return false;
    this.stamp = stamp;
    const next = new Map<string, Entry>();
    try {
      const raw = stamp ? JSON.parse(readFileSync(this.file, "utf8")) : null;
      for (const e of Array.isArray(raw?.entries) ? raw.entries : [])
        if (
          typeof e?.host === "string" &&
          typeof e?.owner === "string" &&
          typeof e?.id === "string"
        )
          next.set(keyOf(e.host, e.owner, e.id), {
            host: e.host,
            owner: e.owner,
            id: e.id,
            at: typeof e.at === "string" ? e.at : "",
          });
    } catch {
      // Unreadable (mid-write by another process): keep what is held.
      this.stamp = "";
      return false;
    }
    const before = [...this.entries.keys()].join("\n");
    this.entries = next;
    return before !== [...next.keys()].join("\n");
  }
  has(host: string, owner: string, id: string) {
    this.refresh();
    return this.entries.has(keyOf(host, owner, id));
  }
  /** Hide these; returns how many were new. Written atomically. */
  add(host: string, list: { owner: string; id: string }[]) {
    this.refresh(true);
    let added = 0;
    const at = new Date().toISOString();
    for (const { owner, id } of list) {
      const key = keyOf(host, owner, id);
      if (this.entries.has(key)) continue;
      this.entries.set(key, { host, owner, id, at });
      added++;
    }
    if (!added) return 0;
    const kept = [...this.entries.values()].slice(-MAX_ENTRIES);
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    writeFileSync(
      tmp,
      JSON.stringify({ version: 1, entries: kept }, null, 1) + "\n",
    );
    renameSync(tmp, this.file);
    this.stamp = this.signature();
    this.checkedAt = Date.now();
    return added;
  }
  /** Every entry (tests, diagnostics). */
  list() {
    this.refresh(true);
    return [...this.entries.values()];
  }
}

let shared: ArchivedSubagents | undefined;
/** The store for the current data directory (tests change it per process). */
export function archivedSubagents() {
  const file = archiveFile();
  if (shared?.file !== file) shared = new ArchivedSubagents(file);
  return shared;
}
/** A provider subagent this app hides: archived here and not running again. */
export const hiddenSubagent = (host: string, s: SubagentRecord) =>
  !runningSubagent(s) && archivedSubagents().has(host, s.parentAgentId, s.id);

let watching: string | undefined;
/** Call `fn` when another process changes the file (polled every second). */
export function watchArchive(fn: () => void) {
  const file = archiveFile();
  if (watching === file) return;
  unwatchArchive();
  watching = file;
  watchFile(file, { interval: 1000, persistent: false }, () => {
    if (archivedSubagents().refresh(true)) fn();
  });
}
export function unwatchArchive() {
  if (watching) unwatchFile(watching);
  watching = undefined;
}

// ── Planning ───────────────────────────────────────────────────────────────
export type Candidate = {
  id: string;
  /** The daemon agent it belongs to: its own parent agent (a hidden child's
   *  parent, a provider subagent's owner). */
  owner: string;
  name: string;
  status: string;
  source: "provider" | "agent";
};
export type Plan = {
  /** Finished hidden daemon children to archive (deepest first). */
  archive: Candidate[];
  /** Finished provider subagents to hide. */
  dismiss: Candidate[];
  /** Left alone: running, or finished with something running under it. */
  keep: (Candidate & { reason: string })[];
};

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const parentOf = (a: AgentRecord) => text(a.labels?.["paseo.parent-agent-id"]);

/**
 * What "Archive finished subagents" takes for `parent`: its provider
 * subagents, and the hidden daemon subagents whose nearest listed ancestor it
 * is (with their own provider subagents), as its row lists them. A listed
 * descendant is its own agent and is left alone. Provider subagents already
 * hidden are skipped.
 */
type ArchiveInput = {
  parent: string;
  agents: AgentRecord[];
  provider: (agentId: string) => SubagentRecord[];
  hidden?: (s: SubagentRecord) => boolean;
  serverId?: string;
  unavailable?: ReadonlySet<string>;
};
type Owner = { id: string; depth: number; candidate?: Candidate };

function archiveScope({ parent, agents, serverId }: Pick<ArchiveInput, "parent" | "agents" | "serverId">) {
  const byId = new Map<string, AgentEntry>();
  for (const a of agents) {
    if (a?.id && !archivedAgent(a) && !a.labels?.[FORK_LABEL] && !backgroundHelperAgent(a))
      byId.set(a.id, { agent: a });
  }
  const owners: Owner[] = [{ id: parent, depth: 0 }];
  const snapshot = [...byId.values()];
  const root = snapshot.findIndex(row => row.agent.id === parent);
  if (root >= 0) {
    const tree = agentForest(snapshot, serverId, parent);
    tree.entries.forEach((row, index) => {
      if (row.owner !== root || row.listed) return;
      const a = snapshot[index].agent;
      owners.push({ id: a.id, depth: row.depth, candidate: {
        id: a.id, owner: parentOf(a), source: "agent", name: text(a.title) || "Subagent", status: text(a.status),
      } });
    });
  }
  return { byId, owners };
}

function planner(owners: Owner[], input: Pick<ArchiveInput, "provider" | "hidden" | "unavailable">): Plan {
  const providers: Candidate[] = [];
  const result = archivePlan<{
    archive: number[];
    dismiss: number[];
    keep: { index: number; provider: boolean; reason: string }[];
  }>(owners.map(({ id, depth, candidate }) => ({
    id, depth, parent: candidate?.owner, status: candidate?.status,
    unavailable: input.unavailable?.has(id),
    providers: input.provider(id)
      .filter(s => !input.hidden?.(s) && !backgroundHelperSubagent(s))
      .map(s => {
        const status = text(s.status) || "running";
        providers.push({ id: s.id, owner: id, name: text(s.description) || text(s.title) || "Subagent", status, source: "provider" });
        return status;
      }),
  })));
  return {
    archive: result.archive.map(i => owners[i].candidate!),
    dismiss: result.dismiss.map(i => providers[i]),
    keep: result.keep.map(({ index, provider, reason }) => ({
      ...(provider ? providers[index] : owners[index].candidate!), reason,
    })),
  };
}

/** Pure preview using the same plan as the SDK action below. */
export function planArchive(input: ArchiveInput): Plan {
  return planner(archiveScope(input).owners, input);
}

// ── Archiving ──────────────────────────────────────────────────────────────
/** What archiving needs from a daemon client (the SDK's, or a fake). */
export interface ArchiveClient {
  fetchAgents(options: object): Promise<{
    entries?: AgentEntry[];
    pageInfo?: { nextCursor?: string | null } | null;
  }>;
  fetchAgent(
    agentId: string,
  ): Promise<{ agent?: AgentRecord | null } | null | undefined>;
  listProviderSubagents?(
    parentAgentId: string,
    options?: { timeout?: number },
  ): Promise<{ subagents?: unknown[]; error?: string | null }>;
  archiveAgent(agentId: string): Promise<unknown>;
  getLastServerInfoMessage?(): { serverId?: string } | null;
}
export type ArchiveReport = {
  parent: string;
  dryRun: boolean;
  /** Hidden daemon children archived (or, on a dry run, to archive). */
  archived: Candidate[];
  /** Provider subagents hidden (or to hide). */
  dismissed: Candidate[];
  /** Running (or with something running under them): left alone. */
  skipped: (Candidate & { reason: string })[];
  failed: (Candidate & { error: string })[];
};

/** Bound a daemon call. */
function bounded<T>(value: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    value,
    new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`${what} did not answer within ${ms / 1000}s.`)),
        ms,
      );
    }),
  ]).finally(() => clearTimeout(timer));
}

/**
 * Archive the finished subagents of `parent` on one host (`host`: "local"
 * or a remote's server id). A dry run reads only. Each hidden child is read
 * again just before it is archived; one that started again is skipped.
 */
export async function archiveFinishedSubagents(input: {
  client: ArchiveClient;
  host: string;
  parent: string;
  dryRun?: boolean;
  /** Only these subagents (ids as listed); all of the agent's otherwise. */
  only?: Set<string>;
  store?: ArchivedSubagents;
  timeoutMs?: number;
}): Promise<ArchiveReport> {
  const { client, host, parent } = input;
  const ms = input.timeoutMs ?? 15000;
  const store = input.store ?? archivedSubagents();
  const agents = (
    await bounded(unarchivedAgents(client), ms, "The Paseo daemon")
  ).map((e) => e.agent);
  if (!agents.some((a) => a.id === parent)) {
    const own = await bounded(client.fetchAgent(parent), ms, "The daemon");
    if (!own?.agent) throw new Error(`Agent not found: ${parent}`);
    if (archivedAgent(own.agent))
      throw new Error(`Agent ${parent} is archived.`);
    agents.push(own.agent);
  }
  const serverId = client.getLastServerInfoMessage?.()?.serverId ?? undefined;
  // Provider subagents of the parent and of its hidden daemon subagents.
  const { owners, byId } = archiveScope({ parent, agents, serverId });
  const unavailable = new Set<string>();
  const listed = new Map<string, SubagentRecord[]>();
  if (typeof client.listProviderSubagents === "function")
    for (const { id } of owners) {
      const r = await bounded(
        client.listProviderSubagents(id, { timeout: ms }),
        ms,
        "The Paseo daemon",
      );
      if (r?.error) {
        if (id === parent) throw new Error(r.error);
        unavailable.add(id);
        continue;
      }
      listed.set(
        id,
        (Array.isArray(r?.subagents) ? r.subagents : [])
          .map(subagentOf)
          .filter((s): s is SubagentRecord => !!s && s.parentAgentId === id),
      );
    }
  const plan = planner(owners, {
    unavailable,
    provider: (id) => listed.get(id) ?? [],
    hidden: (s) =>
      !runningSubagent(s) && store.has(host, s.parentAgentId, s.id),
  });
  if (input.only) {
    const only = input.only;
    plan.archive = plan.archive.filter((c) => only.has(c.id));
    plan.dismiss = plan.dismiss.filter((c) => only.has(c.id));
    plan.keep = plan.keep.filter((c) => only.has(c.id));
  }
  const report: ArchiveReport = {
    parent,
    dryRun: Boolean(input.dryRun),
    archived: [],
    dismissed: plan.dismiss,
    skipped: plan.keep,
    failed: [],
  };
  if (input.dryRun) {
    report.archived = plan.archive;
    return report;
  }
  // A late start, a move or a failed check protects the entire branch.
  // Each ancestor is marked once, without an arbitrary depth limit.
  const protectedBy = new Map<string, string>();
  const preserve = (id: string, reason: string) => {
    let at = byId.get(id)?.agent;
    while (at) {
      const up = parentOf(at);
      if (!up || up === parent || protectedBy.has(up)) break;
      protectedBy.set(up, reason);
      at = byId.get(up)?.agent;
    }
  };
  for (const c of plan.archive) {
    try {
      const reason = protectedBy.get(c.id);
      if (reason) {
        report.skipped.push({ ...c, reason });
        continue;
      }
      // Read it again now: never archive one that started running again.
      const now = (await bounded(client.fetchAgent(c.id), ms, "The daemon"))
        ?.agent;
      if (!now || archivedAgent(now)) continue;
      if (now.id !== c.id || parentOf(now) !== c.owner || rootAgent(now, byId, serverId) ||
          backgroundHelperAgent(now) || now.labels?.[FORK_LABEL]) {
        report.skipped.push({ ...c, reason: "its workspace or parent changed" });
        preserve(c.id, "a subagent changed while archiving");
        continue;
      }
      if (!finishedSubagent({ status: now.status, source: "agent" })) {
        report.skipped.push({
          ...c,
          status: text(now.status),
          reason: text(now.status),
        });
        preserve(c.id, "a subagent of it is running");
        continue;
      }
      const r = await bounded(client.archiveAgent(c.id), ms, "The daemon");
      const refused = (Object(r) as { error?: unknown }).error;
      if (refused) throw new Error(String(refused));
      report.archived.push(c);
    } catch (error) {
      preserve(c.id, "a subagent could not be archived");
      report.failed.push({
        ...c,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  store.add(
    host,
    plan.dismiss.map((c) => ({ owner: c.owner, id: c.id })),
  );
  return report;
}

/** One line per subagent, for the CLI and logs. */
export function describeReport(r: ArchiveReport) {
  const line = (c: Candidate) =>
    `  ${c.source === "agent" ? "agent   " : "provider"} ${c.id}  ${c.status.padEnd(9)} ${c.name}`;
  const out: string[] = [];
  const total = r.archived.length + r.dismissed.length;
  out.push(
    r.dryRun
      ? `Would archive ${total} finished subagent${total === 1 ? "" : "s"} of ${r.parent}:`
      : `Archived ${total} finished subagent${total === 1 ? "" : "s"} of ${r.parent}:`,
  );
  for (const c of [...r.archived, ...r.dismissed]) out.push(line(c));
  if (!total) out.push("  (none)");
  if (r.skipped.length) {
    out.push(`Left alone (${r.skipped.length}, running):`);
    for (const c of r.skipped) out.push(`${line(c)}  [${c.reason}]`);
  }
  if (r.failed.length) {
    out.push(`Failed (${r.failed.length}):`);
    for (const c of r.failed) out.push(`${line(c)}  [${c.error}]`);
  }
  return out.join("\n");
}
