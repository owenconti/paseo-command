/** The crew list's groups (CrewSide.tsx), pure: its workspaces grouped by project (across hosts, by name), status, host or
 *  not at all, and sorted by recent activity or as created. */
import { crew, groups } from "../../.blood/engine";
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

export const time = (iso?: string) => {
  const t = Date.parse(iso ?? "");
  return Number.isFinite(t) ? t : 0;
};
export const recent = (item: Pick<SideItem, "prompted" | "active" | "created">) =>
  item.prompted ?? item.active ?? item.created;

export type Projection = {
  rows: { host: number; workspace: number; agents: number[]; state: number; latest: number }[];
  bots: number[];
};
export function projectCrew(
  hosts: string[],
  workspaces: { host: string; key: string }[],
  members: { host: string; workspace?: string; bot: boolean; state: State; at: number }[],
) {
  return crew<Projection>({
    hosts, workspaces: workspaces.map(({ host, key }) => ({ host, key })),
    members: members.map(({ host, workspace, bot, state, at }) => ({
      host, workspace: workspace ?? "", bot, state: STATE_PRIORITY.indexOf(state), recent: at,
    })),
  });
}

export function workspaceSummary(agents: SideItem[], updated?: string) {
  const { rows: [row] } = projectCrew([""], [{ host: "", key: "ws" }], agents.map(a => ({
    host: "", workspace: "ws", bot: false, state: a.state, at: time(recent(a)),
  })));
  return { state: STATE_PRIORITY[row.state], prompted: row.latest < 0 ? updated : recent(agents[row.latest]) };
}

export function sortItems<T extends SideItem>(items: T[], sort: SideSort): T[] {
  return items.length < 2 ? [...items] : groupItems(items, "none", sort)[0].items;
}

type Bucket = { key: string; label: number; items: number[] };
type Section = { group: Bucket; children: Bucket[] };
const collate = new Intl.Collator(undefined, { sensitivity: "base" });

/** Locale-specific collation and display labels stay with the platform. The
 * Blood model returns indices, leaving the original daemon records untouched. */
export function groupItems<T extends SideItem>(items: T[], group: SideGroup, sort: SideSort, then: SideGroup = "none"): SideGroupOf<T>[] {
  const projectNames = group === "project" || then === "project"
    ? [...new Set(items.flatMap(i => i.project ? [i.project.name.toLowerCase()] : []))].sort(collate.compare)
    : [];
  const ranks = new Map(projectNames.map((project, i) => [project, i]));
  const sections = groups<Section[]>({
    group, then, recent: sort === "recent",
    items: items.map(item => {
      const project = item.project?.name.toLowerCase() ?? "";
      return {
        project, collation: ranks.get(project) ?? ranks.size, host: item.host.key,
        state: STATE_PRIORITY.indexOf(item.state), recent: time(recent(item)),
        created: time(item.created), order: item.order,
      };
    }),
  });
  function restore(bucket: Bucket, by: SideGroup): SideGroupOf<T> {
    const item = items[bucket.label];
    const label = by === "none" ? "" : by === "host" ? item.host.name
      : by === "project" ? item.project?.name ?? "Without a project"
      : STATUS_GROUPS.find(g => g.states.includes(item.state))!.label;
    return { key: bucket.key, label, items: bucket.items.map(i => items[i]) };
  }
  return sections.map(({ group: bucket, children }) => ({
    ...restore(bucket, group),
    ...(children.length ? { groups: children.map(child => restore(child, then)) } : {}),
  }));
}
