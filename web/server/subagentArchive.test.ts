import { test } from "node:test";
import assert from "node:assert/strict";
import { archiveFinishedSubagents, planArchive, type ArchiveClient } from "./subagentArchive";
import type { AgentRecord } from "./live/client";
import { HANDOFF_LABEL, ORCHESTRATED_LABEL, SUMMARY_LABEL } from "./agentPrompt";
import { FORK_LABEL } from "../src/forks/types";

test("archiving finished subagents leaves reply forks and background metadata helpers alone", () => {
  const child = (
    id: string,
    labels: Record<string, string> = {},
    extra: Record<string, unknown> = {},
  ) => ({
    id,
    status: "idle",
    workspaceId: "ws",
    labels: { "paseo.parent-agent-id": "main", ...labels },
    ...extra,
  });
  const plan = planArchive({
    parent: "main",
    agents: [
      { id: "main", status: "idle", workspaceId: "ws", labels: {} },
      child("helper-task"),
      child("fork-helper", { [FORK_LABEL]: "fork_1" }),
      child("summary-helper", { [SUMMARY_LABEL]: "true" }, { title: "Current work summary" }),
      child("legacy-summary", {}, { title: "Current work summary" }),
      child("internal-helper", {}, { internal: true }),
    ] as never,
    provider: () => [],
  });
  const all = [...plan.archive, ...plan.dismiss, ...plan.keep].map((c) => c.id);
  assert.ok(plan.archive.some((c) => c.id === "helper-task"), JSON.stringify(plan));
  assert.ok(!all.includes("fork-helper"), JSON.stringify(plan));
  assert.ok(!all.includes("summary-helper"), JSON.stringify(plan));
  assert.ok(!all.includes("legacy-summary"), JSON.stringify(plan));
  assert.ok(!all.includes("internal-helper"), JSON.stringify(plan));
});

const entry = (id: string, parent = "", status = "idle", workspaceId = "one", labels = {}): AgentRecord => ({
  id, workspaceId, status, labels: { ...(parent && { "paseo.parent-agent-id": parent }), ...labels },
} as AgentRecord);

test("archive ownership matches the crew across projects, independent handoffs, missing parents and cycles", () => {
  const asked: string[] = [];
  const plan = planArchive({
    parent: "root", serverId: "home",
    agents: [
      entry("deep", "worker"), entry("worker", "root"),
      entry("independent", "root", "idle", "two"),
      entry("other-thread", "independent", "idle", "two"),
      entry("linked", "root", "idle", "two", { [ORCHESTRATED_LABEL]: "true" }),
      entry("handoff", "root", "idle", "one", { [HANDOFF_LABEL]: "true" }),
      entry("orphan", "elsewhere"), entry("a", "b"), entry("b", "a"),
      entry("remote", "root", "idle", "one", { "paseo.parent-server-id": "far" }),
      entry("second", "root"), entry("root"),
    ],
    provider: id => {
      asked.push(id);
      return id === "deep" ? [
        { id: "p1", parentAgentId: id, status: "completed", description: "First" },
        { id: "p2", parentAgentId: id, status: "initializing" },
      ] : id === "root" ? [
        { id: "p3", parentAgentId: id, status: "canceled" },
        { id: "p4", parentAgentId: id, status: "failed" },
      ] : [];
    },
    hidden: s => s.id === "p4",
  });
  assert.deepEqual(asked, ["root", "deep", "worker", "linked", "second"]);
  assert.deepEqual(plan.archive.map(item => item.id), ["linked", "second"]);
  assert.deepEqual(plan.keep.map(item => item.id), ["p2", "deep", "worker"]);
  assert.deepEqual(plan.dismiss.map(item => [item.owner, item.id]), [["root", "p3"], ["deep", "p1"]]);
});

test("deep reverse-ordered trees have no recursion limit and are archived deepest first", () => {
  const agents = Array.from({ length: 6000 }, (_, i) => entry(String(i + 1), String(i)));
  agents.unshift(entry("0"));
  const input = { agents: agents.reverse(), parent: "0", provider: () => [] };
  const order = planArchive(input).archive;
  assert.equal(order.length, 6000);
  assert.ok(order.every((c, i) => c.id === String(6000 - i)));
  input.agents[0] = entry("6000", "5999", "running");
  const busy = planArchive(input);
  assert.equal(busy.archive.length, 0);
  assert.equal(busy.keep.length, 6000);
});

test("a late start, an ownership change or an unsuccessful read preserves that branch only", async () => {
  for (const kind of ["running", "moved", "read", "list", "failed"]) {
    const agents = [entry("root"), entry("a", "root"), entry("b", "a"), entry("safe", "root")];
    const archived: string[] = [];
    const client: ArchiveClient = {
      fetchAgents: async () => ({ entries: agents.map(agent => ({ agent })) }),
      fetchAgent: async id => {
        if (id === "b") {
          if (kind === "running") return { agent: entry("b", "a", "running") };
          if (kind === "moved") return { agent: entry("b", "other") };
          if (kind === "read") throw new Error("read failed");
        }
        return { agent: agents.find(a => a.id === id) };
      },
      listProviderSubagents: async id => id === "b" && kind === "list" ? { error: "not reachable" } : { subagents: [] },
      archiveAgent: async id => {
        if (id === "b" && kind === "failed") return { error: "archive failed" };
        archived.push(id);
      },
    };
    const report = await archiveFinishedSubagents({ client, host: "local", parent: "root" });
    assert.deepEqual(archived, ["safe"], kind);
    assert.ok(report.skipped.some(item => item.id === "a"), kind);
    assert.equal(report.failed.length, ["read", "failed"].includes(kind) ? 1 : 0);
  }
});
