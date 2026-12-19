/**
 * Customizable drag-and-drop workspace tiling (src/tiling/):
 *  - Single unified tab bar per tile listing every agent in the workspace, their
 *    forks, plus Files, Terminal and Browser (no duplicate top bar).
 *  - Dragging tabs directly from any tile's tab bar to split left/right/top/bottom,
 *    stack in the center, or reorder in a pane's tab bar.
 *  - Multi-agent side-by-side rendering with independent stage bars and focused
 *    composer/⌘K ownership.
 *  - Closing tabs into the + menu, reopening from +, resizing split dividers
 *    (pointer + double-click reset), maximizing/restoring tiles (Esc), resetting
 *    layout, per-workspace persistence across switches/reloads, and native overlay
 *    cover during drag.
 *
 * Every /api request is answered in the browser; no daemon is reached.
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Browser, Page } from "playwright";
import { dungeon } from "./fleets";
import { detailOf, launch, mockApi, newContext, startApp, waitFor } from "./harness";

let app: Awaited<ReturnType<typeof startApp>>;
let browser: Browser;
before(async () => {
  [app, browser] = await Promise.all([startApp(), launch()]);
});
after(async () => {
  await browser?.close();
  await app?.stop();
  assert.deepEqual(app?.apiHits ?? [], []);
});

const FORKS = [
  {
    id: "fork_api_1",
    host: null,
    agentId: "a-api-0",
    helperId: "helper-api-1",
    boundary: { messageId: "r1" },
    quotes: [{ messageId: "r1", replyKey: "assistant::Done#1", text: "API answer.", start: 0, end: 11 }],
    question: "Why cache the token?",
    colour: 0,
    createdAt: "2026-11-06T10:00:00Z",
  },
];

async function openWorkspace(opts: { mac?: boolean; agent?: string; sub?: string } = {}) {
  const context = await newContext(browser);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1440, height: 900 });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  if (opts.mac) {
    await page.addInitScript(`
      window.sentToApp = [];
      window.webkit = { messageHandlers: { paseoWorld: { postMessage: (m) => window.sentToApp.push(JSON.parse(JSON.stringify(m))) } } };
    `);
  }
  await mockApi(page, {
    hosts: () => dungeon.hosts,
    projects: () => dungeon.projects,
    workspaces: () => dungeon.workspaces,
    agents: () => dungeon.agents,
    permissions: () => dungeon.permissions,
    lists: { forks: { forks: FORKS } },
    detail: (id: string) => detailOf(id, id === "a-api-1" ? "idle" : "running"),
    timeline: (id: string) => ({
      items: [
        { kind: "user", text: `Prompt for ${id}`, messageId: `u-${id}` },
        { kind: "assistant", text: `Reply from ${id}.`, messageId: `r-${id}` },
      ],
    }),
    routes: (id: string, sub: string) =>
      sub === "forks" ? { supported: true, forks: id === "a-api-0" ? FORKS : [] } : undefined,
  } as never);
  await page.route("**/api/files/**", (route) => {
    const u = new URL(route.request().url());
    const name = u.pathname.replace("/api/files/", "");
    if (name === "all") return route.fulfill({ json: { files: ["README.md"], capped: false } });
    if (name === "tree") return route.fulfill({ json: { dir: "", entries: [{ name: "README.md", path: "README.md", kind: "file", size: 12 }] } });
    if (name === "read") return route.fulfill({ json: { path: "README.md", size: 12, text: "# API\n", modifiedAt: "2026-01-01T00:00:00Z" } });
    return route.fulfill({ json: {} });
  });
  await page.route("**/api/changes?**", (route) =>
    route.fulfill({ json: { cwd: "/work/core-platform/api", branch: "api", baseRef: "main", mode: "all", tooLarge: false, files: [] } }),
  );
  const query = new URLSearchParams({ agent: opts.agent ?? "a-api-0" });
  if (opts.sub) query.set("sub", opts.sub);
  await page.goto(`${app.url}?${query}`);
  await page.locator(".wt-workspace .wt-pane").first().waitFor();
  return { page, errors, close: () => context.close() };
}

/** Drag from `from` box center to a specific point `(toX, toY)`. */
async function pointerDrag(
  page: Page,
  from: { x: number; y: number; width: number; height: number },
  toX: number,
  toY: number,
  opts: { cancelWithEscape?: boolean; whileDragging?: () => Promise<void> } = {},
) {
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(toX, toY, { steps: 10 });
  if (opts.whileDragging) await opts.whileDragging();
  if (opts.cancelWithEscape) {
    await page.keyboard.press("Escape");
    await page.mouse.up();
    return;
  }
  await page.mouse.up();
}

test("single unified tab bar lists agents, forks and tools without subagents; drag/drop builds custom split grids and + reopens closed tabs", async () => {
  const { page, errors, close } = await openWorkspace({ mac: true });

  // Single unified tab bar (no duplicate top workspace bar): all 3 agents, open fork, plus Files/Terminal/Browser.
  assert.equal(await page.locator(".wt-pane").count(), 1);
  assert.equal(await page.locator(".wt-pane-head").count(), 1, "exactly one tab bar in single-pane view");
  await page.locator('.wt-tab[data-kind="fork"]', { hasText: "Why cache the token?" }).waitFor();
  assert.deepEqual(
    await page.locator('.wt-tab[data-kind="agent"] .wt-tab-label').allInnerTexts(),
    ["api agent 1", "api agent 2", "api agent 3"],
  );
  assert.equal(await page.locator('.wt-tab[data-kind="subagent"]').count(), 0);
  assert.deepEqual(
    await page.locator('.wt-tab[data-kind="tool"] .wt-tab-label').allInnerTexts(),
    ["Files", "Terminal", "Browser"],
  );
  assert.equal(await page.locator('.wt-tab[data-tab-id="agent:a-api-0"]').getAttribute("data-selected"), "true");

  // Drag api agent 2 directly off pane 1's tab bar onto the RIGHT edge of pane 1 -> side-by-side multi-agent split!
  const tab2 = (await page.locator('.wt-tab[data-tab-id="agent:a-api-1"]').boundingBox())!;
  const pane1Body = (await page.locator('.wt-pane[data-active-tab="agent:a-api-0"] .wt-pane-body').boundingBox())!;
  await pointerDrag(page, tab2, pane1Body.x + pane1Body.width - 24, pane1Body.y + pane1Body.height / 2, {
    whileDragging: async () => {
      await page.locator('.wt-drop-preview[data-zone="right"]').waitFor();
      await page.locator(".wt-drag-ghost").waitFor();
    },
  });

  // Both agents render simultaneously side by side, each with its own timeline and robot stage bar.
  assert.equal(await page.locator(".wt-pane").count(), 2);
  await page.locator('.wt-pane[data-active-tab="agent:a-api-0"]').getByText("Reply from a-api-0.").waitFor();
  await page.locator('.wt-pane[data-active-tab="agent:a-api-1"]').getByText("Reply from a-api-1.").waitFor();
  assert.equal(await page.locator(".crew-stage").count(), 2, "each tiled agent pane shows its own stage bar");
  // Focused pane (a-api-1) owns #composer; unfocused pane uses a distinct id.
  assert.equal(await page.locator('.wt-pane[data-active-tab="agent:a-api-1"] #composer').count(), 1);
  assert.equal(await page.locator('.wt-pane[data-active-tab="agent:a-api-0"] #composer').count(), 0);

  // Drag the fork tab onto the BOTTOM edge of the right pane (a-api-1) -> 3-pane grid!
  const forkTab = (await page.locator('.wt-tab[data-kind="fork"]').boundingBox())!;
  const rightBody = (await page.locator('.wt-pane[data-active-tab="agent:a-api-1"] .wt-pane-body').boundingBox())!;
  await pointerDrag(page, forkTab, rightBody.x + rightBody.width / 2, rightBody.y + rightBody.height - 24, {
    whileDragging: async () => {
      await page.locator('.wt-drop-preview[data-zone="bottom"]').waitFor();
    },
  });

  assert.equal(await page.locator(".wt-pane").count(), 3);
  const [leftBox, topRightBox, bottomRightBox] = await Promise.all([
    page.locator('.wt-pane[data-active-tab="agent:a-api-0"]').boundingBox(),
    page.locator('.wt-pane[data-active-tab="agent:a-api-1"]').boundingBox(),
    page.locator('.wt-pane[data-active-tab^="fork:"]').boundingBox(),
  ]);
  assert.ok(leftBox && topRightBox && bottomRightBox);
  assert.ok(topRightBox.x >= leftBox.x + leftBox.width - 2, "agent 2 sits right of agent 1");
  assert.ok(bottomRightBox.y >= topRightBox.y + topRightBox.height - 2, "fork sits below agent 2");
  assert.ok(Math.abs(bottomRightBox.x - topRightBox.x) <= 2, "fork aligns horizontally with agent 2");

  // Dragging Files and cancelling with Escape leaves the 3-pane layout untouched.
  const filesTabLoc = page.locator('.wt-tab[data-tab-id="tool:files"]');
  await filesTabLoc.scrollIntoViewIfNeeded();
  const filesTabStart = (await filesTabLoc.boundingBox())!;
  const leftBody = (await page.locator('.wt-pane[data-active-tab="agent:a-api-0"] .wt-pane-body').boundingBox())!;
  await pointerDrag(page, filesTabStart, leftBody.x + 24, leftBody.y + leftBody.height / 2, {
    cancelWithEscape: true,
    whileDragging: async () => {
      await page.locator('.wt-drop-preview[data-zone="left"]').waitFor();
    },
  });
  assert.equal(await page.locator(".wt-pane").count(), 3, "Escape cancelled the drag cleanly");
  assert.equal(await page.locator(".wt-drop-preview").count(), 0);

  // Drag Files onto the bottom-right pane's tab bar to stack it alongside the fork, then reorder the two tabs.
  const forkHead = (await page.locator('.wt-pane[data-active-tab^="fork:"] .wt-pane-head').boundingBox())!;
  await pointerDrag(page, filesTabStart, forkHead.x + forkHead.width - 70, forkHead.y + forkHead.height / 2, {
    whileDragging: async () => {
      await page.locator(".wt-tab-insert").waitFor();
    },
  });
  const stackedPane = page.locator('.wt-pane[data-active-tab="tool:files"]');
  await stackedPane.locator(".files-view").waitFor();
  assert.deepEqual(
    await stackedPane.locator(".wt-tab").evaluateAll((els) => els.map((e) => e.getAttribute("data-tab-id"))),
    ["fork:a-api-0:fork_api_1", "tool:files"],
  );

  // Reorder Files before the fork inside that same pane's tab bar.
  const filesTab = (await stackedPane.locator('.wt-tab[data-tab-id="tool:files"]').boundingBox())!;
  const forkStackedTab = (await stackedPane.locator('.wt-tab[data-tab-id="fork:a-api-0:fork_api_1"]').boundingBox())!;
  await pointerDrag(page, filesTab, forkStackedTab.x + 6, forkStackedTab.y + forkStackedTab.height / 2);
  assert.deepEqual(
    await stackedPane.locator(".wt-tab").evaluateAll((els) => els.map((e) => e.getAttribute("data-tab-id"))),
    ["tool:files", "fork:a-api-0:fork_api_1"],
  );

  // Closing Files removes it from the tab bar and surfaces it in the pane's + menu to reopen.
  await stackedPane.getByRole("button", { name: "Close Files" }).click();
  assert.equal(await page.locator('.wt-tab[data-tab-id="tool:files"]').count(), 0);
  const addBtn = page.locator('.wt-pane[data-active-tab^="fork:"] .wt-pane-add');
  assert.equal(await addBtn.locator(".wt-add-count").textContent(), "1");
  await addBtn.click();
  const menu = page.getByRole("menu", { name: "Workspace tabs and actions" });
  const menuBox = (await menu.boundingBox())!;
  const lastItemBox = (await menu.getByRole("menuitem").last().boundingBox())!;
  assert.ok(
    menuBox.height >= lastItemBox.y + lastItemBox.height - menuBox.y - 1 && menuBox.height > 80,
    `+ menu box (${menuBox.height}px) must enclose all items`,
  );
  await menu.getByRole("menuitem", { name: "Files" }).click();
  await page.locator('.wt-pane[data-active-tab="tool:files"] .files-view').waitFor();

  // Also verify closing an unselected fork tab directly (× button is always rendered without hover) keeps its glyph inline inside the + menu.
  const forkTabEl = page.locator('.wt-pane[data-active-tab="tool:files"] .wt-tab[data-kind="fork"]');
  const closeBox = (await forkTabEl.locator(".wt-tab-close").boundingBox())!;
  assert.ok(closeBox.width >= 16, `unselected tab always renders close button (${closeBox.width}px)`);
  await forkTabEl.locator(".wt-tab-close").click();
  await page.locator('.wt-pane[data-active-tab="tool:files"] .wt-pane-add').click();
  const forkGlyph = (await menu.locator(".wt-glyph-fork").boundingBox())!;
  const forkLabel = (await menu.locator(".wt-add-item", { hasText: "Why cache the token?" }).locator(".wt-add-label").boundingBox())!;
  assert.ok(forkGlyph.width <= 32, `fork glyph stays compact (${forkGlyph.width}px)`);
  assert.ok(forkLabel.width > 100, `fork label keeps full width (${forkLabel.width}px)`);
  await menu.getByRole("menuitem", { name: "Why cache the token?" }).click();
  await page.locator('.wt-pane[data-active-tab^="fork:"]').waitFor();

  assert.deepEqual(errors, []);
  await close();
});

test("a subagent link reuses the parent tab, survives reload, and leaves no tab behind", async () => {
  const { page, errors, close } = await openWorkspace({ sub: "a-api-0-sub-0" });
  const parent = page.locator('.wt-pane[data-active-tab="agent:a-api-0"]');
  const child = parent.locator('.subagent-session[data-subagent="a-api-0-sub-0"]');
  await child.waitFor();
  await parent.locator('.wt-tab[data-tab-id="tool:files"] .wt-tab-close').click();
  assert.ok(await child.isVisible(), "closing another tab keeps the subagent open");
  await page.reload();
  await child.waitFor();
  await parent.locator('.wt-tab[data-selected] .wt-tab-btn').click();
  await parent.locator("#composer").waitFor();
  assert.equal(new URL(page.url()).searchParams.has("sub"), false);
  await parent.locator(".wt-pane-add").click();
  assert.equal(await page.locator('[data-tab-id^="subagent:"]').count(), 0);
  await page.getByRole("menuitem", { name: "Files", exact: true }).click();
  await page.locator('.wt-tab[data-tab-id="agent:a-api-0"] .wt-tab-btn').click();
  await parent.locator(".subagents-trigger").click();
  await parent.locator(".subagent-row").first().click();
  await parent.locator(".subagent-session").waitFor();
  await parent.locator('.wt-tab[data-tab-id="tool:files"]').click({ button: "right" });
  await page.getByRole("menuitem", { name: "Close other tabs" }).click();
  await page.locator('.wt-pane[data-active-tab="tool:files"] .files-view').waitFor();
  assert.equal(new URL(page.url()).searchParams.has("sub"), false);
  await page.reload();
  await page.locator('.wt-pane[data-active-tab="tool:files"] .files-view').waitFor();
  assert.equal(await page.locator('.wt-tab[data-kind="agent"]').count(), 0);
  assert.deepEqual(errors, []);
  await close();
});

test("right-click manages the targeted tab, supports keyboard dismissal, and reopens from the palette", async () => {
  const { page, errors, close } = await openWorkspace({ mac: true });
  const tab = (id: string) => page.locator(`.wt-tab[data-tab-id="${id}"] .wt-tab-btn`);
  const context = page.getByRole("menu", { name: "Tab actions" });
  const item = (name: string) => context.getByRole("menuitem", { name, exact: true });
  const first = tab("agent:a-api-0");
  const second = tab("agent:a-api-1");
  await page.locator('.wt-tab[data-kind="fork"]').waitFor();

  await first.click({ button: "right" });
  assert.ok(await item("Close tabs to the left").isDisabled());
  assert.ok(await item("Reopen closed tab").isDisabled());
  await page.keyboard.press("End");
  assert.ok(await item("Split down").evaluate((el) => el === document.activeElement));
  await page.keyboard.press("Escape");
  await context.waitFor({ state: "hidden" });
  assert.ok(await first.evaluate((el) => el === document.activeElement));

  await second.click({ button: "right" });
  assert.equal(await first.getAttribute("aria-selected"), "true", "right-click doesn't switch tabs");
  await item("Close tabs to the right").click();
  assert.equal(await page.locator(".wt-tab").count(), 3);
  assert.equal(await first.getAttribute("aria-selected"), "true");

  await second.click({ button: "right" });
  await item("Close other tabs").click();
  assert.equal(await page.locator(".wt-tab").count(), 1);
  assert.equal(await second.getAttribute("aria-selected"), "true");
  await second.click({ button: "right" });
  assert.ok(await item("Close tab").isDisabled());
  assert.ok(await item("Split right").isDisabled());
  await page.locator(".wt-pane-head").click({ position: { x: 4, y: 4 } });
  await context.waitFor({ state: "hidden" });

  // Forks load separately from agents. Keep their place in the closed list while they arrive.
  let release!: () => void;
  const delayed = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/forks", async (route) => {
    await delayed;
    await route.fallback();
  });
  await page.reload();
  await second.waitFor();
  release();
  await page.locator(".wt-pane-add").click();
  await page.getByRole("menuitem", { name: "Why cache the token?" }).waitFor({ timeout: 4000 });
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".wt-tab").count(), 1);

  await page.keyboard.press("Meta+k");
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await palette.getByRole("combobox").fill("Reopen closed tab");
  await palette.getByRole("option", { name: /Reopen closed tab/ }).click();
  await page.locator('.wt-pane[data-active-tab^="fork:"]').waitFor();
  assert.equal(await page.locator(".wt-tab").count(), 2);
  assert.deepEqual(errors, []);
  await close();
});

test("tab menu splits and closes within one pane, including when maximized", async () => {
  const { page, errors, close } = await openWorkspace({ mac: true });
  const manage = async (id: string, name: string) => {
    await page.locator(`.wt-tab[data-tab-id="${id}"] .wt-tab-label`).click({ button: "right" });
    await page.getByRole("menuitem", { name, exact: true }).click();
  };
  await manage("agent:a-api-1", "Split right");
  await page.getByRole("separator", { name: "Resize split columns" }).waitFor();
  const left = page.locator('.wt-pane[data-active-tab="agent:a-api-0"]');
  await left.getByRole("button", { name: "Maximize this tile" }).click();
  await manage("agent:a-api-2", "Split down");
  await page.getByRole("separator", { name: "Resize split rows" }).waitFor();
  assert.equal(await page.locator(".wt-pane:visible").count(), 3);
  await manage("agent:a-api-0", "Close other tabs");
  assert.equal(await left.locator(".wt-tab").count(), 1);
  assert.equal(await page.locator(".wt-tab").count(), 3);
  await manage("agent:a-api-2", "Close tab");
  assert.equal(await page.locator(".wt-pane").count(), 2);
  await manage("agent:a-api-0", "Reopen closed tab");
  await page.locator('.wt-pane[data-active-tab="agent:a-api-2"] #composer').waitFor();
  assert.equal(await page.locator(".wt-pane").count(), 2);
  assert.deepEqual(errors, []);
  await close();
});

test("⌥-click splits right, dividers resize, maximize/restore & Escape work, and per-workspace layouts persist across switches and reloads", async () => {
  const { page, errors, close } = await openWorkspace({ mac: true });

  // Option-clicking a tab in the unified bar splits it directly to the right.
  await page.locator('.wt-tab[data-tab-id="agent:a-api-1"] .wt-tab-btn').click({ modifiers: ["Alt"] });
  assert.equal(await page.locator(".wt-pane").count(), 2);

  // Resize via column divider drag + double-click reset.
  const divider = page.getByRole("separator", { name: "Resize split columns" });
  const before = (await page.locator('.wt-pane[data-active-tab="agent:a-api-0"]').boundingBox())!;
  const divBox = (await divider.boundingBox())!;
  await page.mouse.move(divBox.x + divBox.width / 2, divBox.y + divBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(divBox.x + divBox.width / 2 + 160, divBox.y + divBox.height / 2, { steps: 6 });
  await page.mouse.up();
  const wider = (await page.locator('.wt-pane[data-active-tab="agent:a-api-0"]').boundingBox())!;
  assert.ok(wider.width > before.width + 130, `left pane grew (${before.width} -> ${wider.width})`);

  // Maximize right pane -> only 1 visible pane renders; Escape restores the 2-pane split!
  await page.locator('.wt-pane[data-active-tab="agent:a-api-1"] button[aria-label="Maximize this tile"]').click();
  assert.equal(await page.locator(".wt-pane:not([data-hidden])").count(), 1);
  assert.equal(await page.locator('.wt-pane:not([data-hidden])[data-active-tab="agent:a-api-1"]').count(), 1);
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".wt-pane:not([data-hidden])").count(), 2, "Escape restored the split layout");

  // Double-clicking divider resets to 50/50.
  await divider.dblclick();
  const [p1, p2] = await Promise.all([
    page.locator('.wt-pane[data-active-tab="agent:a-api-0"]').boundingBox(),
    page.locator('.wt-pane[data-active-tab="agent:a-api-1"]').boundingBox(),
  ]);
  assert.ok(p1 && p2 && Math.abs(p1.width - p2.width) <= 8, `50/50 split (${p1?.width} vs ${p2?.width})`);

  // Switch to another workspace (wks_web via Crew list): gets its own clean 1-pane layout.
  await page.locator(".crew-side-card", { hasText: "web agent 1" }).click();
  await page.locator('.wt-pane[data-active-tab="agent:a-web-0"]').waitFor();
  assert.equal(await page.locator(".wt-pane").count(), 1, "wks_web starts as 1 pane");

  // Switch back to wks_api: its 2-pane layout returns untouched!
  await page.locator(".crew-side-card", { hasText: "api agent 1" }).click();
  await page.locator('.wt-pane[data-active-tab="agent:a-api-0"]').waitFor();
  assert.equal(await page.locator(".wt-pane").count(), 2, "wks_api restored its 2-pane layout");

  // Reload the page: wks_api keeps its 2-pane layout from localStorage!
  await page.reload();
  await page.locator('.wt-pane[data-active-tab="agent:a-api-0"]').waitFor();
  assert.equal(await page.locator(".wt-pane").count(), 2, "layout survived reload");

  // Reset layout via the pane's + menu collapses back to 1 pane with all tabs intact.
  await page.locator('.wt-pane[data-active-tab="agent:a-api-0"] .wt-pane-add').click();
  await page.getByRole("menuitem", { name: "Reset workspace layout" }).click();
  assert.equal(await page.locator(".wt-pane").count(), 1);

  assert.deepEqual(errors, []);
  await close();
});

test("in the macOS app, dragging a tab covers native Browser and Terminal overlays until drop", async () => {
  const { page, errors, close } = await openWorkspace({ mac: true });

  // Option-click Browser tab to split it right beside api agent 1.
  await page.locator('.wt-tab[data-tab-id="tool:browser"] .wt-tab-btn').click({ modifiers: ["Alt"] });
  await page.locator(".board-browser.crew").waitFor();
  const sent = (type: string) =>
    page.evaluate((t) => (window as unknown as { sentToApp: any[] }).sentToApp.filter((m) => m.type === t), type);

  await waitFor(() => sent("browser"), (m) => m.some((x) => x.covered === false && x.width > 0), "browser placed uncovered");

  // Drag api agent 2 over the browser pane: native browser must receive `covered: true` while dragging, then `covered: false` after drop.
  const tab2Loc = page.locator('.wt-tab[data-tab-id="agent:a-api-1"]');
  await tab2Loc.scrollIntoViewIfNeeded();
  const tab2 = (await tab2Loc.boundingBox())!;
  const browserBody = (await page.locator('.wt-pane[data-active-tab="tool:browser"] .wt-pane-body').boundingBox())!;
  await pointerDrag(page, tab2, browserBody.x + browserBody.width / 2, browserBody.y + browserBody.height - 24, {
    whileDragging: async () => {
      await waitFor(() => sent("browser"), (m) => m.at(-1)?.covered === true, "browser covered while dragging");
    },
  });
  await waitFor(() => sent("browser"), (m) => m.at(-1)?.covered === false && m.at(-1)?.height > 0, "browser uncovered after drop");

  assert.deepEqual(errors, []);
  await close();
});

test("Files, Terminal, and Browser act as normal tabs in a single pane without separator dividers or snapping back", async () => {
  const { page, errors, close } = await openWorkspace({ mac: true });

  assert.equal(await page.locator(".wt-pane").count(), 1);
  // No special divider separating Files/Terminal/Browser from agent tabs.
  assert.equal(await page.locator(".wt-tab-sep").count(), 0);

  // Clicking Files in the single pane switches straight to Files and stays there.
  await page.locator('.wt-tab[data-tab-id="tool:files"] .wt-tab-btn').click();
  await page.locator('.wt-pane[data-active-tab="tool:files"] .files-view').waitFor();
  assert.equal(await page.locator(".wt-pane").count(), 1, "clicking Files stays in the same pane");
  assert.equal(await page.locator('.wt-tab[data-tab-id="tool:files"] .wt-tab-btn').getAttribute("aria-selected"), "true");

  // Clicking Terminal switches straight to Terminal and stays there.
  await page.locator('.wt-tab[data-tab-id="tool:terminal"] .wt-tab-btn').click();
  await page.locator('.wt-pane[data-active-tab="tool:terminal"] .crew-editor[data-tool="terminal"]').waitFor();
  assert.equal(await page.locator(".wt-pane").count(), 1);
  assert.equal(await page.locator('.wt-tab[data-tab-id="tool:terminal"] .wt-tab-btn').getAttribute("aria-selected"), "true");

  // Clicking Browser switches straight to Browser and stays there.
  await page.locator('.wt-tab[data-tab-id="tool:browser"] .wt-tab-btn').click();
  await page.locator('.wt-pane[data-active-tab="tool:browser"] .board-browser.crew').waitFor();
  assert.equal(await page.locator(".wt-pane").count(), 1);

  // Closing Files and reopening it from the + menu in a single pane activates Files and stays on it.
  await page.locator('.wt-tab[data-tab-id="tool:files"] .wt-tab-close').click();
  await page.locator(".wt-pane .wt-pane-add").click();
  await page.locator(".wt-add-menu").getByRole("menuitem", { name: "Files" }).click();
  await page.locator('.wt-pane[data-active-tab="tool:files"] .files-view').waitFor();
  assert.equal(await page.locator(".wt-pane").count(), 1);

  // Reloading keeps Files active in the single pane.
  await page.reload();
  await page.locator('.wt-pane[data-active-tab="tool:files"] .files-view').waitFor();
  assert.equal(await page.locator(".wt-pane").count(), 1);

  // Clicking back to an agent tab switches cleanly back to the conversation.
  await page.locator('.wt-tab[data-tab-id="agent:a-api-0"] .wt-tab-btn').click();
  await page.locator('.wt-pane[data-active-tab="agent:a-api-0"] .session').waitFor();

  assert.deepEqual(errors, []);
  await close();
});

test("+ New agent in workspace opens a New agent tab inside that tile instead of replacing the workspace area", async () => {
  const { page, errors, close } = await openWorkspace({ mac: true });

  // Split Files to the right so we verify opening New agent preserves existing splits.
  await page.locator('.wt-tab[data-tab-id="tool:files"] .wt-tab-btn').click({ modifiers: ["Alt"] });
  assert.equal(await page.locator(".wt-pane").count(), 2);

  // Open + menu in the right (Files) pane and pick "New agent in workspace".
  const rightPane = page.locator('.wt-pane[data-active-tab="tool:files"]');
  await rightPane.locator(".wt-pane-add").click();
  await page.locator(".wt-add-menu").getByRole("menuitem", { name: "New agent in workspace" }).click();

  // Both panes stay alive: left pane still shows api agent 1, right pane now has an active New agent tab!
  assert.equal(await page.locator(".wt-pane").count(), 2, "tiling split preserved");
  await page.locator('.wt-pane[data-active-tab="agent:a-api-0"] .session').waitFor();
  const draftPane = page.locator('.wt-pane[data-active-tab^="draft:"]');
  await draftPane.locator('.new-agent[data-embedded="true"] .new-agent-stage').waitFor();
  assert.equal(await draftPane.locator(".new-agent-topbar").count(), 0, "embedded tab omits redundant topbar");
  await draftPane.locator('.wt-tab[data-kind="draft"]', { hasText: "New agent" }).waitFor();

  // Switching to Files and back keeps the New agent tab right there in the pane.
  await draftPane.locator('.wt-tab[data-tab-id="tool:files"] .wt-tab-btn').click();
  await page.locator('.wt-pane[data-active-tab="tool:files"] .files-view').waitFor();
  await page.locator('.wt-tab[data-kind="draft"] .wt-tab-btn').click();
  await draftPane.locator('.new-agent[data-embedded="true"]').waitFor();

  // Closing the New agent tab via × discards it cleanly without cluttering Closed tabs in the + menu.
  await draftPane.locator('.wt-tab[data-kind="draft"] .wt-tab-close').click();
  assert.equal(await page.locator('.wt-tab[data-kind="draft"]').count(), 0);
  await page.locator('.wt-pane[data-active-tab="tool:files"] .wt-pane-add').click();
  assert.equal(await page.locator(".wt-add-menu .wt-add-heading", { hasText: "Closed tabs" }).count(), 0);

  assert.deepEqual(errors, []);
  await close();
});

test("Cmd+E and Shift+Cmd+E rotate forward and backward through workspace tabs in browser, native commands, and ⌘K", async () => {
  // 1) Browser keyboard path (Meta+e / Shift+Meta+e), including from inside the composer and guarded against modals.
  {
    const { page, errors, close } = await openWorkspace({ mac: false });
    await page.locator('.wt-tab[data-tab-id="tool:files"]').waitFor();
    const tabIds = await page.locator(".wt-pane .wt-tab").evaluateAll((els) => els.map((e) => e.getAttribute("data-tab-id")!));
    assert.ok(tabIds.length >= 4, `expected at least 4 tabs, got ${tabIds.length}`);
    assert.equal(await page.locator(".wt-pane").getAttribute("data-active-tab"), tabIds[0]);

    // Focus inside the message box first to prove ⌘E works while typing too.
    await page.locator("#composer").focus();
    const activeTab = () => page.locator(".wt-pane").getAttribute("data-active-tab");
    for (let i = 1; i < tabIds.length; i++) {
      await page.keyboard.press("Meta+e");
      await waitFor(activeTab, (v) => v === tabIds[i], `tab ${i}`);
    }
    // Wrap around from last tab back to first tab.
    await page.keyboard.press("Meta+e");
    await waitFor(activeTab, (v) => v === tabIds[0], "wrap forward");

    // Shift+Meta+e wraps backward to the last tab (Files), then one step earlier.
    await page.keyboard.press("Shift+Meta+e");
    await waitFor(activeTab, (v) => v === tabIds[tabIds.length - 1], "wrap backward");
    await page.keyboard.press("Shift+Meta+e");
    await waitFor(activeTab, (v) => v === tabIds[tabIds.length - 2], "step backward");

    // While ⌘K palette is open, ⌘E does nothing; choosing "Next workspace tab" from ⌘K rotates forward.
    const beforePalette = await activeTab();
    const palette = page.getByRole("dialog", { name: "Command palette" });
    await page.keyboard.press("Meta+k");
    await palette.waitFor();
    await page.keyboard.press("Meta+e");
    assert.equal(await activeTab(), beforePalette, "modal blocks ⌘E");
    await palette.getByRole("combobox", { name: "Search commands" }).fill("Next workspace tab");
    await palette.getByRole("option", { name: /Next workspace tab/ }).click();
    await waitFor(activeTab, (v) => v === tabIds[tabIds.length - 1], "palette next tab");

    assert.deepEqual(errors, []);
    await close();
  }

  // 2) Native macOS View menu path (`paseo:command`), rotating through Files, Terminal, Browser and single-tab splits.
  {
    const { page, errors, close } = await openWorkspace({ mac: true });
    await page.route("**/api/terminals?**", (route) => route.fulfill({ json: { terminals: [] } }));
    await page.route("**/api/terminals/create", (route) => route.fulfill({ json: { terminal: { id: "term-cycle" } } }));
    await page.locator('.wt-tab[data-tab-id="tool:browser"]').waitFor();
    const tabIds = await page.locator(".wt-pane .wt-tab").evaluateAll((els) => els.map((e) => e.getAttribute("data-tab-id")!));
    const sendCmd = (name: string) =>
      page.evaluate((detail) => window.dispatchEvent(new CustomEvent("paseo:command", { detail })), name);

    // Step backward from index 0 -> Browser -> Terminal -> Files, confirming each renders normally.
    await sendCmd("workspace-prev-tab");
    await page.locator('.wt-pane[data-active-tab="tool:browser"] .board-browser.crew').waitFor();
    await sendCmd("workspace-prev-tab");
    await page.locator('.wt-pane[data-active-tab="tool:terminal"] .crew-editor-slot').waitFor();
    await sendCmd("workspace-prev-tab");
    await page.locator('.wt-pane[data-active-tab="tool:files"] .files-view').waitFor();
    // Step forward through Terminal -> Browser -> wrap back to tab 0.
    await sendCmd("workspace-next-tab");
    await page.locator('.wt-pane[data-active-tab="tool:terminal"]').waitFor();
    await sendCmd("workspace-next-tab");
    await page.locator('.wt-pane[data-active-tab="tool:browser"]').waitFor();
    await sendCmd("workspace-next-tab");
    await waitFor(
      () => page.locator(".wt-pane").getAttribute("data-active-tab"),
      (v) => v === tabIds[0],
      "wrap back",
    );

    // Split Browser into its own single-tab right pane: when that single-tab pane is focused, ⌘E rotates focus to the left pane.
    await page.locator('.wt-tab[data-tab-id="tool:browser"] .wt-tab-btn').click({ modifiers: ["Alt"] });
    const browserPane = page.locator('.wt-pane[data-active-tab="tool:browser"]');
    await waitFor(
      () => browserPane.getAttribute("data-focused"),
      (v) => v === "true",
      "browser pane focused",
    );
    await sendCmd("workspace-next-tab");
    const otherPane = page.locator('.wt-pane[data-active-tab]:not([data-active-tab="tool:browser"])');
    await waitFor(
      () => otherPane.getAttribute("data-focused"),
      (v) => v === "true",
      "rotates across single-tab split",
    );

    assert.deepEqual(errors, []);
    await close();
  }
});
