import { compact, currentDrawer, setDrawer, useDrawer } from "./drawer";
/** The crew list beside the Command tab's conversation (CrewSide.tsx): shown or hidden (⌘S, ⌘K), how it groups and sorts
 *  its workspaces (its Display menu, ⌘K), and its width, kept in localStorage and shared across the page. */
import { useSyncExternalStore } from "react";
import { readStore, writeStore } from "../api";

const COLLAPSED = "crew:sideCollapsed";
export const workspaceFoldKey = (key: string) => `workspace:${key}`;
const HIDDEN = "crew:sideHidden";
const WIDTH = "crew:sideWidth";
const GROUP = "crew:sideGroup";
const SORT = "crew:sideSort";
const THEN = "crew:sideThen";
export const SIDE = { width: 300, min: 240, max: 480 };

/** By project (across hosts, by name: the default), by state (those needing you first), by host, or not at all. */
export type SideGroup = "project" | "status" | "host" | "none";
/** Your most recent message first (the default), or as created (oldest first). */
export type SideSort = "recent" | "created";
export const SIDE_GROUPS: { value: SideGroup; label: string }[] = [
  { value: "project", label: "Project" },
  { value: "status", label: "Status" },
  { value: "host", label: "Host" },
  { value: "none", label: "None" },
];
export const SIDE_SORTS: { value: SideSort; label: string }[] = [
  { value: "recent", label: "Last prompt" },
  { value: "created", label: "Created" },
];

/** `then`: a second level inside each group (Host then Project…), "none" by default; never the same as `group`, and
 *  "none" while `group` is. */
type State = { foldTarget: string | null; collapsed: string[]; hidden: boolean; group: SideGroup; then: SideGroup; sort: SideSort };
const pick = <T extends string>(v: unknown, of: { value: T }[], fallback: T): T => (of.some((o) => o.value === v) ? (v as T) : fallback);
/** The second level a first level allows: none under none, nor the same grouping twice. */
export const validThen = (group: SideGroup, then: SideGroup): SideGroup => (group === "none" || then === group ? "none" : then);
/** Then by's choices under a Group by: None, then the other groupings. */
export const thenChoices = (group: SideGroup) =>
  group === "none" ? [] : [SIDE_GROUPS.find((o) => o.value === "none")!, ...SIDE_GROUPS.filter((o) => o.value !== "none" && o.value !== group)];
const savedGroup = pick(readStore<unknown>(GROUP, "project"), SIDE_GROUPS, "project");
const collapsed = readStore<unknown>(COLLAPSED, []);
let state: State = {
  foldTarget: null,
  collapsed: Array.isArray(collapsed) ? collapsed.filter((key) => typeof key === "string") : [],
  hidden: readStore<boolean>(HIDDEN, false) === true,
  group: savedGroup,
  then: validThen(savedGroup, pick(readStore<unknown>(THEN, "none"), SIDE_GROUPS, "none")),
  sort: pick(readStore<unknown>(SORT, "recent"), SIDE_SORTS, "recent"),
};
const listeners = new Set<() => void>();
function set(next: Partial<State>): void {
  state = { ...state, ...next };
  if ("collapsed" in next) writeStore(COLLAPSED, state.collapsed);
  if ("hidden" in next) writeStore(HIDDEN, state.hidden);
  if ("group" in next) writeStore(GROUP, state.group);
  if ("then" in next) writeStore(THEN, state.then);
  if ("sort" in next) writeStore(SORT, state.sort);
  listeners.forEach((l) => l());
}

export function toggleSideFold(key: string) {
  const { collapsed } = state;
  set({ collapsed: collapsed.includes(key) ? collapsed.filter((k) => k !== key) : [...collapsed, key] });
}
export function setFoldTarget(foldTarget: string | null) {
  if (state.foldTarget !== foldTarget) set({ foldTarget });
}

export const crewSideHidden = () => compact() ? currentDrawer() !== "list" : state.hidden;
export function setCrewSideHidden(hidden: boolean) {
  if (compact()) setDrawer(hidden ? "closed" : "list");
  else if (hidden !== state.hidden) set({ hidden });
}
export const toggleCrewSide = () => setCrewSideHidden(!crewSideHidden());
/** A Group by equal to Then by (or None) resets Then by to None, so the two levels never say the same. */
export const setCrewSideGroup = (group: SideGroup) => {
  const then = validThen(group, state.then);
  set(then === state.then ? { group } : { group, then });
};
export const setCrewSideThen = (then: SideGroup) => set({ then: validThen(state.group, then) });
export const setCrewSideSort = (sort: SideSort) => set({ sort });

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export function useCrewSide(): State {
  const saved = useSyncExternalStore(subscribe, () => state);
  const drawer = useDrawer();
  return drawer === "wide" ? saved : { ...saved, hidden: drawer !== "list" };
}
export const useCrewSideHidden = () => useCrewSide().hidden;

/** Its width once resized (clamped), else the default. */
export function readCrewSideWidth(): number {
  const w = readStore<number | null>(WIDTH, null);
  return typeof w === "number" && Number.isFinite(w) ? Math.max(SIDE.min, Math.min(SIDE.max, w)) : SIDE.width;
}
export function writeCrewSideWidth(w: number | null): number {
  const next = w === null ? SIDE.width : Math.round(Math.max(SIDE.min, Math.min(SIDE.max, w)));
  writeStore(WIDTH, w === null ? null : next);
  return next;
}
