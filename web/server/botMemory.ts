/**
 * A Bot's personality and memories, kept by the bot-memory Paseo plugin
 * (github.com/owenconti/paseo-cc-plugins, `plugins/bot-memory`) on the bot's
 * host. The plugin names a bot by its agents' `paseo-command.bot` label (else
 * `paseo-command.hq`, a bot made before bots had one), gives its agents tools to
 * save memories and update their personality, and answers these RPCs, which the
 * Memory tab (`web/src/BotMemory.tsx`) reaches through `/api/bots/:botId/…`.
 *
 * A host without the plugin still has a personality: settings.json's
 * `hq[botConfigKey].instructions`, which every save here mirrors, so the
 * bot's system prompt and the tab agree whichever answers.
 */
import { botConfigKey, botConfigOf, MAX_INSTRUCTIONS } from "../src/hqConfig";
import { hqConfigs, saveHQConfig } from "./settings";

export const BOT_MEMORY = {
  plugin: "bot-memory",
  timeoutMs: 10000,
};

export const MEMORY_CATEGORIES = ["preference", "decision", "project", "fact", "note"] as const;
export type MemoryCategory = (typeof MEMORY_CATEGORIES)[number];
export type MemoryEntry = {
  key: string;
  title: string;
  category: MemoryCategory;
  content: string;
  createdAt: string;
  updatedAt: string;
};
export type BotMemory = {
  available: boolean;
  personality: string;
  memories: MemoryEntry[];
  /** The sessions it dispatches work with both too; absent from a plugin that can't yet. */
  sharing?: boolean;
  /** Shared store on bot-memory 0.3+, absent from older plugins. */
  remote?: boolean;
  error?: string;
};

/** The plugin's own limits (`shared/memory.ts`), checked here first so a refusal says why. */
const BOT_ID = /^[a-zA-Z0-9._:-]{1,128}$/;
const MEMORY_KEY = /^[a-z0-9][a-z0-9._-]{0,79}$/;
const LIMITS = { personality: 16000, title: 160, content: 8000, memories: 200 };

export type BotMemoryDeps = {
  invoke(plugin: string, method: string, input: unknown): Promise<unknown>;
  /** The bot's host (`serverId`), for its settings.json key; undefined on this Mac. */
  host?: string;
};

export function validBotId(raw: unknown): string {
  const id = typeof raw === "string" ? raw.trim() : "";
  if (!BOT_ID.test(id) || id === "." || id === "..") throw new Error("Invalid bot id");
  return id;
}

function validKey(raw: unknown): string {
  const key = typeof raw === "string" ? raw.trim() : "";
  if (!MEMORY_KEY.test(key)) throw new Error("Invalid memory key");
  return key;
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

/** One memory as the plugin gave it, checked; anything else is dropped. */
export function memoryOf(raw: unknown): MemoryEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.key !== "string" || !MEMORY_KEY.test(r.key)) return null;
  const title = str(r.title).slice(0, LIMITS.title);
  const content = str(r.content).slice(0, LIMITS.content);
  if (!title) return null;
  const category = MEMORY_CATEGORIES.includes(r.category as MemoryCategory) ? (r.category as MemoryCategory) : "note";
  return { key: r.key, title, category, content, createdAt: str(r.createdAt), updatedAt: str(r.updatedAt) || str(r.createdAt) };
}

async function call(deps: BotMemoryDeps, method: string, input: unknown): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      deps.invoke(BOT_MEMORY.plugin, method, input),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("The host took too long to answer.")), BOT_MEMORY.timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

/** The personality kept in settings.json for a bot (its system prompt's instructions). */
export function savedPersonality(botId: string, host?: string): string {
  return botConfigOf(hqConfigs(), host, botId)?.instructions ?? "";
}

/** Mirror a personality into settings.json, keeping the bot's other settings; never fails the caller. */
export function mirrorPersonality(botId: string, host: string | undefined, personality: string) {
  const key = botConfigKey(host, botId);
  try {
    const existing = botConfigOf(hqConfigs(), host, botId) ?? {};
    const rest = { ...existing };
    delete rest.instructions;
    const trimmed = personality.trim().slice(0, MAX_INSTRUCTIONS);
    saveHQConfig(key, { ...rest, ...(trimmed ? { instructions: trimmed } : {}) });
  } catch {
    // An unreadable settings.json must not lose a save the plugin took.
  }
}

/** `GET /api/bots/:botId/memory`: the plugin's answer, or the settings.json personality when the host hasn't the plugin. */
export async function readBotMemory(rawId: unknown, deps: BotMemoryDeps): Promise<BotMemory> {
  const botId = validBotId(rawId);
  const fallback = savedPersonality(botId, deps.host);
  try {
    const raw = (await call(deps, "bot.get", { botId })) as { personality?: unknown; memories?: unknown; sharing?: unknown; remote?: unknown } | null;
    if (!raw || typeof raw !== "object") throw new Error("The bot-memory plugin gave no answer.");
    const memories = (Array.isArray(raw.memories) ? raw.memories : [])
      .map(memoryOf)
      .filter((m): m is MemoryEntry => !!m)
      .slice(0, LIMITS.memories)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const personality = str(raw.personality);
    // Saved only here (before the plugin was installed, or by a version whose saves never reached it): given to it now.
    if (!personality && fallback) await seedBotPersonality(botId, fallback, deps);
    return {
      available: true,
      personality: personality || fallback,
      memories,
      ...(typeof raw.remote === "boolean" ? { remote: raw.remote } : {}),
      ...(typeof raw.sharing === "boolean" ? { sharing: raw.sharing } : {}),
    };
  } catch (error) {
    return { available: false, personality: fallback, memories: [], error: errorText(error) };
  }
}

/** `POST /api/bots/:botId/personality`: to the plugin when it answers, and into settings.json whatever it says. */
export async function saveBotPersonality(rawId: unknown, body: Record<string, unknown>, deps: BotMemoryDeps) {
  const botId = validBotId(rawId);
  if (typeof body.personality !== "string") throw new Error("Invalid personality");
  const personality = body.personality.trim();
  if (personality.length > LIMITS.personality) throw new Error(`Keep the personality under ${LIMITS.personality} characters.`);
  let available = true;
  let error: string | undefined;
  try {
    await call(deps, "bot.set-personality", { botId, personality });
  } catch (e) {
    available = false;
    error = errorText(e);
  }
  mirrorPersonality(botId, deps.host, personality);
  return { available, personality, ...(error ? { error } : {}) };
}

/** `POST /api/bots/:botId/sharing`: whether the sessions the bot dispatches get its personality and memory. */
export async function saveBotSharing(rawId: unknown, body: Record<string, unknown>, deps: BotMemoryDeps) {
  const botId = validBotId(rawId);
  if (typeof body.sharing !== "boolean") throw new Error("Invalid sharing");
  const raw = (await call(deps, "bot.set-sharing", { botId, sharing: body.sharing })) as { sharing?: unknown } | null;
  if (typeof raw?.sharing !== "boolean") throw new Error("The bot-memory plugin didn't save it.");
  return { sharing: raw.sharing };
}

/** `POST /api/bots/:botId/memories`: create a memory, or update the one with `key`. */
export async function saveBotMemory(rawId: unknown, body: Record<string, unknown>, deps: BotMemoryDeps) {
  const botId = validBotId(rawId);
  const title = str(body.title).trim();
  const content = str(body.content).trim();
  if (!title || title.length > LIMITS.title) throw new Error(`A memory needs a title of at most ${LIMITS.title} characters.`);
  if (!content || content.length > LIMITS.content) throw new Error(`A memory needs content of at most ${LIMITS.content} characters.`);
  const category = body.category === undefined || body.category === "" ? undefined : body.category;
  if (category !== undefined && !MEMORY_CATEGORIES.includes(category as MemoryCategory)) throw new Error("Invalid category");
  const key = body.key === undefined || body.key === "" ? undefined : validKey(body.key);
  const raw = (await call(deps, "bot.save-memory", {
    botId,
    ...(key ? { key } : {}),
    title,
    ...(category ? { category } : {}),
    content,
  })) as { memory?: unknown } | null;
  const memory = memoryOf(raw?.memory);
  if (!memory) throw new Error("The bot-memory plugin didn't save the memory.");
  return { memory };
}

/** `DELETE /api/bots/:botId/memories/:key`. */
export async function deleteBotMemory(rawId: unknown, rawKey: unknown, deps: BotMemoryDeps) {
  const botId = validBotId(rawId);
  const key = validKey(rawKey);
  const raw = (await call(deps, "bot.delete-memory", { botId, key })) as { deleted?: unknown } | null;
  return { deleted: raw?.deleted === true };
}

/** The personality the plugin has for a bot, or undefined when it doesn't answer. Never throws. */
export async function botPersonality(botId: string, deps: Pick<BotMemoryDeps, "invoke">): Promise<string | undefined> {
  try {
    const raw = (await call(deps, "bot.get", { botId: validBotId(botId) })) as { personality?: unknown } | null;
    return typeof raw?.personality === "string" ? raw.personality : undefined;
  } catch {
    return undefined;
  }
}

/** Seed a new bot's personality on its host's plugin; a host without it keeps settings.json's. Never throws. */
export async function seedBotPersonality(botId: string, personality: string, deps: Pick<BotMemoryDeps, "invoke">) {
  try {
    await call(deps, "bot.set-personality", { botId: validBotId(botId), personality: personality.trim().slice(0, LIMITS.personality) });
    return true;
  } catch {
    return false;
  }
}

/**
 * Forget every memory a bot saved (a reset that doesn't keep them), its personality staying. All or none: when one can't
 * be deleted, those already gone are saved again and it throws. The answer puts them back, for a reset that then fails.
 */
export async function forgetBotMemories(rawId: unknown, deps: Pick<BotMemoryDeps, "invoke">): Promise<() => Promise<void>> {
  const botId = validBotId(rawId);
  const raw = (await call(deps, "bot.get", { botId })) as { memories?: unknown } | null;
  if (!raw || !Array.isArray(raw.memories)) throw new Error("The bot-memory plugin gave no answer.");
  const gone: MemoryEntry[] = [];
  // Oldest first, so they come back in the order they were saved.
  const memories = raw.memories
    .map(memoryOf)
    .filter((m): m is MemoryEntry => !!m)
    .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
  const restore = async () => {
    for (const { key, title, category, content } of gone)
      await call(deps, "bot.save-memory", { botId, key, title, category, content }).catch(() => {});
  };
  try {
    for (let i = 0; i < memories.length; i += 10) {
      const batch = memories.slice(i, i + 10);
      const done = await Promise.allSettled(batch.map((m) => call(deps, "bot.delete-memory", { botId, key: m.key })));
      gone.push(...batch.filter((_, n) => done[n]!.status === "fulfilled"));
      const refused = done.find((d) => d.status === "rejected");
      if (refused) throw refused.reason;
    }
  } catch (error) {
    await restore();
    throw error;
  }
  return restore;
}

/** Forget everything the plugin kept for a bot removed for good. Never throws. */
export async function deleteBotEverything(botId: string, deps: Pick<BotMemoryDeps, "invoke">) {
  try {
    await call(deps, "bot.delete", { botId: validBotId(botId) });
    return true;
  } catch {
    return false;
  }
}
