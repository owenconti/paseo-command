import { test } from "node:test";
import assert from "node:assert/strict";
import {
  activateTab,
  agentTabId,
  allOpenTabs,
  allPanes,
  closeTab,
  closeTools,
  computeGeometry,
  defaultLayout,
  dropTab,
  dropZoneForPoint,
  findPaneWithTab,
  forkTabId,
  openTab,
  parseStoredLayout,
  parseTabId,
  reconcileLayout,
  replaceTab,
  setSplitRatio,
  subagentTabId,
  toolTabId,
  totalTabs,
} from "./layout";

test("tab ID encoding round-trips agents, forks, subagents, and tools even with colons and pipes", () => {
  const a = agentTabId("remote:host|a:1");
  assert.deepEqual(parseTabId(a), { kind: "agent", agentId: "remote:host|a:1" });
  const f = forkTabId("remote|a1", "fork:42");
  assert.deepEqual(parseTabId(f), { kind: "fork", agentId: "remote|a1", forkId: "fork:42" });
  const s = subagentTabId("a1", "sub:7");
  assert.deepEqual(parseTabId(s), { kind: "subagent", agentId: "a1", subagentId: "sub:7" });
  assert.deepEqual(parseTabId(toolTabId("files")), { kind: "tool", tool: "files" });
  assert.deepEqual(parseTabId(toolTabId("terminal")), { kind: "tool", tool: "terminal" });
  assert.deepEqual(parseTabId(toolTabId("browser")), { kind: "tool", tool: "browser" });
  assert.equal(parseTabId("garbage"), null);
});

test("opening tools and forks from a single pane splits right, and additional tools stack in the tool pane", () => {
  const a1 = agentTabId("a1");
  const files = toolTabId("files");
  const term = toolTabId("terminal");
  const fork = forkTabId("a1", "f1");

  let layout = defaultLayout(a1);
  layout = openTab(layout, files, "tool");
  assert.equal(layout.root.type, "split");
  assert.equal(layout.root.dir, "row");
  assert.equal(allPanes(layout.root).length, 2);
  assert.equal(findPaneWithTab(layout.root, files)?.active, files);

  // Opening Terminal joins the existing Files tool pane instead of creating a third column.
  layout = openTab(layout, term, "tool");
  assert.equal(allPanes(layout.root).length, 2);
  const toolPane = findPaneWithTab(layout.root, term)!;
  assert.deepEqual(toolPane.tabs, [files, term]);
  assert.equal(toolPane.active, term);

  // Opening a fork when 2 panes exist joins the non-parent pane so the parent agent remains visible.
  layout = openTab(layout, fork, "fork");
  assert.equal(allPanes(layout.root).length, 2);
  assert.equal(findPaneWithTab(layout.root, fork)?.id, toolPane.id);
  assert.equal(findPaneWithTab(layout.root, a1)?.active, a1);
});

test("drag/drop splits in all four directions, stacks tabs, reorders within a pane, and prunes empty panes", () => {
  const a1 = agentTabId("a1");
  const a2 = agentTabId("a2");
  const files = toolTabId("files");
  const term = toolTabId("terminal");

  let layout = defaultLayout(a1);
  // Drop closed a2 to the right of p1 -> row split (a1 | a2)
  layout = dropTab(layout, a2, "p1", "right");
  assert.equal(layout.root.type, "split");
  assert.equal(layout.root.dir, "row");
  const [leftPane, rightPane] = allPanes(layout.root);
  assert.deepEqual(leftPane.tabs, [a1]);
  assert.deepEqual(rightPane.tabs, [a2]);

  // Drop closed Files to the bottom of rightPane -> col split (a2 / files)
  layout = dropTab(layout, files, rightPane.id, "bottom");
  assert.equal(allPanes(layout.root).length, 3);
  const filesPane = findPaneWithTab(layout.root, files)!;

  // Drop Terminal stacked in filesPane at index 0 -> [term, files]
  layout = dropTab(layout, term, filesPane.id, "center", 0);
  assert.deepEqual(findPaneWithTab(layout.root, term)!.tabs, [term, files]);
  assert.equal(findPaneWithTab(layout.root, term)!.active, term);

  // Reorder term after files inside the same pane
  layout = dropTab(layout, term, filesPane.id, "center", 2);
  assert.deepEqual(findPaneWithTab(layout.root, term)!.tabs, [files, term]);

  // Drag a2 from its 1-tab pane to the top of leftPane -> rightPane collapses, left side becomes (a2 / a1)
  layout = dropTab(layout, a2, leftPane.id, "top");
  assert.equal(allPanes(layout.root).length, 3);
  assert.equal(allOpenTabs(layout.root).size, 4);
  assert.equal(totalTabs(layout.root), 4);

  // Dropping the sole tab of a pane onto itself is a no-op
  const solePane = findPaneWithTab(layout.root, a1)!;
  const before = layout;
  layout = dropTab(layout, a1, solePane.id, "left");
  assert.equal(allPanes(layout.root).length, allPanes(before.root).length);
});

test("closeTab collapses empty panes, never closes the last tab, and closeTools removes all tools", () => {
  const a1 = agentTabId("a1");
  const files = toolTabId("files");
  const browser = toolTabId("browser");

  let layout = defaultLayout(a1);
  // Cannot close the sole remaining tab
  assert.equal(closeTab(layout, a1), layout);

  layout = openTab(layout, files, "tool");
  layout = openTab(layout, browser, "tool");
  assert.equal(totalTabs(layout.root), 3);

  layout = closeTools(layout);
  assert.equal(layout.root.type, "pane");
  assert.deepEqual(allPanes(layout.root)[0].tabs, [a1]);
});

test("replaceTab swaps a draft fork for the created fork in place", () => {
  const a1 = agentTabId("a1");
  const draft = forkTabId("a1", "draft");
  const created = forkTabId("a1", "f99");

  let layout = defaultLayout(a1);
  layout = openTab(layout, draft, "fork");
  const draftPane = findPaneWithTab(layout.root, draft)!;

  layout = replaceTab(layout, draft, created);
  assert.equal(findPaneWithTab(layout.root, draft), null);
  assert.equal(findPaneWithTab(layout.root, created)?.id, draftPane.id);
  assert.equal(findPaneWithTab(layout.root, created)?.active, created);
});

test("setSplitRatio clamps ratios and reconcileLayout prunes removed tabs cleanly", () => {
  const a1 = agentTabId("a1");
  const a2 = agentTabId("a2");
  let layout = dropTab(defaultLayout(a1), a2, "p1", "right");
  assert.equal(layout.root.type, "split");

  layout = setSplitRatio(layout, layout.root.id, 0.99);
  assert.equal(layout.root.type === "split" && layout.root.ratio, 0.85);
  layout = setSplitRatio(layout, layout.root.id, 0.02);
  assert.equal(layout.root.type === "split" && layout.root.ratio, 0.15);

  // Unchanged reconcile returns the exact same object reference (critical for React memo/effects)
  assert.strictEqual(reconcileLayout(layout, new Set([a1, a2]), a1), layout);

  // If a2 is archived, reconcile collapses back to single pane with a1
  layout = reconcileLayout(layout, new Set([a1]), a1);
  assert.equal(layout.root.type, "pane");
  assert.deepEqual(allPanes(layout.root)[0].tabs, [a1]);
  assert.strictEqual(reconcileLayout(layout, new Set([a1]), a1), layout);

  // If nothing in layout is valid, falls back to fallbackTab (and stays idempotent even if validTabs is empty)
  layout = reconcileLayout(layout, new Set([a2]), a2);
  assert.deepEqual(allPanes(layout.root)[0].tabs, [a2]);
  assert.strictEqual(reconcileLayout(layout, new Set(), a2), layout);
});

test("parseStoredLayout deduplicates tabs, rejects corrupt entries, and validates focus", () => {
  const a1 = agentTabId("a1");
  const files = toolTabId("files");
  const parsed = parseStoredLayout({
    focusedPane: "missing",
    root: {
      type: "split",
      id: "s1",
      dir: "row",
      ratio: 2,
      a: { type: "pane", id: "p1", tabs: [a1, "bad", a1], active: "bad" },
      b: { type: "pane", id: "p2", tabs: [a1, files], active: files },
    },
  });
  assert.ok(parsed);
  assert.equal(parsed.focusedPane, "p1");
  assert.equal(parsed.root.type, "split");
  assert.equal(parsed.root.ratio, 0.85);
  const [p1, p2] = allPanes(parsed.root);
  assert.deepEqual(p1.tabs, [a1]);
  assert.equal(p1.active, a1);
  assert.deepEqual(p2.tabs, [files]);
  assert.equal(p2.active, files);

  assert.equal(parseStoredLayout(null), null);
  assert.equal(parseStoredLayout({ root: { type: "pane", id: "p1", tabs: [] } }), null);
});

test("dropZoneForPoint maps center and edges accurately with corner tie-breaking", () => {
  const rect = { left: 100, top: 50, width: 400, height: 400 };
  assert.equal(dropZoneForPoint(rect, 300, 250), "center");
  assert.equal(dropZoneForPoint(rect, 120, 250), "left");
  assert.equal(dropZoneForPoint(rect, 480, 250), "right");
  assert.equal(dropZoneForPoint(rect, 300, 70), "top");
  assert.equal(dropZoneForPoint(rect, 300, 430), "bottom");
  // Near top-left corner, closer to top than left -> "top"
  assert.equal(dropZoneForPoint(rect, 150, 60), "top");
  // Near top-left corner, closer to left than top -> "left"
  assert.equal(dropZoneForPoint(rect, 110, 100), "left");
});

test("activateTab focuses the pane and switches its active tab", () => {
  const a1 = agentTabId("a1");
  const a2 = agentTabId("a2");
  let layout = openTab(defaultLayout(a1), a2, "active");
  assert.equal(allPanes(layout.root)[0].active, a2);
  layout = activateTab(layout, "p1", a1);
  assert.equal(allPanes(layout.root)[0].active, a1);
});

test("computeGeometry returns exact normalized boxes, dividers, and stable pane id ordering", () => {
  const a1 = agentTabId("a1");
  const a2 = agentTabId("a2");
  const files = toolTabId("files");
  let layout = dropTab(defaultLayout(a1), a2, "p1", "left"); // p2 on left, p1 on right
  const rightPane = findPaneWithTab(layout.root, a1)!;
  layout = dropTab(layout, files, rightPane.id, "bottom"); // right side split vertically

  const { panes, splits } = computeGeometry(layout.root);
  assert.equal(panes.length, 3);
  assert.equal(splits.length, 2);
  // Sorted stably by pane id (p1, p2, p3) regardless of left/right visual order
  assert.deepEqual(
    panes.map((p) => p.pane.id),
    ["p1", "p2", "p3"],
  );
  // Total normalized area equals 1
  const area = panes.reduce((sum, p) => sum + p.box.w * p.box.h, 0);
  assert.ok(Math.abs(area - 1) < 1e-9, `area=${area}`);
  const p2 = panes.find((p) => p.pane.id === "p2")!.box;
  assert.deepEqual(p2, { x: 0, y: 0, w: 0.5, h: 1 });
  const p1 = panes.find((p) => p.pane.id === "p1")!.box;
  assert.deepEqual(p1, { x: 0.5, y: 0, w: 0.5, h: 0.5 });
  const p3 = panes.find((p) => p.pane.id === "p3")!.box;
  assert.deepEqual(p3, { x: 0.5, y: 0.5, w: 0.5, h: 0.5 });
});
