import { createHash, randomUUID } from "node:crypto";
import { HQ_LABEL, hqPrompt } from "../agentPrompt";
import { AUTO_TITLE } from "../automaticNames";
import { archiveForkHelpers, forkHost } from "../forks";
import { TUNING } from "../fleet";
import { archivedAgent, feedOf } from "../live";
import { providerAndModel } from "../rows";
import { hqConfigs, saveHQConfig } from "../settings";
import { sanitizeHQConfig } from "../../src/hqConfig";
import { projectKey } from "../../src/workspaces";
import { affectedKeys, type Mark } from "./commands";
import { hostKey, resolveHost, sdk, timed } from "./hosts";
import { providers } from "./reads";
import { featureValues, id, newName, option, present, text, type Body } from "./validate";

/** HQ is a regular durable agent on the project's host. Its label survives app
 * restarts, project renames and different installations of Command. A project
 * can hold multiple HQ conversations in its checkout workspace, sharing the
 * same linked projects and instructions. */
export async function openHQ(body: Body, mark: Mark) {
  const host = await resolveHost(body.host, "write");
  const client = await sdk(host);
  const projectId = text(body.projectId, "project", 1024);
  const spawn = body.spawn === true;
  const quick = body.quick === true;
  const reset = body.replace !== undefined ? id(body.replace) : undefined;
  const fromId = body.from !== undefined ? id(body.from) : undefined;
  const editing = body.edit === true;
  const removing = body.remove === true;
  if (spawn && (reset || editing || removing)) throw Error("Cannot combine spawn with replace, edit, or remove.");
  if (removing && !reset) throw Error("Select an HQ agent to remove.");
  if (editing && !reset) throw Error("Select an HQ agent to edit.");
  if (reset && !editing && body.confirm !== true) throw Error("Reset requires confirmation");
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
  const active = history.filter((a) => !archivedAgent(a));
  const current = reset ? active.find((a) => a.id === reset) : active[0];
  const hqKey = projectKey({ projectId, host: host?.serverId });
  if (reset && !current) throw Error("HQ changed. Reopen it before updating.");
  if (!spawn && current && current.cwd !== cwd) throw Error("HQ is outside this project checkout.");
  if (!spawn && current && !reset) return { agentId: current.id };

  // In-place edit (rename + linked projects + persisted instructions) without archiving history.
  if (current && editing) {
    if (body.name !== undefined) {
      const nextName = typeof body.name === "string" && body.name.trim() ? newName(body.name) : "HQ";
      mark({ host, keys: affectedKeys("rename", current.id) });
      await timed(client.updateAgent(current.id, { name: nextName }), TUNING.writeMs);
    }
    const existing = hqConfigs()[hqKey] ?? {};
    const merged = sanitizeHQConfig({
      ...existing,
      ...(body.linkedProjects !== undefined ? { linkedProjects: body.linkedProjects } : {}),
      ...(body.instructions !== undefined ? { instructions: body.instructions } : {}),
    });
    const hq = saveHQConfig(hqKey, merged ?? {});
    return { agentId: current.id, hq };
  }

  if (!spawn && current && (/running|starting|initializing/.test(current.status) || current.pendingPermissions?.length))
    throw Error("Wait for HQ to finish or stop it first.");

  if (current && removing) {
    mark({ host, keys: affectedKeys("archive", current.id) });
    const result = await timed(client.archiveAgent(current.id), TUNING.writeMs);
    if ("error" in result && result.error) throw Error(String(result.error));
    feedOf(hostKey(host))?.exclude(current.id);
    await archiveForkHelpers(client, forkHost(body.host), current.id);
    const remaining = active.filter((a) => a.id !== current.id).length;
    if (remaining === 0) {
      try {
        saveHQConfig(hqKey, null);
      } catch {
        // Unreadable settings.json must not block removing the HQ agent.
      }
    }
    return { removed: true, remaining };
  }

  const existing = hqConfigs()[hqKey] ?? {};
  const source = reset
    ? current
    : spawn
      ? (fromId ? active.find((a) => a.id === fromId) : undefined) ?? active[0]
      : undefined;
  const inherit = spawn || quick;
  const available = (await providers(host)).filter((p) => p.status === "available");
  const explicitProvider = present(body.provider) ? String(body.provider) : undefined;
  const requestedProvider = explicitProvider ?? (inherit ? source?.provider : undefined);
  const choice =
    available.find((p) => p.provider === requestedProvider) ??
    (!explicitProvider && inherit ? available[0] : undefined);
  if (!choice) throw Error("No available provider for HQ on this host.");

  const rawModel =
    body.model !== undefined
      ? body.model && choice.provider === requestedProvider
        ? option(body.model, "model")
        : undefined
      : inherit && source && source.provider === choice.provider && source.model
        ? source.model
        : undefined;
  const { provider, model } = providerAndModel(choice.provider, rawModel);
  const thinking =
    body.thinking !== undefined
      ? present(body.thinking)
        ? option(body.thinking, "thinking option")
        : undefined
      : inherit
        ? (source?.effectiveThinkingOptionId ?? source?.thinkingOptionId ?? existing.thinking ?? undefined)
        : undefined;
  const mode =
    body.mode !== undefined
      ? present(body.mode)
        ? option(body.mode, "mode")
        : undefined
      : inherit
        ? (source?.currentModeId ?? existing.mode ?? undefined)
        : undefined;
  const features = body.features !== undefined ? featureValues(body.features) : undefined;
  const profile =
    body.profile !== undefined
      ? present(body.profile)
        ? option(body.profile, "profile")
        : undefined
      : inherit
        ? existing.profile
        : undefined;
  const instructions =
    body.instructions !== undefined
      ? body.instructions
        ? text(body.instructions, "instructions", 4000)
        : ""
      : inherit
        ? (existing.instructions ?? "")
        : "";
  const title = body.name
    ? newName(body.name)
    : spawn
      ? undefined
      : quick && current
        ? active.length === 1 && current.title && current.title !== "HQ" && !current.labels?.[AUTO_TITLE]
          ? current.title
          : active.length === 1
            ? "HQ"
            : undefined
        : "HQ";

  // Even two app windows opening the same project concurrently get the same
  // workspace and agent. An external archive or explicit replace starts a new
  // generation; an explicit spawn gets its own fresh idempotency key.
  const key = createHash("sha256")
    .update(JSON.stringify([projectId, ...(reset ? [reset] : []), history.map((a) => a.id).sort()]))
    .digest("hex");
  const agentKey = spawn
    ? "hq-spawn-" + (present(body.clientKey) ? createHash("sha256").update(String(body.clientKey)).digest("hex") : randomUUID())
    : "hq-" + key;
  mark({ host, keys: [...affectedKeys("dispatch"), ...(reset ? affectedKeys("archive", reset) : [])] });
  const workspaceId =
    source?.workspaceId ??
    active.find((a) => a.cwd === cwd && a.workspaceId)?.workspaceId ??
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
      ...(model ? { model } : {}),
      ...(thinking ? { thinkingOptionId: thinking } : {}),
      ...(mode ? { modeId: mode } : {}),
      ...(features ? { featureValues: features } : {}),
      labels,
      ...(title ? { title } : {}),
      autoArchive: false,
      idempotencyKey: agentKey,
      systemPrompt: hqPrompt(projectId, instructions),
    }),
    TUNING.writeMs,
  );
  if (!agent?.id || archivedAgent(agent) || (!spawn && agent.id === current?.id))
    throw Error("Paseo did not return a fresh HQ conversation.");
  // Persist HQ config (linked projects, custom instructions, profile/thinking/mode) on disk
  // when creating the initial lead or explicitly resetting with settings.
  if (!spawn && !quick) {
    try {
      const nextConfig = sanitizeHQConfig({
        ...(body.linkedProjects !== undefined
          ? { linkedProjects: body.linkedProjects }
          : existing.linkedProjects
            ? { linkedProjects: existing.linkedProjects }
            : {}),
        ...(instructions ? { instructions } : {}),
        ...(profile ? { profile } : {}),
        ...(thinking ? { thinking } : {}),
        ...(mode ? { mode } : {}),
      });
      saveHQConfig(hqKey, nextConfig ?? {});
    } catch {
      // Keep going if settings.json is unreadable.
    }
  }
  // Keep the existing conversation if its replacement could not be created.
  if (reset && current) {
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
