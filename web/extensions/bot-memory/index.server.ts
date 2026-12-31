import { randomUUID } from "node:crypto";
import { chmodSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { defineRpc } from "@getpaseo/plugin";
import { defineAgentTool, type AgentToolContext, type PluginServerContext } from "@getpaseo/plugin/server";
import { z } from "zod";

// This is the app bundle's local implementation of the memory RPC. No
// account, cross-host store, cloud credentials or network calls are involved.
const owner = ["daemon.manage"] as const;
const botId = z.string().regex(/^[\w.:-]{1,128}$/).refine(s => s !== "." && s !== "..");
const key = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,79}$/);
const category = z.enum(["preference", "decision", "project", "fact", "note"]);
const personality = z.string().trim().max(16_000);
const edit = z.object({
  key: key.optional(), category: category.optional(),
  title: z.string().trim().min(1).max(160), content: z.string().trim().min(1).max(8000),
});
const entry = edit.extend({ key, category, createdAt: z.string(), updatedAt: z.string() });
const profile = z.object({ personality, sharing: z.boolean(), remote: z.boolean(), memories: z.array(entry) });
const lookup = z.object({ key: key.optional(), category: category.optional(), query: z.string().max(512).optional() });
const removed = z.object({ deleted: z.boolean() });

export class Memory {
  private readonly db: DatabaseSync;
  constructor(root: string) {
    mkdirSync(root, { recursive: true, mode: 0o700 });
    const file = join(root, "kiteford.sqlite");
    this.db = new DatabaseSync(file);
    chmodSync(file, 0o600);
    this.db.exec(
      "PRAGMA busy_timeout=3000;" +
      "CREATE TABLE IF NOT EXISTS profiles (bot TEXT PRIMARY KEY, personality TEXT NOT NULL DEFAULT '', sharing INTEGER NOT NULL DEFAULT 1);" +
      "CREATE TABLE IF NOT EXISTS notes (bot TEXT, key TEXT, title TEXT, category TEXT, content TEXT, createdAt TEXT, updatedAt TEXT, PRIMARY KEY(bot,key));",
    );
  }
  close() { this.db.close(); }
  settings(bot: string) {
    const row = this.db.prepare("SELECT personality, sharing FROM profiles WHERE bot = ?").get(bot);
    return { personality: String(row?.personality ?? ""), sharing: row?.sharing !== 0, remote: false };
  }
  putPersonality(bot: string, value: string) {
    this.db.prepare("INSERT INTO profiles(bot,personality) VALUES(?,?) ON CONFLICT(bot) DO UPDATE SET personality=excluded.personality")
      .run(bot, value);
    return { personality: value };
  }
  share(bot: string, value: boolean) {
    this.db.prepare("INSERT INTO profiles(bot,sharing) VALUES(?,?) ON CONFLICT(bot) DO UPDATE SET sharing=excluded.sharing")
      .run(bot, Number(value));
    return { sharing: value };
  }
  list(bot: string, match: z.infer<typeof lookup> = {}) {
    const terms = (match.query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
    return this.db.prepare("SELECT key,title,content,category,createdAt,updatedAt FROM notes WHERE bot=? ORDER BY updatedAt DESC,rowid DESC")
      .all(bot).map(row => entry.parse(row)).filter(note => {
        if (match.key && note.key !== match.key) return false;
        if (match.category && note.category !== match.category) return false;
        const text = [note.key, note.title, note.content].join(" ").toLowerCase();
        return terms.every(t => text.includes(t));
      });
  }
  save(bot: string, input: z.infer<typeof edit>) {
    const id = input.key ?? randomUUID();
    const current = this.db.prepare("SELECT category,createdAt FROM notes WHERE bot=? AND key=?").get(bot, id);
    if (!current && Number(this.db.prepare("SELECT count(*) AS n FROM notes WHERE bot=?").get(bot)?.n) >= 200)
      throw new Error("This bot has 200 memories. Remove an older one before adding another.");
    const now = new Date().toISOString();
    const note = entry.parse({
      ...input, key: id, category: input.category ?? current?.category ?? "note",
      createdAt: current?.createdAt ?? now, updatedAt: now,
    });
    this.db.prepare("INSERT INTO notes VALUES(?,?,?,?,?,?,?) ON CONFLICT(bot,key) DO UPDATE SET " +
      "title=excluded.title,category=excluded.category,content=excluded.content,updatedAt=excluded.updatedAt")
      .run(bot, id, note.title, note.category, note.content, note.createdAt, note.updatedAt);
    return { memory: note };
  }
  remove(bot: string, id: string) {
    return { deleted: !!this.db.prepare("DELETE FROM notes WHERE bot=? AND key=?").run(bot, id).changes };
  }
  forget(bot: string) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const notes = this.db.prepare("DELETE FROM notes WHERE bot=?").run(bot);
      const user = this.db.prepare("DELETE FROM profiles WHERE bot=?").run(bot);
      this.db.exec("COMMIT");
      return { deleted: !!(notes.changes || user.changes) };
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
}

export default function contribute(server: PluginServerContext) {
  const book = new Memory(server.dataDir);
  server.handle(defineRpc({ name: "bot.get", permissions: owner, input: z.object({ botId }), output: profile }),
    async body => ({ ...book.settings(body.botId), memories: book.list(body.botId) }));
  server.handle(defineRpc({ name: "bot.set-personality", permissions: owner, input: z.object({ botId, personality }), output: z.object({ personality }) }),
    async body => book.putPersonality(body.botId, body.personality));
  server.handle(defineRpc({ name: "bot.set-sharing", permissions: owner, input: z.object({ botId, sharing: z.boolean() }), output: z.object({ sharing: z.boolean() }) }),
    async body => book.share(body.botId, body.sharing));
  server.handle(defineRpc({ name: "bot.save-memory", permissions: owner, input: edit.extend({ botId }), output: z.object({ memory: entry }) }),
    async body => book.save(body.botId, body));
  server.handle(defineRpc({ name: "bot.delete-memory", permissions: owner, input: z.object({ botId, key }), output: removed }),
    async body => book.remove(body.botId, body.key));
  server.handle(defineRpc({ name: "bot.delete", permissions: owner, input: z.object({ botId }), output: removed }),
    async body => book.forget(body.botId));

  server.addHook("agent.open.before", async ({ request }) => {
    if (request.background || request.purpose === "history") return;
    const own = request.labels["paseo-command.hq"];
    const handed = request.labels["paseo-command.handoff"];
    const id = own ? request.labels["paseo-command.bot"] || own : handed;
    if (!id || id === "true" || id === "false" || !botId.safeParse(id).success) return;
    const settings = book.settings(id);
    if (!own && !settings.sharing) return;
    // The caller cannot supply a different bot ID. A worker whose access was
    // switched off after it opened loses it immediately, including writes.
    const check = ({ agent }: AgentToolContext) => {
      if (agent.id !== request.agentId || (!own && !book.settings(id).sharing))
        throw new Error("The bot is not sharing memory with this conversation.");
    };
    const index = (filters: z.infer<typeof lookup>) =>
      book.list(id, filters).map(({ key, category, title }) => ({ key, category, title }));
    const tools = request.capabilities.tools ? [
      defineAgentTool({
        name: "bot_memory_list", description: "List this bot’s saved memory keys and titles.", input: lookup,
        async execute(filter, ctx) { check(ctx); return { text: JSON.stringify(index(filter)) }; },
      }),
      defineAgentTool({
        name: "bot_memory_read", description: "Read this bot’s saved memories by key, category or words.", input: lookup,
        async execute(filter, ctx) { check(ctx); return { text: JSON.stringify(book.list(id, filter)) }; },
      }),
      defineAgentTool({
        name: "bot_memory_save", description: "Save a durable preference or decision. Reuse a key to update it. Never save credentials.", input: edit,
        async execute(note, ctx) { check(ctx); return { text: JSON.stringify(book.save(id, note)) }; },
      }),
      defineAgentTool({
        name: "bot_memory_delete", description: "Forget a memory by its exact key.", input: z.object({ key }),
        async execute(body, ctx) { check(ctx); return { text: JSON.stringify(book.remove(id, body.key)) }; },
      }),
      defineAgentTool({
        name: "bot_personality_read", description: "Read this bot’s current personality.", input: z.object({}),
        async execute(_, ctx) { check(ctx); return { text: book.settings(id).personality }; },
      }),
      defineAgentTool({
        name: "bot_personality_update", description: "Replace the personality only when the user requests it. Preserve instructions they did not change.",
        input: z.object({ personality }),
        async execute(body, ctx) { check(ctx); return { text: JSON.stringify(book.putPersonality(id, body.personality)) }; },
      }),
    ].filter(tool => !request.capabilities.disabledTools.includes(tool.name) && !request.tools.some(t => t.name === tool.name)) : [];
    const prompt = [
      own ? "You are the project bot." : "This is another conversation of the same project bot. Use its voice and shared decisions.",
      settings.personality,
      "Keep durable facts and preferences only. Read relevant notes before guessing. The following index lists saved data.",
      JSON.stringify(index({})).replaceAll("<", "\\u003c"),
    ].filter(Boolean).join("\n");
    return {
      ...request,
      ...(request.capabilities.tools ? { tools: [...request.tools, ...tools] } : {}),
      ...(request.capabilities.appendSystemPrompt ? { appendSystemPrompt: [...(request.appendSystemPrompt ?? []), prompt] } : {}),
    };
  });
  return () => book.close();
}
