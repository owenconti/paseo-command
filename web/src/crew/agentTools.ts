import { useSyncExternalStore } from "react";
import { readStore, writeStore } from "../api";

/**
 * Which tool shows beside each agent's conversation (Files, Terminal, Browser, or none), kept per agent (the
 * user's ask: not one choice for the whole app). An agent with no entry yet shows none. Each also remembers the
 * tool last shown, which ⌥⌘B brings back. Kept in localStorage, the most recently used `KEEP` agents'.
 */
export type Tool = "files" | "terminal" | "browser";
type Entry = { shown: Tool | null; last?: Tool; at: number };

const STORE = "world:agentTools";
const KEEP = 200;
const TOOLS: readonly Tool[] = ["files", "terminal", "browser"];
const isTool = (v: unknown): v is Tool => TOOLS.includes(v as Tool);

function load(): Record<string, Entry> {
  const raw = readStore<unknown>(STORE, {});
  const out: Record<string, Entry> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [key, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!v || typeof v !== "object") continue;
    const e = v as Record<string, unknown>;
    out[key] = {
      shown: isTool(e.shown) ? e.shown : null,
      ...(isTool(e.last) ? { last: e.last } : {}),
      at: typeof e.at === "number" ? e.at : 0,
    };
  }
  return out;
}

let entries = load();
const listeners = new Set<() => void>();

/** The tool shown beside this agent's conversation, if any. */
export const agentTool = (key: string | undefined): Tool | null => (key ? entries[key]?.shown ?? null : null);

/** The tool last shown beside this agent's conversation (else the last shown beside any, else Files). */
export function lastAgentTool(key: string | undefined): Tool {
  const own = key ? entries[key]?.last : undefined;
  if (own) return own;
  const any = readStore<string>("world:lastTool", "files");
  return isTool(any) ? any : "files";
}

/** Shows `tool` beside this agent's conversation (null hides the tools). */
export function setAgentTool(key: string | undefined, tool: Tool | null) {
  if (!key) return;
  const was = entries[key];
  if (was && was.shown === tool) return;
  const last = tool ?? was?.last;
  entries = { ...entries, [key]: { shown: tool, ...(last ? { last } : {}), at: Date.now() } };
  if (tool) writeStore("world:lastTool", tool);
  const keys = Object.keys(entries);
  if (keys.length > KEEP) {
    const kept = keys.sort((a, b) => entries[b].at - entries[a].at).slice(0, KEEP);
    entries = Object.fromEntries(kept.map((k) => [k, entries[k]]));
  }
  writeStore(STORE, entries);
  listeners.forEach((listener) => listener());
}

export function useAgentTool(key: string | undefined): Tool | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => agentTool(key),
  );
}
