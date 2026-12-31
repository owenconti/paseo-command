import type { Agent, Host, Workspace } from "./types";
import { isWorking } from "./types";

export const MOVE_LABEL = "paseo-command.move";
export type MoveChoice = {
  serverId: string;
  label: string;
  projectId: string;
  running: number;
  cpu?: number;
  ram?: number;
  reason?: string;
};
export type MovePlan = {
  source: string;
  provider: string;
  repo: string;
  branch: string;
  head: string;
  files: string[];
  digest: string;
  choices: MoveChoice[];
};
export type MoveProposal = { target: string; token: string };
export type PastTurn =
  | { kind: "user" | "assistant"; text: string }
  | { kind: "moved"; from: string; to: string };
export type MoveContext = { history: PastTurn[]; proposal?: MoveProposal };
export type MoveResult = { agentId: string; host?: string; warning?: string };
export const moveMarker = (key: string) => "[Paseo thread move " + key + "]";

export function rankHosts(list: MoveChoice[]) {
  // Concurrent turns are the primary signal. Unknown telemetry is neutral.
  const load = (h: MoveChoice) => (h.cpu ?? 50) * 2 + (h.ram ?? 50);
  return list.sort(
    (a, b) =>
      Number(!!a.reason) - Number(!!b.reason) ||
      a.running - b.running ||
      load(a) - load(b) ||
      a.label.localeCompare(b.label) ||
      a.serverId.localeCompare(b.serverId),
  );
}
export function moveReason(
  a: Agent,
  ws: Workspace | undefined,
  hosts: Host[],
  workspaces: Workspace[],
) {
  if (a.hq)
    return "Pinned bots stay in their project checkout. Move a worker thread instead.";
  if (a.stale || a.archived || a.child)
    return "Only an online, active main conversation can move.";
  if (isWorking(a)) return "Wait for this turn and its subagents to finish.";
  if (!ws?.repo) return "Moving requires a GitHub checkout.";
  if (
    !workspaces.some(
      (w) =>
        !w.stale &&
        w.host !== a.host &&
        w.repo?.toLowerCase() === ws.repo?.toLowerCase() &&
        hosts.some(
          (h) =>
            (h.local ? !w.host : h.serverId === w.host) &&
            h.status === "online",
        ),
    )
  )
    return "No other online host has this repository.";
}
