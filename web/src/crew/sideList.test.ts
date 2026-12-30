import assert from "node:assert/strict";
import { test } from "node:test";
import { workspaceSummary, groupItems, type SideItem } from "./sideList";
import { thenChoices, validThen } from "./sideStore";

const local = { key: "local", name: "Local", local: true };
const lab = { key: "srv", name: "diagonal-lab-1", local: false };
const item = (key: string, o: Partial<SideItem> = {}): SideItem => ({ key, state: "idle", host: local, order: 0, ...o });
const items: SideItem[] = [
  item("a", { order: 0, project: { key: "p1", name: "diagonal-hq/diagonal" }, prompted: "2026-11-20T09:00:00Z" }),
  item("b", { order: 1, project: { key: "p2", name: "paseo-command" }, state: "running", prompted: "2026-11-20T11:00:00Z" }),
  item("c", { order: 2, host: lab, project: { key: "p3", name: "Diagonal-HQ/diagonal" }, state: "approval", prompted: "2026-11-20T10:00:00Z" }),
  item("d", { order: 3, host: lab, created: "2026-11-19T00:00:00Z" }),
];
const shape = (g: ReturnType<typeof groupItems>) => g.map((x) => [x.label, x.items.map((i) => i.key)]);

test("by project, one group per name across hosts, by name; the last prompt first", () => {
  assert.deepEqual(shape(groupItems(items, "project", "recent")), [
    ["diagonal-hq/diagonal", ["c", "a"]],
    ["paseo-command", ["b"]],
    ["Without a project", ["d"]],
  ]);
  assert.deepEqual(shape(groupItems(items, "project", "created"))[0], ["diagonal-hq/diagonal", ["a", "c"]]);
});

test("by status, needing you first; by host in the map's order; or not at all", () => {
  assert.deepEqual(shape(groupItems(items, "status", "recent")), [
    ["Needs you", ["c"]],
    ["Working", ["b"]],
    ["Idle", ["a", "d"]],
  ]);
  assert.deepEqual(shape(groupItems(items, "host", "created")), [
    ["Local", ["a", "b"]],
    ["diagonal-lab-1", ["c", "d"]],
  ]);
  assert.deepEqual(shape(groupItems(items, "none", "recent")), [["", ["b", "c", "a", "d"]]]);
});

const shape2 = (g: ReturnType<typeof groupItems>) =>
  g.map((x) => [x.label, x.groups ? x.groups.map((y) => [y.key, y.label, y.items.map((i) => i.key)]) : x.items.map((i) => i.key)]);

test("host then project: each host's projects by name, Without a project last, agents sorted inside", () => {
  const more = [...items, item("e", { order: 4, host: lab, project: { key: "p3", name: "Diagonal-HQ/diagonal" }, prompted: "2026-11-20T12:00:00Z" })];
  const groups = groupItems(more, "host", "recent", "project");
  assert.deepEqual(shape2(groups), [
    [
      "Local",
      [
        ["host:local|project:diagonal-hq/diagonal", "diagonal-hq/diagonal", ["a"]],
        ["host:local|project:paseo-command", "paseo-command", ["b"]],
      ],
    ],
    [
      "diagonal-lab-1",
      [
        ["host:srv|project:diagonal-hq/diagonal", "Diagonal-HQ/diagonal", ["e", "c"]],
        ["host:srv|project:", "Without a project", ["d"]],
      ],
    ],
  ]);
  // The outer group keeps all its agents, in its inner groups' order; its key stays the one-level key.
  assert.deepEqual(groups[1].key, "host:srv");
  assert.deepEqual(groups[1].items.map((i) => i.key), ["e", "c", "d"]);
});

test("status then host: needing you first, hosts in the map's order; project then status", () => {
  assert.deepEqual(shape2(groupItems(items, "status", "created", "host")), [
    ["Needs you", [["status:needs|host:srv", "diagonal-lab-1", ["c"]]]],
    ["Working", [["status:running|host:local", "Local", ["b"]]]],
    [
      "Idle",
      [
        ["status:idle|host:local", "Local", ["a"]],
        ["status:idle|host:srv", "diagonal-lab-1", ["d"]],
      ],
    ],
  ]);
  assert.deepEqual(shape2(groupItems(items, "project", "recent", "status"))[0], [
    "diagonal-hq/diagonal",
    [
      ["project:diagonal-hq/diagonal|status:needs", "Needs you", ["c"]],
      ["project:diagonal-hq/diagonal|status:idle", "Idle", ["a"]],
    ],
  ]);
});

test("then by none, or the same as group by, is one level as before", () => {
  assert.deepEqual(groupItems(items, "project", "recent", "none"), groupItems(items, "project", "recent"));
  assert.deepEqual(groupItems(items, "host", "recent", "host"), groupItems(items, "host", "recent"));
  assert.deepEqual(groupItems(items, "none", "recent", "host"), groupItems(items, "none", "recent"));
});

test("Then by is never Group by, and none under none", () => {
  assert.equal(validThen("host", "host"), "none");
  assert.equal(validThen("none", "project"), "none");
  assert.equal(validThen("host", "project"), "project");
  assert.deepEqual(thenChoices("host").map((o) => o.value), ["none", "project", "status"]);
  assert.deepEqual(thenChoices("none"), []);
});

test("workspace status uses the most urgent agent, with the last prompt or activity across all agents", () => {
  const early = "2026-11-19T00:00:00Z";
  const late = "2026-11-21T00:00:00Z";
  const members = [
    item("1", { state: "offline" }), item("2"), item("3", { state: "running", active: late }),
    item("4", { state: "done", prompted: early }), item("5", { state: "question" }),
  ];
  assert.deepEqual(workspaceSummary(members), { state: "question", prompted: late });
  assert.deepEqual(members.map((_, i) => workspaceSummary(members.slice(0, i + 1)).state), ["offline", "idle", "running", "done", "question"]);
  assert.deepEqual(workspaceSummary([], early), { state: "idle", prompted: early });
  const workspaces = [item("one", { created: early, ...workspaceSummary([], early) }), item("two", { created: late, ...workspaceSummary(members) })];
  assert.deepEqual(shape(groupItems(workspaces, "none", "recent")), [["", ["two", "one"]]]);
  assert.deepEqual(shape(groupItems(workspaces, "none", "created")), [["", ["one", "two"]]]);
});
