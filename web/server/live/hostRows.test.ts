import { test } from "node:test";
import assert from "node:assert/strict";
import { archivedAgent, hostRows, ORCHESTRATED_LABEL } from "./hostRows";
import type { AgentRecord } from "./client";
import { FORK_LABEL } from "../../src/forks/types";
import { isArchived } from "../../src/types";

test("a closed agent is still shown; only archived ones are hidden", () => {
  assert.equal(archivedAgent({ id: "a", status: "closed" } as never), false);
  assert.equal(isArchived({ status: "closed" }), false);
  assert.equal(
    archivedAgent({
      id: "b",
      status: "closed",
      archivedAt: "2026-10-28",
    } as never),
    true,
  );
  assert.equal(isArchived({ status: "closed", archived: true }), true);
});

function rowsOf(...agents: AgentRecord[]) {
  return hostRows({
    serverId: "local",
    active: agents.map((agent) => ({ agent })),
    inactive: [],
    workspaces: [{ id: "ws", projectId: "p" }],
    projects: [],
  });
}

const worker: AgentRecord = {
  id: "worker",
  workspaceId: "ws",
  labels: { "paseo.parent-agent-id": "parent" },
  status: "idle",
  requiresAttention: true,
  attentionReason: "finished",
};

test("a worker without a live local parent stays visible and can be unread", () => {
  for (const parents of [
    [],
    [{ id: "parent", archivedAt: "2026-01-01" }],
    [{ id: "parent", internal: true }],
    [{ id: "parent", labels: { [FORK_LABEL]: "fork_1" } }],
  ]) {
    for (const marked of [false, true]) {
      const labels = { ...worker.labels, ...(marked ? { [ORCHESTRATED_LABEL]: "true" } : {}) };
      const rows = rowsOf({ ...worker, labels }, ...parents);
      assert.deepEqual(rows.agents.map((a) => a.id), ["worker"]);
      assert.equal(rows.agents[0].workspaceId, "ws");
      assert.equal(rows.agents[0].child, undefined);
      assert.equal(rows.agents[0].unread, true);
      assert.deepEqual(rows.workspaces.map((w) => w.workspaceId), ["ws"]);
    }
  }
});

test("a running orphan remains visible until its reply becomes unread", () => {
  const [row] = rowsOf({ ...worker, status: "running" }).agents;
  assert.equal(row.id, "worker");
  assert.equal(row.child, undefined);
  assert.equal(row.unread, false);
  assert.equal(rowsOf(worker).agents[0].unread, true);
});

test("cyclic parent labels cannot hide a whole chain or change the input records", () => {
  const parent = { id: "parent", workspaceId: "ws", labels: { "paseo.parent-agent-id": "worker" } };
  const child = { id: "child", workspaceId: "ws", labels: { "paseo.parent-agent-id": "worker" } };
  for (const rows of [rowsOf(child, worker, parent), rowsOf(parent, worker, child)]) {
    assert.deepEqual(rows.agents.map((a) => a.id), ["parent"]);
    assert.deepEqual(rows.agents[0].subagents?.map((s) => s.id).sort(), ["child", "worker"]);
    assert.equal(rows.agents[0].child, undefined);
  }
  assert.equal(parent.labels["paseo.parent-agent-id"], "worker");
  assert.equal(rowsOf({ ...worker, id: "parent" }).agents[0].unread, true);
});

test("a remote parent never links to a local agent with the same id", () => {
  const rows = rowsOf(
    { id: "parent", workspaceId: "ws" },
    { ...worker, labels: { ...worker.labels, "paseo.parent-server-id": "remote" } },
  );
  const row = rows.agents.find((a) => a.id === "worker");
  assert.ok(row?.unread);
  assert.equal(row.child, undefined);
});

test("a running child nests under its local parent even when that parent is an orphan", () => {
  for (const parent of [worker, { ...worker, labels: {} }]) {
    const child = { id: "child", workspaceId: "ws", labels: { "paseo.parent-agent-id": "worker" } };
    const rows = rowsOf({ ...child, status: "running" }, parent);
    assert.deepEqual(rows.agents.map((a) => a.id), ["worker"]);
    const [row] = rows.agents;
    assert.deepEqual(row.subagents?.map((s) => [s.id, s.parent]), [["child", undefined]]);
    assert.equal(row.subagentsRunning, true);
    assert.equal(row.unread, false);
    assert.equal(rowsOf({ ...child, status: "idle" }, parent).agents[0].unread, true);
  }
});

test("a fork's helper is never shown, counted as work, or asked about", () => {
  const main = { id: "main", status: "idle", workspaceId: "ws", labels: {} };
  const helper = {
    id: "helper",
    status: "running",
    workspaceId: "ws",
    labels: { [FORK_LABEL]: "fork_1", "paseo.parent-agent-id": "main" },
    pendingPermissions: [{ id: "p1", name: "Bash", kind: "tool" }],
  };
  const rows = hostRows({
    active: [{ agent: helper }, { agent: main }] as never,
    inactive: [],
    workspaces: [],
    projects: [],
  });
  assert.deepEqual(
    rows.agents.map((a: { id: string }) => a.id),
    ["main"],
  );
  assert.equal((rows.agents[0] as { subagentsRunning?: boolean }).subagentsRunning, undefined);
  assert.deepEqual(rows.permissions, []);
});

test("an orchestrated run's agents are their parent's subagents, worktrees and all", () => {
  const mark = { [ORCHESTRATED_LABEL]: "true" };
  const main = { id: "main", status: "idle", workspaceId: "ws-main", labels: {} };
  const orchestrator = {
    id: "orch",
    status: "running",
    workspaceId: "ws-orch",
    title: "Orchestrator",
    labels: { ...mark, "paseo.parent-agent-id": "main" },
  };
  const worker = {
    id: "worker",
    status: "running",
    workspaceId: "ws-worker",
    title: "Worker",
    labels: { ...mark, "paseo.parent-agent-id": "orch" },
  };
  // Unmarked, as a handoff is: another workspace keeps it a row of its own.
  const handoff = {
    id: "handoff",
    status: "idle",
    workspaceId: "ws-handoff",
    labels: { "paseo.parent-agent-id": "main" },
  };
  const ws = (id: string) => ({ id, projectId: "p", name: id });
  const rows = hostRows({
    active: [main, orchestrator, worker, handoff].map((agent) => ({ agent })) as never,
    inactive: [],
    workspaces: ["ws-main", "ws-orch", "ws-worker", "ws-handoff"].map(ws) as never,
    projects: [],
  });
  assert.deepEqual(
    rows.agents.map((a: { id: string }) => a.id).sort(),
    ["handoff", "main"],
  );
  const top = rows.agents.find((a: { id: string }) => a.id === "main") as {
    subagents?: { id: string; parent?: string }[];
    subagentsRunning?: boolean;
  };
  assert.deepEqual(
    top.subagents?.map((s) => [s.id, s.parent]),
    [
      ["orch", undefined],
      ["worker", "orch"],
    ],
  );
  assert.equal(top.subagentsRunning, true);
  assert.deepEqual(
    rows.workspaces.map((w: { workspaceId: string }) => w.workspaceId).sort(),
    ["ws-handoff", "ws-main"],
  );
});

test("current work summary and other background metadata helpers are hidden everywhere", async () => {
  const {
    agentItems,
    backgroundHelperAgent,
    unarchivedAgents,
  } = await import("./hostRows");
  const { SUMMARY_LABEL } = await import("../agentPrompt");

  const main = {
    id: "main",
    title: "Fix sidebar layout",
    status: "idle",
    workspaceId: "ws",
    labels: {},
  };
  const summaryChild = {
    id: "sum-1",
    title: "Current work summary",
    status: "running",
    workspaceId: "ws",
    labels: { [SUMMARY_LABEL]: "true", "paseo.parent-agent-id": "main" },
    pendingPermissions: [{ id: "p1", name: "Bash", kind: "tool" }],
  };
  const legacySummaryChild = {
    id: "sum-2",
    title: "Current work summary",
    status: "idle",
    workspaceId: "ws",
    labels: { "paseo.parent-agent-id": "main" },
  };
  const standaloneSummary = {
    id: "sum-3",
    title: "Current work summary",
    status: "running",
    workspaceId: "ws",
    labels: { [SUMMARY_LABEL]: "true" },
  };
  const titleHelper = {
    id: "title-1",
    title: "Agent task title",
    status: "running",
    workspaceId: "ws",
    labels: { [SUMMARY_LABEL]: "true", "paseo.parent-agent-id": "main" },
  };
  const internalDaemonHelper = {
    id: "internal-1",
    title: "Daemon internal job",
    internal: true,
    status: "running",
    workspaceId: "ws",
    labels: { "paseo.parent-agent-id": "main" },
  };
  const realSubagent = {
    id: "real-sub",
    title: "Explore codebase",
    status: "idle",
    workspaceId: "ws",
    labels: { "paseo.parent-agent-id": "main" },
  };

  assert.equal(backgroundHelperAgent(main as never), false);
  assert.equal(backgroundHelperAgent(realSubagent as never), false);
  assert.equal(backgroundHelperAgent(summaryChild as never), true);
  assert.equal(backgroundHelperAgent(legacySummaryChild as never), true);
  assert.equal(backgroundHelperAgent(titleHelper as never), true);
  assert.equal(backgroundHelperAgent(internalDaemonHelper as never), true);

  const entries = [
    main,
    summaryChild,
    legacySummaryChild,
    standaloneSummary,
    titleHelper,
    internalDaemonHelper,
    realSubagent,
  ].map((agent) => ({ agent }));

  const rows = hostRows({
    active: entries as never,
    inactive: [],
    workspaces: [{ id: "ws", projectId: "p", name: "ws" }] as never,
    projects: [],
    subagents: (id) =>
      id === "main"
        ? ([
            {
              id: "prov-sum",
              parentAgentId: "main",
              title: "Current work summary",
              status: "running",
            },
            {
              id: "prov-int",
              parentAgentId: "main",
              title: "Hidden internal",
              internal: true,
              status: "running",
            },
            {
              id: "prov-real",
              parentAgentId: "main",
              description: "Check tests",
              status: "completed",
            },
          ] as never)
        : [],
  });

  assert.deepEqual(
    rows.agents.map((a: { id: string }) => a.id),
    ["main"],
  );
  const top = rows.agents[0] as {
    subagents?: { id: string }[];
    subagentsRunning?: boolean;
  };
  assert.deepEqual(
    top.subagents?.map((s) => s.id),
    ["prov-real", "real-sub"],
  );
  assert.equal(top.subagentsRunning, undefined);
  assert.deepEqual(rows.permissions, []);

  assert.deepEqual(
    agentItems(entries as never).map((e) => e.id),
    ["main", "real-sub"],
  );
  const fetched = await unarchivedAgents({
    fetchAgents: async () => ({ entries }) as never,
  });
  assert.deepEqual(
    fetched.map((e) => e.agent.id),
    ["main", "real-sub"],
  );
});
