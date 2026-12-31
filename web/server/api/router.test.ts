import assert from "node:assert/strict";
import test from "node:test";
import { route } from "../../.blood/engine";
import { AGENT_COMMANDS, MAX_PROMPT } from "./validate";

type Route = { service: string; action: string; subject: string; arg: string; limit: number; code: number };
const plan = (method: string, path: string, options = {}) =>
  route<Route>({ method, path: "/api/" + path, json: method === "POST", ...options });

test("the production Blood router has a handler for every desktop read and action", () => {
  const reads = [
    "live", "move-context", "asks", "probe", "visual", "hosts", "agents", "projects", "workspaces", "permissions",
    "providers", "profiles", "terminals", "workspace-url", "changes", "usage", "pull-request", "merge-queue",
    "forks", "linear-issue", "folders", "workspace-labels", "status", "providers/claude/models", "profiles/editor",
    "profiles/features", "drafts/commands", "drafts/files", "drafts/prs", "files/tree", "files/read", "files/all",
    "files/changed", "files/version", "files/image", "attachments/image", "agents/a/live", "agents/a/timeline",
    "agents/a/commands", "agents/a/config", "agents/a/files", "agents/a/github", "agents/a/subagents/c/timeline",
    "agents/a/forks", "agents/a",
  ];
  const writes = [
    "providers/refresh", "move-preview", "move-thread", "move-context", "dispatch", "hq", "captures/c/send",
    "captures/c/tidy", "profiles", "terminals/create", "terminals/kill", "files/write", "projects/add", "projects/clone",
    "projects/create-folder", "projects/p/rename", "projects/p/remove", "workspaces/w/archive", "workspaces/w/labels",
    "workspaces/w/rename", "agents/a/asks", "agents/a/forks", "forks/f/conclude", "forks/f/close", "forks/f/reopen",
    "forks/f/sent", "forks/f/rename", "agents/a/subagents/archive", "agents/a/open",
    ...AGENT_COMMANDS.map(name => "agents/a/" + name),
  ];
  for (const path of reads) {
    assert.equal(plan("GET", path).service, "read", path);
    assert.equal(plan("GET", path).limit, 0);
  }
  for (const path of writes) {
    const write = plan("POST", path);
    assert.equal(write.service, "write", path);
    assert.equal(write.limit, ["agents/a/send", "dispatch"].includes(path) ? 30 * 1024 * 1024
      : path === "files/write" ? 8 * 1024 * 1024 : MAX_PROMPT * 4 + 16000);
    assert.equal(plan("POST", path, { json: false }).code, 415);
  }
  assert.equal(plan("POST", "agents/a/upload", { json: false, binary: true }).service, "upload");
  assert.equal(plan("POST", "agents/a/upload").code, 415);
});

test("settings and independent integrations keep their own body budgets and method rules", () => {
  for (const [path, limit] of [["settings", 24000], ["presets", 2 * 1024 * 1024], ["tailnet", 1024], ["secrets", 12000]] as const) {
    assert.equal(plan("GET", path).service, "settings");
    assert.equal(plan("POST", path).limit, limit);
    assert.equal(plan("GET", path, { query: true }).code, 400);
    assert.equal(plan("DELETE", path).code, 405);
  }
  for (const path of ["github/q/viewer", "activity", "activity/m/read", "glance", "linear/avatar", "captures/abc"])
    assert.equal(plan("GET", path).service, path.split("/")[0]);
  assert.equal(plan("POST", "tailnet", { remote: true }).code, 403);
  assert.equal(plan("POST", "bots/id/memories/delete").limit, 96 * 1024);
  assert.equal(plan("DELETE", "bots/id/memories/key").arg, "key");
  assert.equal(plan("POST", "agents/a/unknown").code, 404);
  assert.equal(plan("GET", "agents/a/subagents/x/timeline").arg, "x");
  assert.equal(plan("GET", "files/write").code, 404);
});
