/**
 * A Bot's personality and memories for the page (the Memory tab, its count on the tab bar), read from
 * `GET /api/bots/:botId/memory` (the bot-memory plugin on the bot's host, else settings.json's personality)
 * and kept per bot for the page's life, so the tab bar's count and the tab agree.
 */
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { api } from "./api";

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
export type BotMemoryData = {
  available: boolean;
  personality: string;
  memories: MemoryEntry[];
  /** The sessions it dispatches work with both too; absent when the host's plugin is too old to say. */
  sharing?: boolean;
  /** Shared store on bot-memory 0.3+, absent from older plugins. */
  remote?: boolean;
  error?: string;
};
export type BotMemoryState = {
  data?: BotMemoryData;
  loading: boolean;
  error?: string;
};

const EMPTY: BotMemoryState = { loading: false };
const states = new Map<string, BotMemoryState>();
const inflight = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const botMemoryKey = (botId: string, host?: string) => `${host || "local"}|${botId}`;
const hostParam = (host?: string) => (host ? `?host=${encodeURIComponent(host)}` : "");
const base = (botId: string) => `bots/${encodeURIComponent(botId)}`;

function set(key: string, next: Partial<BotMemoryState>) {
  states.set(key, { ...(states.get(key) ?? EMPTY), ...next });
  emit();
}

/** A local plugin change invalidates the old availability flag as well as
 * reads issued before the change. Other hosts keep their own settings. */
export function invalidateLocalBotMemory() {
  for (const key of states.keys()) {
    if (!key.startsWith("local|")) continue;
    inflight.delete(key);
    states.delete(key);
  }
  emit();
}

export function loadBotMemory(botId: string, host?: string): Promise<void> {
  const key = botMemoryKey(botId, host);
  const running = inflight.get(key);
  if (running) return running;
  set(key, { loading: true });
  const p = api<BotMemoryData>(`${base(botId)}/memory${hostParam(host)}`)
    .then(
      data => { if (inflight.get(key) === p) set(key, { data, loading: false, error: undefined }); },
      (e: unknown) => {
        if (inflight.get(key) === p) set(key, { loading: false, error: e instanceof Error ? e.message : String(e) });
      },
    )
    .finally(() => { if (inflight.get(key) === p) inflight.delete(key); });
  inflight.set(key, p);
  return p;
}

function patch(botId: string, host: string | undefined, change: (d: BotMemoryData) => BotMemoryData) {
  const key = botMemoryKey(botId, host);
  const data = states.get(key)?.data;
  if (data) set(key, { data: change(data) });
}

export async function saveBotPersonality(botId: string, host: string | undefined, personality: string) {
  const res = await api<{ available: boolean; personality: string; error?: string }>(`${base(botId)}/personality`, {
    ...(host ? { host } : {}),
    personality,
  });
  patch(botId, host, (d) => ({ ...d, personality: res.personality, available: res.available }));
  return res;
}

export async function saveBotSharing(botId: string, host: string | undefined, sharing: boolean) {
  const res = await api<{ sharing: boolean }>(`${base(botId)}/sharing`, { ...(host ? { host } : {}), sharing });
  patch(botId, host, (d) => ({ ...d, sharing: res.sharing }));
  return res;
}

export async function saveBotMemory(
  botId: string,
  host: string | undefined,
  memory: { key?: string; title: string; category?: MemoryCategory; content: string },
) {
  const res = await api<{ memory: MemoryEntry }>(`${base(botId)}/memories`, { ...(host ? { host } : {}), ...memory });
  patch(botId, host, (d) => ({
    ...d,
    memories: [res.memory, ...d.memories.filter((m) => m.key !== res.memory.key)],
  }));
  return res.memory;
}

export async function deleteBotMemory(botId: string, host: string | undefined, key: string) {
  const res = await api<{ deleted: boolean }>(`${base(botId)}/memories/delete`, { ...(host ? { host } : {}), key });
  patch(botId, host, (d) => ({ ...d, memories: d.memories.filter((m) => m.key !== key) }));
  return res;
}

/** The bot's memory, read when first asked and again with `reload`. */
export function useBotMemory(botId: string | undefined, host?: string) {
  const key = botId ? botMemoryKey(botId, host) : "";
  const state = useSyncExternalStore(subscribe, () => (key ? (states.get(key) ?? EMPTY) : EMPTY));
  useEffect(() => {
    if (botId && state === EMPTY) void loadBotMemory(botId, host);
  }, [botId, host, state]);
  const reload = useCallback(() => (botId ? loadBotMemory(botId, host) : Promise.resolve()), [botId, host]);
  return { ...state, reload };
}

/** How many memories the bot has, once read (the tab bar's badge); never reads by itself. */
export function useBotMemoryCount(botId: string | undefined, host?: string): number | undefined {
  return useSyncExternalStore(subscribe, () => {
    if (!botId) return undefined;
    const data = states.get(botMemoryKey(botId, host))?.data;
    return data?.available ? data.memories.length : undefined;
  });
}
