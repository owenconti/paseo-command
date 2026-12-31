import { test } from "node:test";
import assert from "node:assert/strict";
import {
  workspacePrimaryTab,
  activeTabInFocusedPane,
  activateTab,
  agentTabId,
  allOpenTabs,
  allPanes,
  closeTab,
  closeTools,
  computeGeometry,
  cycleTab,
  defaultLayout,
  draftTabId,
  dropTab,
  dropZoneForPoint,
  findPaneWithTab,
  forkTabId,
  hideTools,
  hideToolTab,
  openTab,
  parseStoredLayout,
  parseTabId,
  reconcileLayout,
  replaceTab,
  botSettingsTabId,
  memoryTabId,
  setSplitRatio,
  toolTabId,
  totalTabs,
} from "./layout";

test("tab ID encoding round-trips agents, forks, and tools even with colons and pipes", () => {
  const a = agentTabId("remote:host|a:1");
  assert.deepEqual(parseTabId(a), { kind: "agent", agentId: "remote:host|a:1" });
  const f = forkTabId("remote|a1", "fork:42");
  assert.deepEqual(parseTabId(f), { kind: "fork", agentId: "remote|a1", forkId: "fork:42" });
  assert.deepEqual(parseTabId(toolTabId("files")), { kind: "tool", tool: "files" });
  assert.deepEqual(parseTabId(toolTabId("terminal")), { kind: "tool", tool: "terminal" });
  assert.deepEqual(parseTabId(toolTabId("browser")), { kind: "tool", tool: "browser" });
  // The old Roster tab is a sidebar now: a stored "roster" tab is no tab.
  assert.equal(parseTabId("roster"), null);
  assert.deepEqual(parseTabId(memoryTabId()), { kind: "memory" });
  assert.deepEqual(parseTabId(botSettingsTabId()), { kind: "settings" });
  assert.deepEqual(parseTabId(draftTabId("d:1")), { kind: "draft", draftId: "d:1" });
  assert.equal(parseTabId("garbage"), null);
});

test("opening tools and forks pops them out of a unified single pane into a side split, and additional tools stack in the tool pane", () => {
  const a1 = agentTabId("a1");
  const files = toolTabId("files");
  const term = toolTabId("terminal");
  const fork = forkTabId("a1", "f1");

  // All available workspace tabs start together in one pane's tab bar.
  let layout = defaultLayout(a1, [a1, fork, files, term]);
  assert.equal(allPanes(layout.root).length, 1);
  assert.deepEqual(allPanes(layout.root)[0].tabs, [a1, fork, files, term]);

  // Opening Files via tool shortcut pops Files out of p1 into a right split.
  layout = openTab(layout, files, "tool");
  assert.equal(layout.root.type, "split");
  assert.equal(layout.root.dir, "row");
  assert.equal(allPanes(layout.root).length, 2);
  assert.equal(findPaneWithTab(layout.root, files)?.active, files);
  assert.deepEqual(findPaneWithTab(layout.root, a1)?.tabs, [a1, fork, term]);

  // Opening Terminal pops Terminal into the existing Files tool pane instead of creating a third column.
  layout = openTab(layout, term, "tool");
  assert.equal(allPanes(layout.root).length, 2);
  const toolPane = findPaneWithTab(layout.root, term)!;
  assert.deepEqual(toolPane.tabs, [files, term]);
  assert.equal(toolPane.active, term);

  // Opening the fork pops it out of p1 into the non-parent pane so a1 stays visible beside it.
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

  let layout = defaultLayout(a1, [a1, a2, files, term]);
  // Drag a2 from p1 onto the right edge of p1 -> row split (p1:[a1,files,term] | p2:[a2])
  layout = dropTab(layout, a2, "p1", "right");
  assert.equal(layout.root.type, "split");
  assert.equal(layout.root.dir, "row");
  const [leftPane, rightPane] = allPanes(layout.root);
  assert.deepEqual(leftPane.tabs, [a1, files, term]);
  assert.deepEqual(rightPane.tabs, [a2]);

  // Drag Files to the bottom of rightPane -> col split (a2 / files)
  layout = dropTab(layout, files, rightPane.id, "bottom");
  assert.equal(allPanes(layout.root).length, 3);
  const filesPane = findPaneWithTab(layout.root, files)!;

  // Drag Terminal stacked into filesPane at index 0 -> [term, files]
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

test("closeTab tracks closed tabs (never closing the last), while hideToolTab & hideTools dock tool splits back without closing", () => {
  const a1 = agentTabId("a1");
  const files = toolTabId("files");
  const browser = toolTabId("browser");

  let layout = defaultLayout(a1);
  // Cannot close the sole remaining tab
  assert.equal(closeTab(layout, a1), layout);

  layout = defaultLayout(a1, [a1, files, browser]);
  layout = openTab(layout, files, "tool");
  layout = openTab(layout, browser, "tool");
  assert.equal(allPanes(layout.root).length, 2);

  // hideToolTab docks Browser back into p1 without closing it
  layout = hideToolTab(layout, browser);
  assert.equal(findPaneWithTab(layout.root, browser)?.id, "p1");
  assert.equal(layout.closed, undefined);

  // hideTools docks remaining Files back into p1 and collapses the tool split
  layout = hideTools(layout);
  assert.equal(allPanes(layout.root).length, 1);
  assert.deepEqual(allPanes(layout.root)[0].tabs, [a1, browser, files]);
  assert.equal(allPanes(layout.root)[0].active, a1);

  // closeTab records the closed tab so reopen/reconcile know it was explicitly dismissed
  layout = closeTab(layout, browser);
  assert.deepEqual(layout.closed, [browser]);
  assert.equal(findPaneWithTab(layout.root, browser), null);

  // closeTools moves remaining tools into closed
  layout = closeTools(layout);
  assert.deepEqual(allPanes(layout.root)[0].tabs, [a1]);
  assert.deepEqual(layout.closed, [browser, files]);

  // Reopening removes it from closed
  layout = openTab(layout, browser, "tool");
  assert.deepEqual(layout.closed, [files]);

  // Closing a New agent draft tab discards it instead of piling up in closed
  const draft = draftTabId("new-1");
  layout = dropTab(layout, draft, "p1", "center");
  assert.equal(findPaneWithTab(layout.root, draft)?.active, draft);
  layout = closeTab(layout, draft);
  assert.equal(findPaneWithTab(layout.root, draft), null);
  assert.deepEqual(layout.closed, [files]);
});

test("replaceTab swaps a draft fork for the created fork in place", () => {
  const a1 = agentTabId("a1");
  const draft = forkTabId("a1", "draft");
  const created = forkTabId("a1", "f99");

  let layout = defaultLayout(a1, [a1, draft]);
  layout = openTab(layout, draft, "fork");
  const draftPane = findPaneWithTab(layout.root, draft)!;

  layout = replaceTab(layout, draft, created);
  assert.equal(findPaneWithTab(layout.root, draft), null);
  assert.equal(findPaneWithTab(layout.root, created)?.id, draftPane.id);
  assert.equal(findPaneWithTab(layout.root, created)?.active, created);
});

test("setSplitRatio clamps ratios and reconcileLayout prunes stale tabs, surfaces new tabs, and respects closed tabs", () => {
  const a1 = agentTabId("a1");
  const a2 = agentTabId("a2");
  const a3 = agentTabId("a3");
  const files = toolTabId("files");
  let layout = dropTab(defaultLayout(a1, [a1, a2, files]), a2, "p1", "right");
  assert.equal(layout.root.type, "split");

  layout = setSplitRatio(layout, layout.root.id, 0.99);
  assert.equal(layout.root.type === "split" && layout.root.ratio, 0.85);
  layout = setSplitRatio(layout, layout.root.id, 0.02);
  assert.equal(layout.root.type === "split" && layout.root.ratio, 0.15);

  // Unchanged reconcile returns the exact same object reference (critical for React memo/effects)
  assert.strictEqual(reconcileLayout(layout, [a1, a2, files], a1), layout);

  // Newly available tab (a3) is surfaced automatically as an inactive tab in the focused pane
  const withNew = reconcileLayout(layout, [a1, a2, a3, files], a1);
  assert.deepEqual(findPaneWithTab(withNew.root, a2)?.tabs, [a2, a3]);
  assert.equal(findPaneWithTab(withNew.root, a2)?.active, a2);
  assert.equal(findPaneWithTab(withNew.root, a1)?.active, a1);

  // Explicitly closed tab is NOT re-added by reconcileLayout
  const closedFiles = closeTab(withNew, files);
  assert.strictEqual(reconcileLayout(closedFiles, [a1, a2, a3, files], a1), closedFiles);

  // If a2 is archived, reconcile collapses back cleanly
  const pruned = reconcileLayout(layout, [a1, files], a1);
  assert.equal(pruned.root.type, "pane");
  assert.deepEqual(allPanes(pruned.root)[0].tabs, [a1, files]);
  assert.strictEqual(reconcileLayout(pruned, [a1, files], a1), pruned);

  // If nothing in layout is valid, falls back cleanly and stays idempotent even if availableTabs is empty
  const fallback = reconcileLayout(pruned, [a2], a2);
  assert.deepEqual(allPanes(fallback.root)[0].tabs, [a2]);
  assert.strictEqual(reconcileLayout(fallback, [], a2), fallback);
});

test("saved subagent tabs disappear from panes and closed tabs without losing the rest of the layout", () => {
  const parent = agentTabId("a1");
  const files = toolTabId("files");
  const old = defaultLayout(parent, [parent, "subagent:a1:one", "subagent:a1:two"]);
  const split = dropTab(old, "subagent:a1:two", "p1", "right");
  assert.deepEqual(parseStoredLayout({ ...split, closed: [files, "subagent:a1:three"] }), {
    ...defaultLayout(parent),
    closed: [files],
  });
});

test("parseStoredLayout deduplicates tabs across root and closed, rejects corrupt entries, and validates focus", () => {
  const a1 = agentTabId("a1");
  const files = toolTabId("files");
  const term = toolTabId("terminal");
  const parsed = parseStoredLayout({
    focusedPane: "missing",
    closed: [a1, term, "bad", term],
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
  assert.deepEqual(parsed.closed, [term]);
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
  assert.equal(dropZoneForPoint(rect, 150, 60), "top");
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
  let layout = dropTab(defaultLayout(a1), a2, "p1", "left");
  const rightPane = findPaneWithTab(layout.root, a1)!;
  layout = dropTab(layout, files, rightPane.id, "bottom");

  const { panes, splits } = computeGeometry(layout.root);
  assert.equal(panes.length, 3);
  assert.equal(splits.length, 2);
  assert.deepEqual(
    panes.map((p) => p.pane.id),
    ["p1", "p2", "p3"],
  );
  const area = panes.reduce((sum, p) => sum + p.box.w * p.box.h, 0);
  assert.ok(Math.abs(area - 1) < 1e-9, `area=${area}`);
  assert.deepEqual(panes.find((p) => p.pane.id === "p2")!.box, { x: 0, y: 0, w: 0.5, h: 1 });
  assert.deepEqual(panes.find((p) => p.pane.id === "p1")!.box, { x: 0.5, y: 0, w: 0.5, h: 0.5 });
  assert.deepEqual(panes.find((p) => p.pane.id === "p3")!.box, { x: 0.5, y: 0.5, w: 0.5, h: 0.5 });
});

test("cycleTab rotates forward and backward within the focused pane, wrapping around, and falls back across panes for single-tab splits", () => {
  const a1 = agentTabId("a1");
  const files = toolTabId("files");
  const term = toolTabId("terminal");
  const browser = toolTabId("browser");

  // Single pane with 1 tab is a no-op (preserving identity).
  const single = defaultLayout(a1);
  assert.equal(cycleTab(single, 1), single);
  assert.equal(cycleTab(single, -1), single);

  // Single pane with multiple tabs rotates forward and wraps around.
  let layout = defaultLayout(a1, [a1, files, term, browser]);
  layout = cycleTab(layout, 1);
  assert.equal(allPanes(layout.root)[0].active, files);
  layout = cycleTab(layout, 1);
  assert.equal(allPanes(layout.root)[0].active, term);
  layout = cycleTab(layout, 1);
  assert.equal(allPanes(layout.root)[0].active, browser);
  layout = cycleTab(layout, 1);
  assert.equal(allPanes(layout.root)[0].active, a1);

  // Backward rotation wraps from first tab to last tab.
  layout = cycleTab(layout, -1);
  assert.equal(allPanes(layout.root)[0].active, browser);
  layout = cycleTab(layout, -1);
  assert.equal(allPanes(layout.root)[0].active, term);

  // Split with two single-tab panes: rotating cycles focus between the panes.
  let split = dropTab(defaultLayout(a1, [a1, files]), files, "p1", "right");
  const [left, right] = allPanes(split.root);
  assert.equal(split.focusedPane, right.id);
  split = cycleTab(split, 1);
  assert.equal(split.focusedPane, left.id);
  split = cycleTab(split, 1);
  assert.equal(split.focusedPane, right.id);

  // Multi-tab focused pane alongside a split pane stays within the focused pane's tabs.
  let mixed = dropTab(defaultLayout(a1, [a1, files, term]), term, "p1", "right");
  const leftMixed = findPaneWithTab(mixed.root, a1)!;
  mixed = activateTab(mixed, leftMixed.id, a1);
  assert.equal(mixed.focusedPane, leftMixed.id);
  mixed = cycleTab(mixed, 1);
  assert.equal(mixed.focusedPane, leftMixed.id);
  assert.equal(findPaneWithTab(mixed.root, a1)!.active, files);
  mixed = cycleTab(mixed, 1);
  assert.equal(findPaneWithTab(mixed.root, a1)!.active, a1);
});

test("reconcileLayout silently prunes a legacy Roster tab (the roster is an attached sidebar now)", () => {
  const bot = agentTabId("bot");
  const memory = memoryTabId();
  const files = toolTabId("files");
  // A layout saved while the Roster was a tab: open beside the bot, and once closed.
  const split = openTab(defaultLayout(bot, [bot, "roster", memory]), "roster", "side");
  const saved = { ...split, closed: ["roster"] };
  const next = reconcileLayout(saved, [bot, memory, files], bot);
  assert.ok(!allOpenTabs(next.root).has("roster"));
  assert.ok(!(next.closed ?? []).includes("roster"));
  assert.ok(allOpenTabs(next.root).has(bot));
  assert.ok(allOpenTabs(next.root).has(memory));
});

test("a workspace survives its final agent, keeping tools and the focused draft", () => {
  const agent = workspacePrimaryTab([{ id: "only" }]);
  const files = workspacePrimaryTab([]);
  assert.equal(files, toolTabId("files"));
  const tools = [files, toolTabId("browser"), toolTabId("terminal")];
  const initial = defaultLayout(agent, [agent, ...tools]);
  const empty = reconcileLayout(initial, tools, files);
  assert.equal(activeTabInFocusedPane(empty), files);
  const draft = draftTabId("new");
  const editing = reconcileLayout(openTab(initial, draft), [...tools, draft], files);
  assert.equal(activeTabInFocusedPane(editing), draft);
  assert.deepEqual([...allOpenTabs(editing.root)], [...tools, draft]);
});

test("saving the first focused agent before forks load preserves the workspace tab order", () => {
  const a = agentTabId("a"), b = agentTabId("b"), files = toolTabId("files");
  const initial = defaultLayout(b, [a, b, files]);
  const tabs = [a, forkTabId("a", "one"), forkTabId("a", "two"), b, files];
  const next = reconcileLayout(initial, tabs, a);
  assert.deepEqual(allPanes(next.root)[0].tabs, tabs);
  assert.equal(activeTabInFocusedPane(next), b);
});

test("restoring a partially broken layout preserves working panes and repairs duplicate IDs", () => {
  const bad: Record<string, unknown> = { type: "split" };
  bad.a = bad;
  bad.b = { type: "pane", id: "p1", tabs: [null, "agent:a", "agent:a", "draft:hello", "agent:%FF"] };
  const fixed = parseStoredLayout({
    root: { type: "split", id: "p1", dir: "bad", ratio: NaN, a: bad,
      b: { type: "pane", id: "p1", tabs: ["agent:b", "agent:a"] } },
    closed: ["draft:other", "tool:files", "tool:files", 2],
  });
  assert.equal(fixed?.root.type, "split");
  assert.deepEqual(allPanes(fixed!.root).map(p => [p.id, ...p.tabs]), [
    ["p1", "agent:a", "draft:hello"], ["p2", "agent:b"],
  ]);
  assert.deepEqual(fixed?.closed, ["tool:files"]);
  assert.equal(fixed?.focusedPane, "p1");
  assert.deepEqual(parseStoredLayout(fixed), fixed);
});
