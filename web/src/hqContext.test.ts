import { test } from "node:test";
import assert from "node:assert/strict";
import { withProjectStatus, withoutProjectStatus } from "./hqContext";
import type { Agent } from "./types";

test("only HQ gets a project status snapshot, with no other project or transcript data", () => {
  const agent = {
    id: "lead",
    name: "HQ",
    projectId: "app",
    hq: true,
    status: "idle",
    cwd: "/private",
  } as Agent;
  const rows = [
    agent,
    { ...agent, hq: false, id: "worker", name: "Fix toolbar" },
    { ...agent, id: "foreign", projectId: "other", name: "Secret" },
  ];
  const prompt = "Who's working?";
  const message = withProjectStatus(prompt, rows, [{ agentId: "worker", kind: "question" }], "lead", "app");
  assert.match(message, /Fix toolbar.*question/);
  assert.doesNotMatch(message, /private|Secret|HQ/);
  assert.equal(withoutProjectStatus(message), prompt);
  assert.equal(withProjectStatus(prompt, rows, [], "worker", "app"), prompt);
  assert.equal(withProjectStatus(prompt, rows, [], "lead", "other"), prompt);
});
