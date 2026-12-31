import { moveReason as reason, rankHosts as rank } from "../.blood/engine";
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
  // The platform resolves only locale-specific name ties. The engine
  // compares availability, running turns and optional host telemetry.
  const rows = [...list].sort((a, b) => a.label.localeCompare(b.label) || a.serverId.localeCompare(b.serverId));
  const order = rank<number[]>(rows.map(h => ({
    blocked: !!h.reason, running: h.running,
    cpu: Number.isFinite(h.cpu) ? h.cpu : undefined, ram: Number.isFinite(h.ram) ? h.ram : undefined,
  })));
  for (const [i, index] of order.entries()) list[i] = rows[index];
  return list;
}
export function moveReason(
  a: Agent,
  ws: Workspace | undefined,
  hosts: Host[],
  workspaces: Workspace[],
) {
  return reason<string>({
    pinned: !!a.hq, independent: !a.stale && !a.archived && !a.child, working: isWorking(a),
    host: a.host ?? "", repo: ws?.repo?.toLowerCase() ?? "",
    online: hosts.filter(h => h.status === "online" && h.state !== "stale" && h.state !== "offline")
      .map(h => h.local ? "" : h.serverId),
    checkouts: workspaces.map(w => ({
      host: w.host ?? "", repo: w.repo?.toLowerCase() ?? "", stale: !!w.stale,
    })),
  }) || undefined;
}
