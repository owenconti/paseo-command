/** The crew list's groups (CrewSide.tsx), pure: its workspaces grouped by project (across hosts, by name), status, host or
 *  not at all, and sorted by recent activity or as created. */
import { STATE_PRIORITY, type State } from "../model/fleet";
import type { SideGroup, SideSort } from "./sideStore";

export type SideItem = {
  key: string;
  state: State;
  /** When it was created, you last sent it a message, and it was last active (ISO), when known. */
  created?: string;
  prompted?: string;
  active?: string;
  project?: { key: string; name: string };
  host: { key: string; name: string; local: boolean };
  /** The roster's order: its place among the agents (host, project, workspace, age). */
  order: number;
};
export type SideGroupOf<T> = { key: string; label: string; items: T[]; groups?: SideGroupOf<T>[] };

/** The states the Status grouping gathers, in its order: those needing you first. */
export const STATUS_GROUPS: { key: string; label: string; states: State[] }[] = [
  { key: "status:needs", label: "Needs you", states: ["failed", "approval", "question", "asking"] },
  { key: "status:done", label: "Replied", states: ["done"] },
  { key: "status:running", label: "Working", states: ["running"] },
  { key: "status:idle", label: "Idle", states: ["idle"] },
  { key: "status:offline", label: "Offline", states: ["offline"] },
];

const time = (iso?: string) => {
  const t = Date.parse(iso ?? "");
  return Number.isFinite(t) ? t : 0;
};
const recent = (item: SideItem) => item.prompted ?? item.active ?? item.created;

export function workspaceSummary(agents: SideItem[], updated?: string) {
  // Compute from the entire workspace, even when search only shows one of its children.
  const state = STATE_PRIORITY.find((state) => agents.some((a) => a.state === state)) ?? "idle";
  const prompted = agents.reduce<string | undefined>((last, a) =>
    time(recent(a)) > time(last) ? recent(a) : last, undefined);
  return { state, prompted: prompted ?? updated };
}

export function sortItems<T extends SideItem>(items: T[], sort: SideSort): T[] {
  return [...items].sort((a, b) => {
    const byTime = sort === "recent"
      ? time(recent(b)) - time(recent(a))
      : time(a.created) - time(b.created);
    return byTime || a.order - b.order;
  });
}

/** One level's groups, unsorted inside, in that grouping's order. */
function bucket<T extends SideItem>(items: T[], group: Exclude<SideGroup, "none">): { key: string; label: string; items: T[] }[] {
  if (group === "status")
    return STATUS_GROUPS.map((g) => ({ key: g.key, label: g.label, items: items.filter((i) => g.states.includes(i.state)) })).filter((g) => g.items.length);
  const groups = new Map<string, { key: string; label: string; items: T[]; first: number }>();
  for (const item of items) {
    const [key, label] =
      group === "host"
        ? [`host:${item.host.key}`, item.host.name]
        : item.project
          ? [`project:${item.project.name.toLowerCase()}`, item.project.name]
          : ["project:", "Without a project"];
    const g = groups.get(key) ?? { key, label, items: [], first: item.order };
    g.items.push(item);
    g.first = Math.min(g.first, item.order);
    groups.set(key, g);
  }
  // Projects by name (as the roster has them within a host), "Without a project" last; hosts in the user's order.
  return [...groups.values()]
    .sort((a, b) =>
      group === "project" ? (a.key === "project:" ? 1 : b.key === "project:" ? -1 : a.label.localeCompare(b.label, undefined, { sensitivity: "base" })) : a.first - b.first,
    )
    .map(({ key, label, items }) => ({ key, label, items }));
}

/**
 * The groups, workspaces sorted within the innermost. With `then` (not "none", nor `group`), each group holds `groups` of
 * its own, keyed `<outer key>|<inner key>` so each folds alone (a project under one host, not under another); its
 * `items` are then all of its workspaces, in its inner groups' order.
 */
export function groupItems<T extends SideItem>(items: T[], group: SideGroup, sort: SideSort, then: SideGroup = "none"): SideGroupOf<T>[] {
  if (group === "none") return [{ key: "all", label: "", items: sortItems(items, sort) }];
  return bucket(items, group).map((g) => {
    if (then === "none" || then === group) return { ...g, items: sortItems(g.items, sort) };
    const groups = bucket(g.items, then).map((x) => ({ key: `${g.key}|${x.key}`, label: x.label, items: sortItems(x.items, sort) }));
    return { ...g, items: groups.flatMap((x) => x.items), groups };
  });
}
