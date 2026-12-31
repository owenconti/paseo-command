import { conversations } from "../.blood/engine";
import type { Agent } from "./types";
/** J/K and the conversation's ‹ › follow a stable roster (host, project, workspace, age): reading a reply never reorders it.
 *  Hosts go in the map's order when `hostRank` gives it (Crew's host order, by key: "local" or the server id). */
export function conversationOrder(agents: Agent[], hostRank?: (key: string) => number): Agent[] {
  if (agents.length < 2) return [...agents];
  // Only the platform knows the user’s collation. Rank each distinct
  // string once, then let the same model order all navigation targets.
  const ranks = (read: (a: Agent) => string) => {
    const values = agents.map(read);
    const order = new Map<string, number>();
    const sorted = [...new Set(values)].sort(collator.compare);
    let rank = 0;
    for (let i = 0; i < sorted.length; i++) {
      if (i > 0 && collator.compare(sorted[i - 1], sorted[i])) rank++;
      order.set(sorted[i], rank);
    }
    return values.map(value => order.get(value)!);
  };
  const host = ranks(a => a.host || "");
  const project = ranks(a => a.projectId || "");
  const workspace = ranks(a => a.workspaceId || a.cwd || "");
  const created = ranks(a => a.createdAt || a.created || "");
  const id = ranks(a => a.id);
  return conversations<number[]>(agents.map((a, i) => ({
    custom: hostRank?.(a.host || "local") ?? 0, host: host[i], project: project[i],
    workspace: workspace[i], created: created[i], id: id[i],
  }))).map(i => agents[i]);
}

const collator = new Intl.Collator();
