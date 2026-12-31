import { test } from "node:test";
import assert from "node:assert/strict";
import { newName, workspaceArchiveCommand, workspaceLabelCommand, workspaceRenameCommand } from "./validate";

const directory = [{ workspaceId: "ws", cwd: "/work/Example project" }];

test("a workspace archive must still name the same active directory and have confirmation", () => {
  const good = { confirm: true, expectedCwd: directory[0].cwd };
  assert.deepEqual(workspaceArchiveCommand("ws", good, directory), directory[0]);
  assert.throws(() => workspaceArchiveCommand("ws", { ...good, confirm: "true" }, directory), /confirmation/);
  assert.throws(() => workspaceArchiveCommand("ws", good, []), /no longer active/);
  assert.throws(() => workspaceArchiveCommand("ws", { ...good, expectedCwd: "/changed" }, directory), /directory changed/);
  assert.throws(() => workspaceArchiveCommand("ws", { ...good, expectedCwd: false }, directory), /Invalid workspace/);
});

test("renames and labels share the desktop's whitespace and UTF-16 conventions", () => {
  assert.equal(newName(" \tFirst \n   fix \u00a0 today 🪁 "), "First fix today 🪁");
  assert.equal(newName("🪁".repeat(100)).length, 200);
  assert.throws(() => newName("🪁".repeat(101)), /200 characters/);
  assert.throws(() => newName("one\u0000two"), /Invalid name/);
  assert.throws(() => newName("\n\t"), /empty/);
  assert.throws(() => workspaceRenameCommand("old", { name: "New" }, directory), /no longer active/);
  assert.deepEqual(workspaceRenameCommand("ws", { name: "\nNew code " }, directory), { workspaceId: "ws", title: "New code" });
  const label = { name: "Review Soon", color: "pink" };
  const change = (input: Record<string, unknown>) => workspaceLabelCommand("ws", input, directory, [label]);
  assert.deepEqual(change({ name: "review   SOON", assigned: false, color: "orange" }),
    { workspaceId: "ws", assigned: false, label });
  assert.deepEqual(change({ name: " triage ", assigned: true }).label, { name: "triage", color: "violet" });
  assert.throws(() => change({ name: "triage" }), /Invalid assigned/);
  assert.throws(() => change({ name: "future", assigned: true, color: "unknown" }), /colour/);
  assert.throws(() => change({ name: "🪁".repeat(21), assigned: true }), /Invalid label/);
});
