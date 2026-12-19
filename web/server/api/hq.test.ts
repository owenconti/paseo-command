import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { fleet, get, install, post, register } from "../fake-daemon";
import { HANDOFF_LABEL, HQ_LABEL } from "../agentPrompt";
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

test("HQ opens once per host and project, stays in the checkout and survives renames", async () => {
  assert.equal((await post("hq", { projectId })).status, 400);
  assert.equal((await post("hq", { projectId, provider: "codex" })).status, 400);
  assert.equal(local.workspaces.size, 0);
  const opens = await Promise.all([
    post("hq", { projectId, provider: "claude" }),
    post("hq", { projectId, provider: "claude" }),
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
  assert.match(created.systemPrompt, /create_workspace/);
  assert.match(created.systemPrompt, /list_agents/);
  assert.ok(created.systemPrompt.includes(HANDOFF_LABEL));
  local.renameProject(projectId, "New name");
  assert.equal((await post("hq", { projectId, provider: "claude" })).data.agentId, agentId);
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
  assert.equal((await post("hq", { projectId: p, provider: "claude" })).data.agentId, replaced.data.agentId);
  const created = local.callsOf("createAgent").at(-1)!.args[0];
  assert.equal(created.model, "opus");
  assert.match(created.systemPrompt, /Prefer small changes/);
  assert.equal((await post("hq", { ...reset, confirm: true })).status, 400);
  local.touch(replaced.data.agentId, {
    createdAt: local.agents.get(agentId)!.createdAt,
    archivedAt: new Date().toISOString(),
  });
  const recovered = await post("hq", { projectId: p, provider: "claude" });
  assert.equal(recovered.status, 200, JSON.stringify(recovered.data));
  assert.notEqual(recovered.data.agentId, replaced.data.agentId);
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
  for (const present of [true, false]) {
    const rows = hostRows({
      projects: [{ projectId }],
      workspaces: [{ id: "w", projectId }],
      active: [{ agent: worker }, ...(present ? [{ agent: { ...hq, status: "idle" as const } }] : [])],
      inactive: [],
    });
    const row = rows.agents.find((a) => a.id === worker.id);
    assert.ok(row?.unread);
    assert.ok(!row.child);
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
    assert.equal((await post("hq", { projectId: p, provider: "claude" })).data.agentId, result.data.agentId);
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
  publish(host, "projects", [{ projectId: linked, name: "Linked" }]);
  const sentRes = await post(`agents/${data.agentId}/send`, { prompt: "Update?" });
  assert.equal(sentRes.status, 200, JSON.stringify(sentRes.data));
  const sentPrompt = local.callsOf("sendMessage").at(-1)!.args[1];
  assert.match(sentPrompt, /Remote worker/);
  assert.match(sentPrompt, /Linked/);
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
  const cfgAfterOne = await get("hq");
  assert.deepEqual(cfgAfterOne.data.hq[p]?.linkedProjects, [`${projectId}@${host}`]);
  assert.equal(cfgAfterOne.data.hq[p]?.instructions, "Keep specs sharp.");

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
  assert.equal(cfgAfterLast.data.hq[p], undefined);
});
