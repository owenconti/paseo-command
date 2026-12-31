import type { WorkspaceCleanup } from "../../src/types";
import { HQ_LABEL, SUMMARY_LABEL } from "../agentPrompt";
import { TUNING } from "../fleet";
import { backgroundScope } from "../live/client";
import { archivedAgent, childAgent, serverIdOf } from "../live";
import { redactText } from "../redact";
import { hostKey, timed, type DaemonClient, type Remote } from "./hosts";
import { currentWorkspaces } from "./reads";
import { id, workspaceArchiveCommand, type Body } from "./validate";

/** Serialize the final empty check and archive with other archives and dispatches
 * into this workspace. Different hosts can use the same workspace ID. */
const mutations = new Map<string, Promise<unknown>>();
export async function withWorkspaceMutation<T>(host: Remote | undefined, workspaceId: string, run: () => Promise<T>) {
  const key = JSON.stringify([hostKey(host), workspaceId]);
  const previous = mutations.get(key) ?? Promise.resolve();
  const job = previous.then(run, run);
  mutations.set(key, job);
  try {
    return await job;
  } finally {
    if (mutations.get(key) === job) mutations.delete(key);
  }
}

/** Only Paseo decides whether it owns the checkout and can remove it. */
export async function archiveOnDaemon(client: DaemonClient, workspaceId: string) {
  const result = await timed(client.archiveWorkspace(workspaceId), TUNING.writeMs);
  if (result?.error) throw new Error(redactText(String(result.error)));
  return { workspaceId, status: "archived", archivedAt: result?.archivedAt ?? null };
}

/** Read the daemon's whole unarchived directory, including idle, sleeping and
 * background sessions. A partial listing cannot establish that a workspace is empty. */
async function hasSessions(client: DaemonClient, workspaceId: string, cwd: string, archivedId: string) {
  let cursor: string | undefined;
  const serverId = serverIdOf(client);
  for (let page = 0; page < 100; page++) {
    const result = await client.fetchAgents({
      filter: { includeArchived: false, ...backgroundScope(client), includeInternal: true },
      sort: [{ key: "created_at", direction: "asc" }],
      page: { limit: 200, cursor },
    });
    for (const { agent } of result.entries) {
      if (!agent?.id) throw new Error("Incomplete session record.");
      if (archivedAgent(agent)) continue;
      if (agent.workspaceId ? agent.workspaceId !== workspaceId : agent.cwd !== cwd) continue;
      if (agent.labels?.[HQ_LABEL] || agent.pendingPermissions?.length) return true;
      // A finished child can be cleaned up with the parent being archived,
      // unless it still needs attention as a newly independent conversation.
      if (agent.status === "idle" || agent.status === "closed" || agent.status === "error") {
        if (agent.internal || agent.labels?.[SUMMARY_LABEL]) continue;
        if (!agent.requiresAttention && agent.labels?.["paseo.parent-agent-id"] === archivedId && childAgent(agent, serverId)) continue;
      }
      return true;
    }
    if (!result.pageInfo.nextCursor && result.pageInfo.hasMore === false) return false;
    if (!result.pageInfo.nextCursor || result.pageInfo.nextCursor === cursor) break;
    cursor = result.pageInfo.nextCursor;
  }
  throw new Error("Could not verify all workspace sessions.");
}

/** The agent archive already succeeded. Never turn a cleanup failure into an
 * agent failure, or automatically retry against a workspace that may have changed. */
export async function archiveEmptyWorkspace(
  client: DaemonClient,
  host: Remote | undefined,
  agent: { id: string; workspaceId?: string | null },
  body: Body,
  beforeArchive: () => void,
): Promise<WorkspaceCleanup> {
  const target = id(body.workspaceId);
  if (agent.workspaceId !== target) return "changed";
  try {
    return await withWorkspaceMutation(host, target, async () => {
      const workspaces = await currentWorkspaces(host);
      const workspace = workspaces.find((w) => w.workspaceId === target);
      if (!workspace || workspace.cwd !== body.expectedCwd) return "changed";
      const { cwd } = workspaceArchiveCommand(target, body, workspaces);
      if (workspace.isolation === "worktree") {
        const status = await timed(client.getCheckoutStatus(cwd), undefined, client);
        if (status.error || !status.isGit || status.cwd !== cwd || typeof status.isDirty !== "boolean") return "unverified";
        if (status.isDirty) return "dirty";
        if ((status.aheadOfOrigin ?? 0) > 0) return "unpushed";
      }
      if (await timed(hasSessions(client, target, cwd, agent.id), undefined, client)) return "in-use";
      beforeArchive();
      await archiveOnDaemon(client, target);
      return "archived";
    });
  } catch {
    return "failed";
  }
}
