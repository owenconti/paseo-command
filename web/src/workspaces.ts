import type { Agent, Project, Workspace } from "./types";
import { checkouts } from "../.blood/engine";

// Escaped so the encoding is injective: `a@b` on no host ≠ `a` on host `b`.
const esc = (s: string) =>
  s.includes("%") || s.includes("@")
    ? s.replace(/%/g, "%25").replace(/@/g, "%40")
    : s;
const qualify = (id: string, host?: string) =>
  host ? `${esc(id)}@${esc(host)}` : esc(id);
/** Project IDs are unique per host; this is unique across hosts. */
export const projectKey = (p: { projectId: string; host?: string }) =>
  qualify(p.projectId, p.host);
/** Workspace IDs are unique per host; this is unique across hosts. */
export const workspaceKey = (w: { workspaceId: string; host?: string }) =>
  qualify(w.workspaceId, w.host);

/**
 * Workspaces to list: the registered ones (in the daemon's order), then a
 * synthetic one for each live agent's project checkout that isn't registered,
 * ordered by host and path so the agent list's order never matters.
 */
export function withLocalWorkspaces(
  projects: Project[],
  workspaces: Workspace[],
  live: Agent[],
): Workspace[] {
  const extra = checkouts<{ agent: number; project: number; id: string; local: boolean; name: string }[]>({
    projects: projects.map(p => ({ host: p.host ?? "", id: p.projectId, path: p.path ?? "" })),
    workspaces: workspaces.map(w => ({ host: w.host ?? "", cwd: w.cwd ?? "" })),
    agents: live.map(a => ({ host: a.host ?? "", id: a.id, cwd: a.cwd ?? "", project: a.projectId ?? "" })),
  });
  return [...workspaces, ...extra.map((item): Workspace => {
    const p = projects[item.project], a = live[item.agent];
    return {
      workspaceId: item.id, projectId: p.projectId, project: p.name, name: item.name,
      branch: a.branch || "", isolation: item.local ? "local" : "worktree", cwd: a.cwd,
      background: false, host: a.host, hostLabel: a.hostLabel,
    };
  })];
}
