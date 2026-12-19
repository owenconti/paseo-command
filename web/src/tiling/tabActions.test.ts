import { test } from "node:test";
import assert from "node:assert/strict";
import { agentTabId, allPanes, defaultLayout, draftTabId, dropTab, toolTabId, type WorkspaceLayout } from "./layout";
import { tabActions } from "./tabActions";

const a = agentTabId("a");
const b = agentTabId("b");
const c = agentTabId("c");
const files = toolTabId("files");
const draft = draftTabId("draft");

function action(layout: WorkspaceLayout, tab: string, id: string) {
  const item = tabActions(layout, tab).find((item) => item.id === id);
  assert.ok(item, id);
  return item;
}

test("close left/right/others respects pane order, keeps drafts, and never touches a sibling pane", () => {
  const layout = dropTab(defaultLayout(a, [a, b, c, draft, files]), files, "p1", "right");
  const [_, other] = allPanes(layout.root);
  for (const [id, expected, closed] of [
    ["close-left", [b, c, draft], [a]],
    ["close-right", [a, b, draft], [c]],
    ["close-others", [b, draft], [a, c]],
  ] as const) {
    const next = action(layout, b, id).apply();
    const [pane, sibling] = allPanes(next.root);
    assert.deepEqual(pane.tabs, expected);
    assert.equal(pane.active, id === "close-right" ? a : b);
    assert.deepEqual(next.closed, closed);
    assert.strictEqual(sibling, other);
    assert.equal(next.focusedPane, other.id);
  }
  assert.equal(action(layout, a, "close-left").enabled, false);
  assert.equal(action(layout, c, "close-right").enabled, false);
  assert.equal(action(layout, files, "close-others").enabled, false);
});

test("reopen returns the last closed tab beside the target and never duplicates it", () => {
  const layout = defaultLayout(a, [a, b, c]);
  assert.equal(action(layout, a, "reopen").enabled, false);
  const single = action(layout, a, "close-others").apply();
  assert.deepEqual(tabActions(single, a).filter((item) => item.enabled).map((item) => item.id), ["reopen"]);
  const reopened = action(single, a, "reopen").apply();
  assert.deepEqual(reopened, { ...defaultLayout(c, [a, c]), closed: [b] });
  assert.deepEqual(action(reopened, a, "reopen").apply(), defaultLayout(b, [a, b, c]));
  assert.deepEqual(tabActions(single, b), []);
});
