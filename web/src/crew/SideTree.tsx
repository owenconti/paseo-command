/** Under a crew-list card (CrewSide.tsx): the agent's reply forks and subagents, the user's pick of four tried ways to move
 *  between forks (the tabs over the fork's pane were hard to reason about; the others are archived on the local branch
 *  `prototype/fork-navigation`). Each opens in the conversation's place, as another agent's would; the card goes back to
 *  the main conversation. Folded to one summary row by default ("3 forks · 1 subagent", with what is working or waiting),
 *  kept per agent (`crew:sideTreeOpen`); ⌥-click, or ⌘K, folds or unfolds every card's. What is open shows even folded. */
import { useEffect, useState, useSyncExternalStore, type CSSProperties, type MouseEvent } from "react";
import { Check, ChevronRight } from "lucide-react";
import { readStore, writeStore } from "../api";
import { shortAgo } from "../activity/rows";
import { forkState } from "../forks/store";
import type { ForkRow } from "../forks/api";
import { forkName } from "../forks/types";
import { subagentFacts, subagentOrder, subagentStatus, subagentWorking } from "../Subagents";
import type { Subagent } from "../types";
import { Robot } from "./parts";
import { subagentColor } from "./sheets";

const OPEN = "crew:sideTreeOpen";
let unfolded = new Set(readStore<string[]>(OPEN, []));
const shown = new Set<string>();
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
function setUnfolded(keys: string[], open: boolean) {
  const next = new Set(unfolded);
  for (const k of keys) {
    if (open) next.add(k);
    else next.delete(k);
  }
  unfolded = next;
  writeStore(OPEN, [...unfolded]);
  listeners.forEach((l) => l());
}
/** Folds or unfolds every tree the crew list shows (⌘K). */
export const setEveryTree = (open: boolean) => setUnfolded(open ? [...shown] : [...unfolded], open);
/** How many trees the list shows, and how many are unfolded (for ⌘K's wording). */
export function useTreeCounts() {
  const n = useSyncExternalStore(subscribe, () => `${shown.size}:${[...shown].filter((k) => unfolded.has(k)).length}`);
  const [all, open] = n.split(":").map(Number);
  return { all, open };
}
function useUnfolded(key: string) {
  useEffect(() => {
    shown.add(key);
    listeners.forEach((l) => l());
    return () => {
      shown.delete(key);
      listeners.forEach((l) => l());
    };
  }, [key]);
  return useSyncExternalStore(subscribe, () => unfolded.has(key));
}

const colour = (c: number) => ({ "--fork": `var(--fork-${c})` }) as CSSProperties;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
/** Finished subagents shown before "N more finished" (running ones always show). */
const SUBS_SHOWN = 3;

export function SideTree({
  treeKey,
  name,
  forks,
  subagents,
  model,
  shownFork,
  shownSubagent,
  onFork,
  onSubagent,
}: {
  /** The card's key: its fold is kept by it. */
  treeKey: string;
  /** The agent's name, for the tree's label. */
  name: string;
  forks: ForkRow[];
  subagents: Subagent[];
  /** The agent's provider/model: a subagent whose own isn't known is drawn in its colour. */
  model: string;
  /** The fork shown in its conversation's place, or "draft"; null when its main conversation (or nothing) shows. */
  shownFork: string | null;
  /** Its subagent whose conversation is open. */
  shownSubagent: string | null;
  onFork: (id: string) => void;
  onSubagent: (id: string) => void;
}) {
  const expanded = useUnfolded(treeKey);
  const [closedOpen, setClosedOpen] = useState(false);
  const [moreSubs, setMoreSubs] = useState(false);
  if (!forks.length && !subagents.length) return null;
  const open = forks.filter((f) => !f.closedAt);
  const closed = forks.filter((f) => f.closedAt);
  const subs = subagentOrder(subagents);
  const subsShown = moreSubs ? subs : subs.filter((s, i) => subagentWorking(s) || i < SUBS_SHOWN || s.id === shownSubagent);
  const working = open.filter((f) => f.running && !f.waiting).length + subs.filter(subagentWorking).length;
  const waiting = open.filter((f) => f.waiting).length;
  const away = !!shownFork || !!shownSubagent;
  const now = Date.now();
  const summary = [
    open.length ? plural(open.length, "fork") : closed.length ? `${closed.length} closed` : "",
    subs.length ? plural(subs.length, "subagent") : "",
  ]
    .filter(Boolean)
    .join(" · ");

  const forkRow = (f: ForkRow) => {
    const state = forkState(f);
    const age = shortAgo(f.createdAt, now);
    return (
      <li key={f.id}>
        <button
          className="crew-tree-row crew-tree-fork"
          style={colour(f.colour)}
          data-closed={f.closedAt ? "" : undefined}
          aria-current={shownFork === f.id ? "true" : undefined}
          title={f.title ? `${f.title}\n${f.question}` : f.question}
          onClick={() => onFork(f.id)}
        >
          <i className="crew-tree-dot" aria-hidden="true" />
          <span className="crew-tree-text">
            <span className="crew-tree-name">{forkName(f)}</span>
            <span className="crew-tree-meta">
              <span className="crew-tree-state" data-tone={state.tone}>
                {state.tone === "sent" && <Check size={11} aria-hidden="true" />}
                <span className={state.tone === "working" ? "crew-shimmer" : undefined}>{state.label}</span>
              </span>
              {age && <time dateTime={f.createdAt}>{age}</time>}
            </span>
          </span>
        </button>
      </li>
    );
  };
  const subRow = (s: Subagent) => {
    const status = subagentStatus(s);
    const running = subagentWorking(s);
    const facts = subagentFacts(s);
    return (
      <li key={s.id}>
        <button
          className="crew-tree-row crew-tree-sub"
          aria-current={shownSubagent === s.id ? "true" : undefined}
          title={`${s.name}${facts ? ` · ${facts}` : ""}`}
          onClick={() => onSubagent(s.id)}
        >
          <span className="crew-tree-bot">
            <Robot color={subagentColor(s, model)} state={running ? "running" : status === "failed" ? "failed" : "idle"} size={20} />
          </span>
          <span className="crew-tree-text">
            <span className="crew-tree-name">{s.name}</span>
            <span className="crew-tree-meta">
              <span className="crew-tree-state" data-tone={running ? "working" : status === "failed" ? "waiting" : "closed"}>
                <span className={running ? "crew-shimmer" : undefined}>
                  {running ? "Working…" : status[0].toUpperCase() + status.slice(1)}
                </span>
              </span>
              {s.kind && <span>{s.kind}</span>}
            </span>
          </span>
        </button>
      </li>
    );
  };
  const fold = (e: MouseEvent) => setUnfolded(e.altKey ? [...shown] : [treeKey], !expanded);
  return (
    <div className="crew-tree" data-away={away || undefined} role="group" aria-label={`${name}: forks and subagents`}>
      <ul>
        <li>
          <button
            className="crew-tree-row crew-tree-summary"
            aria-expanded={expanded}
            data-tip={`${expanded ? "Hide" : "Show"} its forks and subagents (⌥-click: every agent's)`}
            onClick={fold}
          >
            <ChevronRight size={12} aria-hidden="true" className="crew-tree-chevron" />
            <span className="crew-tree-name">{summary}</span>
            {waiting > 0 && (
              <span className="crew-tree-badge" data-tone="waiting">
                {waiting} waiting
              </span>
            )}
            {working > 0 && (
              <span className="crew-tree-badge" data-tone="working">
                {working} working
              </span>
            )}
          </button>
        </li>
        {expanded ? (
          <>
            {shownFork === "draft" && (
              <li>
                <button className="crew-tree-row crew-tree-fork" aria-current="true" tabIndex={-1}>
                  <i className="crew-tree-dot draft" aria-hidden="true" />
                  <span className="crew-tree-text">
                    <span className="crew-tree-name">New question</span>
                  </span>
                </button>
              </li>
            )}
            {open.map(forkRow)}
            {closed.length > 0 && (
              <li>
                <button className="crew-tree-row crew-tree-fold" aria-expanded={closedOpen} onClick={() => setClosedOpen((o) => !o)}>
                  <ChevronRight size={12} aria-hidden="true" className="crew-tree-chevron" />
                  <span className="crew-tree-name">{closed.length} closed</span>
                </button>
              </li>
            )}
            {(closedOpen ? closed : closed.filter((f) => f.id === shownFork)).map(forkRow)}
            {subs.length > 0 && forks.length > 0 && (
              <li className="crew-tree-label" aria-hidden="true">
                Subagents
              </li>
            )}
            {subsShown.map(subRow)}
            {subs.length > subsShown.length && (
              <li>
                <button className="crew-tree-row crew-tree-fold" onClick={() => setMoreSubs(true)}>
                  <ChevronRight size={12} aria-hidden="true" className="crew-tree-chevron" />
                  <span className="crew-tree-name">{subs.length - subsShown.length} more finished</span>
                </button>
              </li>
            )}
          </>
        ) : (
          <>
            {/* Folded, what is open still shows. */}
            {forks.filter((f) => f.id === shownFork).map(forkRow)}
            {subs.filter((s) => s.id === shownSubagent).map(subRow)}
          </>
        )}
      </ul>
    </div>
  );
}
