import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { fleet, install, register, post, get } from "../fake-daemon";
import { HANDOFF_LABEL, BOT_LABEL, HQ_LABEL } from "../agentPrompt";
import { MOVE_LABEL, rankHosts } from "../../src/threadMove";

const { local, network } = fleet();
const remote = register(local, network, "srv_lab", "10.0.0.1:6767");
const busy = register(local, network, "srv_busy", "10.0.0.2:6767");
const offline = register(local, network, "srv_off", "10.0.0.3:6767", "offline");
const wrong = register(local, network, "srv_wrong", "10.0.0.4:6767");
const unavailable = register(local, network, "srv_nope", "10.0.0.5:6767");
const state = {
  head: "a".repeat(40),
  branch: "feature",
  files: ["?? extra"],
  digest: "approved",
};
let broken = false;
let stored = "";
for (const d of [local, remote, busy, wrong, unavailable, offline]) {
  const projectId = "project-" + d.serverId;
  d.addProject({ projectId, path: "/repo", name: "App" });
  d.addWorkspace({
    id: "ws",
    projectId,
    cwd: "/repo",
    remoteUrl:
      d === wrong
        ? "git@github.com:other/app.git"
        : "https://github.com/Acme/App.git",
  });
  d.plugins["thread-move"] = (method, b) => {
    assert.equal(method, "move.v1");
    if (b.op === "pending") return { value: null };
    if (b.op === "store") stored = b.history;
    if (b.op === "history") return { value: stored };
    if (b.op === "git") {
      assert.equal(b.repo, "acme/app");
      if (b.action === "inspect") return { value: state };
      if (b.action === "base") return { value: { present: true, heads: [] } };
      if (b.action === "export")
        return { value: { ...state, staged: "", unstaged: "", untracked: [] } };
      if (b.action === "import") return { value: { branch: "feature" } };
      if (b.action === "apply" && broken) throw Error("Dirty worktree");
      if (b.action === "apply") return { value: { ok: true } };
    }
    return { value: true };
  };
}
busy.addAgent({ id: "running", status: "running" });
unavailable.providers = [];
remote.plugins["host-stats"] = (name) =>
  name === "stats.cpu" ? { usagePercent: 12 } : { usedPercent: 34 };
local.addAgent({
  id: "thread",
  workspaceId: "ws",
  title: "Fix cards",
  thinkingOptionId: "high",
  currentModeId: "plan",
  featureValues: { fast: true },
  labels: { [HANDOFF_LABEL]: "bot_a", [BOT_LABEL]: "bot_a" },
});
local.pushTimeline("thread", { type: "user_message", text: "Fix cards" });
local.pushTimeline("thread", {
  type: "assistant_message",
  text: "Keep the icons",
});
local.pushTimeline("thread", { type: "reasoning", text: "private reasoning" });
let stop: () => void;
before(() => {
  stop = install(network);
});
after(() => {
  stop();
  setTimeout(() => process.exit(0), 50).unref();
});
const body = {
  agent: "thread",
  target: "srv_lab",
  projectId: "project-srv_lab",
  repo: "acme/app",
  provider: "claude",
  head: state.head,
  digest: state.digest,
  includeFiles: true,
  confirm: true,
};

test("preview matches GitHub origin across projects and ranks by availability, running turns then load", async () => {
  const r = await post("move-preview", { agent: "thread" });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const rows = r.data.choices;
  assert.deepEqual(
    rows.map((x: any) => x.serverId),
    ["srv_lab", "srv_busy", "srv_nope"],
  );
  assert.equal(rows[0].cpu, 12);
  assert.equal(rows[0].ram, 34);
  assert.equal(rows[1].running, 1);
  assert.match(rows[2].reason, /unavailable/);
  assert.equal(rankHosts([{ ...rows[0], cpu: 99 }, rows[0]])[0].cpu, 12);
  assert.equal(offline.callsOf("invokePluginRpc").length, 0);
  assert.equal(remote.workspaces.size, 1);
});
test("move preview accepts a worker only after its local parent is gone", async () => {
  local.addAgent({ id: "parent", workspaceId: "other" });
  local.addAgent({
    id: "worker",
    workspaceId: "ws",
    labels: { "paseo.parent-agent-id": "parent" },
  });
  const preview = () => post("move-preview", { agent: "worker" });
  assert.equal((await preview()).status, 400);
  local.touch("parent", { archivedAt: "2026-01-01" });
  assert.equal((await preview()).status, 200);
});

test("an unapproved, stale, ineligible or interrupted transfer never retires its source", async () => {
  for (const changes of [
    { confirm: false },
    { includeFiles: false },
    { digest: "changed" },
    { target: "srv_local" },
    { target: "srv_off" },
    { target: "srv_wrong" },
    { target: "srv_nope" },
  ])
    assert.equal(
      (await post("move-thread", { ...body, ...changes })).status,
      400,
    );
  for (const patch of [
    { status: "running" },
    { status: "idle", pendingPermissions: [{ id: "wait" }] },
    { pendingPermissions: [], labels: { [HQ_LABEL]: "project-srv_local" } },
  ]) {
    local.addAgent({ id: "blocked", workspaceId: "ws", ...patch });
    assert.equal(
      (await post("move-thread", { ...body, agent: "blocked" })).status,
      400,
    );
  }
  assert.equal(remote.callsOf("createWorkspace").length, 0);
  broken = true;
  const r = await post("move-thread", body);
  broken = false;
  assert.match(r.data.error, /Dirty worktree/);
  assert.equal(local.callsOf("archiveAgent").length, 0);
  assert.equal(remote.callsOf("createAgent").length, 0);
});
test("confirmed move preserves settings, worker identity and visible history, archiving only the original agent once", async () => {
  const [r, again] = (
    await Promise.all([post("move-thread", body), post("move-thread", body)])
  ).sort((a, b) => a.status - b.status);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(again.status, 400);
  const creation = remote.callsOf("createAgent")[0].args[0];
  assert.equal(creation.model, "opus");
  assert.equal(creation.modeId, "plan");
  assert.equal(creation.thinkingOptionId, "high");
  assert.equal(creation.title, "Fix cards");
  assert.deepEqual(creation.featureValues, { fast: true });
  assert.equal(creation.labels[HANDOFF_LABEL], "bot_a");
  assert.equal(creation.labels[BOT_LABEL], "bot_a");
  assert.ok(creation.labels[MOVE_LABEL]);
  assert.match(creation.initialPrompt, /Keep the icons/);
  assert.doesNotMatch(creation.initialPrompt, /private reasoning/);
  const context = await get(
    "move-context?agent=" + r.data.agentId + "&host=srv_lab&history=1",
  );
  assert.deepEqual(
    context.data.history.map((x: any) => x.kind),
    ["user", "assistant", "moved"],
  );
  assert.equal(context.data.history[2].to, "srv_lab");
  assert.equal(remote.callsOf("createAgent").length, 1);
  assert.equal(local.callsOf("archiveAgent").length, 1);
  assert.equal(local.callsOf("archiveWorkspace").length, 0);
});

test("an unverified replacement leaves the original unarchived", async () => {
  local.addAgent({ id: "verify", workspaceId: "ws" });
  remote.fail.fetchAgent = "No confirmation";
  try {
    const r = await post("move-thread", { ...body, agent: "verify" });
    assert.equal(r.status, 400);
    assert.match(r.data.error, /source is intact/);
    assert.equal(local.agents.get("verify")?.archivedAt, null);
  } finally {
    delete remote.fail.fetchAgent;
  }
});
