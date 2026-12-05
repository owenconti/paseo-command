/**
 * Reply forks shared across the page: which fork shows in place of an agent's conversation (one at a time, set from
 * its conversation's markers or the crew list's tree), and every agent's forks for the crew list (`GET /api/forks`,
 * polled while the list shows; a conversation's own changes are patched in at once).
 */
import { useEffect, useSyncExternalStore } from "react";
import { listAllForks, type ForkRow } from "./api";

/** The pane: a fork's id, or the question being written about collected pieces. */
export type Shown = string | "draft" | null;

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

// ── The fork shown ──────────────────────────────────────────────────────
let shown: { agent: string; id: Exclude<Shown, null> } | null = null;

/** The fork shown in place of this agent's conversation (its page id, `Agent.id`). */
export function useShownFork(agentId: string): Shown {
  return useSyncExternalStore(subscribe, () => (shown?.agent === agentId ? shown.id : null));
}
/** The agent whose fork shows, if any. */
export const shownForkAgent = () => shown?.agent ?? null;
export function showFork(agentId: string, id: Shown) {
  const next = id === null ? null : { agent: agentId, id };
  if (next?.agent === shown?.agent && next?.id === shown?.id) return;
  shown = next;
  notify();
}
/** Back to the main conversation, whichever agent's fork showed. */
export function clearShownFork() {
  if (!shown) return;
  shown = null;
  notify();
}
export const useShownForkAnywhere = () => useSyncExternalStore(subscribe, () => shown);

// ── Every agent's forks ─────────────────────────────────────────────────
/** A fork's agent, as the fork record names it: its host (none: this Mac's) and daemon id. */
export const forkAgentKey = (host: string | null | undefined, agentId: string) => `${host || ""}|${agentId}`;

let byAgent = new Map<string, ForkRow[]>();
let watchers = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

function group(rows: ForkRow[]) {
  const out = new Map<string, ForkRow[]>();
  for (const f of [...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    const key = forkAgentKey(f.host, f.agentId);
    out.set(key, [...(out.get(key) ?? []), f]);
  }
  return out;
}
function poll() {
  listAllForks()
    .then((r) => {
      byAgent = group(Array.isArray(r?.forks) ? r.forks : []);
      notify();
    })
    .catch(() => {
      // The tree is a convenience; the next read brings it back.
    })
    .finally(() => {
      if (watchers) timer = setTimeout(poll, document.hidden ? 30000 : 10000);
    });
}

/** Every agent's forks, newest first, by `forkAgentKey`; read while something uses it. */
export function useAllForks(): Map<string, ForkRow[]> {
  useEffect(() => {
    if (++watchers === 1) poll();
    return () => {
      if (--watchers === 0) clearTimeout(timer);
    };
  }, []);
  return useSyncExternalStore(subscribe, () => byAgent);
}

/** A fork changed in its conversation (asked, closed, reopened, sent back): the tree follows at once. */
export function patchFork(fork: ForkRow) {
  const key = forkAgentKey(fork.host, fork.agentId);
  const list = byAgent.get(key) ?? [];
  const at = list.findIndex((f) => f.id === fork.id);
  const row = { ...list[at], ...fork } as ForkRow;
  if (fork.closedAt === undefined) delete row.closedAt;
  byAgent = new Map(byAgent).set(key, at < 0 ? [row, ...list] : list.map((f, i) => (i === at ? row : f)));
  notify();
}

/** A fork's state in words, and its tone for colour. */
export function forkState(f: ForkRow): { label: string; tone: "working" | "waiting" | "sent" | "closed" | "open" } {
  if (f.waiting) return { label: "Waiting for you", tone: "waiting" };
  if (f.running) return { label: "Answering…", tone: "working" };
  if (f.closedAt) return { label: "Closed", tone: "closed" };
  if (f.sentBackAt) return { label: "Sent back", tone: "sent" };
  return { label: "Open", tone: "open" };
}
