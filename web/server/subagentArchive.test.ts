import { test } from "node:test";
import assert from "node:assert/strict";
import { planArchive } from "./subagentArchive";
import { FORK_LABEL } from "../src/forks/types";
import { SUMMARY_LABEL } from "./agentPrompt";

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
