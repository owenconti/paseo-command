import { test } from "node:test";
import assert from "node:assert/strict";
import { archivedAgent } from "./hostRows";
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

test("a fork's helper is never shown, counted as work, or asked about", async () => {
  const { hostRows } = await import("./hostRows");
  const { FORK_LABEL } = await import("../../src/forks/types");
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

test("an orchestrated run's agents are their parent's subagents, worktrees and all", async () => {
  const { hostRows, ORCHESTRATED_LABEL } = await import("./hostRows");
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
