import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { fleet, get, install, post, register, sleep } from "../fake-daemon";
import { HANDOFF_LABEL, HQ_LABEL, SUMMARY_LABEL } from "../agentPrompt";

const { network, local } = fleet();
const host = "srv_remote";
const remote = register(local, network, host, "10.0.0.9:6767");
let uninstall: () => void;
before(() => {
  uninstall = install(network);
  for (const d of [local, remote]) d.addProject({ projectId: "app", path: "/repo" });
});
after(() => {
  uninstall();
  setTimeout(() => process.exit(0), 50).unref();
});

function setup(name: string, daemon = local, cwd = `/worktrees/${name}`) {
  const workspaceId = `ws-${name}`;
  const id = `a-${name}`;
  daemon.addWorkspace({ id: workspaceId, cwd, projectId: "app" });
  daemon.checkouts.set(cwd, { diffs: {}, status: { isDirty: false, aheadOfOrigin: 0 } });
  daemon.addAgent({ id, workspaceId, cwd });
  const body = {
    confirm: true, archiveEmptyWorkspace: true, workspaceId, expectedCwd: cwd,
    ...(daemon === remote ? { host } : {}),
  };
  return { id, workspaceId, cwd, body, archive: () => post(`agents/${id}/archive`, body) };
}

test("archiving the last session archives its worktree through Paseo and refreshes the workspace list", async () => {
  const w = setup("last");
  local.addAgent({ id: "old", cwd: w.cwd, workspaceId: w.workspaceId, archivedAt: "2026-01-01" });
  local.addAgent({ id: "helper", cwd: w.cwd, workspaceId: w.workspaceId, labels: { [SUMMARY_LABEL]: "true" } });
  local.addAgent({ id: "finished", cwd: w.cwd, workspaceId: w.workspaceId, labels: { "paseo.parent-agent-id": w.id } });
  const listed = async () => (await get("workspaces")).data.some((x: any) => x.workspaceId === w.workspaceId);
  assert.ok(await listed());
  const r = await w.archive();
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.workspaceCleanup, "archived");
  assert.ok(local.agents.get(w.id)?.archivedAt);
  assert.ok(!local.workspaces.has(w.workspaceId));
  assert.equal(await listed(), false);
});

test("idle, sleeping, running, failed, and pinned sessions keep their workspace", async () => {
  for (const status of ["idle", "closed", "running", "error", "hq", "handoff", "child"]) {
    const w = setup(status);
    const id = `peer-${status}`;
    local.addAgent({
      id, workspaceId: w.workspaceId, cwd: w.cwd,
      status: status === "child" ? "running" : ["hq", "handoff"].includes(status) ? "idle" : status,
      labels: status === "hq" ? { [HQ_LABEL]: "app" } :
        status === "handoff" ? { [HANDOFF_LABEL]: "true", "paseo.parent-agent-id": w.id } :
          status === "child" ? { "paseo.parent-agent-id": w.id } : {},
    });
    assert.equal((await w.archive()).data.workspaceCleanup, "in-use", status);
    assert.ok(local.workspaces.has(w.workspaceId));
    assert.ok(!local.agents.get(id)?.archivedAt);
  }
});

test("an unread child keeps its workspace when its parent is archived", async () => {
  const w = setup("unread");
  local.addAgent({
    id: "unread-worker", workspaceId: w.workspaceId, cwd: w.cwd,
    labels: { "paseo.parent-agent-id": w.id },
    requiresAttention: true, attentionReason: "finished",
  });
  assert.equal((await w.archive()).data.workspaceCleanup, "in-use");
  assert.ok(local.workspaces.has(w.workspaceId));
});

test("only the confirmed host and workspace are cleaned up, including a local checkout whose project stays registered", async () => {
  const here = setup("same");
  const there = setup("same", remote);
  assert.equal((await there.archive()).data.workspaceCleanup, "archived");
  assert.ok(local.workspaces.has(here.workspaceId));
  assert.ok(!local.agents.get(here.id)?.archivedAt);
  assert.ok(!remote.workspaces.has(there.workspaceId));
  const checkout = setup("checkout", local, "/repo");
  local.checkouts.delete(checkout.cwd);
  assert.equal((await checkout.archive()).data.workspaceCleanup, "archived");
  assert.ok(local.projects.has("app"));
});

test("an agent-only archive, moved workspace or mismatched agent never removes a workspace", async () => {
  const keep = setup("fresh");
  const result = await post(`agents/${keep.id}/archive`, { confirm: true });
  assert.equal(result.status, 200);
  assert.ok(local.workspaces.has(keep.workspaceId));
  const moved = setup("moved");
  local.workspaces.get(moved.workspaceId)!.workspaceDirectory = "/elsewhere";
  assert.equal((await moved.archive()).data.workspaceCleanup, "changed");
  const other = setup("other");
  assert.equal((await post(`agents/${other.id}/archive`, keep.body)).data.workspaceCleanup, "changed");
  for (const w of [keep, moved, other]) assert.ok(local.workspaces.has(w.workspaceId));
});

test("a refused or unconfirmed agent archive never starts cleanup", async () => {
  const w = setup("refused");
  for (const body of [{ ...w.body, confirm: false }, { ...w.body, expectedCwd: "" }]) {
    assert.equal((await post(`agents/${w.id}/archive`, body)).status, 400);
  }
  local.touch(w.id, { status: "running" });
  assert.equal((await w.archive()).status, 400);
  local.touch(w.id, { status: "idle" });
  local.fail.archiveAgent = "Agent refused";
  try {
    assert.equal((await w.archive()).status, 400);
  } finally {
    delete local.fail.archiveAgent;
  }
  assert.ok(!local.agents.get(w.id)?.archivedAt);
  assert.ok(local.workspaces.has(w.workspaceId));
});

test("keep worktrees with edits, unpushed commits or unknown checkout status", async () => {
  for (const reason of ["dirty", "unpushed", "unverified"]) {
    const w = setup(reason);
    if (reason === "unverified") local.checkouts.delete(w.cwd);
    else local.checkouts.get(w.cwd)!.status = { isDirty: reason === "dirty", aheadOfOrigin: reason === "unpushed" ? 1 : 0 };
    const r = await w.archive();
    assert.equal(r.data.workspaceCleanup, reason);
    assert.ok(local.agents.get(w.id)?.archivedAt);
    assert.ok(local.workspaces.has(w.workspaceId));
  }
});

test("cleanup failures leave the agent archived and never turn into a second agent archive", async () => {
  for (const method of ["fetchAgents", "fetchWorkspaces", "archiveWorkspace"]) {
    const w = setup(method);
    local.fail[method] = "Unable to reach daemon";
    try {
      const r = await w.archive();
      assert.equal(r.status, 200, JSON.stringify(r.data));
      assert.equal(r.data.workspaceCleanup, "failed");
      assert.ok(local.agents.get(w.id)?.archivedAt);
      assert.ok(local.workspaces.has(w.workspaceId));
    } finally {
      delete local.fail[method];
    }
  }
});

test("two simultaneous final archives issue a single workspace archive", async () => {
  const w = setup("together");
  local.addAgent({ id: "peer-final", workspaceId: w.workspaceId, cwd: w.cwd });
  local.delay.archiveWorkspace = 20;
  try {
    const results = await Promise.all([w.archive(), post("agents/peer-final/archive", w.body)]);
    assert.ok(results.every((r) => r.status === 200));
    assert.equal(local.callsOf("archiveWorkspace").filter((c) => c.args[0] === w.workspaceId).length, 1);
  } finally {
    delete local.delay.archiveWorkspace;
  }
});

test("a dispatch already creating a session in this workspace finishes before the empty check", async () => {
  const w = setup("dispatch");
  local.delay.createAgent = 50;
  try {
    const creating = post("dispatch", { workspaceId: w.workspaceId, provider: "claude", prompt: "Review this" });
    for (let i = 0; i < 100 && !local.callsOf("createAgent").some((c) => c.args[0].workspaceId === w.workspaceId); i++) await sleep(2);
    const [created, archived] = await Promise.all([creating, w.archive()]);
    assert.equal(created.status, 200, JSON.stringify(created.data));
    assert.equal(archived.data.workspaceCleanup, "in-use");
    assert.ok(local.workspaces.has(w.workspaceId));
    assert.ok(!local.agents.get(created.data.agentId)?.archivedAt);
  } finally {
    delete local.delay.createAgent;
  }
});

test("an agent appearing during the checkout read or on a later page prevents cleanup", async () => {
  const w = setup("later");
  for (let i = 0; i < 204; i++) local.addAgent({ id: `filler-${i}`, workspaceId: "another" });
  local.delay.getCheckoutStatus = 50;
  try {
    const archive = w.archive();
    for (let i = 0; i < 100 && !local.callsOf("getCheckoutStatus").some((c) => c.args[0] === w.cwd); i++) await sleep(2);
    local.addAgent({ id: "late", cwd: w.cwd, workspaceId: w.workspaceId, createdAt: "2020-01-01" });
    assert.equal((await archive).data.workspaceCleanup, "in-use");
    assert.ok(local.callsOf("fetchAgents").some((c) => c.args[0].page?.cursor));
    assert.ok(local.workspaces.has(w.workspaceId));
  } finally {
    delete local.delay.getCheckoutStatus;
  }
});
