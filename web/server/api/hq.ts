import { createHash, randomUUID } from "node:crypto";
import { BOT_LABEL, HQ_LABEL, hqPrompt } from "../agentPrompt";
import { AUTO_TITLE } from "../automaticNames";
import { archiveForkHelpers, forkHost } from "../forks";
import { TUNING } from "../fleet";
import { backgroundScope } from "../live/client";
import { archivedAgent, feedOf } from "../live";
import { providerAndModel } from "../rows";
import { hqConfigs, saveHQConfig } from "../settings";
import { botConfigKey, botConfigOf, cleanAvatar, MAX_INSTRUCTIONS, sanitizeHQConfig } from "../../src/hqConfig";
import { botPersonality, deleteBotEverything, forgetBotMemories, seedBotPersonality } from "../botMemory";
import { affectedKeys, type Mark } from "./commands";
import { hostKey, resolveHost, sdk, timed } from "./hosts";
import { providers } from "./reads";
import { featureValues, id, newName, option, present, text, type Body } from "./validate";

/** A Bot (HQ under the hood) is a regular durable agent on the project's host. Its labels survive app
 * restarts, project renames and different installations of Command: `paseo-command.hq` names its project,
 * `paseo-command.bot` the bot itself, so a project folder can hold several distinct bots. A bot can hold
 * several threads in its project's checkout workspace, sharing its linked projects, instructions and memories
 * (the bot-memory plugin's). A bot made before bots had their own label is named by its project id. */
const botIdOf = (a: { labels?: Record<string, string> | null }) => a.labels?.[BOT_LABEL] || a.labels?.[HQ_LABEL] || "";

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
  const adding = !spawn && !reset;
  const forget = body.forgetMemories === true;
  if (forget && (!reset || editing || removing || quick)) throw Error("Only a reset can forget a bot's memories.");
  // Its avatar's recipe; null goes back to the one drawn from its id.
  const avatar = body.avatar ? cleanAvatar(body.avatar) : undefined;
  if (body.avatar && !avatar) throw Error("Invalid avatar");
  const [projects, directory] = await Promise.all([
    timed(client.listProjects(), undefined, client),
    timed(
      client.fetchAgents({
        filter: { includeArchived: true, ...backgroundScope(client), labels: { [HQ_LABEL]: projectId } },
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
  const current = reset ? active.find((a) => a.id === reset) : undefined;
  if (reset && !current) throw Error("HQ changed. Reopen it before updating.");
  if (current && current.cwd !== cwd) throw Error("HQ is outside this project checkout.");
  const source = current ?? (spawn ? ((fromId ? active.find((a) => a.id === fromId) : undefined) ?? active[0]) : undefined);
  if (spawn && fromId && !source) throw Error("HQ changed. Reopen it before updating.");
  // A new bot gets an identity of its own; its threads, clears and resets keep it (and so its memories and settings).
  // Two windows adding the same bot at once (the same `clientKey`) get the same bot.
  const clientKey = present(body.clientKey) ? createHash("sha256").update(String(body.clientKey)).digest("hex") : undefined;
  const botId = adding
    ? "bot_" + (clientKey ? clientKey.slice(0, 12) : randomUUID().replace(/-/g, "").slice(0, 12))
    : (source && botIdOf(source)) || projectId;
  if (adding && clientKey) {
    const again = active.find((a) => botIdOf(a) === botId);
    if (again) return { agentId: again.id };
  }
  const threads = active.filter((a) => (botIdOf(a) || projectId) === botId);
  const hqKey = botConfigKey(host?.serverId, botId);
  const labels: Record<string, string> = botId === projectId ? { [HQ_LABEL]: projectId } : { [HQ_LABEL]: projectId, [BOT_LABEL]: botId };
  const memory = { invoke: (plugin: string, method: string, input: unknown) => client.invokePluginRpc(plugin, method, input) };

  // In-place edit (rename + linked projects + persisted instructions + avatar) without archiving history.
  if (current && editing) {
    if (body.name !== undefined) {
      const nextName = typeof body.name === "string" && body.name.trim() ? newName(body.name) : "HQ";
      mark({ host, keys: affectedKeys("rename", current.id) });
      await timed(client.updateAgent(current.id, { name: nextName }), TUNING.writeMs);
    }
    const existing = botConfigOf(hqConfigs(), host?.serverId, botId) ?? {};
    const merged = sanitizeHQConfig({
      ...existing,
      ...(body.linkedProjects !== undefined ? { linkedProjects: body.linkedProjects } : {}),
      ...(body.instructions !== undefined ? { instructions: body.instructions } : {}),
      ...(body.avatar !== undefined ? { avatar } : {}),
    });
    const hq = saveHQConfig(hqKey, merged ?? {});
    if (body.instructions !== undefined) await seedBotPersonality(botId, merged?.instructions ?? "", memory);
    return { agentId: current.id, hq, botId };
  }

  if (current && (/running|starting|initializing/.test(current.status) || current.pendingPermissions?.length))
    throw Error("Wait for HQ to finish or stop it first.");

  if (current && removing) {
    mark({ host, keys: affectedKeys("archive", current.id) });
    const result = await timed(client.archiveAgent(current.id), TUNING.writeMs);
    if ("error" in result && result.error) throw Error(String(result.error));
    feedOf(hostKey(host))?.exclude(current.id);
    await archiveForkHelpers(client, forkHost(body.host), current.id);
    // The bot's settings and memories go only with its last thread; other bots in the folder keep theirs.
    const remaining = threads.filter((a) => a.id !== current.id).length;
    if (remaining === 0) {
      try {
        saveHQConfig(hqKey, null);
      } catch {
        // Unreadable settings.json must not block removing the HQ agent.
      }
      await deleteBotEverything(botId, memory);
    }
    return { removed: true, remaining };
  }

  const existing = adding ? {} : (botConfigOf(hqConfigs(), host?.serverId, botId) ?? {});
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
        ? text(body.instructions, "instructions", MAX_INSTRUCTIONS)
        : ""
      : inherit || reset
        ? (existing.instructions ?? "")
        : "";
  const title = body.name
    ? newName(body.name)
    : spawn
      ? undefined
      : quick && current
        ? threads.length === 1 && current.title && current.title !== "HQ" && !current.labels?.[AUTO_TITLE]
          ? current.title
          : threads.length === 1
            ? "HQ"
            : undefined
        : adding
            ? defaultBotTitle(active, botIdOf, projectId)
            : "HQ";

  // Even two app windows opening the same project concurrently get the same
  // workspace and agent. An external archive or explicit replace starts a new
  // generation; an explicit spawn gets its own fresh idempotency key.
  const key = createHash("sha256")
    .update(JSON.stringify([projectId, botId, ...(reset ? [reset] : []), history.map((a) => a.id).sort()]))
    .digest("hex");
  const agentKey = spawn
    ? "hq-spawn-" + (present(body.clientKey) ? createHash("sha256").update(String(body.clientKey)).digest("hex") : randomUUID())
    : adding && clientKey
      ? "hq-bot-" + clientKey
      : "hq-" + key;
  mark({ host, keys: [...affectedKeys("dispatch"), ...(reset ? affectedKeys("archive", reset) : [])] });
  const workspaceId =
    source?.workspaceId ??
    active.find((a) => a.cwd === cwd && a.workspaceId)?.workspaceId ??
    (
      await timed(
        client.createWorkspace({
          source: { kind: "directory", path: cwd },
          idempotencyKey: "hq-ws-" + createHash("sha256").update(JSON.stringify([projectId, history.map((a) => a.id).sort()])).digest("hex"),
        }),
        TUNING.writeMs,
      )
    ).workspace?.id;
  if (!workspaceId) throw Error("Could not open the project checkout.");
  // Forgotten before the fresh conversation opens, whose prompt lists what the bot remembers; back if it can't open.
  const remember = forget ? await forgetBotMemories(botId, memory) : undefined;
  // Its new personality too: the plugin puts the one it has in that prompt.
  const reseed = !!reset && !quick && body.instructions !== undefined;
  const before = reseed ? await botPersonality(botId, memory) : undefined;
  if (reseed) await seedBotPersonality(botId, instructions, memory);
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
      systemPrompt: hqPrompt(projectId, botId, instructions),
    }),
    TUNING.writeMs,
  )
    .then((made) => {
      if (!made?.id || archivedAgent(made) || (!spawn && made.id === current?.id))
        throw Error("Paseo did not return a fresh HQ conversation.");
      return made;
    })
    .catch(async (error) => {
      if (before !== undefined) await seedBotPersonality(botId, before, memory);
      await remember?.();
      throw error;
    });
  // The bot-memory plugin keeps the personality too, where the host has it (never failing the bot without it).
  if (!spawn && !quick && !reset && instructions)
    await seedBotPersonality(botId, instructions, memory);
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
        ...((body.avatar !== undefined ? avatar : existing.avatar) ? { avatar: avatar ?? existing.avatar } : {}),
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
          client.updateAgent(current.id, {
            name: "Previous HQ",
            labels: { [HQ_LABEL]: "", ...(current.labels?.[BOT_LABEL] ? { [BOT_LABEL]: "" } : {}) },
          }),
          TUNING.writeMs,
        );
        return {
          agentId: agent.id,
          botId,
          warning: "Paseo couldn’t archive the old conversation. It’s listed as Previous HQ.",
        };
      }
    }
    feedOf(hostKey(host))?.exclude(current.id);
    await archiveForkHelpers(client, forkHost(body.host), current.id);
  }
  return { agentId: agent.id, botId };
}

/** An unnamed new bot's title: "HQ" (shown as its project) for a folder's first bot, else "Bot 2", "Bot 3"…, so
 * distinct bots in one folder never share a name. */
function defaultBotTitle(
  active: { labels?: Record<string, string> | null }[],
  idOf: (a: { labels?: Record<string, string> | null }) => string,
  projectId: string,
) {
  const bots = new Set(active.map((a) => idOf(a) || projectId));
  return bots.size === 0 ? "HQ" : `Bot ${bots.size + 1}`;
}
