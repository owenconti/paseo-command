import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { fakeBotMemory, fleet, get, install, post, register } from "../fake-daemon";
import { BOT_LABEL, HANDOFF_LABEL, HQ_LABEL } from "../agentPrompt";
import { saveHQConfig } from "../settings";
import { publish } from "../fleet";
import { hostRows } from "../live/hostRows";

const { network, local } = fleet();
const host = "srv_remote";
const remote = register(local, network, host, "10.0.0.9:6767");
const projectId = "prj_app";
for (const daemon of [local, remote]) daemon.addProject({ projectId, path: "/repo", name: "App" });
let uninstall: () => void;
before(() => {
  uninstall = install(network);
});
after(() => {
  uninstall();
  setTimeout(() => process.exit(0), 50).unref();
});

test("a bot opens once per add, stays in the checkout and survives renames", async () => {
  assert.equal((await post("hq", { projectId })).status, 400);
  assert.equal((await post("hq", { projectId, provider: "codex" })).status, 400);
  assert.equal(local.workspaces.size, 0);
  const opens = await Promise.all([
    post("hq", { projectId, provider: "claude", clientKey: "add-1" }),
    post("hq", { projectId, provider: "claude", clientKey: "add-1" }),
  ]);
  for (const r of opens) assert.equal(r.status, 200, JSON.stringify(r.data));
  const { agentId } = opens[0].data;
  assert.equal(opens[1].data.agentId, agentId);
  assert.equal(local.agents.size, 1);
  assert.equal(local.workspaces.size, 1);
  const created = local.callsOf("createAgent")[0].args[0];
  assert.equal(created.cwd, "/repo");
  assert.equal(created.initialPrompt, undefined);
  assert.equal(created.labels[HQ_LABEL], projectId);
  assert.match(created.labels[BOT_LABEL], /^bot_[a-f0-9]{12}$/);
  assert.match(created.systemPrompt, /create_workspace/);
  assert.match(created.systemPrompt, /list_agents/);
  // Its handoffs name it.
  assert.ok(created.systemPrompt.includes(`labels {"${HANDOFF_LABEL}":"${created.labels[BOT_LABEL]}"}`));
  local.renameProject(projectId, "New name");
  assert.equal((await post("hq", { projectId, provider: "claude", clientKey: "add-1" })).data.agentId, agentId);
  const other = await post("hq", { projectId, host, provider: "claude" });
  assert.equal(other.status, 200);
  assert.equal(remote.agents.size, 1);
  const rows = await get("agents");
  assert.equal(rows.data.filter((a: any) => a.hq).length, 2);
  assert.equal((await post("hq", { projectId: "unknown" })).status, 400);
  assert.equal((await post(`agents/${agentId}/archive`, { confirm: true })).status, 400);
  const archived = await post(`workspaces/${created.workspaceId}/archive`, {
    confirm: true,
    expectedCwd: "/repo",
  });
  assert.match(archived.data.error, /pinned HQ/);
  assert.equal(local.callsOf("archiveWorkspace").length, 0);
});

test("reset checks the current agent, confirmation and running state before replacing only HQ", async () => {
  const p = "prj_reset";
  local.addProject({ projectId: p, path: "/reset" });
  const { agentId } = (await post("hq", { projectId: p, provider: "claude" })).data;
  const reset = {
    projectId: p,
    replace: agentId,
    provider: "claude",
    model: "opus",
    instructions: "Prefer small changes.",
  };
  assert.equal((await post("hq", { ...reset, confirm: true })).status, 400);
  local.touch(agentId, { status: "idle" });
  assert.equal((await post("hq", reset)).status, 400);
  assert.equal((await post("hq", { ...reset, confirm: true, provider: "unknown" })).status, 400);
  assert.equal(local.agents.get(agentId)?.archivedAt, null);
  const replaced = await post("hq", { ...reset, confirm: true });
  assert.equal(replaced.status, 200, JSON.stringify(replaced.data));
  assert.ok(local.agents.get(agentId)?.archivedAt);
  assert.notEqual(replaced.data.agentId, agentId);
  const created = local.callsOf("createAgent").at(-1)!.args[0];
  assert.equal(created.model, "opus");
  assert.match(created.systemPrompt, /Prefer small changes/);
  // A reset keeps the bot: the same identity, so its personality, memories and settings stay.
  assert.equal(created.labels[BOT_LABEL], local.agents.get(agentId)!.labels[BOT_LABEL]);
  assert.equal(replaced.data.botId, created.labels[BOT_LABEL]);
  assert.equal((await post("hq", { ...reset, confirm: true })).status, 400);
});

test("a handoff remains a full, independently readable conversation after HQ resets", () => {
  const hq = { id: "hq", workspaceId: "w", status: "idle", labels: { [HQ_LABEL]: projectId } };
  const worker = {
    id: "worker",
    workspaceId: "w",
    status: "idle" as const,
    requiresAttention: true,
    attentionReason: "finished" as const,
    labels: { "paseo.parent-agent-id": "hq", [HANDOFF_LABEL]: "true" },
  };
  // By the bot it names; those from before it named one say only "true".
  for (const by of ["true", "bot_0123456789ab"]) for (const present of [true, false]) {
    worker.labels[HANDOFF_LABEL] = by;
    const rows = hostRows({
      projects: [{ projectId }],
      workspaces: [{ id: "w", projectId }],
      active: [{ agent: worker }, ...(present ? [{ agent: { ...hq, status: "idle" as const } }] : [])],
      inactive: [],
    });
    const row = rows.agents.find((a) => a.id === worker.id);
    assert.ok(row?.unread);
    assert.ok(!row.child);
    assert.equal(row.handoffBot, by === "true" ? undefined : by);
  }
});

test("provider and archive failures preserve the conversation and a single pin", async () => {
  const p = "prj_retry";
  local.addProject({ projectId: p, path: "/retry" });
  const { agentId } = (await post("hq", { projectId: p, provider: "claude" })).data;
  local.touch(agentId, { status: "idle" });
  const reset = { projectId: p, replace: agentId, confirm: true, provider: "claude" };
  local.fail.createAgent = "Cannot create";
  try {
    assert.equal((await post("hq", reset)).status, 400);
    assert.equal(local.agents.get(agentId)?.archivedAt, null);
  } finally {
    delete local.fail.createAgent;
  }
  local.fail.archiveAgent = "Cannot archive";
  try {
    const result = await post("hq", reset);
    assert.equal(result.status, 200, JSON.stringify(result.data));
    assert.match(result.data.warning, /Previous HQ/);
    assert.equal(local.agents.get(agentId)?.labels[HQ_LABEL], "");
    assert.equal(local.agents.get(agentId)?.labels[BOT_LABEL], "");
    assert.equal(local.agents.get(result.data.agentId)?.archivedAt, null);
  } finally {
    delete local.fail.archiveAgent;
  }
});

test("HQ sends carry current session names and statuses only from the same host and project", async () => {
  const p = "prj_context";
  local.addProject({ projectId: p, path: "/context" });
  const { agentId } = (await post("hq", { projectId: p, provider: "claude" })).data;
  const own = { id: agentId, hq: true, name: "HQ", projectId: p, status: "idle" };
  publish("local", "agents", [
    own,
    { id: "worker", name: "Keyboard shortcuts", projectId: p, status: "running" },
    { id: "elsewhere", name: "Other project", projectId, status: "idle" },
  ]);
  publish("local", "permissions", []);
  publish(host, "agents", [{ ...own, name: "Other host" }]);
  const result = await post(`agents/${agentId}/send`, { prompt: "What’s happening?" });
  assert.equal(result.status, 200, JSON.stringify(result.data));
  const sent = local.callsOf("sendMessage").at(-1)!.args[1];
  assert.match(sent, /Keyboard shortcuts.*running/);
  // What its handoffs carry, for bots made before their prompt said so.
  assert.ok(sent.includes(`"createAgentLabels":{"${HANDOFF_LABEL}":"${local.agents.get(agentId)!.labels[BOT_LABEL]}"}`), sent);
  assert.doesNotMatch(sent, /Other project|Other host/);
});

test("HQ creation uses the chosen settings and removal archives just that HQ without recreating it", async () => {
  const p = "prj_opt_in";
  local.addProject({ projectId: p, path: "/opt-in" });
  const { data } = await post("hq", {
    projectId: p,
    provider: "claude",
    model: "opus",
    name: "Scout",
    instructions: "Focus on tests.",
  });
  const input = local.callsOf("createAgent").at(-1)!.args[0];
  assert.equal(input.title, "Scout");
  assert.equal(input.model, "opus");
  assert.match(input.systemPrompt, /Focus on tests/);
  const remove = { projectId: p, replace: data.agentId, remove: true };
  assert.equal((await post("hq", { ...remove, confirm: true })).status, 400);
  local.touch(data.agentId, { status: "idle" });
  assert.equal((await post("hq", remove)).status, 400);
  const count = local.agents.size;
  assert.equal((await post("hq", { ...remove, confirm: true })).status, 200);
  assert.ok(local.agents.get(data.agentId)?.archivedAt);
  assert.equal(local.agents.size, count);
  assert.equal((await post("hq", { ...remove, confirm: true })).status, 400);
});

test("HQ edit renames in-place and links cross-host projects into the HQ prompt snapshot without archiving", async () => {
  const hub = "prj_hub";
  const linked = "prj_linked";
  local.addProject({ projectId: hub, path: "/hub", name: "Hub" });
  remote.addProject({ projectId: linked, path: "/linked", name: "Linked" });
  const { data } = await post("hq", {
    projectId: hub,
    provider: "claude",
    thinking: "high",
    mode: "plan",
    name: "Lead",
  });
  const created = local.callsOf("createAgent").at(-1)!.args[0];
  assert.equal(created.thinkingOptionId, "high");
  assert.equal(created.modeId, "plan");

  // In-place edit updates name and linkedProjects without archiving the conversation.
  const edited = await post("hq", {
    projectId: hub,
    replace: data.agentId,
    edit: true,
    name: "Chief",
    linkedProjects: [`${linked}@${host}`],
    instructions: "Coordinate across hosts.",
  });
  assert.equal(edited.status, 200, JSON.stringify(edited.data));
  assert.equal(edited.data.agentId, data.agentId);
  assert.equal(local.agents.get(data.agentId)?.archivedAt, null);
  assert.equal(local.agents.get(data.agentId)?.title, "Chief");

  // Sending to HQ now includes non-HQ sessions from the linked remote project!
  publish("local", "agents", [{ id: data.agentId, hq: true, name: "Chief", projectId: hub, status: "idle" }]);
  publish("local", "permissions", []);
  publish("local", "projects", [{ projectId: hub, name: "Hub" }]);
  publish(host, "agents", [{ id: "rw1", name: "Remote worker", projectId: linked, status: "running" }]);
  publish(host, "permissions", []);
  publish(host, "projects", [{ projectId: linked, name: "Linked" }, { projectId: "other_copy", name: "Mirror" }]);
  publish("local", "workspaces", [{ projectId: hub, workspaceId: "w1", repo: "https://github.com/acme/app" }]);
  publish(host, "workspaces", [{ projectId: "other_copy", workspaceId: "w2", repo: "https://github.com/Acme/App" }]);
  const sentRes = await post(`agents/${data.agentId}/send`, { prompt: "Update?" });
  assert.equal(sentRes.status, 200, JSON.stringify(sentRes.data));
  const sentPrompt = local.callsOf("sendMessage").at(-1)!.args[1];
  assert.match(sentPrompt, /Remote worker/);
  assert.match(sentPrompt, /Linked/);
  const snapshot = JSON.parse(sentPrompt.split("<paseo_hq_sessions>")[1].split("</paseo_hq_sessions>")[0]);
  assert.deepEqual(snapshot.dispatchTargets, [
    { label: "local", projectId: hub, project: "Hub", default: true, runningAgents: 0 },
    { label: host, serverId: host, projectId: linked, project: "Linked", default: false, runningAgents: 1 },
    { label: host, serverId: host, projectId: "other_copy", project: "Mirror", default: false, sameRepo: true, runningAgents: 1 },
  ]);
  assert.equal(snapshot.createAgentLabels[HANDOFF_LABEL], data.botId);
});

test("editing an old bot migrates all settings and removes the host key", async () => {
  const { data } = await post("hq", { projectId, host, provider: "claude" });
  const old = `${host}|${data.botId}`;
  const settings = { instructions: "Be brief.", avatar: { v: 1, seed: "blue" }, mode: "plan", thinking: "high", profile: "reviewer" };
  saveHQConfig(old, settings);
  const edit = await post("hq", { projectId, host, replace: data.agentId, edit: true, linkedProjects: ["prj_other"] });
  assert.equal(edit.status, 200);
  assert.deepEqual(edit.data.hq[data.botId], { ...settings, linkedProjects: ["prj_other"] });
  assert.equal((await get("hq")).data.hq[old], undefined);
});

test("HQ supports spawning multiple conversations per project, quick clear/restart, and archiving individual threads", async () => {
  const p = "prj_multi";
  local.addProject({ projectId: p, path: "/multi", name: "Multi" });
  const first = await post("hq", {
    projectId: p,
    provider: "claude",
    model: "opus",
    thinking: "high",
    mode: "plan",
    name: "Primary",
    linkedProjects: [`${projectId}@${host}`],
    instructions: "Keep specs sharp.",
  });
  assert.equal(first.status, 200, JSON.stringify(first.data));
  const firstId = first.data.agentId;
  const firstAgent = local.agents.get(firstId)!;
  local.touch(firstId, { status: "idle" });

  // Spawn a second HQ conversation in the same project checkout without archiving the first.
  const spawned = await post("hq", { projectId: p, spawn: true, from: firstId });
  assert.equal(spawned.status, 200, JSON.stringify(spawned.data));
  const secondId = spawned.data.agentId;
  assert.notEqual(secondId, firstId);
  assert.equal(local.agents.get(firstId)?.archivedAt, null);
  const secondAgent = local.agents.get(secondId)!;
  assert.equal(secondAgent.workspaceId, firstAgent.workspaceId);
  assert.equal(secondAgent.labels[HQ_LABEL], p);
  assert.equal(secondAgent.provider, "claude");
  assert.equal(secondAgent.model, "opus");
  assert.equal(secondAgent.thinkingOptionId, "high");
  assert.equal(secondAgent.currentModeId, "plan");
  assert.equal(secondAgent.title, null);
  const spawnCall = local.callsOf("createAgent").at(-1)!.args[0];
  assert.match(spawnCall.systemPrompt, /Keep specs sharp/);

  // Quick clear & restart thread #2 keeps settings and leaves thread #1 untouched.
  local.touch(secondId, { status: "idle", title: "Old release thread" });
  const cleared = await post("hq", {
    projectId: p,
    replace: secondId,
    confirm: true,
    quick: true,
  });
  assert.equal(cleared.status, 200, JSON.stringify(cleared.data));
  const thirdId = cleared.data.agentId;
  assert.notEqual(thirdId, secondId);
  assert.notEqual(thirdId, firstId);
  assert.ok(local.agents.get(secondId)?.archivedAt);
  assert.equal(local.agents.get(firstId)?.archivedAt, null);
  const thirdAgent = local.agents.get(thirdId)!;
  assert.equal(thirdAgent.workspaceId, firstAgent.workspaceId);
  assert.equal(thirdAgent.provider, "claude");
  assert.equal(thirdAgent.model, "opus");
  assert.equal(thirdAgent.thinkingOptionId, "high");
  assert.equal(thirdAgent.currentModeId, "plan");
  assert.equal(thirdAgent.title, null);

  // Archiving thread #3 removes only that thread and preserves project HQ config (linkedProjects & instructions).
  local.touch(thirdId, { status: "idle" });
  const archivedOne = await post("hq", {
    projectId: p,
    replace: thirdId,
    remove: true,
    confirm: true,
  });
  assert.equal(archivedOne.status, 200, JSON.stringify(archivedOne.data));
  assert.equal(archivedOne.data.removed, true);
  assert.equal(archivedOne.data.remaining, 1);
  assert.ok(local.agents.get(thirdId)?.archivedAt);
  assert.equal(local.agents.get(firstId)?.archivedAt, null);
  const cfgKey = first.data.botId;
  assert.equal(secondAgent.labels[BOT_LABEL], first.data.botId);
  assert.equal(thirdAgent.labels[BOT_LABEL], first.data.botId);
  const cfgAfterOne = await get("hq");
  assert.deepEqual(cfgAfterOne.data.hq[cfgKey]?.linkedProjects, [`${projectId}@${host}`]);
  assert.equal(cfgAfterOne.data.hq[cfgKey]?.instructions, "Keep specs sharp.");

  // Removing the final thread cleans up settings.json for this HQ project.
  const archivedLast = await post("hq", {
    projectId: p,
    replace: firstId,
    remove: true,
    confirm: true,
  });
  assert.equal(archivedLast.status, 200, JSON.stringify(archivedLast.data));
  assert.equal(archivedLast.data.remaining, 0);
  const cfgAfterLast = await get("hq");
  assert.equal(cfgAfterLast.data.hq[cfgKey], undefined);
});

test("one folder holds several distinct bots, each with its own threads, settings and memories", async () => {
  const p = "prj_many";
  local.addProject({ projectId: p, path: "/many", name: "Many" });
  const memory = fakeBotMemory();
  local.plugins["bot-memory"] = memory.handler;
  try {
    const scout = await post("hq", { projectId: p, provider: "claude", name: "Scout", instructions: "Look for risks." });
    const writer = await post("hq", { projectId: p, provider: "claude", instructions: "Write release notes." });
    for (const r of [scout, writer]) assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.notEqual(scout.data.agentId, writer.data.agentId);
    assert.notEqual(scout.data.botId, writer.data.botId);
    const scoutAgent = local.agents.get(scout.data.agentId)!;
    const writerAgent = local.agents.get(writer.data.agentId)!;
    // Both in the project's one checkout workspace, each labelled as its own bot; the unnamed one gets a name of its own.
    assert.equal(scoutAgent.workspaceId, writerAgent.workspaceId);
    assert.equal(writerAgent.title, "Bot 2");
    assert.equal(scoutAgent.labels[BOT_LABEL], scout.data.botId);
    assert.equal(writerAgent.labels[BOT_LABEL], writer.data.botId);
    // Each new bot's personality is seeded on the plugin and kept apart in settings.json.
    assert.equal(memory.bots.get(scout.data.botId)?.personality, "Look for risks.");
    assert.equal(memory.bots.get(writer.data.botId)?.personality, "Write release notes.");
    const cfg = (await get("hq")).data.hq;
    assert.equal(cfg[scout.data.botId]?.instructions, "Look for risks.");
    assert.equal(cfg[writer.data.botId]?.instructions, "Write release notes.");
    // The fleet names each bot.
    const rows = (await get("agents")).data.filter((a: any) => a.hq && a.projectId === p);
    assert.deepEqual(new Set(rows.map((a: any) => a.botId)), new Set([scout.data.botId, writer.data.botId]));

    // A new thread joins its own bot (personality, memories, settings), never the other one.
    local.touch(scout.data.agentId, { status: "idle" });
    local.touch(writer.data.agentId, { status: "idle" });
    const thread = await post("hq", { projectId: p, spawn: true, from: writer.data.agentId });
    assert.equal(thread.status, 200, JSON.stringify(thread.data));
    assert.equal(local.agents.get(thread.data.agentId)?.labels[BOT_LABEL], writer.data.botId);
    assert.match(local.callsOf("createAgent").at(-1)!.args[0].systemPrompt, /Write release notes/);
    local.touch(thread.data.agentId, { status: "idle" });

    // Editing a bot's instructions keeps the plugin in step.
    const edited = await post("hq", { projectId: p, replace: writer.data.agentId, edit: true, instructions: "Write changelogs." });
    assert.equal(edited.status, 200, JSON.stringify(edited.data));
    assert.equal(memory.bots.get(writer.data.botId)?.personality, "Write changelogs.");

    // A clear keeps the bot's identity.
    const cleared = await post("hq", { projectId: p, replace: thread.data.agentId, confirm: true, quick: true });
    assert.equal(cleared.status, 200, JSON.stringify(cleared.data));
    assert.equal(local.agents.get(cleared.data.agentId)?.labels[BOT_LABEL], writer.data.botId);
    local.touch(cleared.data.agentId, { status: "idle" });

    // Removing a thread with siblings keeps the bot; removing its last thread forgets it, and only it.
    const one = await post("hq", { projectId: p, replace: cleared.data.agentId, remove: true, confirm: true });
    assert.equal(one.data.remaining, 1);
    assert.ok(memory.bots.has(writer.data.botId));
    assert.ok((await get("hq")).data.hq[writer.data.botId]);
    const last = await post("hq", { projectId: p, replace: writer.data.agentId, remove: true, confirm: true });
    assert.equal(last.data.remaining, 0);
    assert.equal(memory.bots.has(writer.data.botId), false);
    assert.equal((await get("hq")).data.hq[writer.data.botId], undefined);
    assert.equal(memory.bots.get(scout.data.botId)?.personality, "Look for risks.");
    assert.ok((await get("hq")).data.hq[scout.data.botId]);
    assert.equal(local.agents.get(scout.data.agentId)?.archivedAt, null);
  } finally {
    delete local.plugins["bot-memory"];
  }
});

test("a reset keeps the bot's memories unless asked to forget them, and one that fails puts back what it changed", async () => {
  const p = "prj_forget";
  local.addProject({ projectId: p, path: "/forget" });
  const memory = fakeBotMemory();
  // How many agents had been made at each write: the plugin puts what it has in the fresh one's prompt as it opens.
  const agentsMade = () => local.calls.filter((c) => c.method === "createAgent").length;
  const writes: { method: string; after: number }[] = [];
  local.plugins["bot-memory"] = (method: string, input: any) => {
    if (method !== "bot.get") writes.push({ method, after: agentsMade() });
    return memory.handler(method, input);
  };
  try {
    const made = await post("hq", { projectId: p, provider: "claude", instructions: "Terse." });
    const { botId } = made.data;
    const titles = () => [...memory.bots.get(botId)!.memories.values()].map((m) => m.title);
    for (let i = 0; i < 12; i++) memory.handler("bot.save-memory", { botId, title: `Memory ${i}`, content: "x" });
    // The bot changed its own personality since.
    memory.handler("bot.set-personality", { botId, personality: "Terse and kind." });
    let current = made.data.agentId;
    const reset = async (extra: object) => {
      local.touch(current, { status: "idle" });
      const r = await post("hq", { projectId: p, replace: current, confirm: true, provider: "claude", ...extra });
      if (r.status === 200) current = r.data.agentId;
      return r;
    };
    // Kept by default, and a personality nobody sent is left as it is.
    assert.equal((await reset({})).status, 200);
    assert.equal(titles().length, 12);
    assert.equal(memory.bots.get(botId)!.personality, "Terse and kind.");
    assert.equal((await get("hq")).data.hq[botId]?.instructions, "Terse.");

    // Failing to open a fresh one leaves everything as it was.
    local.fail.createAgent = "Cannot create";
    assert.equal((await reset({ forgetMemories: true, instructions: "New." })).status, 400);
    assert.deepEqual(titles().sort(), Array.from({ length: 12 }, (_, i) => `Memory ${i}`).sort());
    assert.equal(memory.bots.get(botId)!.personality, "Terse and kind.");

    delete local.fail.createAgent;
    writes.length = 0;
    const agents = agentsMade();
    assert.equal((await reset({ forgetMemories: true, instructions: "New." })).status, 200);
    assert.equal(titles().length, 0);
    assert.equal(writes.length, 13, "twelve forgotten, one personality");
    assert.ok(writes.every((w) => w.after === agents), "all before the fresh conversation opens");
    assert.equal(memory.bots.get(botId)!.personality, "New.");

    // Never outside a reset; and a host that can't forget refuses, the conversation kept.
    assert.equal((await post("hq", { projectId: p, provider: "claude", forgetMemories: true })).status, 400);
    delete local.plugins["bot-memory"];
    const kept = current;
    assert.equal((await reset({ forgetMemories: true })).status, 400);
    assert.equal(local.agents.get(kept)?.archivedAt, null);
  } finally {
    delete local.fail.createAgent;
    delete local.plugins["bot-memory"];
  }
});

test("a bot keeps its avatar through edits, new threads, clears and resets, and it goes with the bot", async () => {
  const p = "prj_avatar";
  local.addProject({ projectId: p, path: "/avatar", name: "Avatar" });
  const avatar = { v: 1, seed: "add-look", mix: "k3", o: { top: "antenna" } };
  assert.equal((await post("hq", { projectId: p, provider: "claude", avatar: { seed: "" } })).status, 400);
  const made = await post("hq", { projectId: p, provider: "claude", clientKey: "add-look", avatar });
  assert.equal(made.status, 200, JSON.stringify(made.data));
  const key = made.data.botId;
  const saved = async () => (await get("hq")).data.hq[key]?.avatar;
  assert.deepEqual(await saved(), avatar);
  // Instructions leave the look alone, and a look leaves the instructions alone.
  await post("hq", { projectId: p, replace: made.data.agentId, edit: true, instructions: "Be brief." });
  assert.deepEqual(await saved(), avatar);
  const blue = { ...avatar, o: { hue: 250, head: "cloud", body: false, arms: false, feet: false } };
  const edited = await post("hq", { projectId: p, replace: made.data.agentId, edit: true, avatar: blue });
  assert.deepEqual(edited.data.hq[key], { instructions: "Be brief.", avatar: blue });
  local.touch(made.data.agentId, { status: "idle" });
  const cleared = await post("hq", { projectId: p, replace: made.data.agentId, confirm: true, quick: true });
  assert.equal(cleared.data.botId, made.data.botId, JSON.stringify(cleared.data));
  assert.deepEqual(await saved(), blue);
  local.touch(cleared.data.agentId, { status: "idle" });
  const reset = await post("hq", { projectId: p, replace: cleared.data.agentId, confirm: true, provider: "claude", instructions: "" });
  assert.equal(reset.data.botId, made.data.botId, JSON.stringify(reset.data));
  assert.deepEqual(await saved(), blue);
  local.touch(reset.data.agentId, { status: "idle" });
  // Null goes back to the look drawn from its id.
  const back = await post("hq", { projectId: p, replace: reset.data.agentId, edit: true, avatar: null });
  assert.equal(back.status, 200, JSON.stringify(back.data));
  assert.equal(await saved(), undefined);
  await post("hq", { projectId: p, replace: reset.data.agentId, edit: true, avatar });
  assert.deepEqual(await saved(), avatar);
  await post("hq", { projectId: p, replace: reset.data.agentId, remove: true, confirm: true });
  assert.equal(await saved(), undefined);
});

test("a bot made before bots had their own label keeps its project id as its identity and settings key", async () => {
  const p = "prj_legacy";
  local.addProject({ projectId: p, path: "/legacy", name: "Legacy" });
  local.addAgent({ id: "legacy-hq", cwd: "/legacy", provider: "claude", status: "idle", labels: { [HQ_LABEL]: p } });
  const thread = await post("hq", { projectId: p, spawn: true, from: "legacy-hq" });
  assert.equal(thread.status, 200, JSON.stringify(thread.data));
  assert.equal(thread.data.botId, p);
  const labels = local.agents.get(thread.data.agentId)!.labels;
  assert.equal(labels[HQ_LABEL], p);
  assert.equal(labels[BOT_LABEL], undefined);
  const edited = await post("hq", { projectId: p, replace: "legacy-hq", edit: true, instructions: "Old ways." });
  assert.equal(edited.status, 200, JSON.stringify(edited.data));
  assert.equal((await get("hq")).data.hq[p]?.instructions, "Old ways.");
  const row = (await get("agents")).data.find((a: any) => a.id === "legacy-hq");
  assert.equal(row?.botId, p);
});

test("the Memory tab's routes reach the bot's host plugin, and answer gracefully without it", async () => {
  const botId = "bot_routes00000";
  const without = await get(`bots/${botId}/memory?host=${host}`);
  assert.equal(without.status, 200, JSON.stringify(without.data));
  assert.equal(without.data.available, false);
  const mirrored = await post(`bots/${botId}/personality`, { host, personality: "Calm." });
  assert.equal(mirrored.status, 200, JSON.stringify(mirrored.data));
  assert.equal(mirrored.data.available, false);
  assert.equal((await get("hq")).data.hq[botId]?.instructions, "Calm.");
  assert.equal((await get(`bots/${botId}/memory?host=${host}`)).data.personality, "Calm.");

  const memory = fakeBotMemory();
  remote.plugins["bot-memory"] = memory.handler;
  try {
    const saved = await post(`bots/${botId}/memories`, { host, title: "Likes tea", category: "fact", content: "Earl Grey." });
    assert.equal(saved.status, 200, JSON.stringify(saved.data));
    assert.equal(remote.callsOf("invokePluginRpc").at(-1)!.args[0], "bot-memory");
    const read = await get(`bots/${botId}/memory?host=${host}`);
    assert.equal(read.data.available, true);
    assert.deepEqual(read.data.memories.map((m: any) => m.title), ["Likes tea"]);
    assert.equal(read.data.personality, "Calm.");
    const removed = await post(`bots/${botId}/memories/delete`, { host, key: saved.data.memory.key });
    assert.deepEqual(removed.data, { deleted: true });
    assert.equal((await get(`bots/..%2Fx/memory`)).status, 400);
    assert.equal(local.callsOf("invokePluginRpc").filter((c) => c.args[1] !== "bot.get" && c.args[2]?.botId === botId).length, 0);
  } finally {
    delete remote.plugins["bot-memory"];
  }
});
