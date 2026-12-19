/**
 * Reply forks shared across the page: which fork shows in place of an agent's conversation (one at a time, set from
 * its conversation's markers or the crew list's tree), and every agent's forks for the crew list (`GET /api/forks`,
 * polled while the list shows; a conversation's own changes are patched in at once).
 */
import { useEffect, useSyncExternalStore } from "react";
import { listAllForks, type ForkRow } from "./api";
import type { Boundary, Quote } from "./types";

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

// A session can populate its own forks before the first workspace-wide list arrives.
let allForks = { byAgent: new Map<string, ForkRow[]>(), loaded: false };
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
      allForks = { byAgent: group(Array.isArray(r?.forks) ? r.forks : []), loaded: true };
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
export function useAllForks() {
  useEffect(() => {
    if (++watchers === 1) poll();
    return () => {
      if (--watchers === 0) clearTimeout(timer);
    };
  }, []);
  return useSyncExternalStore(subscribe, () => allForks);
}

/** A fork changed in its conversation (asked, closed, reopened, sent back): the tree follows at once. */
export function patchFork(fork: ForkRow) {
  const key = forkAgentKey(fork.host, fork.agentId);
  const list = allForks.byAgent.get(key) ?? [];
  const at = list.findIndex((f) => f.id === fork.id);
  const row = { ...list[at], ...fork } as ForkRow;
  if (fork.closedAt === undefined) delete row.closedAt;
  const rows = at < 0 ? [row, ...list] : list.map((f, i) => (i === at ? row : f));
  allForks = { ...allForks, byAgent: new Map(allForks.byAgent).set(key, rows) };
  notify();
}

/** Feeds an agent's per-session fork list into the shared store (so tiled fork tabs & workspace bar see them at once). */
export function setAgentForks(host: string | null | undefined, agentId: string, rows: ForkRow[]) {
  const key = forkAgentKey(host, agentId);
  const sorted = [...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const prev = allForks.byAgent.get(key);
  if (
    prev &&
    prev.length === sorted.length &&
    prev.every(
      (p, i) =>
        p.id === sorted[i].id &&
        p.title === sorted[i].title &&
        p.question === sorted[i].question &&
        p.closedAt === sorted[i].closedAt &&
        p.sentBackAt === sorted[i].sentBackAt &&
        p.waiting === sorted[i].waiting &&
        p.running === sorted[i].running,
    )
  ) {
    return;
  }
  allForks = { ...allForks, byAgent: new Map(allForks.byAgent).set(key, sorted) };
  notify();
}

const EMPTY_FORKS: ForkRow[] = [];
/** Live forks for one agent from the shared store (kept in sync with both polling and tiled ForkPane actions). */
export function useForksForAgent(host: string | null | undefined, agentId: string): ForkRow[] {
  const key = forkAgentKey(host, agentId);
  return useSyncExternalStore(subscribe, () => allForks.byAgent.get(key) ?? EMPTY_FORKS);
}

// ── Per-agent pending fork drafts (shared between Session and tiled ForkPane) ──
export type ForkDraft = {
  quotes: Quote[];
  /** Boundary captured when each quote was picked (keyed by quote replyKey), so submission works even if the parent pane isn't mounted. */
  boundaries: Record<string, Boundary>;
  /** Newest boundary captured for this draft. */
  boundary: Boundary | null;
};

const EMPTY_DRAFT: ForkDraft = { quotes: [], boundaries: {}, boundary: null };
let drafts = new Map<string, ForkDraft>();

export function getForkDraft(agentId: string): ForkDraft {
  return drafts.get(agentId) ?? EMPTY_DRAFT;
}

export function useForkDraft(agentId: string): ForkDraft {
  return useSyncExternalStore(subscribe, () => drafts.get(agentId) ?? EMPTY_DRAFT);
}

export function addForkDraftQuote(agentId: string, quote: Quote, boundary: Boundary | null) {
  const prev = drafts.get(agentId) ?? EMPTY_DRAFT;
  const dup = prev.quotes.some(
    (x) => x.replyKey === quote.replyKey && x.start === quote.start && x.end === quote.end,
  );
  const quotes = dup ? prev.quotes : [...prev.quotes, quote];
  const boundaries = boundary ? { ...prev.boundaries, [quote.replyKey]: boundary } : prev.boundaries;
  const nextBoundary = boundary ?? prev.boundary;
  drafts = new Map(drafts).set(agentId, { quotes, boundaries, boundary: nextBoundary });
  notify();
}

export function removeForkDraftQuote(agentId: string, index: number) {
  const prev = drafts.get(agentId);
  if (!prev) return;
  const quotes = prev.quotes.filter((_, i) => i !== index);
  if (!quotes.length) {
    drafts = new Map(drafts);
    drafts.delete(agentId);
  } else {
    const last = quotes[quotes.length - 1];
    drafts = new Map(drafts).set(agentId, {
      quotes,
      boundaries: prev.boundaries,
      boundary: prev.boundaries[last.replyKey] ?? prev.boundary,
    });
  }
  notify();
}

export function clearForkDraft(agentId: string) {
  if (!drafts.has(agentId)) return;
  drafts = new Map(drafts);
  drafts.delete(agentId);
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
