import { test } from "node:test";
import assert from "node:assert/strict";
import { affectedKeys, workspaceSource } from "./commands";
import { dispatchPlan } from "./validate";
import { draft } from "../../.blood/engine";

function plan(input: Record<string, unknown>) {
  return dispatchPlan({ provider: "codex/gpt", prompt: "Build", ...input },
    [{ projectId: "app", path: "/repo/app" }],
    [{ provider: "codex/gpt", status: "available" }, { provider: "test", status: "unavailable" }],
    [{ workspaceId: "main", cwd: "/active" }]);
}
function source(values: Record<string, unknown>) {
  const { workspace } = plan({ projectId: "app", ...values });
  assert.notEqual(workspace.kind, "existing");
  return workspace.kind === "existing" ? null : workspaceSource(workspace);
}

test("dispatch plans use registered paths and create the corresponding SDK source", () => {
  assert.deepEqual(plan({ workspaceId: "main", cwd: "/ignored" }).workspace,
    { kind: "existing", workspaceId: "main", cwd: "/active" });
  assert.deepEqual(source({ path: "/ignored" }), { kind: "directory", path: "/repo/app" });
  assert.deepEqual(source({ branch: "feat/work", base: "origin/main" }),
    { kind: "worktree", cwd: "/repo/app", action: "branch-off", branchName: "feat/work", baseBranch: "origin/main" });
  assert.deepEqual(source({ pr: 120, prHead: "fix/checkout" }), {
    kind: "worktree", cwd: "/repo/app", action: "checkout", refName: "fix/checkout",
    checkoutSource: { kind: "change_request", forge: "github", number: 120 }, githubPrNumber: 120,
  });
  assert.equal(plan({ projectId: "app" }).agent.model, "gpt");
});
test("conflicting targets and untrusted branch or model inputs are refused before dispatch", () => {
  for (const extra of [
    { workspaceId: "main" }, { projectId: "absent" }, { base: "main" }, { branch: "fix..main" },
    { branch: "b.lock" }, { branch: "--force" }, { pr: -1 }, { pr: 2, branch: "branch" },
    { provider: "test" }, { provider: "wrong" }, { model: "conflicting" }, { pr: 4, prHead: "a b" },
  ]) assert.throws(() => source(extra));
  assert.throws(() => plan({ workspaceId: "main", branch: "new" }));
  assert.throws(() => plan({ workspaceId: "unknown" }));
});
test("the browser and server agree on a draft after switching host, PR and profile", () => {
  const request = draft<Record<string, unknown>>({
    form: { projectId: "app", branch: "stale", base: "main", pr: 123, mode: "unknown", thinking: "high", provider: "codex/gpt" },
    worktree: true, suggested: "first", thinking: ["high"], modes: ["ask"],
  });
  assert.deepEqual(request, { projectId: "app", pr: 123, provider: "codex/gpt", thinking: "high" });
  assert.deepEqual(plan(request).workspace, { kind: "pr", number: 123, cwd: "/repo/app" });
  assert.deepEqual(affectedKeys("workspace-archive", "id", ["one", "two"]), [
    "workspaces", "agents-unarchived", "agents", "permissions",
    "agent:one", "timeline:one:", "agent:two", "timeline:two:",
  ]);
});
