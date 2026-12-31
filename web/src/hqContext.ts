import { botRoster } from "../.blood/engine";
import { isArchived, isWorking, shownStatus, type Agent, type Project, type Workspace } from "./types";
import { projectKey } from "./workspaces";

const marker = "\n\n<paseo_hq_sessions>";
const end = "</paseo_hq_sessions>";

export type HQContextExtras = {
  /** Host-qualified project keys monitored by this HQ (own + same-repo + explicitly linked). */
  monitoredKeys?: Set<string>;
  /** Distinguish a matching checkout from a different linked project on the same host. */
  autoKeys?: Set<string>;
  /** Workspaces for branch/PR/project fallback lookup (never exposes cwd/paths). */
  workspaces?: Pick<Workspace, "workspaceId" | "projectId" | "host" | "branch" | "pr">[];
  /** Projects for human-readable project names when sessions span multiple projects. */
  projects?: Pick<Project, "projectId" | "host" | "name">[];
  /** Online hosts keyed by serverId, or "local" for Command’s host. */
  hostLabels?: Map<string, string>;
  /** A bot on another daemon must address Command's host by its real id. */
  localServerId?: string;
  /** The labels its handoffs carry, naming it: with each message, so a bot made before its prompt said so uses them too. */
  createAgentLabels?: Record<string, string>;
};

type SnapshotSession = {
  name: string;
  status: string;
  host?: string;
  project?: string;
  branch?: string;
  pr?: string;
};

/** A bounded snapshot for HQ, including providers without Paseo tools.
 * Never send other agents' messages, paths, permissions or tool output. */
export function withProjectStatus(
  prompt: string,
  agents: Agent[],
  permissions: { agentId: string; kind?: string }[],
  id: string,
  projectId: string,
  extras?: HQContextExtras,
) {
  const lead = agents.find((a) => a.id === id && a.hq && a.projectId === projectId);
  if (!lead) return prompt;

  const ownKey = projectKey({ projectId, host: lead.host });
  const monitored = extras?.monitoredKeys ?? new Set([ownKey]);
  const wsByKey = new Map<string, Pick<Workspace, "workspaceId" | "projectId" | "host" | "branch" | "pr">>();
  if (extras?.workspaces) {
    for (const w of extras.workspaces) {
      wsByKey.set(`${w.host ?? ""}|${w.workspaceId}`, w);
    }
  }
  const projectNames = new Map<string, string>();
  if (extras?.projects) {
    for (const p of extras.projects) {
      projectNames.set(projectKey(p), p.name);
    }
  }

  const workspaceOf = (a: Agent) => a.workspaceId ? wsByKey.get([a.host ?? "", a.workspaceId].join("|")) : undefined;
  const projectOf = (a: Agent) => {
    const projectId = a.projectId ?? workspaceOf(a)?.projectId;
    return projectId ? projectKey({ projectId, host: a.host }) : "";
  };
  const pending = new Map<string, string>();
  for (const p of permissions)
    if (!pending.has(p.agentId)) pending.set(p.agentId, p.kind || "approval");
  const targets = [
    { projectId, host: lead.host, name: projectNames.get(ownKey) },
    ...(extras?.projects ?? []).filter(p => projectKey(p) !== ownKey),
  ];
  const report = botRoster<{
    total: number;
    multi: boolean;
    sessions: { index: number; status: string }[];
    routes: { index: number; server: string; count: number }[];
  }>({
    home: ownKey, host: lead.host || "local", local: extras?.localServerId || "", keys: [...monitored],
    workers: agents.map(a => ({
      host: a.host || "local", project: projectOf(a), bot: !!a.hq || a.id === id,
      working: isWorking(a), archived: isArchived(a), unread: !!a.unread,
      status: shownStatus(a) || "idle", pending: pending.get(a.id) ?? "",
    })),
    targets: targets.map(p => ({
      host: p.host || "local", project: projectKey(p), online: !!extras?.hostLabels?.get(p.host || "local"),
    })),
  });
  const sessions: SnapshotSession[] = report.sessions.map(({ index, status }) => {
    const a = agents[index];
    const ws = workspaceOf(a);
    const pKey = projectOf(a);
    const projName = pKey && pKey !== ownKey ? projectNames.get(pKey) : undefined;
    const hostLabel = report.multi
      ? a.host
        ? extras?.hostLabels?.get(a.host) || a.hostLabel || a.host
        : "local"
      : undefined;
    const branch = (ws?.branch || a.branch)?.trim();
    const pr = ws?.pr ? `#${ws.pr.number} (${ws.pr.state})` : undefined;
    const row: SnapshotSession = {
      name: (a.title || a.name).slice(0, 100),
      status,
    };
    if (hostLabel) row.host = hostLabel.slice(0, 40);
    if (projName) row.project = projName.slice(0, 60);
    if (branch) row.branch = branch.slice(0, 80);
    if (pr) row.pr = pr.slice(0, 32);
    return row;
  });

  const dispatchTargets = extras?.hostLabels && report.routes.map(({ index, server, count }) => {
    const p = targets[index];
    const key = projectKey(p);
    return {
      label: extras.hostLabels!.get(p.host || "local"),
      serverId: server || undefined, projectId: p.projectId,
      project: p.name?.slice(0, 100), default: key === ownKey,
      ...(extras.autoKeys?.has(key) ? { sameRepo: true } : {}),
      runningAgents: count,
    };
  });

  const data = JSON.stringify({
    dispatchTargets,
    total: report.total,
    sessions,
    ...(extras?.createAgentLabels ? {
      createAgentLabels: extras.createAgentLabels,
      botQuestions: "For a read-only question use bot_mail_ask if available. Otherwise propose a line @Bot name: question for the person to review and send.",
    } : {}),
  }).replaceAll("<", "\\u003c");
  return prompt + marker + data + end;
}

/** The conversation and prompt history show the person's own message. */
export function withoutProjectStatus(text: string) {
  const at = text.lastIndexOf(marker);
  return at >= 0 && text.endsWith(end) ? text.slice(0, at) : text;
}
