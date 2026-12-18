import { test } from "node:test";
import assert from "node:assert/strict";
import { activeAgents } from "./activeAgents";
import type { Agent } from "./types";

const agent = (over: Partial<Agent>): Agent => ({
  id: "a1",
  shortId: "a1",
  name: "Real task",
  provider: "claude/claude-sonnet-4-6",
  thinking: "auto",
  status: "idle",
  cwd: "/work",
  created: "just now",
  ...over,
});

test("activeAgents strips current work summary helpers from top-level agents and nested subagents", () => {
  const rows = activeAgents([
    agent({
      id: "main",
      name: "Implement tiling",
      subagents: [
        {
          id: "sum-1",
          name: "Current work summary",
          status: "running",
          source: "agent",
        },
        {
          id: "sum-2",
          name: "Agent task title",
          status: "idle",
          source: "agent",
        },
        {
          id: "sub-real",
          name: "Run tests",
          status: "idle",
          source: "provider",
        },
      ],
    }),
    agent({
      id: "only-summary",
      name: "Work on feature",
      subagents: [
        {
          id: "sum-3",
          name: "Current work summary",
          status: "idle",
          source: "agent",
        },
      ],
    }),
    agent({
      id: "standalone-summary",
      name: "Current work summary",
      status: "running",
    }),
  ]);

  assert.deepEqual(
    rows.map((r) => r.id),
    ["main", "only-summary"],
  );
  assert.deepEqual(
    rows[0].subagents?.map((s) => s.id),
    ["sub-real"],
  );
  assert.equal(rows[1].subagents, undefined);
});
