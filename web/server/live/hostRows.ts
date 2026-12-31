import { ancestry } from "../../.blood/engine";
/** Shaping one host's SDK records into the rows the browser shows. */
import {
  agentRow,
  permissionRows,
  placeAgent,
  projectRow,
  workspaceRow,
} from "../rows";
import { backgroundScope } from "./client";
import type {
  AgentEntry,
  AgentRecord,
  LiveClient,
  ProjectRecord,
  WorkspaceRecord,
} from "./client";
import { MOVE_LABEL } from "../../src/threadMove";
import { FORK_LABEL } from "../../src/forks/types";
import { isBackgroundHelperTitle } from "../../src/model/fleet";
import {
  HANDOFF_LABEL,
  BOT_LABEL,
  HQ_LABEL,
  ORCHESTRATED_LABEL,
  SUMMARY_LABEL,
} from "../agentPrompt";

export { ORCHESTRATED_LABEL };
import {
  runningSubagent,
  subagentRow,
  type SubagentRecord,
  type SubagentRow,
} from "./subagents";

const atOf = (iso: unknown) => {
  const t = Date.parse(typeof iso === "string" ? iso : "");
  return Number.isFinite(t) ? t : 0;
};
const label = (agent: AgentRecord | null | undefined, name: string) => {
  const v = agent?.labels?.[name];
  return typeof v === "string" ? v.trim() : "";
};
/** The displayed forest and the archive planner must agree on ownership.
 * A child requested directly can serve as the root of its own archive scope. */
export function agentForest(snapshot: AgentEntry[], serverId?: string, anchor?: string) {
  return ancestry<{
    roots: number[];
    entries: { listed: boolean; child: boolean; working: boolean; sole: boolean; owner: number; depth: number }[];
    hidden: string[];
  }>(snapshot.map(({ agent }) => ({
    id: agent.id,
    parent: agent.id !== anchor && childAgent(agent, serverId) ? label(agent, "paseo.parent-agent-id") : "",
    workspace: String(agent.workspaceId ?? ""), orchestrated: !!label(agent, ORCHESTRATED_LABEL),
    status: String(agent.status ?? ""), created: atOf(agent.createdAt),
  })));
}

/** A parent label can outlive its agent, or name one on another host. */
function liveParent(
  agent: AgentRecord,
  byId: Map<string, AgentEntry>,
  serverId?: string,
) {
  if (!childAgent(agent, serverId)) return undefined;
  const parent = byId.get(label(agent, "paseo.parent-agent-id"))?.agent;
  return parent?.id === agent.id ? undefined : parent;
}

/** Only a live local parent can own a subagent. With one, only unmarked
 * children working in a different workspace also get their own row. */
export function rootAgent(
  agent: AgentRecord,
  byId: Map<string, AgentEntry>,
  serverId?: string,
) {
  const parent = liveParent(agent, byId, serverId);
  if (!parent) return true;
  if (label(agent, ORCHESTRATED_LABEL)) return false;
  return Boolean(
    agent.workspaceId &&
    parent.workspaceId &&
    agent.workspaceId !== parent.workspaceId,
  );
}
/** Handed off by a bot: the label names it, or says "true" on handoffs made before it did. */
const handedOff = (agent: AgentRecord | undefined) => {
  const by = label(agent, HANDOFF_LABEL);
  return by && by !== "false" ? by : "";
};
/** Whether the labels claim a local parent, even if it has since gone. */
export function childAgent(agent: AgentRecord | undefined, serverId?: string) {
  // HQ delegates independent conversations. Even if the daemon recorded
  // the caller as a parent, they have their own attention and lifecycle.
  if (handedOff(agent)) return false;
  if (!label(agent, "paseo.parent-agent-id")) return false;
  const parentServer = label(agent, "paseo.parent-server-id");
  return !(parentServer && serverId && parentServer !== serverId);
}
/**
 * Whether the agent has a reply the user hasn't read, by the daemon's own
 * flag (the one the Paseo app shows and clears when the agent is opened in
 * either app): its turn finished and it isn't working, waiting on a request
 * or failed now, and no prompt has been sent since. Undefined when the
 * daemon doesn't report the flag. A listed subagent is never unread, as it
 * never notifies.
 */
export function unreadAgent(
  agent: AgentRecord,
  child: boolean,
  working: boolean,
): boolean | undefined {
  if (typeof agent.requiresAttention !== "boolean") return undefined;
  return (
    agent.requiresAttention &&
    agent.attentionReason === "finished" &&
    !child &&
    !working &&
    !/running|starting|initializing|error|failed/.test(
      String(agent.status ?? ""),
    ) &&
    !(
      Array.isArray(agent.pendingPermissions) && agent.pendingPermissions.length
    ) &&
    // A prompt sent after the flagged finish answered it: the reply was read.
    !(atOf(agent.lastUserMessageAt) > atOf(agent.attentionTimestamp))
  );
}
/** The host's server id, from the daemon's handshake. */
export const serverIdOf = (
  client: Pick<LiveClient, "getLastServerInfoMessage"> | undefined,
): string | undefined =>
  client?.getLastServerInfoMessage?.()?.serverId ?? undefined;

/** Archived agents are never shown. A closed one (its session ended, not
 *  archived) is still listed, as the Paseo app lists it. */
export const archivedAgent = (agent: AgentRecord | null | undefined) =>
  Boolean(agent?.archivedAt || agent?.archived) ||
  /archived/i.test(String(agent?.status ?? ""));

/** Short-lived background metadata helpers (work summaries, automatic titles,
 *  suggested answers, tidied transcripts) and daemon-internal agents are never
 *  shown anywhere, counted as work, or asked about. */
export const backgroundHelperAgent = (agent: AgentRecord | null | undefined) =>
  Boolean(agent?.internal) ||
  Boolean(label(agent, SUMMARY_LABEL)) ||
  isBackgroundHelperTitle(agent?.title);

/** Provider subagents matching internal/background metadata helpers are also hidden. */
export const backgroundHelperSubagent = (
  s: SubagentRecord | null | undefined,
) =>
  Boolean((s as { internal?: unknown } | null | undefined)?.internal) ||
  isBackgroundHelperTitle(s?.description) ||
  isBackgroundHelperTitle(s?.title);

/**
 * Every fan-out resource for one host, from its SDK records. Agents are
 * `{ agent, project }` entries; active ones win over background rows for an id.
 * Subagents the Paseo app doesn't list are left out (see `rootAgent`).
 */
export function hostRows(input: {
  active: AgentEntry[];
  inactive: AgentEntry[];
  workspaces: WorkspaceRecord[];
  projects: ProjectRecord[];
  serverId?: string;
  /** An agent's provider subagents, running and finished (the daemon lists
   *  a finished one until it is archived); none when not tracked. */
  subagents?: (agentId: string) => SubagentRecord[];
  /** Provider subagents archived in this app ("Archive finished
   *  subagents"): left out, as the Paseo app leaves them out of its dropdown. */
  hidden?: (s: SubagentRecord) => boolean;
}) {
  const projects = input.projects.map(projectRow);
  const workspaces = input.workspaces.map(workspaceRow);
  const byId = new Map<string, AgentEntry>();
  for (const e of input.inactive) if (e?.agent?.id) byId.set(e.agent.id, e);
  for (const e of input.active) if (e?.agent?.id) byId.set(e.agent.id, e);
  for (const [id, e] of byId) if (archivedAgent(e.agent)) byId.delete(id);
  // A reply fork's helper is the panel's own; background metadata helpers
  // (current work summaries, automatic titles, suggested answers, tidied
  // transcripts) and daemon-internal agents are never on the map, in lists,
  // tabs, subagent trees, counted as work, or asking for attention.
  for (const [id, e] of byId)
    if (label(e.agent, FORK_LABEL) || backgroundHelperAgent(e.agent))
      byId.delete(id);
  const snapshot = [...byId.values()];
  const tree = agentForest(snapshot, input.serverId);
  const entries = tree.roots.map(i => snapshot[i]);
  // Each listed agent's subagents, as the Paseo app's subagent dropdown
  // lists them (running and finished, until archived): its own provider
  // subagents, plus hidden daemon subagents (and theirs) whose nearest listed
  // ancestor it is, each nested one naming the subagent that dispatched it.
  // A listed subagent is its own row, so it is never counted again here.
  const listed = new Set(entries.map((e) => e.agent.id));
  const live = new Map<string, SubagentRow[]>();
  const add = (id: string, rows: SubagentRow[]) => {
    if (rows.length) live.set(id, [...(live.get(id) ?? []), ...rows]);
  };
  // A hidden daemon subagent's own provider subagents are nested under it.
  const provider = (id: string, nestedUnder?: string) =>
    (input.subagents?.(id) ?? [])
      .filter((s) => !input.hidden?.(s) && !backgroundHelperSubagent(s))
      .map(subagentRow)
      .map((row) =>
        nestedUnder
          ? {
              ...row,
              owner: id,
              ...(row.parent ? {} : { parent: nestedUnder }),
            }
          : row,
      );
  for (const id of listed) add(id, provider(id));
  for (const [i, e] of snapshot.entries()) {
    const placement = tree.entries[i];
    if (placement.listed) continue;
    const owner = snapshot[placement.owner].agent.id;
    const direct = label(e.agent, "paseo.parent-agent-id");
    const detail = [
      e.agent.provider,
      e.agent.model ?? e.agent.runtimeInfo?.model,
      e.agent.effectiveThinkingOptionId ?? e.agent.thinkingOptionId,
    ]
      .map((v) => (typeof v === "string" ? v.trim() : ""))
      .filter(Boolean)
      .join(" · ");
    const model = [e.agent.provider, e.agent.model ?? e.agent.runtimeInfo?.model]
      .map((v) => (typeof v === "string" ? v.trim() : ""))
      .filter(Boolean)
      .join("/");
    add(owner, [
      {
        id: e.agent.id,
        name:
          (typeof e.agent.title === "string" && e.agent.title.trim()) ||
          "Subagent",
        ...(e.agent.provider ? { kind: String(e.agent.provider) } : {}),
        status: String(e.agent.status ?? ""),
        source: "agent" as const,
        ...(direct && direct !== owner ? { parent: direct } : {}),
        ...(detail ? { detail } : {}),
        ...(model ? { model } : {}),
        ...(typeof e.agent.createdAt === "string"
          ? { startedAt: e.agent.createdAt }
          : {}),
      },
      ...provider(e.agent.id, e.agent.id),
    ]);
  }
  const agents = tree.roots.map(index => {
    const e = snapshot[index];
    const placement = tree.entries[index];
    const row = agentRow(e.agent, e.project);
    const projectId = placeAgent(row, e.project, projects, workspaces);
    const ws =
      placement.sole
        ? input.workspaces.find((w) => w?.id === row.workspaceId)
        : undefined;
    const title = typeof ws?.title === "string" ? ws.title.trim() : "";
    const child = placement.child;
    const subagents = live.get(row.id);
    const subagentsRunning =
      placement.working || Boolean(subagents?.some(runningSubagent));
    const unread = unreadAgent(e.agent, child, subagentsRunning);
    const handoffBot = handedOff(e.agent);
    return {
      ...row,
      ...(projectId ? { projectId } : {}),
      ...(label(e.agent, HQ_LABEL) === projectId && projectId
        ? { hq: true, botId: label(e.agent, BOT_LABEL) || projectId, name: row.name === "-" ? "HQ" : row.name }
        : title ? { title } : {}),
      ...(label(e.agent,MOVE_LABEL) ? {moveKey:label(e.agent,MOVE_LABEL)} : {}),
      ...(handoffBot && handoffBot !== "true" ? { handoffBot } : {}),
      ...(child ? { child } : {}),
      ...(subagentsRunning ? { subagentsRunning } : {}),
      ...(subagents ? { subagents } : {}),
      ...(unread !== undefined ? { unread } : {}),
    };
  });
  // An orchestrated run's worktrees hold only its subagents: they're the
  // parent's, so their workspaces aren't cards of their own.
  const subagentOnly = new Set(tree.hidden);
  return {
    agents,
    projects,
    workspaces: workspaces.filter(
      (w) => w.workspaceId && !subagentOnly.has(w.workspaceId),
    ),
    permissions: permissionRows(entries.map((e) => e.agent)),
  };
}

/** Unarchived directory entries, as a feed holds them. */
export const agentItems = (entries: AgentEntry[] | undefined) =>
  (Array.isArray(entries) ? entries : [])
    .filter(
      (e) =>
        e?.agent?.id &&
        !archivedAgent(e.agent) &&
        !backgroundHelperAgent(e.agent),
    )
    .map((e) => ({
      id: e.agent.id,
      value: { agent: e.agent, project: e.project ?? null },
      seq: e.syncSeq,
    }));

/** Only unarchived agents, including background agents, page by page. */
export async function unarchivedAgents(
  client: Pick<LiveClient, "fetchAgents" | "supportsBackgroundWorkspaces">,
) {
  const out: AgentEntry[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 100; page++) {
    const r = await client.fetchAgents({
      filter: { includeArchived: false, ...backgroundScope(client) },
      sort: [{ key: "created_at", direction: "desc" }],
      page: { limit: 200, ...(cursor ? { cursor } : {}) },
    });
    out.push(
      ...(Array.isArray(r?.entries)
        ? r.entries.filter(
            (e) => !archivedAgent(e.agent) && !backgroundHelperAgent(e.agent),
          )
        : []),
    );
    cursor = r?.pageInfo?.nextCursor ?? undefined;
    if (!cursor) break;
  }
  return out;
}

/** Every workspace, page by page (as `workspace ls`). */
export async function allWorkspaces(
  client: Pick<LiveClient, "fetchWorkspaces">,
) {
  const out: WorkspaceRecord[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 100; page++) {
    const r = await client.fetchWorkspaces({
      page: { limit: 200, ...(cursor ? { cursor } : {}) },
    });
    out.push(...(Array.isArray(r?.entries) ? r.entries : []));
    cursor = r?.pageInfo?.nextCursor ?? undefined;
    if (!cursor) break;
  }
  return out;
}
