import { createHash } from "node:crypto";
import { HQ_LABEL, hqPrompt } from "../agentPrompt";
import { archiveForkHelpers, forkHost } from "../forks";
import { TUNING } from "../fleet";
import { archivedAgent, feedOf } from "../live";
import { providerAndModel } from "../rows";
import { affectedKeys, type Mark } from "./commands";
import { hostKey, resolveHost, sdk, timed } from "./hosts";
import { providers } from "./reads";
import { id, newName, option, text, type Body } from "./validate";

/** HQ is a regular durable agent on the project's host. Its label survives app
 * restarts, project renames and different installations of Command. */
export async function openHQ(body: Body, mark: Mark) {
  const host = await resolveHost(body.host, "write");
  const client = await sdk(host);
  const projectId = text(body.projectId, "project", 1024);
  const reset = body.replace !== undefined ? id(body.replace) : undefined;
  if (body.remove === true && !reset) throw Error("Select an HQ agent to remove.");
  if (reset && body.confirm !== true) throw Error("Reset requires confirmation");
  const labels = { [HQ_LABEL]: projectId };
  const [projects, directory] = await Promise.all([
    timed(client.listProjects(), undefined, client),
    timed(
      client.fetchAgents({
        filter: { includeArchived: true, includeBackground: true, labels },
        sort: [{ key: "created_at", direction: "desc" }],
        page: { limit: 200 },
      }),
      undefined,
      client,
    ),
  ]);
  const project = projects.projects.find((p) => p.projectId === projectId);
  if (!project?.projectRootPath) throw Error("Select a registered project");
  const cwd = project.projectRootPath;
  const history = directory.entries.map((e) => e.agent).filter((a) => a.labels?.[HQ_LABEL] === projectId);
  const current = history.find((a) => !archivedAgent(a));
  if (reset && current?.id !== reset) throw Error("HQ changed. Reopen it before resetting.");
  if (current && current.cwd !== cwd) throw Error("HQ is outside this project checkout.");
  if (current && !reset) return { agentId: current.id };
  if (current && (/running|starting|initializing/.test(current.status) || current.pendingPermissions?.length))
    throw Error("Wait for HQ to finish or stop it first.");

  if (current && body.remove === true) {
    mark({ host, keys: affectedKeys("archive", current.id) });
    const result = await timed(client.archiveAgent(current.id), TUNING.writeMs);
    if ("error" in result && result.error) throw Error(String(result.error));
    feedOf(hostKey(host))?.exclude(current.id);
    await archiveForkHelpers(client, forkHost(body.host), current.id);
    return { removed: true };
  }
  const title = body.name ? newName(body.name) : "HQ";
  const available = (await providers(host)).filter((p) => p.status === "available");
  const choice = available.find((p) => p.provider === body.provider);
  if (!choice) throw Error("No available provider for HQ on this host.");
  const { provider, model } = providerAndModel(
    choice.provider,
    body.model && choice.provider === body.provider ? option(body.model, "model") : undefined,
  );
  const instructions = body.instructions ? text(body.instructions, "instructions", 4000) : "";
  // Even two app windows opening the same project concurrently get the same
  // workspace and agent. An external archive starts a new generation.
  // Include the entire returned set. Two sessions created in the same
  // millisecond can be returned in either order after an archive.
  const key = createHash("sha256")
    .update(JSON.stringify([projectId, history.map((a) => a.id).sort()]))
    .digest("hex");
  mark({ host, keys: [...affectedKeys("dispatch"), ...(reset ? affectedKeys("archive", reset) : [])] });
  const workspaceId =
    current?.workspaceId ??
    (
      await timed(
        client.createWorkspace({
          source: { kind: "directory", path: cwd },
          idempotencyKey: "hq-ws-" + key,
        }),
        TUNING.writeMs,
      )
    ).workspace?.id;
  if (!workspaceId) throw Error("Could not open the project checkout.");
  const agent = await timed(
    client.createAgent({
      cwd,
      workspaceId,
      provider,
      model,
      labels,
      title,
      autoArchive: false,
      idempotencyKey: "hq-" + key,
      systemPrompt: hqPrompt(projectId, instructions),
    }),
    TUNING.writeMs,
  );
  if (!agent?.id || archivedAgent(agent) || agent.id === current?.id)
    throw Error("Paseo did not return a fresh HQ conversation.");
  // Keep the existing conversation if its replacement could not be created.
  if (current) {
    try {
      const result = await timed(client.archiveAgent(current.id), TUNING.writeMs);
      if ("error" in result && result.error) throw Error(String(result.error));
    } catch {
      // A refused archive must not leave two agents pinned. Keep the old
      // conversation readable as a regular agent, and tell the user.
      const previous = await timed(client.fetchAgent(current.id), undefined, client);
      if (previous?.agent && !archivedAgent(previous.agent)) {
        await timed(
          client.updateAgent(current.id, { name: "Previous HQ", labels: { [HQ_LABEL]: "" } }),
          TUNING.writeMs,
        );
        return {
          agentId: agent.id,
          warning: "Paseo couldn’t archive the old conversation. It’s listed as Previous HQ.",
        };
      }
    }
    feedOf(hostKey(host))?.exclude(current.id);
    await archiveForkHelpers(client, forkHost(body.host), current.id);
  }
  return { agentId: agent.id };
}
