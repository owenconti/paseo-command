import assert from "node:assert/strict";
import { test } from "node:test";
import { moveReason, rankHosts, type MoveChoice } from "./threadMove";
import type { Agent, Host, Workspace } from "./types";

test("a move requires a different live host with the same checkout, and never a pinned bot", () => {
  const a = { id: "a", status: "idle" } as Agent;
  const ws = { repo: "https://github.com/example/app" } as Workspace;
  const target = { host: "target", repo: "https://github.com/EXAMPLE/app" } as Workspace;
  const host: Host = { local: false, label: "Target", serverId: "target", status: "online" };
  assert.equal(moveReason(a, ws, [host], [ws, target]), undefined);
  assert.match(moveReason(a, ws, [host], [ws])!, /No other/);
  assert.match(moveReason(a, ws, [{ ...host, state: "stale" }], [target])!, /No other/);
  assert.match(moveReason(a, ws, [host], [{ ...target, stale: true }])!, /No other/);
  assert.match(moveReason({ ...a, hq: true }, ws, [host], [target])!, /Pinned/);
  assert.match(moveReason({ ...a, status: "running" }, ws, [host], [target])!, /finish/);
  assert.match(moveReason({ ...a, child: true }, ws, [host], [target])!, /main conversation/);
});

test("available hosts sort by active turns, then load, with locale order breaking ties", () => {
  const choice = (label: string, state: Partial<MoveChoice> = {}): MoveChoice =>
    ({ label, running: 0, projectId: "p", serverId: label, ...state });
  const list = [choice("Disabled", { reason: "unavailable" }), choice("Large", { running: 1 }),
    choice("Unknown"), choice("Fast", { cpu: 0, ram: 80 }), choice("Average", { cpu: 50, ram: 50 })];
  assert.deepEqual(rankHosts(list).map(row => row.label), ["Fast", "Average", "Unknown", "Large", "Disabled"]);
});
