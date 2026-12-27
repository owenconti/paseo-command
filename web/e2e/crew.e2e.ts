/**
 * The Crew map (src/crew/): the fleet as a chat app, drawn by the page in the map's place, in a plain browser as in
 * the macOS app. The map groups host › project › workspace, each workspace a panel of its agents' robots (the
 * board's robots, marks and PR medallions); picking one opens the app's own detail across the view (one copy: the
 * side panel is absent). With the app's bridge stubbed, it tells the app the page draws the map, that the fleet is
 * in and where the map's place is, and shows the open agent's browser beside its conversation.
 * Every /api request is answered in the browser.
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Browser, Page } from "playwright";
import { appEvent, detailOf, launch, mockApi, newContext, startApp, waitFor } from "./harness";
import { dungeon, sideBySide } from "./fleets";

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

type Sent = { type: string; [field: string]: any };
async function open(opts: { mac?: boolean; style?: string; fleet?: typeof dungeon; usage?: Record<string, number>; lists?: Record<string, unknown>; detail?: Record<string, unknown>; accept?: (path: string, body: unknown) => unknown; timeline?: unknown[]; routes?: (id: string, sub: string) => unknown } = {}): Promise<Page> {
  const fleet = opts.fleet ?? dungeon;
  const context = await newContext(browser);
  const page = await context.newPage();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(
    ([style, mac]) => {
      if (!sessionStorage.getItem("e2e-opened")) localStorage.setItem("paseo-command:atlas:style", JSON.stringify(style));
      sessionStorage.setItem("e2e-opened", "1");
      if (!mac) return;
      const sent: unknown[] = [];
      (window as any).__sent = sent;
      (window as any).webkit = {
        messageHandlers: {
          paseoWorld: {
            postMessage(m: any) {
              if (m.type === "art") setTimeout(() => window.dispatchEvent(new CustomEvent("paseo:world", { detail: { type: "ready" } })));
              if (["pageMap", "mapStyle", "loaded", "workspace", "viewport", "barState", "art", "detach", "browser", "browserDo", "openLink", "glanceClick", "menu"].includes(m.type)) sent.push(m);
            },
          },
        },
      };
    },
    [opts.style ?? "crew", !!opts.mac] as const,
  );
  await mockApi(page, {
    agents: () => fleet.agents,
    permissions: () => fleet.permissions,
    hosts: () => fleet.hosts,
    projects: () => fleet.projects,
    workspaces: () => fleet.workspaces,
    detail: (id: string) => {
      const row = (dungeon.agents as unknown as { id: string; status: string }[]).find((a) => a.id === id);
      return detailOf(id, row?.status ?? "idle", { ...(opts.usage ? { LastUsage: opts.usage } : {}), ...opts.detail });
    },
    timeline: () => ({ items: opts.timeline ?? [{ kind: "user", text: "Tidy the README", messageId: "u1" }, { kind: "assistant", text: "Done. Shall I open the pull request?", messageId: "r1" }] }),
    accept: opts.accept ?? (() => true),
    ...(opts.lists ? { lists: opts.lists } : {}),
    ...(opts.routes ? { routes: opts.routes } : {}),
  } as any);
  await page.goto(app.url);
  return page;
}
const sent = (page: Page, type: string) => page.evaluate((t) => ((window as any).__sent as Sent[]).filter((m) => m.type === t), type);
const palette = (page: Page) => page.getByRole("dialog", { name: "Command palette" });
const map = (page: Page) => page.getByRole("region", { name: "Crew" });

test("in a browser: the map groups host, project and workspace, each workspace a panel of robots, and there's no side panel", async () => {
  const page = await open();
  await map(page).locator(".crew-node").first().waitFor();
  // Every agent once, in its workspace's panel; running ones in their work pose.
  assert.equal(await page.locator(".crew-node").count(), dungeon.agents.filter((a) => !(a as { child?: unknown }).child).length);
  assert.ok((await page.locator('.crew-node[data-state="running"] .crew-bot.work').count()) > 0);
  // Hosts, then their projects, then their workspaces, as the graphical maps group them.
  const hosts = await page.locator(".crew-host").count();
  assert.ok(hosts >= 2, `hosts: ${hosts}`);
  const first = page.locator(".crew-host").first();
  assert.ok((await first.locator(".crew-project").count()) > 0);
  assert.ok((await first.locator(".crew-project").first().locator(".crew-ws .crew-node").count()) > 0);
  await page.getByRole("heading", { name: "Your crew" }).waitFor();
  // No filter, Add project or New agent on the map: they're ⌘K's (New agent ⌘N, Add project; its search finds agents).
  for (const name of ["New agent", "Add project"]) assert.equal(await map(page).getByRole("button", { name }).count(), 0, name);
  assert.equal(await page.getByRole("textbox", { name: "Filter agents" }).count(), 0);
  // No side panel, no panel buttons in the bar, no roster, no notice.
  await page.locator('.floating-command[data-absent="true"]').waitFor({ state: "attached" });
  assert.equal(await page.getByRole("button", { name: /session panel/ }).count(), 0);
  assert.equal(await page.locator(".atlas-world-notice").count(), 0, "no 'drawn by the macOS app' notice");
  await page.context().close();
});

const GLANCE = {
  linear: {
    groups: [
      { state: "In Progress", type: "started", color: "#f2c94c", total: 2, issues: [
        { id: "a", key: "DE-1", title: "Fix the login form", url: "https://linear.app/acme/issue/DE-1", team: "DE", priority: 2, updatedAt: "2026-11-02T00:00:00Z" },
        { id: "b", key: "DE-2", title: "Speed up search", url: "https://linear.app/acme/issue/DE-2", team: "DE", priority: 0, updatedAt: "2026-11-01T00:00:00Z" },
      ] },
      { state: "In Review", type: "started", color: "#0f783c", total: 1, issues: [
        { id: "c", key: "DE-3", title: "Ship the glance", url: "https://linear.app/acme/issue/DE-3", team: "DE", priority: 0, updatedAt: "2026-11-01T00:00:00Z" },
      ] },
      { state: "Todo", type: "unstarted", color: "", total: 0, issues: [] },
    ],
  },
  github: {
    review: { total: 1, rows: [{ id: "p1", repo: "acme/app", number: 12, title: "Add a cache", url: "https://github.com/acme/app/pull/12", state: "open", checks: "passing", updatedAt: "2026-11-01T00:00:00Z", author: "sam" }] },
    assigned: { total: 0, rows: [] },
  },
  health: { checkedAt: Date.now(), up: true, took: 80, services: [{ name: "pgsql", ms: 0.47 }, { name: "redis-cache", ms: 1.4 }, { name: "mongodb", ms: 3.2 }] },
};

test("at a glance: your Linear issues by state, the PRs asking you and Diagonal's health sit on the top bar, left of the gear, each opening a menu", async () => {
  const page = await open({ lists: { settings: { integrations: { linear: true, github: true, health: true, typesafe: false } }, glance: GLANCE } });
  const glance = page.locator(".app-bar").getByRole("group", { name: "At a glance" });
  await glance.waitFor();
  assert.equal(await map(page).locator(".crew-glance").count(), 0, "not on the crew's head");
  // Each group's name, then its counts: Linear's states, GitHub's two lists, Diagonal's slowest service.
  assert.deepEqual(await glance.locator(".crew-glance-source").allTextContents(), ["Linear", "GitHub", "Diagonal"]);
  assert.deepEqual((await glance.locator(".crew-glance-count").allTextContents()).map((t) => t.trim()), ["2", "1", "0", "1", "0", "3.20 ms"]);
  // Left of the Settings gear, on the bar's row.
  const [strip, gear] = await Promise.all([glance, page.locator(".app-bar").getByRole("button", { name: "Settings", exact: true })].map((l) => l.evaluate((el) => el.getBoundingClientRect().toJSON())));
  assert.ok(strip.right <= gear.left + 1 && Math.abs(strip.top + strip.height / 2 - (gear.top + gear.height / 2)) <= 2, `left of the gear: ${JSON.stringify({ strip, gear })}`);
  // A light for each service: green under 1 ms, yellow under 3, red past it; the count is as bad as the worst.
  const diagonal = glance.getByRole("button", { name: /^Diagonal health:/ });
  assert.deepEqual(await diagonal.locator(".crew-glance-dot").evaluateAll((els) => els.map((e) => getComputedStyle(e).backgroundColor)), ["rgb(63, 191, 134)", "rgb(242, 201, 76)", "rgb(210, 69, 47)"]);
  assert.equal(await diagonal.getAttribute("data-tone"), "bad");
  // A state's chip lists its issues, newest first; one opens where it lives (a browser tab here).
  await page.evaluate(() => {
    (window as any).__opened = [];
    window.open = ((url: string) => ((window as any).__opened.push(url), null)) as typeof window.open;
  });
  // Every count's menu opens beneath it, whole: nothing of the panel or the board clips it.
  for (const [button, name] of [
    ["In Progress: 2 issues", "Your issues in progress"],
    ["Review requests: 1 pull request", "Pull requests asking your review"],
    ["Assigned to you: 0 pull requests", "Pull requests assigned to you"],
    [/^Diagonal health:/, "Diagonal's health"],
  ] as const) {
    const count = page.getByRole("button", { name: button });
    await count.click();
    const shown = page.getByRole("menu", { name });
    await shown.waitFor();
    const seen = await shown.evaluate((el, chip) => {
      const r = el.getBoundingClientRect();
      const c = chip!.getBoundingClientRect();
      // Each corner (a little inside) is the menu's own, not something drawn over or clipping it.
      const corners = [[r.left + 4, r.top + 4], [r.right - 4, r.top + 4], [r.left + 4, r.bottom - 4], [r.right - 4, r.bottom - 4]];
      return { below: r.top >= c.bottom - 1, place: el.dataset.place, whole: corners.every(([x, y]) => el.contains(document.elementFromPoint(x!, y!))) };
    }, await count.elementHandle());
    assert.deepEqual(seen, { below: true, place: "down", whole: true }, `${name}: ${JSON.stringify(seen)}`);
    await page.keyboard.press("Escape");
    await shown.waitFor({ state: "detached" });
  }
  await page.getByRole("button", { name: "In Progress: 2 issues" }).click();
  const menu = page.getByRole("menu", { name: "Your issues in progress" });
  await menu.waitFor();
  assert.deepEqual(await menu.getByRole("menuitem").allTextContents(), ["Fix the login formDE-1", "Speed up searchDE-2"]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await menu.waitFor({ state: "detached" });
  assert.deepEqual(await page.evaluate(() => (window as any).__opened), ["https://linear.app/acme/issue/DE-2"]);
  // Esc closes a menu, back on its chip.
  await page.getByRole("button", { name: "Review requests: 1 pull request" }).click();
  await page.getByRole("menu", { name: "Pull requests asking your review" }).getByRole("menuitem", { name: /Add a cache/ }).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("menu").waitFor({ state: "detached" });
  // ⌘K opens Diagonal's health: each service and its time.
  await page.keyboard.press("Meta+k");
  await palette(page).getByRole("combobox").fill("Diagonal’s health");
  await palette(page).getByRole("option", { name: /Show Diagonal’s health/ }).click();
  const health = page.getByRole("menu", { name: "Diagonal's health" });
  await health.waitFor();
  assert.match((await health.textContent())!, /pgsql0\.47 ms.*redis-cache1\.40 ms.*mongodb3\.20 ms/);
  await page.context().close();
});

test("in the macOS app the glance is the native bar's: the page sends its counts and opens a count's menu beneath it", async () => {
  const page = await open({ mac: true, lists: { settings: { integrations: { linear: true, github: true, health: true, typesafe: false } }, glance: GLANCE } });
  const counts = () => sent(page, "barState").then((m) => (m.at(-1)?.glance ?? []) as { id: string; group: string; text: string; tone: string; dots: string[] }[]);
  await waitFor(counts, (c) => c.length === 6, "the counts sent to the bar");
  assert.deepEqual((await counts()).map((c) => [c.id, c.group, c.text, c.tone]), [
    ["linear:in progress", "Linear", "2", ""],
    ["linear:in review", "Linear", "1", ""],
    ["linear:todo", "Linear", "0", "none"],
    ["review", "GitHub", "1", "ask"],
    ["assigned", "GitHub", "0", "none"],
    ["health", "Diagonal", "3.20 ms", "bad"],
  ]);
  assert.equal(await page.locator(".crew-glance").count(), 0, "the page draws no counts of its own");
  // The native count's click: its menu beneath where the app says it is.
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("paseo:bar", { detail: { action: "glance:review", x: 900, y: -32, width: 40, height: 22 } })));
  const menu = page.getByRole("menu", { name: "Pull requests asking your review" });
  await menu.waitFor();
  const box = (await menu.boundingBox())!;
  assert.ok(Math.abs(box.x - 900) <= 1 && box.y >= 0 && box.y <= 12, `beneath it: ${JSON.stringify(box)}`);
  await menu.getByRole("menuitem", { name: /Add a cache/ }).waitFor();
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "detached" });
  // ⌘K asks the app to click the count, so the menu opens beneath it.
  await page.keyboard.press("Meta+k");
  await palette(page).getByRole("combobox").fill("asking your review");
  await palette(page).getByRole("option", { name: /Show pull requests asking your review/ }).click();
  await waitFor(() => sent(page, "glanceClick"), (m) => m.length === 1, "the app asked to click it");
  assert.equal((await sent(page, "glanceClick"))[0]!.id, "review");
  await page.context().close();
});

test("at a glance shows nothing while Linear, GitHub and Diagonal health are off, and asks nothing", async () => {
  let asked = 0;
  const page = await open({ lists: { settings: { integrations: { linear: false, github: false, health: false, typesafe: false } } } });
  page.on("request", (r) => r.url().includes("/api/glance") && asked++);
  await map(page).locator(".crew-node").first().waitFor();
  await page.waitForTimeout(300);
  assert.equal(await page.locator(".crew-glance").count(), 0);
  assert.equal(asked, 0);
  await page.context().close();
});

test("in a browser, picking a robot opens it in focus (the map steps aside, ← Crew goes back), its robot above the message box and beside its replies; Esc leaves the message box, then closes it", async () => {
  const page = await open();
  const node = page.locator('.crew-node[data-state="idle"]').first();
  const name = (await node.locator(".crew-node-name").textContent())!;
  const key = (await node.getAttribute("data-key"))!;
  await node.click();
  await page.locator(".wt-workspace .crew-detail .session").waitFor();
  assert.equal(await page.locator(".session").count(), 1, "one copy of the conversation");
  assert.equal(await page.locator(".crew-board").count(), 0, "the map is unmounted in focus");
  // Focus (in a browser): the map steps aside, the tiled workspace takes the window under a strip back to the crew.
  const focusStrip = page.getByRole("navigation", { name: "The crew" });
  await focusStrip.waitFor();
  const [stripBox, drawer] = await Promise.all([focusStrip, page.locator(".wt-workspace")].map((l) => l.evaluate((el) => el.getBoundingClientRect().toJSON())));
  assert.ok(drawer.top >= stripBox.bottom - 1 && drawer.left <= 1 && drawer.width >= stripBox.width - 2, `the conversation under the strip, the window wide: ${JSON.stringify({ stripBox, drawer })}`);
  // The strip is only ← Crew now (no tabs for the other robots: the user's call); the conversation's own "← Fleet"
  // gives way to it.
  assert.equal(await focusStrip.locator(".crew-focus-agent").count(), 0);
  await focusStrip.getByRole("button", { name: "Crew" }).waitFor();
  assert.equal(await page.locator(".wt-workspace .session-back").isVisible(), false);
  // The robot, its state and progress sit at the foot, above the message box.
  const stage = page.locator(".crew-detail .session-footer .crew-stage");
  assert.equal(await stage.getAttribute("data-state"), "idle");
  const [strip, input] = await Promise.all([stage, page.locator(".crew-detail .session-footer textarea").first()].map((l) => l.evaluate((el) => el.getBoundingClientRect().toJSON())));
  assert.ok(strip.bottom <= input.top + 1, "above the message box");
  await page.locator(".crew-detail .msg.assistant .msg-avatar .crew-bot").waitFor();
  assert.match((await page.locator(".crew-detail .session-title").textContent())!, new RegExp(name));
  assert.equal(await page.locator(".crew-stage button").count(), 0, "no buttons on the card");
  // Esc in the message box only leaves it; the next Esc closes the conversation, and the robot it left has the keyboard.
  const box = page.locator(".crew-detail .session-footer textarea").first();
  await box.focus();
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.activeElement?.matches("textarea"));
  assert.equal(await page.locator(".wt-workspace").count(), 1, "still open after leaving the message box");
  await page.keyboard.press("Escape");
  await page.locator(".wt-workspace").waitFor({ state: "detached" });
  await page.waitForFunction((k) => document.activeElement?.getAttribute("data-key") === k, key);
  // The arrow keys move through the map.
  await page.keyboard.press("ArrowRight");
  assert.notEqual(await page.evaluate(() => document.activeElement?.getAttribute("data-key")), key);
  // A workspace's head opens the workspace beside the map (no focus); Esc closes that too.
  await page.locator(".crew-head.workspace").first().click();
  await page.locator(".crew-drawer .place").first().waitFor();
  assert.equal(await page.locator(".crew-stage").count(), 0);
  assert.equal(await page.locator(".crew-board").evaluate((el) => getComputedStyle(el).visibility), "visible", "the map stays beside a workspace");
  assert.equal(await page.getByRole("navigation", { name: "The crew" }).count(), 0);
  await page.keyboard.press("Escape");
  await page.locator(".crew-drawer").waitFor({ state: "detached" });
  await page.context().close();
});

test("a started conversation's permission mode still changes, from its message box and from ⌘K", async () => {
  const posts: { path: string; body: any }[] = [];
  const page = await open({
    detail: { Mode: "default", AvailableModes: [{ id: "default", label: "Always Ask" }, { id: "acceptEdits", label: "Accept Edits" }, { id: "plan", label: "Plan" }] },
    accept: (path, body) => (posts.push({ path, body }), true),
  });
  await page.locator('.crew-node[data-state="idle"]').first().click();
  await page.locator(".wt-workspace .session .msg.user").first().waitFor();
  // Started: the mode is a picker in the settings line, set to the conversation's mode.
  const picker = page.locator(".wt-workspace .session-footer").getByLabel("Permission mode");
  await picker.waitFor({ state: "attached" });
  assert.equal(await picker.inputValue(), "default");
  assert.equal(await picker.isDisabled(), false);
  assert.equal((await page.locator(".wt-workspace .session-footer .agent-controls .control > span").allInnerTexts()).join(" "), "Always Ask");
  await picker.selectOption("plan");
  await waitFor(() => posts.find((p) => p.path.endsWith("/mode")), Boolean, "the mode to be set");
  assert.equal(posts.find((p) => p.path.endsWith("/mode"))!.body.mode, "plan");
  // ⌘K offers the other modes.
  await page.keyboard.press("Meta+k");
  await palette(page).getByRole("combobox").fill("permission mode");
  const options = palette(page).getByRole("option", { name: /^Set the permission mode/ });
  await options.first().waitFor();
  assert.deepEqual(
    (await options.allTextContents()).map((t) => t.replace(/Command.*$/, "").trim()),
    ["Set the permission mode: Accept Edits", "Set the permission mode: Plan"],
    "every mode but the one it's in",
  );
  await palette(page).getByRole("option", { name: /Set the permission mode: Accept Edits/ }).click();
  await waitFor(() => posts.filter((p) => p.path.endsWith("/mode")).length, (n) => n === 2, "the second mode change");
  assert.equal(posts.filter((p) => p.path.endsWith("/mode"))[1]!.body.mode, "acceptEdits");
  await page.context().close();
});

test("a row's workspace panels are one height, and so are their robots", async () => {
  const page = await open();
  await map(page).locator(".crew-node").first().waitFor();
  const rows = await page.locator(".crew-workspaces").evaluateAll((grids) =>
    grids.map((g) => {
      const panels = [...g.querySelectorAll(":scope > .crew-ws")].map((el) => el.getBoundingClientRect());
      const byTop = new Map<number, number[]>();
      for (const r of panels) byTop.set(Math.round(r.top), [...(byTop.get(Math.round(r.top)) ?? []), Math.round(r.height)]);
      return [...byTop.values()];
    }),
  );
  let compared = 0;
  for (const row of rows.flat()) if (row.length > 1) {
    compared++;
    assert.equal(new Set(row).size, 1, `heights ${row}`);
  }
  assert.ok(compared > 0, "some row has several panels");
  const nodes = await page.locator(".crew-node").evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().height)));
  assert.equal(new Set(nodes).size, 1, `node heights ${[...new Set(nodes)]}`);
  await page.context().close();
});

test("the panel beside the map (a workspace) resizes from its left edge, and keeps its width", async () => {
  const page = await open();
  await map(page).locator(".crew-node").first().waitFor();
  await page.locator(".crew-head.workspace").first().click();
  await page.locator(".crew-drawer .place").first().waitFor();
  const width = () => page.locator(".crew-drawer").evaluate((el) => Math.round(el.getBoundingClientRect().width));
  const before = await width();
  const edge = page.getByRole("separator", { name: "Resize the conversation" });
  const box = (await edge.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 150, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  const dragged = await width();
  assert.ok(Math.abs(dragged - (before + 150)) <= 2, `${before} → ${dragged}`);
  // The keyboard nudges it; it never takes all the map.
  await edge.focus();
  await page.keyboard.press("ArrowLeft");
  assert.equal(await width(), dragged + 16);
  for (let i = 0; i < 80; i++) await page.keyboard.press("Shift+ArrowLeft");
  const widest = await width();
  const mapLeft = await page.locator(".crew-board").evaluate((el) => Math.round(el.getBoundingClientRect().width));
  assert.ok(mapLeft >= 318, `the map keeps ${mapLeft}px`);
  // Kept across a reload; a double-click puts the default back.
  await page.reload();
  await page.locator(".crew-drawer .place").first().waitFor();
  assert.equal(await width(), widest);
  await page.getByRole("separator", { name: "Resize the conversation" }).dblclick();
  assert.equal(await width(), before);
  await page.context().close();
});

test("the pages keep the Galaxy theme while Crew is the map style, whatever tab shows", async () => {
  const page = await open();
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await map(page).locator(".crew-node").first().waitFor();
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
  assert.equal(await theme(), "galaxy");
  // Settings (or GitHub, Activity): Crew gives way, the theme stays.
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("paseo:mode", { detail: { mode: "settings" } })));
  await page.locator(".crew-map").waitFor({ state: "detached" });
  await page.waitForTimeout(100);
  assert.equal(await theme(), "galaxy");
  await page.context().close();
});

test("a workspace's medallions show what they mean on hover", async () => {
  const labelled = structuredClone(dungeon);
  labelled.workspaces[0]!.labels = ["CI running", "Awaiting review"];
  const page = await open({ fleet: labelled });
  const ws = page.locator(".crew-ws").filter({ has: page.locator(".crew-medals") }).first();
  const medal = ws.locator(".crew-medals .crew-status").first();
  await medal.waitFor();
  await medal.hover();
  const tip = page.locator(".tooltip.shown");
  await tip.waitFor();
  assert.match((await tip.textContent())!, /^CI running/);
  await ws.locator(".crew-medals .crew-status").nth(1).hover();
  await page.waitForFunction(() => /^Awaiting review/.test(document.querySelector(".tooltip.shown")?.textContent ?? ""));
  await page.context().close();
});

test("the conversation's chat input shows how full its context window is, and workspace medallions sit in the header", async () => {
  const page = await open({ usage: { ContextUsedTokens: 150_000, ContextMaxTokens: 200_000, InputTokens: 1200, CachedTokens: 48_000, OutputTokens: 900, CostUsd: 0.4 } });
  await page.locator('.crew-node[data-state="idle"]').first().click();
  const meter = page.locator(".crew-detail .composer2 .context-meter");
  await meter.waitFor();
  assert.equal(await page.locator(".crew-detail .session-header .context-meter").count(), 0, "usage moved out of the header");
  assert.equal(await meter.textContent(), "", "no inline token counts or percentage");
  assert.equal(await meter.getAttribute("aria-valuetext"), "150k / 200k · 75%");
  assert.equal(await meter.getAttribute("aria-label"), "Context window");
  assert.ok((await meter.boundingBox())!.width <= 24);
  assert.equal(await meter.evaluate((el) => getComputedStyle(el).backgroundColor), "rgba(0, 0, 0, 0)");
  assert.equal(await meter.getAttribute("data-level"), "high");
  assert.ok(Number(await meter.locator(".context-ring-fill").getAttribute("stroke-dasharray").then((d) => d!.split(" ")[0])) > 0);
  await meter.hover();
  await page.waitForFunction(() => /^Context: 150,000 of 200,000 tokens \(75%\); last turn 1\.2k in · 48k cached · 900 out · \$0\.40/.test(document.querySelector(".tooltip.shown")?.textContent ?? ""));
  await page.mouse.move(0, 0);
  await page.locator(".tooltip.shown").waitFor({ state: "hidden" });
  await meter.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await page.locator(".tooltip.shown", { hasText: "150,000 of 200,000 tokens (75%)" }).waitFor();
  await page.keyboard.press("Escape");
  // Workspace status medallions live in the header alongside the workspace branch/links, not down in .crew-stage.
  await page.locator(".crew-detail .session-links .session-medals .crew-medals").waitFor();
  assert.equal(await page.locator(".crew-detail .crew-stage .crew-medals").count(), 0);
  // The header always shows which host the workspace is on (local and remote alike).
  const hostChip = page.locator(".crew-detail .session-meta .session-host");
  await hostChip.waitFor();
  assert.equal((await hostChip.textContent())?.trim(), "local");
  // Open a remote host's agent too and verify its resolved host label shows.
  await page.locator(".crew-focus-back").click();
  const remoteHostSection = page.locator('.crew-host:not([data-host="local"])').first();
  await remoteHostSection.locator(".crew-node").first().click();
  await hostChip.waitFor();
  const remoteHost = (await hostChip.textContent())?.trim();
  assert.ok(remoteHost && remoteHost !== "local" && remoteHost !== "remote host", `expected resolved remote host label, got ${remoteHost}`);
  await page.context().close();
});

test("without a context limit, the composer keeps last-turn details in a tooltip", async () => {
  const page = await open({ usage: { OutputTokens: 2400, CostUsd: 1.25 } });
  await page.locator('.crew-node[data-state="idle"]').first().click();
  const usage = page.getByRole("img", { name: "Last turn usage" });
  await usage.waitFor();
  assert.equal(await usage.textContent(), "");
  assert.equal(await usage.locator(".context-ring").count(), 0);
  await usage.hover();
  await page.locator(".tooltip.shown", { hasText: "Last turn: 2.4k out · $1.25" }).waitFor();
  await page.context().close();
});

test("tiles lie on their side, shorter, when the map is narrowed by what opens beside it", async () => {
  const page = await open();
  const node = page.locator('.crew-node[data-state="idle"]').first();
  await node.waitFor();
  const shape = () =>
    node.evaluate((el) => {
      const r = el.getBoundingClientRect(), bot = el.querySelector(".crew-portrait")!.getBoundingClientRect(), text = el.querySelector(".crew-node-text")!.getBoundingClientRect();
      return { width: r.width, height: r.height, beside: bot.right <= text.left + 1 };
    });
  const tall = await shape();
  assert.equal(tall.beside, false, "standing: the name under the robot");
  // A workspace opens beside the map (an agent opens in focus, the map stepping aside).
  await page.locator(".crew-head.workspace").first().click();
  await page.locator(".crew-drawer .place").first().waitFor();
  const side = await shape();
  assert.equal(side.beside, true, "on its side: the name beside the robot");
  assert.ok(side.height < tall.height * 0.6 && side.width > tall.width, `${JSON.stringify(tall)} → ${JSON.stringify(side)}`);
  // A working robot's bar runs its text's full width, to the tile's right padding.
  const bar = await page.locator('.crew-board .crew-node[data-state="running"]').first().evaluate((el) => {
    const r = el.getBoundingClientRect(), text = el.querySelector(".crew-node-text")!.getBoundingClientRect(), bar = el.querySelector(".crew-progress")!.getBoundingClientRect();
    return { left: bar.left - text.left, right: text.right - bar.right, toEdge: r.right - bar.right, pad: parseFloat(getComputedStyle(el).paddingRight) };
  });
  assert.ok(Math.abs(bar.left) <= 1 && Math.abs(bar.right) <= 1 && Math.abs(bar.toEdge - bar.pad) <= 2, `bar spans the text: ${JSON.stringify(bar)}`);
  await page.keyboard.press("Escape");
  await page.locator(".crew-drawer").waitFor({ state: "detached" });
  assert.equal((await shape()).beside, false, "standing again with the room back");
  await page.context().close();
});

test("the map's header keeps its title readable when the conversation narrows the map: the tools wrap beneath it", async () => {
  const page = await open();
  // The drawer as wide as it goes leaves the board 320–500 px.
  await page.evaluate(() => localStorage.setItem("paseo-command:crew:drawerWidth", JSON.stringify(760)));
  await page.reload();
  const node = page.locator(".crew-node").first();
  await node.waitFor();
  await page.locator(".crew-head.workspace").first().click();
  await page.locator(".crew-drawer .place").first().waitFor();
  for (const width of [1260, 1100, 1000, 920]) {
    await page.setViewportSize({ width, height: 800 });
    const head = await page.locator(".crew-board-head").evaluate((el) => {
      const line = el.querySelector(".crew-board-title h2")!, title = line.getBoundingClientRect();
      const parts = [...el.querySelectorAll(".crew-board-title, .crew-glance")].map((p) => p.getBoundingClientRect());
      let overlap = false;
      for (let i = 0; i < parts.length; i++)
        for (let j = i + 1; j < parts.length; j++) {
          const a = parts[i], b = parts[j];
          if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlap = true;
        }
      const lineHeight = parseFloat(getComputedStyle(line).lineHeight) || title.height;
      return { board: el.getBoundingClientRect().width, titleLines: Math.round(title.height / lineHeight), overlap, fits: parts.every((r) => r.right <= el.getBoundingClientRect().right + 1) };
    });
    assert.equal(head.titleLines, 1, `"Your crew" on one line at ${width}px: ${JSON.stringify(head)}`);
    assert.equal(head.overlap, false, `nothing in the header overlaps at ${width}px`);
    assert.equal(head.fits, true, `the header fits the board at ${width}px: ${JSON.stringify(head)}`);
  }
  await page.context().close();
});

test("cards keep to one grid of equal columns, each spanning its robots, no row left short a card could fill; tiles fill their cards", async () => {
  // Long titles, as Linear-named workspaces and agents have: a card's width never follows its text.
  const long = structuredClone(dungeon);
  for (const w of long.workspaces) w.name = `DE-8379 · Commit custom workspace field definitions and values to Git (${w.name})`;
  for (const a of long.agents) a.name = `DE-8379 · Commit custom workspace field definitions and values to Git`;
  const page = await open({ fleet: long });
  await map(page).locator(".crew-node").first().waitFor();
  const check = () =>
    page.evaluate(() => {
      const bad: string[] = [];
      const cols = Number(getComputedStyle(document.querySelector(".crew-board")!).getPropertyValue("--crew-cols"));
      let one = 0;
      // Every group keeps to the board's columns.
      const board = document.querySelector(".crew-hosts")!.getBoundingClientRect();
      const col = (board.width - (cols - 1) * 14) / cols;
      for (const g of document.querySelectorAll(".crew-workspaces")) {
        const box = g.getBoundingClientRect();
        const cards = [...g.querySelectorAll<HTMLElement>(":scope > .crew-ws")].map((c) => ({
          label: c.getAttribute("aria-label"),
          n: Math.max(1, c.querySelectorAll(".crew-node").length),
          r: c.getBoundingClientRect(),
        }));
        let spans = 0;
        for (const c of cards) {
          const span = Math.min(cols, c.n);
          spans += span;
          const want = span * col + (span - 1) * 14;
          if (Math.abs(c.r.width - want) > 1.5) bad.push(`${c.label}: ${Math.round(c.r.width)} wide, not ${Math.round(want)} (${span} of ${cols} columns)`);
          if (c.n === 1) one = one || Math.round(c.r.width);
          if (c.n === 1 && Math.abs(Math.round(c.r.width) - one) > 1) bad.push(`${c.label}: one-robot cards differ (${Math.round(c.r.width)} vs ${one})`);
        }
        // A row ends early only where no card from a later row would fit in what it leaves.
        const tops = [...new Set(cards.map((c) => Math.round(c.r.top)))].sort((x, y) => x - y);
        for (const top of tops) {
          const room = box.right - Math.max(...cards.filter((c) => Math.round(c.r.top) === top).map((c) => c.r.right));
          const later = cards.filter((c) => Math.round(c.r.top) > top);
          for (const c of later) if (c.r.width + 14 <= room + 1.5) bad.push(`${c.label} would fit in the ${Math.round(room)}px a row above leaves`);
        }
        void spans;
      }
      // Tiles fill each line of their card.
      for (const n of document.querySelectorAll(".crew-nodes")) {
        const right = n.getBoundingClientRect().right - parseFloat(getComputedStyle(n).paddingRight);
        const ends = new Map<number, number>();
        for (const el of n.querySelectorAll(":scope > .crew-node")) {
          const r = el.getBoundingClientRect();
          ends.set(Math.round(r.top), Math.max(ends.get(Math.round(r.top)) ?? 0, r.right));
        }
        for (const end of ends.values()) if (right - end > 1.5) bad.push(`tiles leave ${Math.round(right - end)}px`);
      }
      return { cols, bad };
    });
  const wide = await check();
  assert.ok(wide.cols >= 3, `columns: ${wide.cols}`);
  assert.deepEqual(wide.bad, []);
  // A workspace opens beside the map (an agent opens in focus, the map stepping aside).
  await page.locator(".crew-head.workspace").first().click();
  await page.locator(".crew-drawer .place").first().waitFor();
  await page.waitForTimeout(100);
  const narrow = await check();
  assert.ok(narrow.cols < wide.cols, `fewer columns beside the workspace: ${narrow.cols}`);
  assert.deepEqual(narrow.bad, []);
  await page.context().close();
});

test("a folded project or host shows its agents' states as a tally on its head", async () => {
  const page = await open();
  await page.locator(".crew-node").first().waitFor();
  const project = page.locator(".crew-project").first();
  const states = await project.locator(".crew-node").evaluateAll((els) => els.map((el) => el.getAttribute("data-state")));
  assert.equal(await project.locator(".crew-tally").count(), 0, "no tally while open");
  await project.locator(".crew-project-head .crew-fold").click();
  const tally = project.locator(".crew-project-head .crew-tally-item");
  await tally.first().waitFor();
  const shown = await tally.evaluateAll((els) => els.map((el) => [el.getAttribute("data-state"), Number(el.textContent)] as const));
  const expected = new Map<string, number>();
  for (const s of states) expected.set(s!, (expected.get(s!) ?? 0) + 1);
  assert.deepEqual(new Map(shown), expected, "a count for each state its agents are in");
  assert.equal(shown.length, expected.size);
  // A folded host counts all its agents.
  const host = page.locator(".crew-host[data-host]").first();
  const all = await host.locator(".crew-node").count();
  await host.locator(".crew-host-head .crew-fold").click();
  const hostTally = host.locator(".crew-host-head .crew-tally-item");
  await hostTally.first().waitFor();
  const total = (await hostTally.allTextContents()).reduce((n, t) => n + Number(t), 0);
  assert.ok(total >= all, `${total} counted, ${all} on show before folding (its folded project's too)`);
  assert.match((await host.locator(".crew-tally").getAttribute("aria-label"))!, /^\d+ /);
  await page.context().close();
});

test("small hosts and projects sit side by side, each taking only the columns its cards need", async () => {
  const page = await open({ fleet: sideBySide });
  await page.setViewportSize({ width: 1730, height: 1000 });
  await map(page).locator(".crew-node").first().waitFor();
  const boxes = async () =>
    page.evaluate(() => {
      const hosts = [...document.querySelectorAll(".crew-hosts > .crew-host")].map((h) => ({
        name: h.getAttribute("aria-label"),
        top: Math.round(h.getBoundingClientRect().top),
        left: Math.round(h.getBoundingClientRect().left),
        right: Math.round(h.getBoundingClientRect().right),
        projects: [...h.querySelectorAll(":scope > .crew-project")].map((p) => ({ name: p.getAttribute("aria-label"), top: Math.round(p.getBoundingClientRect().top), left: Math.round(p.getBoundingClientRect().left), width: Math.round(p.getBoundingClientRect().width) })),
      }));
      const cards = [...document.querySelectorAll(".crew-ws")].map((c) => Math.round(c.getBoundingClientRect().width));
      return { hosts, cards };
    });
  const wide = await boxes();
  const [local, lab] = wide.hosts;
  // This Mac's two one-card projects side by side, and the lab beside this Mac.
  assert.equal(local!.projects.length, 2);
  assert.equal(local!.projects[0]!.top, local!.projects[1]!.top, "this Mac's projects on one row");
  assert.ok(local!.projects[1]!.left > local!.projects[0]!.left);
  assert.equal(lab!.top, local!.top, "the hosts on one row");
  assert.ok(lab!.left >= local!.right, "the lab beside this Mac");
  // Every card one column wide, whatever group it's in.
  assert.ok(Math.max(...wide.cards) - Math.min(...wide.cards) <= 1, `cards: ${wide.cards}`);
  // Folding a host makes it one column: the next sits beside it.
  await page.locator(".crew-host[data-host] .crew-host-head .crew-fold").first().click();
  await waitFor(boxes, (b) => b.hosts[0]!.right - b.hosts[0]!.left <= wide.cards[0]! + 1, "the folded host one column wide");
  // Narrower, a host that doesn't fit beside another goes beneath it.
  await page.locator(".crew-host[data-host] .crew-host-head .crew-fold").first().click();
  await page.setViewportSize({ width: 1100, height: 1000 });
  await waitFor(boxes, (b) => b.hosts[1]!.top > b.hosts[0]!.top, "the lab beneath this Mac");
  await page.context().close();
});

test("hosts reorder by dragging a head, ⌥↑ / ⌥↓ on it or ⌘K, and keep their order", async () => {
  const page = await open({ fleet: sideBySide });
  await map(page).locator(".crew-node").first().waitFor();
  const order = () => page.locator(".crew-host").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
  assert.deepEqual(await order(), ["local", "DIAGONAL-LAB-1"]);
  // Drag the lab's head onto this Mac's, its first half: the lab goes first.
  const lab = page.locator('.crew-host[aria-label="DIAGONAL-LAB-1"] .crew-host-head');
  const local = page.locator('.crew-host[aria-label="local"]');
  await lab.dragTo(local, { targetPosition: { x: 10, y: 10 } });
  await waitFor(order, (o) => o[0] === "DIAGONAL-LAB-1", "the lab first");
  assert.equal(await page.locator(".crew-host[data-drop], .crew-host[data-dragging]").count(), 0, "no drag marks left");
  // Kept across a reload.
  await page.reload();
  await map(page).locator(".crew-node").first().waitFor();
  assert.deepEqual(await order(), ["DIAGONAL-LAB-1", "local"]);
  // ⌥↓ on its head moves it later, keeping the keyboard.
  await page.locator('.crew-host[aria-label="DIAGONAL-LAB-1"] .crew-host-head .crew-fold').focus();
  await page.keyboard.press("Alt+ArrowDown");
  await waitFor(order, (o) => o[0] === "local", "the lab later");
  await waitFor(() => page.evaluate(() => document.activeElement?.closest(".crew-host")?.getAttribute("aria-label")), (n) => n === "DIAGONAL-LAB-1", "the head keeps the keyboard");
  // ⌘K moves it back, then resets the order.
  await page.keyboard.press("Meta+k");
  await palette(page).getByRole("combobox").fill("Move host");
  assert.deepEqual(
    (await palette(page).getByRole("option", { name: /^Move host/ }).allTextContents()).map((t) => t.replace(/Command.*$/, "").trim()).sort(),
    ["Move host “DIAGONAL-LAB-1” earlier", "Move host “LOCAL” later"],
  );
  await palette(page).getByRole("option", { name: /Move host “DIAGONAL-LAB-1” earlier/ }).click();
  await waitFor(order, (o) => o[0] === "DIAGONAL-LAB-1", "earlier again");
  // And back to the fleet's order (J/K follow it too: conversationOrder.test.ts).
  await page.keyboard.press("Meta+k");
  await palette(page).getByRole("combobox").fill("Reset the host order");
  await palette(page).getByRole("option", { name: /Reset the host order/ }).click();
  await waitFor(order, (o) => o[0] === "local", "the fleet's order again");
  await page.context().close();
});

test("folded projects stay folded across a reload", async () => {
  const page = await open();
  await map(page).locator(".crew-node").first().waitFor();
  const all = await page.locator(".crew-node").count();
  const project = (await page.locator(".crew-head.project").first().textContent())!;
  await page.getByRole("button", { name: `Hide ${project}` }).first().click();
  const fewer = await page.locator(".crew-node").count();
  assert.ok(fewer < all);
  await page.reload();
  await map(page).locator(".crew-node").first().waitFor();
  assert.equal(await page.locator(".crew-node").count(), fewer, "kept across a reload");
  await page.context().close();
});

test("in the macOS app: a tool row's web address opens in the agent's browser, shown for it", async () => {
  const page = await open({
    mac: true,
    timeline: [
      { kind: "user", text: "Build the preview", messageId: "u1" },
      { kind: "tool", id: "t1", name: "Task_notification", status: "completed", summary: 'Background command "Run the preview" completed: http://localhost:4173/', detail: "Preview at http://localhost:4173/app.\nAlso https://example.com/docs" },
      { kind: "assistant", text: "The preview is up.", messageId: "r1" },
    ],
  });
  await map(page).locator(".crew-node").first().waitFor();
  await page.locator('.crew-node[data-state="idle"]').first().click();
  await page.locator(".crew-detail .step.tool").waitFor();
  assert.equal(await page.locator(".board-browser").count(), 0, "the browser is hidden");
  // In the row's summary: the browser shows and the address opens there; the row doesn't fold open.
  await page.locator(".crew-detail .step.tool .tool-link").click();
  await page.locator(".board-browser.crew").waitFor();
  const opened = await waitFor(() => sent(page, "browserDo"), (m) => m.some((x) => x.action === "open"), "opened in the agent's browser");
  assert.equal(opened.find((x) => x.action === "open")!.url, "http://localhost:4173/");
  assert.equal(await page.locator(".crew-detail .step-detail").count(), 0);
  // In what it returned: links, without the sentence's full stop, also to the agent's browser (now showing).
  await page.locator(".crew-detail .step.tool b").click();
  const links = page.locator(".crew-detail .step-detail a.tool-link");
  assert.deepEqual(await links.allInnerTexts(), ["http://localhost:4173/app", "https://example.com/docs"]);
  await links.nth(1).click();
  await waitFor(() => sent(page, "browserDo"), (m) => m.some((x) => x.action === "open" && x.url === "https://example.com/docs"), "the second address in the agent's browser");
  assert.equal((await sent(page, "openLink")).length, 0, "not your default browser");
  await page.context().close();
});

test("in the macOS app: the open agent's browser stands beside its conversation (⇧⌘B, B, ⌘K)", async () => {
  const page = await open({ mac: true });
  await map(page).locator(".crew-node").first().waitFor();
  await page.locator('.crew-node[data-state="idle"]').first().click();
  await page.locator(".crew-detail .session").waitFor();
  // The card above the message box has no buttons now (the user's call): no workspace chip, Browser or Editor.
  assert.equal(await page.locator(".crew-stage button").count(), 0);
  assert.equal(await page.locator(".wt-pane").count(), 1, "starts as a single pane");
  const showBrowser = () => appEvent(page, "paseo:command", "tools-browser");
  await showBrowser();
  await page.locator(".board-browser.crew").waitFor();
  assert.equal(await page.locator('.wt-pane[data-active-tab="tool:browser"]').count(), 1);
  // Tiled beside the conversation: agent tile on the left, browser tile on the right under its tile header.
  const [chat, browser, tileHead] = await Promise.all([
    '.wt-pane[data-active-tab^="agent:"]',
    ".board-browser.crew",
    '.wt-pane[data-active-tab="tool:browser"] .wt-pane-head',
  ].map((sel) => page.locator(sel).evaluate((el) => el.getBoundingClientRect().toJSON())));
  assert.ok(browser.left >= chat.right - 2 && browser.right >= tileHead.right - 2, `conversation to ${chat.right}, browser from ${browser.left}`);
  assert.ok(browser.top >= tileHead.bottom - 1, "under its tile header");
  assert.equal(await page.locator('.wt-pane[data-active-tab="tool:browser"] [role=tab][aria-selected="true"]').textContent(), "Browser");
  const placed = await waitFor(() => sent(page, "browser"), (m) => (m.at(-1)?.width ?? 0) > 0, "the web page's box told");
  assert.ok(placed.at(-1).x >= chat.right - 2);
  // It follows the split divider as that is resized.
  await page.getByRole("separator", { name: "Resize split columns" }).focus();
  for (let i = 0; i < 2; i++) await page.keyboard.press("Shift+ArrowRight");
  const [chat2, browser2] = await Promise.all(['.wt-pane[data-active-tab^="agent:"]', ".board-browser.crew"].map((sel) => page.locator(sel).evaluate((el) => el.getBoundingClientRect().toJSON())));
  assert.ok(chat2.right > chat.right + 100, "wider");
  assert.ok(Math.abs(browser2.left - chat2.right) <= 4, `conversation to ${chat2.right}, browser from ${browser2.left}`);
  // The workspace tools live right in the unified tile tab bars (Files, Terminal, Browser).
  assert.deepEqual((await page.locator('.wt-tab[data-kind="tool"] .wt-tab-label').allInnerTexts()).sort(), ["Browser", "Files", "Terminal"]);
  // ⇧⌘T opens Terminal into the tool pane alongside Browser; ⇧⌘B switches back; ⇧⌘D focuses the message box.
  await appEvent(page, "paseo:command", "tools-terminal");
  await page.locator('.crew-editor[data-tool="terminal"]').waitFor();
  assert.equal(await page.locator(".board-browser").count(), 0);
  await appEvent(page, "paseo:command", "tools-browser");
  await page.locator(".board-browser.crew").waitFor();
  await appEvent(page, "paseo:command", "tools-terminal");
  await page.locator('.crew-editor[data-tool="terminal"]').waitFor();
  assert.equal(await page.locator(".board-browser").count(), 0);
  await appEvent(page, "paseo:command", "focus-composer");
  await page.waitForFunction(() => document.activeElement?.matches(".crew-detail textarea"));
  // No strip of the other robots in the app: its Crew tab is the way back.
  assert.equal(await page.locator(".crew-focus-strip").count(), 0);
  await appEvent(page, "paseo:command", "tools-toggle");
  await page.locator(".crew-files").waitFor({ state: "detached" });
  assert.equal(await page.locator(".wt-pane").count(), 1);
  // Esc on the Command tab stays there (the user's call): the conversation stays open.
  await page.locator(".crew-detail textarea").first().evaluate((el) => (el as HTMLElement).blur());
  const asked = (await sent(page, "menu")).filter((m) => (m as { action?: string }).action === "crew").length;
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
  assert.equal(await page.locator(".crew-map").getAttribute("data-place"), "conversation", "Esc stays on the Command tab");
  assert.equal((await sent(page, "menu")).filter((m) => (m as { action?: string }).action === "crew").length, asked, "Esc doesn't ask for the Crew tab");
  await page.locator(".crew-detail .session").waitFor();
  // The Crew tab (its tab, ⌘1): the map, the open agent's conversation kept for the Command tab.
  await appEvent(page, "paseo:mode", { mode: "crew" });
  await waitFor(() => page.locator(".crew-map").getAttribute("data-place"), (p) => p === "map", "on the Crew tab");
  assert.equal(await page.locator(".crew-drawer, .wt-workspace").count(), 0, "the conversation waits for the Command tab");
  assert.equal(await page.locator(".crew-node[aria-current], .crew-head[aria-current]").count(), 0, "no card stays marked on the Crew tab");
  assert.equal(await page.locator(".crew-board").evaluate((el) => getComputedStyle(el).visibility), "visible");
  // The same agent clicked again opens it on the Command tab again (nothing about what's open changes).
  await page.locator('.crew-node[data-state="idle"]').first().click();
  await waitFor(() => page.locator(".crew-map").getAttribute("data-place"), (p) => p === "conversation", "the same agent on the Command tab");
  await appEvent(page, "paseo:mode", { mode: "command" });
  await page.locator(".crew-detail .session").waitFor();
  // Opening another robot on the Crew tab moves to the Command tab.
  await appEvent(page, "paseo:mode", { mode: "crew" });
  await waitFor(() => page.locator(".crew-map").getAttribute("data-place"), (p) => p === "map", "on the Crew tab again");
  await page.locator('.crew-node[data-state="running"]').first().click();
  await waitFor(() => page.locator(".crew-map").getAttribute("data-place"), (p) => p === "conversation", "on the Command tab");
  await page.locator(".crew-detail .session").waitFor();
  // A workspace opened on the Crew tab goes there too: the Crew tab is the map alone, full width.
  await appEvent(page, "paseo:mode", { mode: "crew" });
  await waitFor(() => page.locator(".crew-map").getAttribute("data-place"), (p) => p === "map", "on the Crew tab, a third time");
  await page.locator(".crew-head.workspace").first().click();
  await waitFor(() => page.locator(".crew-map").getAttribute("data-place"), (p) => p === "conversation", "the workspace on the Command tab");
  await appEvent(page, "paseo:mode", { mode: "crew" });
  await waitFor(() => page.locator(".crew-map").getAttribute("data-place"), (p) => p === "map", "back on the Crew tab");
  assert.equal(await page.locator(".crew-drawer, .wt-workspace").count(), 0, "nothing beside the map");
  await page.locator('.crew-node[data-state="running"]').first().click();
  await waitFor(() => page.locator(".crew-map").getAttribute("data-place"), (p) => p === "conversation", "the agent on the Command tab again");
  await showBrowser();
  await page.locator(".board-browser.crew").waitFor();
  // B hides it (outside a field), and ⌘K shows it again.
  await page.locator(".crew-stage-state").click();
  await page.keyboard.press("b");
  await page.locator(".board-browser").waitFor({ state: "detached" });
  await page.keyboard.press("Meta+k");
  await palette(page).getByRole("combobox").fill("browser");
  await palette(page).getByRole("option", { name: /Show .*’s browser/ }).click();
  await page.locator(".board-browser.crew").waitFor();
  // New agent (⌘N) opens over the agent: no tools beside it, the web page's box told gone.
  await page.locator(".crew-stage-state").click();
  await page.keyboard.press("Meta+n");
  await page.locator(".crew-detail .new-agent-pills").waitFor();
  await page.locator(".board-browser").waitFor({ state: "detached" });
  assert.equal(await page.locator('.wt-tab[data-kind="tool"]').count(), 0, "no Editor, Terminal or Browser tabs for a new agent");
  await page.context().close();
});

test("in the macOS app: the page lifts the splash and reports the map's place", async () => {
  const page = await open({ mac: true });
  await map(page).locator(".crew-node").first().waitFor();
  await waitFor(() => sent(page, "loaded"), (m) => m.length > 0, "loaded");
  // The map's place: as it moves, the app lays your editor and the agent's browser over their boxes again.
  await waitFor(() => sent(page, "viewport"), (m) => (m.at(-1)?.width ?? 0) > 0 && (m.at(-1)?.height ?? 0) > 0, "the viewport");
  assert.equal((await sent(page, "art")).length, 0, "no native world");
  assert.equal((await sent(page, "pageMap")).length, 0, "nothing to switch off: the page always draws the map");
  await waitFor(() => sent(page, "barState"), (m) => m.at(-1)?.panelAbsent === true, "the bar's panel buttons go");
  // No Terminal tab follows the selection any more: the page tells the app no workspace.
  await page.locator(".crew-node").first().click();
  await page.locator(".crew-detail").first().waitFor();
  assert.equal((await sent(page, "workspace")).length, 0);
  // No map styles are offered.
  await page.keyboard.press("Meta+k");
  await palette(page).getByRole("combobox").fill("map");
  await palette(page).getByRole("option").first().waitFor();
  assert.equal(await palette(page).getByRole("option", { name: /Use the .* map/ }).count(), 0);
  await page.context().close();
});


test("while Probe reviews a workspace's pull request, its card says so: a ring round the medallion, a blue edge and a scan", async () => {
  const ws = dungeon.workspaces[0]!;
  const page = await open({ lists: { probe: { [`${ws.host || "local"}:${ws.workspaceId}`]: { state: "reviewing" } } } });
  const card = map(page).locator(".crew-ws.probe-reviewing");
  await card.waitFor();
  assert.equal(await card.count(), 1, "only the reviewed workspace");
  const medal = card.locator(".crew-probe-reviewing .crew-status");
  assert.equal(await medal.getAttribute("data-tip"), "Probe: reviewing the pull request now.");
  await page.context().close();
});

test("the Command tab with nothing open says so, centred in the space beside the crew list", async () => {
  const page = await open({ mac: true });
  await map(page).locator(".crew-node").first().waitFor();
  await appEvent(page, "paseo:mode", { mode: "command" });
  const empty = page.locator(".crew-command-empty");
  await empty.waitFor();
  assert.equal(await page.locator(".crew-board").count(), 0, "Command without a conversation doesn't mount the map");
  const side = (await page.getByRole("navigation", { name: "Crew list" }).boundingBox())!;
  const frame = (await page.locator(".crew-map").boundingBox())!;
  const word = (await empty.locator("p").first().boundingBox())!;
  const free = (side.x + side.width + frame.x + frame.width) / 2;
  assert.ok(Math.abs(word.x + word.width / 2 - free) < 2, `the word at ${word.x + word.width / 2}, the free space's middle at ${free}`);
  await page.context().close();
});

test("in the macOS app the Command tab has the crew as a list on its left; ⌘S hides and shows it, and the Crew tab keeps the map", async () => {
  const page = await open({ mac: true });
  await map(page).locator(".crew-node").first().waitFor();
  assert.equal(await page.locator(".crew-side").count(), 0, "no list beside the map on the Crew tab");
  await page.locator('.crew-node[data-state="idle"]').first().click();
  await waitFor(() => page.locator(".crew-map").getAttribute("data-place"), (p) => p === "conversation", "on the Command tab");
  const side = page.getByRole("navigation", { name: "Crew list" });
  await side.waitFor();
  assert.equal(await page.locator(".crew-board").count(), 0, "only the Crew list mounts beside the conversation");
  // Every agent is a row; the open one is marked and non-selected rows are subtly dimmed; the conversation stands right of the list.
  assert.equal(await side.locator(".crew-side-card").count(), dungeon.agents.filter((a) => !(a as { child?: unknown }).child).length);
  const open1 = await side.locator('.crew-side-card[aria-current="true"]').getAttribute("data-key");
  assert.ok(open1);
  const [selectedOpacity, otherOpacity] = await Promise.all([
    side.locator('.crew-side-card[aria-current="true"]').evaluate((el) => Number(getComputedStyle(el).opacity)),
    side.locator('.crew-side-card:not([aria-current="true"])').first().evaluate((el) => Number(getComputedStyle(el).opacity)),
  ]);
  assert.equal(selectedOpacity, 1, "selected sidebar conversation stays at full opacity");
  assert.ok(otherOpacity < 0.9 && otherOpacity >= 0.7, `non-selected sidebar conversations are gently recessed (${otherOpacity})`);
  const sideBox = (await side.boundingBox())!;
  const drawerBox = (await page.locator(".wt-workspace").boundingBox())!;
  assert.ok(drawerBox.x >= sideBox.x + sideBox.width - 1, `the conversation (${drawerBox.x}) starts right of the list (${sideBox.x + sideBox.width})`);
  // With a tool beside the conversation, the tool tile starts right of the conversation, the list still on the left.
  await appEvent(page, "paseo:command", "tools-browser");
  await page.locator(".board-browser.crew").waitFor();
  const [chat, browser, tileHead] = await Promise.all([
    '.wt-pane[data-active-tab^="agent:"]',
    ".board-browser.crew",
    '.wt-pane[data-active-tab="tool:browser"] .wt-pane-head',
  ].map((sel) => page.locator(sel).evaluate((el) => el.getBoundingClientRect().toJSON())));
  assert.ok(chat.left >= sideBox.x + sideBox.width - 1, "the conversation right of the list");
  assert.ok(Math.abs(browser.left - chat.right) <= 4 && Math.abs(tileHead.left - chat.right) <= 4, `conversation to ${chat.right}, browser from ${browser.left}, tabs from ${tileHead.left}`);
  if (process.env.CREW_SHOT) {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.screenshot({ path: process.env.CREW_SHOT });
  }
  await page.getByRole("button", { name: "Close Browser" }).click();
  await page.locator(".board-browser.crew").waitFor({ state: "detached" });
  // A row opens its agent.
  const other = side.locator('.crew-side-card[data-state="running"]').first();
  const otherKey = await other.getAttribute("data-key");
  await other.click();
  await waitFor(() => side.locator('.crew-side-card[aria-current="true"]').getAttribute("data-key"), (k) => k === otherKey, "the card's agent open");
  // Every card names its host (unless grouped by host).
  const wheres = await side.locator(".crew-side-card-where").allInnerTexts();
  assert.equal(wheres.length, await side.locator(".crew-side-card").count(), "each card says where");
  assert.ok(wheres.every((w) => /^(local|staging|prod)/i.test(w)), `hosts first: ${wheres.slice(0, 4)}`);
  // No host level by default: projects, each across hosts. The Display menu groups by status, then host, then none.
  const heads = () => side.locator(".crew-side-group-head .crew-side-group-name").allInnerTexts();
  const byProject = await heads();
  assert.ok(byProject.length > 0 && !byProject.some((h) => /^(local|staging)$/i.test(h)), `project heads: ${byProject}`);
  assert.equal(new Set(byProject.map((h) => h.toLowerCase())).size, byProject.length, "each project once, across hosts");
  await side.getByRole("button", { name: "Display preferences" }).click();
  await side.getByRole("group", { name: "Group by" }).getByRole("menuitemradio", { name: "Status" }).click();
  // The Bots stay pinned first, whatever the grouping; the sessions' groups follow.
  await waitFor(heads, (h) => h[0] === "Bots" && h[1] === "Needs you", "status groups, needing you first");
  await side.getByRole("group", { name: "Group by" }).getByRole("menuitemradio", { name: "Host" }).click();
  await waitFor(heads, (h) => h.some((x) => /local/i.test(x)), "host groups");
  await side.getByRole("group", { name: "Group by" }).getByRole("menuitemradio", { name: "None" }).click();
  await waitFor(heads, (h) => h.length === 1 && h[0] === "Bots", "no groups but the Bots");
  await page.keyboard.press("Escape");
  await side.getByRole("menu").waitFor({ state: "detached" });
  await side.getByRole("button", { name: "Display preferences" }).click();
  await side.getByRole("group", { name: "Group by" }).getByRole("menuitemradio", { name: "Project" }).click();
  await page.keyboard.press("Escape");
  // ⌘S (outside the Files tab) hides it, and the conversation takes the width; ⌘S shows it again, kept across a reload.
  await page.locator(".crew-stage-state").click();
  await page.keyboard.press("Meta+s");
  await side.waitFor({ state: "detached" });
  assert.ok(((await page.locator(".wt-workspace").boundingBox())!.x) < 2, "the conversation from the left edge");
  await page.keyboard.press("Meta+s");
  await side.waitFor();
  await page.keyboard.press("Meta+s");
  await side.waitFor({ state: "detached" });
  await page.reload();
  await page.locator(".crew-map").waitFor();
  await appEvent(page, "paseo:mode", { mode: "command" });
  await page.locator(".crew-detail").waitFor();
  assert.equal(await page.locator(".crew-side").count(), 0, "still hidden after a reload");
  // ⌘K shows it.
  await page.keyboard.press("Meta+k");
  await palette(page).getByRole("combobox").fill("crew list");
  await palette(page).getByRole("option", { name: /Show the crew list/ }).click();
  await side.waitFor();
  // Sidebar search narrows visible cards and Escape clears it; the compose button opens New agent.
  const totalCards = await side.locator(".crew-side-card").count();
  const search = side.getByRole("searchbox", { name: "Search agents" });
  await search.fill("api agent 1");
  await waitFor(() => side.locator(".crew-side-card").count(), (n) => n === 1, "sidebar search filters agents");
  await search.press("Escape");
  await waitFor(() => side.locator(".crew-side-card").count(), (n) => n === totalCards, "Escape clears sidebar search");
  await side.getByRole("button", { name: "New agent" }).click();
  await page.locator(".new-agent .new-agent-pills").waitFor();
  await page.context().close();
});

test("J/K and ↓/↑ step through the crew list in the order it shows, not the map's roster", async () => {
  const page = await open({ mac: true });
  await map(page).locator(".crew-node").first().waitFor();
  await page.locator('.crew-node[data-state="idle"]').first().click();
  const side = page.getByRole("navigation", { name: "Crew list" });
  await side.waitFor();
  const cards = () => side.locator(".crew-side-card").evaluateAll((els) => els.map((el) => el.getAttribute("data-key")));
  const current = () => side.locator('.crew-side-card[aria-current="true"]').getAttribute("data-key");
  // Grouped by status, so its order is far from the roster's (host, project, workspace, age).
  await side.getByRole("button", { name: "Display preferences" }).click();
  await side.getByRole("group", { name: "Group by" }).getByRole("menuitemradio", { name: "Status" }).click();
  await page.keyboard.press("Escape");
  await side.getByRole("menu").waitFor({ state: "detached" });
  await side.locator(".crew-side-card").first().click();
  const order = await cards();
  assert.equal(await current(), order[0]);
  for (const [key, want] of [["j", 1], ["ArrowDown", 2], ["k", 1], ["ArrowUp", 0], ["k", order.length - 1]] as const) {
    await page.locator(".crew-stage-state").click();
    await page.keyboard.press(key);
    await waitFor(current, (k) => k === order[want], `${key}: the card at ${want}`);
  }
  await page.context().close();
});

test("the crew list groups by host, then by project: nested heads, each folding alone, J/K in their order, kept across a reload", async () => {
  // STAGING's "experiments" renamed "core-platform", so one project name is on two hosts.
  const rename = <T extends { name?: string; project?: string }>(rows: T[]) =>
    rows.map((r) => ({ ...r, ...(r.name === "experiments" ? { name: "core-platform" } : {}), ...(r.project === "experiments" ? { project: "core-platform" } : {}) }));
  const fleet = { ...dungeon, projects: rename(dungeon.projects), workspaces: rename(dungeon.workspaces) } as typeof dungeon;
  const page = await open({ mac: true, fleet });
  await map(page).locator(".crew-node").first().waitFor();
  await page.locator('.crew-node[data-state="idle"]').first().click();
  const side = page.getByRole("navigation", { name: "Crew list" });
  await side.waitFor();
  const menu = side.getByRole("menu", { name: "Display preferences" });
  const choose = async (section: string, name: string) => {
    if (!(await menu.count())) await side.getByRole("button", { name: "Display preferences" }).click();
    await menu.getByRole("group", { name: section }).getByRole("menuitemradio", { name, exact: true }).click();
  };
  const thenOptions = () => menu.getByRole("group", { name: "Then by" }).getByRole("menuitemradio").allInnerTexts();
  // Then by: None and the groupings other than Group by's; none at all under None.
  await choose("Group by", "Host");
  assert.deepEqual((await thenOptions()).map((t) => t.trim()), ["None", "Project", "Status"]);
  assert.equal(await menu.getByRole("group", { name: "Then by" }).getByRole("menuitemradio", { name: "None" }).getAttribute("aria-checked"), "true", "None by default");
  await choose("Then by", "Project");
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "detached" });
  const outer = side.locator('.crew-side-group-head[data-level="0"]');
  const inner = side.locator('.crew-side-group-head[data-level="1"]');
  await waitFor(() => inner.count(), (n) => n > 0, "inner heads");
  const outerNames = await outer.locator(".crew-side-group-name").allInnerTexts();
  assert.ok(outerNames.some((h) => /local/i.test(h)), `host heads: ${outerNames}`);
  // Cards say neither host nor project: their heads do.
  const hosts = new Set(outerNames.map((h) => h.toLowerCase()));
  const wheres = await side.locator(".crew-side-card-where").allInnerTexts();
  assert.ok(!wheres.some((w) => w.split(" · ").some((p) => hosts.has(p.toLowerCase()))), `no host on cards: ${wheres.slice(0, 4)}`);
  // A project under two hosts folds under one only.
  const pairs = await side.locator(".crew-side-subgroup").evaluateAll((els) =>
    els.map((el) => ({
      host: el.closest(".crew-side-group:not(.crew-side-subgroup)")!.querySelector(".crew-side-group-name")!.textContent,
      project: el.querySelector(".crew-side-group-name")!.textContent,
      cards: el.querySelectorAll(".crew-side-card").length,
    })),
  );
  const shared = pairs.find((p) => pairs.some((q) => q.project === p.project && q.host !== p.host));
  assert.ok(shared, `a project on two hosts: ${JSON.stringify(pairs)}`);
  const headOf = (host: string, project: string) =>
    side
      .locator(".crew-side-group:not(.crew-side-subgroup)")
      .filter({ has: page.locator('.crew-side-group-head[data-level="0"]', { hasText: host }) })
      .locator('.crew-side-group-head[data-level="1"]', { hasText: project });
  const other = pairs.find((p) => p.project === shared.project && p.host !== shared.host)!;
  const cards = () => side.locator(".crew-side-card").evaluateAll((els) => els.map((el) => el.getAttribute("data-key")));
  const before = (await cards()).length;
  await headOf(shared.host!, shared.project!).click();
  assert.equal(await headOf(shared.host!, shared.project!).getAttribute("aria-expanded"), "false");
  assert.equal(await headOf(other.host!, other.project!).getAttribute("aria-expanded"), "true", "the same project under another host stays open");
  await waitFor(async () => (await cards()).length, (n) => n === before - shared.cards, "its cards hidden");
  // J/K walk the cards as shown, the folded project's left out.
  const order = await cards();
  await side.locator(".crew-side-card").first().click();
  const current = () => side.locator('.crew-side-card[aria-current="true"]').getAttribute("data-key");
  for (const [key, want] of [["j", 1], ["j", 2], ["k", 1]] as const) {
    await page.locator(".crew-stage-state").click();
    await page.keyboard.press(key);
    await waitFor(current, (k) => k === order[want], `${key}: the card at ${want}`);
  }
  // Kept across a reload, the fold too.
  await page.reload();
  await page.locator(".crew-map").waitFor();
  await appEvent(page, "paseo:mode", { mode: "command" });
  await side.waitFor();
  await waitFor(() => inner.count(), (n) => n > 0, "still nested after a reload");
  assert.equal(await headOf(shared.host!, shared.project!).getAttribute("aria-expanded"), "false", "still folded");
  // Group by Project (Then by's own) resets Then by to None.
  await choose("Group by", "Project");
  assert.deepEqual((await thenOptions()).map((t) => t.trim()), ["None", "Status", "Host"]);
  assert.equal(await menu.getByRole("group", { name: "Then by" }).getByRole("menuitemradio", { name: "None" }).getAttribute("aria-checked"), "true");
  await waitFor(() => inner.count(), (n) => n === 0, "one level again");
  // Under None, Then by goes; ⌘K's Then by entries show only while they would change something.
  await choose("Group by", "None");
  assert.equal(await menu.getByRole("group", { name: "Then by" }).count(), 0, "no Then by under None");
  await page.keyboard.press("Escape");
  await page.locator(".crew-stage-state").click();
  await page.keyboard.press("Meta+k");
  await palette(page).getByRole("combobox").fill("then by");
  assert.equal(await palette(page).getByRole("option", { name: /, then by/ }).count(), 0, "no Then by while ungrouped");
  await page.keyboard.press("Escape");
  await choose("Group by", "Host");
  await page.keyboard.press("Escape");
  await page.locator(".crew-stage-state").click();
  await page.keyboard.press("Meta+k");
  await palette(page).getByRole("combobox").fill("crew list by host, then");
  await palette(page).getByRole("option", { name: /Group the crew list by host, then by project/ }).click();
  await waitFor(() => inner.count(), (n) => n > 0, "⌘K nests it");
  await page.context().close();
});

test("⌥⌘B (the app's View menu asks the page) hides the tools beside the conversation and shows the last one again", async () => {
  const page = await open({ mac: true });
  await map(page).locator(".crew-node").first().waitFor();
  await page.locator('.crew-node[data-state="idle"]').first().click();
  await page.locator(".crew-detail .session").waitFor();
  // Nothing shown yet: the first time, Files' place… here the browser, once shown, is the one it brings back.
  await appEvent(page, "paseo:command", "tools-browser");
  await page.locator(".board-browser.crew").waitFor();
  await appEvent(page, "paseo:command", "tools-toggle");
  await page.locator(".board-browser.crew").waitFor({ state: "detached" });
  assert.equal(await page.locator(".wt-pane").count(), 1, "the conversation takes the width");
  await appEvent(page, "paseo:command", "tools-toggle");
  await page.locator(".board-browser.crew").waitFor();
  assert.equal(await page.locator('.wt-pane[data-active-tab="tool:browser"] [role=tab][aria-selected="true"]').textContent(), "Browser");
  // ⌘K has it, named for what it would do.
  await page.locator(".crew-stage-state").click();
  await page.keyboard.press("Meta+k");
  await palette(page).getByRole("combobox").fill("tools beside");
  await palette(page).getByRole("option", { name: /Hide the tools beside the conversation/ }).click();
  await page.locator(".board-browser.crew").waitFor({ state: "detached" });
  await page.context().close();
});

test("each workspace keeps its own tiling layout and tools across workspaces and a reload", async () => {
  const page = await open({ mac: true });
  await map(page).locator(".crew-node").first().waitFor();
  const openAgent = async (name: string) => {
    await appEvent(page, "paseo:mode", { mode: "crew" });
    await waitFor(() => page.locator(".crew-map").getAttribute("data-place"), (p) => p === "map", "on the Crew tab");
    await page.locator(".crew-node", { hasText: name }).first().click();
    await waitFor(() => page.locator(".crew-map").getAttribute("data-place"), (p) => p === "conversation", "on the Command tab");
    await page.locator(".crew-detail .session").waitFor();
  };
  const openTool = async () => {
    const active = page.locator('.wt-pane[data-active-tab^="tool:"] [role=tab][aria-selected="true"]');
    return (await active.count()) === 0 ? null : (await active.first().innerText()).replace(/\s*\d+$/, "");
  };
  // `api agent 2` is in wks_api; `cli agent 1` is in wks_cli (separate workspace).
  await openAgent("api agent 2");
  await appEvent(page, "paseo:command", "tools-browser");
  await page.locator(".board-browser.crew").waitFor();
  // Another workspace: starts with its own clean layout, whatever the first workspace shows.
  await openAgent("cli agent 1");
  assert.equal(await openTool(), null, "the second workspace shows no tools");
  await appEvent(page, "paseo:command", "tools-terminal");
  await page.locator('.crew-editor[data-tool="terminal"]').waitFor();
  // Back to the first workspace: its browser again; then the second: its terminal.
  await openAgent("api agent 2");
  await page.locator(".board-browser.crew").waitFor();
  assert.equal(await openTool(), "Browser");
  await openAgent("cli agent 1");
  await page.locator('.crew-editor[data-tool="terminal"]').waitFor();
  assert.equal(await openTool(), "Terminal");
  // Hiding the second workspace's tools leaves the first's intact.
  await appEvent(page, "paseo:command", "tools-toggle");
  assert.equal(await openTool(), null);
  await openAgent("api agent 2");
  await page.locator(".board-browser.crew").waitFor();
  // Kept across a reload.
  await page.reload();
  await page.locator(".crew-map").waitFor();
  await openAgent("api agent 2");
  await page.locator(".board-browser.crew").waitFor();
  await openAgent("cli agent 1");
  assert.equal(await openTool(), null);
  await page.context().close();
});

test("⌘R reloads the browser's page on show from the app's page too: its address and the conversation", async () => {
  const page = await open({ mac: true });
  await map(page).locator(".crew-node").first().waitFor();
  await page.locator('.crew-node[data-state="idle"]').first().click();
  await page.locator(".crew-detail .session").waitFor();
  await appEvent(page, "paseo:command", "tools-browser");
  await page.locator(".board-browser.crew").waitFor();
  const placed = await waitFor(() => sent(page, "browser"), (m) => m.some((x) => !!x.agent), "the browser placed for its agent");
  const who = placed.filter((x) => !!x.agent).at(-1)!;
  const key = `${who.host || "local"}|${who.agent}`;
  await appEvent(page, "paseo:browser", {
    type: "state",
    browsers: { [key]: { host: who.host || "local", agent: who.agent, current: "t1", tabs: [{ id: "t1", url: "https://example.com/", title: "Example", loading: false, back: false, forward: false }] } },
    hosting: {},
  });
  await page.locator(".board-browser.crew").getByText("Example").first().waitFor();
  const reloads = () => sent(page, "browserDo").then((m) => m.filter((x) => x.action === "reload"));
  // From the conversation (outside its fields), then from the browser's address field.
  await page.locator(".crew-stage-state").click();
  await page.keyboard.press("Meta+r");
  await waitFor(reloads, (r) => r.length === 1 && r[0]!.tab === "t1", "reloaded from the conversation");
  await page.locator(".board-browser.crew input").first().focus();
  await page.keyboard.press("Meta+r");
  await waitFor(reloads, (r) => r.length === 2, "reloaded from its address");
  await page.context().close();
});

test("the crew list holds each agent's forks and subagents, folded; each opens in the conversation's place, the card goes back", async () => {
  const fork = (id: string, question: string, colour: number, extra: Record<string, unknown> = {}) => ({
    id,
    host: null,
    agentId: "a-api-0",
    helperId: `helper-${id}`,
    boundary: { messageId: "r1" },
    quotes: [{ messageId: "r1", replyKey: "assistant::Done#1", text: "Shall I open the pull request?", start: 6, end: 36 }],
    question,
    colour,
    createdAt: "2026-11-06T10:00:00Z",
    ...extra,
  });
  const forks = [fork("fork_open", "Why open a PR now?", 1, { waiting: true }), fork("fork_shut", "Which branch?", 2, { closedAt: "2026-11-06T11:00:00Z" })];
  const page = await open({
    mac: true,
    lists: { forks: { forks } },
    routes: (id, sub) => (id === "a-api-0" && sub === "forks" ? { supported: true, forks } : undefined),
  });
  await map(page).locator(".crew-node").first().waitFor();
  await page.locator(".crew-node", { hasText: "api agent 1" }).first().click();
  await page.locator(".crew-detail .session").waitFor();
  const card = page.locator('.crew-side-card[data-key]', { hasText: "api agent 1" });
  const tree = page.getByRole("group", { name: "api agent 1: forks and subagents" });
  // Folded: one summary row, saying what's under the card and what waits or works.
  const summary = tree.locator(".crew-tree-summary");
  await summary.waitFor();
  assert.match(await summary.innerText(), /1 fork · 2 subagents[\s\S]*1 waiting[\s\S]*2 working/);
  assert.equal(await tree.locator(".crew-tree-fork, .crew-tree-sub").count(), 0);
  assert.equal(await summary.getAttribute("aria-expanded"), "false");
  await summary.click();
  await tree.getByRole("button", { name: /Why open a PR now\?/ }).waitFor();
  assert.equal(await tree.locator(".crew-tree-sub").count(), 2);
  // Each subagent is a small robot in its model's colour, working while it runs.
  assert.equal(await tree.locator(".crew-tree-sub .crew-tree-bot .crew-bot").count(), 2);
  if (process.env.SHOT) await tree.screenshot({ path: process.env.SHOT });
  await tree.getByRole("button", { name: "1 closed" }).click();
  await tree.getByRole("button", { name: /Which branch\?/ }).waitFor();
  // A fork opens as a side tile beside the conversation, marked in the tree; the card refocuses the main agent.
  await tree.getByRole("button", { name: /Why open a PR now\?/ }).click();
  const pane = page.getByRole("region", { name: "Fork" });
  await pane.getByRole("heading", { name: "Why open a PR now?" }).waitFor();
  await pane.getByText("Waiting for you").waitFor();
  assert.equal(await tree.getByRole("button", { name: /Why open a PR now\?/ }).getAttribute("aria-current"), "true");
  const [paneBox, sessionBox] = await Promise.all([pane.boundingBox(), page.locator(".crew-detail .session").boundingBox()]);
  assert.ok(paneBox && sessionBox && paneBox.x >= sessionBox.x + sessionBox.width - 2, "opened tiled beside the conversation");
  await card.click();
  await waitFor(() => tree.getByRole("button", { name: /Why open a PR now\?/ }).getAttribute("aria-current"), (v) => v === null, "fork unfocused when main card clicked");
  await page.locator('.wt-tab[data-tab-id^="fork:"] .wt-tab-close').click();
  await pane.waitFor({ state: "detached" });
  // A subagent opens inside its parent's tab. The card goes back to the conversation.
  const tabs = page.locator(".wt-tab");
  const beforeSub = await tabs.allTextContents();
  await tree.locator(".crew-tree-sub").first().click();
  await page.locator('.wt-pane[data-active-tab="agent:a-api-0"] .subagent-session').waitFor();
  assert.deepEqual(await tabs.allTextContents(), beforeSub);
  assert.equal(await tree.locator(".crew-tree-sub").first().getAttribute("aria-current"), "true");
  await card.click();
  await page.getByText("Subagent of").waitFor({ state: "detached" });
  // Folded, the open fork still shows; ⌘K folds and unfolds every card's.
  await tree.getByRole("button", { name: /Why open a PR now\?/ }).click();
  await pane.waitFor();
  await summary.click();
  assert.equal(await tree.locator(".crew-tree-fork").count(), 1, "only the open fork shows, folded");
  await page.keyboard.press("Meta+k");
  await palette(page).getByRole("combobox").fill("forks and subagents");
  await palette(page).getByRole("option", { name: /Show every agent’s forks and subagents/ }).click();
  await tree.locator(".crew-tree-sub").first().waitFor();
  assert.equal(await summary.getAttribute("aria-expanded"), "true");
  await page.context().close();
});

test("Bots sit above the sessions in Command's crew list: add one, open it in place with its Roster and tools, edit and link, dispatch, and remove", async () => {
  const fleet = structuredClone(dungeon);
  const project = fleet.projects[0];
  const otherProject = fleet.projects[1];
  const requests: any[] = [];
  const hqConfigs: Record<string, any> = {};
  const page = await open({
    mac: true, fleet,
    timeline: [{ kind: "assistant", text: "Add keyboard shortcuts for Files." }],
    accept: (path, body) => {
      if (path === "/api/hq") {
        requests.push(body);
        const b = body as any;
        if (b.remove) {
          fleet.agents = fleet.agents.filter((a) => a.id !== "a-hq");
          return { removed: true };
        }
        if (b.edit) {
          const existing = fleet.agents.find((a) => a.id === "a-hq");
          if (existing && b.name) existing.name = b.name;
          hqConfigs[project.projectId] = {
            ...(b.linkedProjects?.length ? { linkedProjects: b.linkedProjects } : {}),
            ...(b.instructions ? { instructions: b.instructions } : {}),
          };
          return { agentId: "a-hq", hq: hqConfigs };
        }
        // Return status "closed" to prove durable sleeping HQ leads read as "Ready", not "Closed".
        const hq = { ...fleet.agents[0], id: "a-hq", projectId: project.projectId, hq: true, name: b.name || "Scout", status: "closed", unread: false };
        fleet.agents.push(hq);
        return { agentId: hq.id, hq: hqConfigs };
      }
      if (path === "/api/dispatch") {
        requests.push(body);
        return { agentId: fleet.agents[0].id };
      }
      return true;
    },
  });
  await appEvent(page, "paseo:mode", { mode: "command" });
  const side = page.getByRole("navigation", { name: "Crew list" });
  const bots = side.getByRole("region", { name: "Bots" });
  const botCards = bots.locator(".crew-side-bot");
  // No bots yet: the Bots head stays, with its + to add the first.
  await bots.waitFor();
  assert.equal(await botCards.count(), 0);
  assert.equal(await page.getByRole("button", { name: /Open the bot for/ }).count(), 0);
  // No HQ tab or page of its own any more.
  assert.equal(await page.getByRole("heading", { name: "Project HQ" }).count(), 0);
  await bots.getByRole("button", { name: "Add bot" }).click();
  const dialog = page.getByRole("dialog", { name: "Add bot" });
  await dialog.getByRole("combobox", { name: "Project", exact: true }).selectOption(project.projectId);
  const create = dialog.getByRole("button", { name: "Create bot" });
  assert.ok(await create.isDisabled());
  await dialog.getByRole("combobox", { name: "Provider", exact: true }).selectOption("claude");
  await dialog.getByLabel("Agent name").fill("Scout");
  await dialog.getByLabel("Personality & instructions").fill("Prioritize reliability.");
  assert.equal(requests.length, 0);
  await create.click();
  // It opens right there in Command, no tab switch.
  const title = page.getByRole("heading", { name: `${project.name} · Scout` });
  await title.waitFor();
  assert.equal(requests[0].name, "Scout");
  assert.equal(requests[0].provider, "claude");
  assert.equal(requests[0].instructions, "Prioritize reliability.");
  await botCards.first().waitFor();
  assert.equal(await botCards.count(), 1);
  // Its tile: only its robot and its own name; its project, state and the rest in its tooltip, open; a sleeping
  // ("closed") bot reads "Ready", never "Closed".
  const botText = ((await botCards.first().textContent()) ?? "").trim();
  assert.equal(botText, "Scout");
  const botTip = (await botCards.first().getAttribute("data-tip")) ?? "";
  assert.ok(botTip.includes(project.name), botTip);
  assert.match(botTip, /Ready/);
  assert.doesNotMatch(botTip.toLowerCase(), /closed/);
  assert.equal(await botCards.first().getAttribute("aria-current"), "true");
  // No status, model, host or time rows, progress bar or forks tree inside the Bots section.
  assert.equal(await bots.locator(".crew-side-card-state, .crew-side-card-meta, .crew-progress, .crew-tree").count(), 0);
  // Pinned above the sessions, and never among them.
  const sessions = side.locator(".crew-side-group:not(.crew-side-bots) .crew-side-card");
  assert.equal(await sessions.filter({ hasText: "Scout" }).count(), 0);
  assert.ok((await botCards.first().boundingBox())!.y < (await sessions.first().boundingBox())!.y, "bots above sessions");
  assert.ok((await page.locator(".crew-map .badge", { hasText: /ready/i }).count()) >= 1);
  // A bot's workspace has the Roster tab beside Files, Terminal and Browser.
  await page.locator('.crew-map .wt-tab[data-tab-id="roster"]').waitFor();
  await page.locator('.crew-map .wt-tab[data-tab-id="tool:files"]').waitFor();
  await page.locator('.crew-map .wt-tab[data-tab-id="tool:terminal"]').waitFor();
  await page.locator('.crew-map .wt-tab[data-tab-id="tool:browser"]').waitFor();
  // No misplaced local-checkout "+" button or Archive button on a bot.
  assert.equal(await page.getByRole("button", { name: "New agent in this workspace" }).count(), 0);
  assert.equal(await page.getByRole("button", { name: "Archive agent", exact: true }).count(), 0);
  const heading = (await title.boundingBox())!;
  const tools = (await page.locator(".crew-map .session-tools").first().boundingBox())!;
  assert.ok(Math.abs(heading.y + heading.height / 2 - tools.y - tools.height / 2) < 2, "the bot's title shares the toolbar row");
  assert.ok(heading.x + heading.width <= tools.x, "title leaves room for all tools");

  // The search filters the bots and the sessions together.
  const search = side.getByRole("searchbox", { name: "Search agents" });
  await search.fill("scout");
  assert.equal(await botCards.count(), 1);
  assert.equal(await sessions.count(), 0);
  assert.equal(await side.getByText("No matching agents.").count(), 0);
  await search.fill("");

  // The session pulse button opens the Roster tile; a worker opens right here in Command.
  await page.locator(".hq-sessions-btn").click();
  await page.locator(".hq-roster").waitFor();
  await page.locator(".hq-worker-card").first().waitFor();
  await page.locator(".hq-worker-main").first().click();
  await sessions.and(page.locator("[aria-current=true]")).waitFor();
  assert.equal(await botCards.first().getAttribute("aria-current"), null);
  // Its card takes you back to the bot's conversation.
  await botCards.first().click();
  await title.waitFor();

  // Bot options: Edit renames & links another project in place, without archiving.
  await page.getByRole("button", { name: "Bot options" }).click();
  await page.getByRole("menuitem", { name: /Edit bot/ }).click();
  const editDialog = page.getByRole("dialog", { name: "Edit bot" });
  if (otherProject) {
    await editDialog.locator(".hq-link-row", { hasText: otherProject.name }).locator("input[type=checkbox]").check();
  }
  await editDialog.getByRole("button", { name: "Save changes" }).click();
  await editDialog.waitFor({ state: "hidden" });
  assert.equal(requests[1].edit, true);
  assert.equal(requests[1].remove, undefined);

  // Bot options: Reset bot… opens the reset dialog and Cancel leaves history untouched.
  await page.getByRole("button", { name: "Bot options" }).click();
  await page.getByRole("menuitem", { name: "Reset bot…" }).click();
  await page.getByLabel("Personality & instructions").fill("Discuss before dispatch.");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  assert.equal(requests.length, 2);

  // ⌘K finds the bot's actions by "hq" too.
  await page.keyboard.press("Meta+k");
  await palette(page).getByRole("combobox").fill("hq");
  await palette(page).getByRole("option", { name: /Edit bot instructions/ }).waitFor();
  assert.equal(await palette(page).getByRole("option", { name: /Show HQ/ }).count(), 0);
  await page.keyboard.press("Escape");
  await palette(page).waitFor({ state: "hidden" });

  // Dispatch reply… opens an inline Dispatch brief tab in the bot's workspace (keeping an unrelated draft:dispatch intact).
  await page.evaluate(() => localStorage.setItem("paseo-command:draft:dispatch", JSON.stringify("Unrelated draft")));
  await page.getByRole("button", { name: "Dispatch reply…" }).click();
  const draft = page.locator(".crew-map .new-agent #composer");
  await draft.waitFor();
  assert.equal(await draft.inputValue(), "Add keyboard shortcuts for Files.");
  await draft.press("Enter");
  await waitFor(() => Promise.resolve(requests.length), (n) => n === 3, "handed off");
  assert.equal(requests[2].projectId, project.projectId);
  assert.equal(requests[2].prompt, "Add keyboard shortcuts for Files.");
  assert.ok(requests[2].branch);
  // Stays with the bot and surfaces the Roster tab after dispatch.
  await page.locator(".hq-roster").waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem("paseo-command:draft:dispatch")), JSON.stringify("Unrelated draft"));

  // Back to Scout's tab, and remove the bot from its menu.
  await page.locator('.crew-map .wt-tab[data-kind="agent"] .wt-tab-btn').first().click();
  await title.waitFor();
  await page.getByRole("button", { name: "Bot options" }).click();
  await page.getByRole("menuitem", { name: "Remove bot…" }).click();
  await page.getByRole("button", { name: "Remove and archive" }).click();
  await waitFor(() => botCards.count(), (n) => n === 0, "bot removed");
  assert.equal(requests[3].remove, true);
  // The Crew map is a click away in the crew list.
  await side.getByRole("button", { name: "Show the crew map" }).click();
  await waitFor(() => sent(page, "menu"), (m) => m.some((x: any) => x.action === "crew"), "asked for the crew map");
  await page.context().close();
});

test("Bots are compact avatar tiles; a bot hides (right-click, Bot options, ⌘K), comes back while active, and search finds it", async () => {
  const fleet = structuredClone(dungeon);
  const project = fleet.projects[0];
  const base = { ...fleet.agents[0], projectId: project.projectId, hq: true, status: "closed", unread: false };
  delete (base as { subagents?: unknown }).subagents;
  const scout = { ...base, id: "a-hq-scout", name: "Scout", createdAt: "2026-12-18T10:00:00Z" };
  const rare = { ...base, id: "a-hq-rare", name: "Rarely used", createdAt: "2026-12-18T10:01:00Z" };
  fleet.agents.push(scout, rare);
  const page = await open({ mac: true, fleet });
  await appEvent(page, "paseo:mode", { mode: "command" });
  const side = page.getByRole("navigation", { name: "Crew list" });
  const bots = side.getByRole("region", { name: "Bots" });
  const tiles = bots.locator(".crew-side-bot");
  const rareTile = tiles.filter({ hasText: "Rarely used" });
  await waitFor(() => tiles.count(), (n) => n === 2, "two bot tiles");
  // A grid of tiles side by side: each its robot over its one-line name, the rest in its tooltip.
  assert.equal(await bots.locator(".crew-side-bots-grid").evaluate((el) => getComputedStyle(el).display), "grid");
  const [b1, b2] = [(await tiles.nth(0).boundingBox())!, (await tiles.nth(1).boundingBox())!];
  assert.ok(Math.abs(b1.y - b2.y) < 1 && b2.x > b1.x, "tiles share a row");
  assert.ok(b1.width < 130, `compact tiles (${b1.width})`);
  assert.equal(await tiles.nth(0).locator(".crew-portrait").count(), 1);
  assert.equal(((await rareTile.textContent()) ?? "").trim(), "Rarely used");
  assert.equal(await rareTile.locator(".crew-side-bot-name").evaluate((el) => getComputedStyle(el).whiteSpace), "nowrap");
  const tip = (await rareTile.getAttribute("data-tip")) ?? "";
  assert.match(tip, /Rarely used\nReady/);
  assert.ok(tip.includes(project.name), tip);
  assert.doesNotMatch(tip, /Closed/);
  // ←/→ move between tiles.
  await tiles.nth(0).focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(await rareTile.evaluate((el) => el === document.activeElement), true);

  // Right-click: Hide from Bots tucks it away; "1 hidden" shows it again, dimmed; Show in Bots brings it back.
  await rareTile.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Hide from Bots" }).click();
  await waitFor(() => tiles.count(), (n) => n === 1, "hidden bot tucked away");
  const reveal = bots.getByRole("button", { name: "1 hidden" });
  await reveal.click();
  await waitFor(() => tiles.count(), (n) => n === 2, "revealed");
  assert.equal(await rareTile.getAttribute("data-hidden"), "true");
  assert.ok(Number(await rareTile.evaluate((el) => getComputedStyle(el).opacity)) < 0.7, "dimmed");
  await rareTile.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Show in Bots" }).click();
  await waitFor(() => bots.locator(".crew-side-bots-reveal").count(), (n) => n === 0, "nothing left hidden");
  assert.equal(await rareTile.getAttribute("data-hidden"), null);
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("paseo-command:crew:hiddenBots") ?? "null")), []);

  // Hidden again: it comes back while it works, has an unread reply or needs you, and tucks away once idle.
  await rareTile.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Hide from Bots" }).click();
  await waitFor(() => tiles.count(), (n) => n === 1, "tucked away");
  const surfaces = async (change: () => void, undo: () => void, why: string) => {
    change();
    await waitFor(() => rareTile.count(), (n) => n === 1, `${why}: surfaced`);
    assert.equal(await rareTile.getAttribute("data-hidden"), null, `${why}: not dimmed`);
    undo();
    await waitFor(() => rareTile.count(), (n) => n === 0, `${why}: tucked away again`);
  };
  await surfaces(() => (rare.status = "running"), () => (rare.status = "idle"), "running");
  await surfaces(() => (rare.unread = true), () => (rare.unread = false), "unread");
  const perm = { id: "perm-rare", agentId: rare.id, name: "Bash", description: "rm -rf build" } as (typeof fleet.permissions)[number];
  await surfaces(() => fleet.permissions.push(perm), () => fleet.permissions.splice(fleet.permissions.indexOf(perm), 1), "approval");
  await surfaces(
    () => fleet.permissions.push({ ...perm, name: "AskUserQuestion", description: "-", kind: "question" } as typeof perm),
    () => fleet.permissions.splice(fleet.permissions.length - 1, 1),
    "question",
  );

  // The search finds hidden bots too.
  const search = side.getByRole("searchbox", { name: "Search agents" });
  await search.fill("rarely");
  await waitFor(() => rareTile.count(), (n) => n === 1, "search finds the hidden bot");
  // Open, it stays while it's open; Bot options shows it in Bots again.
  await rareTile.click();
  await search.fill("");
  await page.locator(".crew-map .session-title h2").filter({ hasText: "Rarely used" }).waitFor();
  assert.equal(await rareTile.count(), 1, "the open bot stays shown");
  await page.getByRole("button", { name: "Bot options" }).click();
  await page.getByRole("menuitem", { name: "Show in Bots" }).click();
  await waitFor(() => bots.locator(".crew-side-bots-reveal").count(), (n) => n === 0, "Bot options unhid it");
  await page.getByRole("button", { name: "Bot options" }).click();
  await page.getByRole("menuitem", { name: "Hide from Bots" }).click();
  await waitFor(() => page.evaluate(() => localStorage.getItem("paseo-command:crew:hiddenBots")), (v) => v === JSON.stringify([rare.id]), "Bot options hid it");
  // ⌘K: Show bot in sidebar.
  await page.keyboard.press("Meta+k");
  await palette(page).getByRole("combobox").fill("show bot in sidebar");
  await palette(page).getByRole("option", { name: /Show bot in sidebar/ }).click();
  await waitFor(() => page.evaluate(() => localStorage.getItem("paseo-command:crew:hiddenBots")), (v) => v === "[]", "⌘K unhid it");
  await page.context().close();
});

test("Bots: two distinct bots in one project folder, each with its own tab bar, and a Memory tab for personality and memories", async () => {
  const fleet = structuredClone(dungeon);
  const project = fleet.projects[0];
  const scout = {
    ...fleet.agents[0],
    id: "a-bot-scout",
    projectId: project.projectId,
    hq: true,
    botId: "bot_aaaaaaaaaaaa",
    name: "Scout",
    status: "closed",
    unread: false,
    createdAt: "2026-12-18T10:00:00Z",
  };
  fleet.agents.push(scout);
  const requests: any[] = [];
  // The bot-memory plugin, as the server answers for it; off for the second bot's host until it's "installed".
  let installed = true;
  const memory: Record<string, { personality: string; memories: any[] }> = {
    bot_aaaaaaaaaaaa: {
      personality: "You scout for risks.",
      memories: [
        { key: "m1", title: "Prefers pnpm", category: "preference", content: "Use pnpm, never npm.", createdAt: "2026-12-18T10:00:00Z", updatedAt: "2026-12-18T10:00:00Z" },
      ],
    },
  };
  let n = 1;
  const page = await open({
    mac: true,
    fleet,
    accept: (path, body) => {
      const b = body as any;
      if (path === "/api/hq") {
        requests.push(b);
        const writer = { ...scout, id: "a-bot-writer", botId: "bot_bbbbbbbbbbbb", name: b.name || "Bot 2", createdAt: "2026-12-18T11:00:00Z" };
        fleet.agents.push(writer);
        memory[writer.botId] = { personality: b.instructions ?? "", memories: [] };
        return { agentId: writer.id, botId: writer.botId };
      }
      const m = /^\/api\/bots\/([^/]+)\/(personality|memories)(\/delete)?$/.exec(path);
      if (m) {
        requests.push({ path, ...b });
        const bot = (memory[decodeURIComponent(m[1])] ??= { personality: "", memories: [] });
        if (m[2] === "personality") {
          bot.personality = b.personality;
          return { available: installed, personality: b.personality };
        }
        if (m[3]) {
          bot.memories = bot.memories.filter((x) => x.key !== b.key);
          return { deleted: true };
        }
        const at = `2026-12-18T12:0${n}:00Z`;
        const was = bot.memories.find((x) => x.key === b.key);
        const saved = { key: b.key || `m${++n}`, title: b.title, category: b.category ?? "note", content: b.content, createdAt: was?.createdAt ?? at, updatedAt: at };
        bot.memories = [saved, ...bot.memories.filter((x) => x.key !== saved.key)];
        return { memory: saved };
      }
      return true;
    },
  });
  await page.route("**/api/bots/*/memory*", (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const id = decodeURIComponent(new URL(route.request().url()).pathname.split("/")[3]);
    const bot = memory[id] ?? { personality: "", memories: [] };
    return route.fulfill({
      json: installed
        ? { available: true, personality: bot.personality, memories: bot.memories }
        : { available: false, personality: bot.personality, memories: [], error: "Plugin bot-memory is not installed" },
    });
  });

  await appEvent(page, "paseo:mode", { mode: "command" });
  const side = page.getByRole("navigation", { name: "Crew list" });
  const botCards = side.getByRole("region", { name: "Bots" }).locator(".crew-side-bot");
  await botCards.first().waitFor();

  // A folder that already has a bot still takes another.
  await side.getByRole("region", { name: "Bots" }).getByRole("button", { name: "Add bot" }).click();
  const dialog = page.getByRole("dialog", { name: "Add bot" });
  const projectPicker = dialog.getByRole("combobox", { name: "Project", exact: true });
  assert.ok((await projectPicker.locator("option").allTextContents()).some((t) => t.includes(project.name)));
  await projectPicker.selectOption(project.projectId);
  // A new bot starts with its own settings, not the other bot's.
  assert.equal(await dialog.getByLabel("Personality & instructions").inputValue(), "");
  await dialog.getByRole("combobox", { name: "Provider", exact: true }).selectOption("claude");
  await dialog.getByLabel("Agent name").fill("Writer");
  await dialog.getByLabel("Personality & instructions").fill("You write release notes.");
  await dialog.getByRole("button", { name: "Create bot" }).click();
  await page.getByRole("heading", { name: `${project.name} · Writer` }).waitFor();
  assert.equal(requests[0].projectId, project.projectId);
  assert.equal(requests[0].replace, undefined);
  assert.equal(requests[0].spawn, undefined);
  assert.match(requests[0].clientKey, /^add-/);
  await waitFor(() => botCards.count(), (c) => c === 2, "two bots in the folder");
  const titles = (await botCards.locator(".crew-side-bot-name").allTextContents()).map((t) => t.trim());
  assert.deepEqual(titles, ["Scout", "Writer"]);
  // Each bot's tab bar holds only its own threads.
  assert.equal(await page.locator('.crew-map .wt-tab[data-kind="agent"]').count(), 1);
  await page.locator('.crew-map .wt-tab[data-tab-id="agent:a-bot-writer"]').waitFor();
  assert.equal(await page.locator('.crew-map .wt-tab[data-tab-id="agent:a-bot-scout"]').count(), 0);

  // Scout's Memory tab: its personality and memories, from ⌘K.
  await botCards.first().click();
  await page.locator('.crew-map .wt-tab[data-tab-id="agent:a-bot-scout"]').waitFor();
  assert.equal(await page.locator('.crew-map .wt-tab[data-tab-id="agent:a-bot-writer"]').count(), 0);
  await page.keyboard.press("Meta+k");
  await palette(page).getByRole("combobox").fill("bot memory");
  await palette(page).getByRole("option", { name: /Show bot memory/ }).click();
  const tab = page.getByRole("region", { name: "Bot memory" });
  const personality = tab.getByRole("textbox", { name: "Personality" });
  await personality.waitFor();
  assert.equal(await personality.inputValue(), "You scout for risks.");
  await tab.getByText("Prefers pnpm").waitFor();
  // The tab bar counts its memories once read.
  await waitFor(() => page.locator('.crew-map .wt-tab[data-tab-id="memory"]').textContent(), (t) => /1/.test(t ?? ""), "memory count");

  // Edit the personality: unsaved until ⌘S.
  await personality.fill("You scout for risks and say so plainly.");
  await tab.getByText("Unsaved").waitFor();
  await personality.press("Meta+s");
  await waitFor(() => Promise.resolve(requests.filter((r) => r.path?.endsWith("/personality")).length), (c) => c === 1, "personality saved");
  assert.equal(requests.at(-1).personality, "You scout for risks and say so plainly.");
  assert.equal(requests.at(-1).path, "/api/bots/bot_aaaaaaaaaaaa/personality");
  await tab.getByText("Unsaved").waitFor({ state: "detached" });

  // Add, edit and delete a memory.
  await tab.getByRole("button", { name: "Add memory" }).click();
  const form = tab.getByRole("form", { name: "Add memory" });
  await form.getByLabel("Title").fill("Release day");
  await form.getByRole("combobox", { name: "Category" }).selectOption("decision");
  await form.getByLabel("Content").fill("We ship on Tuesdays.");
  await form.getByRole("button", { name: "Add memory" }).click();
  await tab.locator(".hq-memory-card", { hasText: "We ship on Tuesdays." }).waitFor();
  assert.equal(await tab.locator(".hq-memory-card").count(), 2);
  await tab.getByRole("button", { name: "Decision" }).click();
  assert.equal(await tab.locator(".hq-memory-card").count(), 1);
  await tab.getByRole("button", { name: "All" }).click();
  await tab.getByRole("searchbox", { name: "Search memories" }).fill("pnpm");
  assert.equal(await tab.locator(".hq-memory-card").count(), 1);
  await tab.getByRole("searchbox", { name: "Search memories" }).fill("");
  await tab.getByRole("button", { name: "Edit “Release day”" }).click();
  const edit = tab.getByRole("form", { name: "Save memory" });
  await edit.getByLabel("Content").fill("We ship on Wednesdays.");
  await edit.getByRole("button", { name: "Save memory" }).click();
  await tab.locator(".hq-memory-card", { hasText: "We ship on Wednesdays." }).waitFor();
  assert.equal(requests.filter((r) => r.path?.endsWith("/memories")).at(-1).key, "m2");
  await tab.getByRole("button", { name: "Delete “Prefers pnpm”" }).click();
  await tab.locator(".hq-memory-card").getByRole("button", { name: "Delete", exact: true }).click();
  await tab.getByText("Prefers pnpm").waitFor({ state: "detached" });
  assert.equal(requests.at(-1).path, "/api/bots/bot_aaaaaaaaaaaa/memories/delete");
  assert.equal(requests.at(-1).key, "m1");

  // Without the plugin on the bot's host: a calm note, and the personality still saves (to the bot's settings).
  installed = false;
  await tab.getByRole("button", { name: "Refresh memory" }).click();
  await tab.getByText(/bot-memory\s*plugin isn’t running/).waitFor();
  assert.equal(await tab.getByRole("button", { name: "Add memory" }).count(), 0);
  await personality.fill("Offline-safe personality.");
  await tab.getByRole("button", { name: "Save", exact: true }).click();
  await waitFor(() => Promise.resolve(requests.filter((r) => r.path?.endsWith("/personality")).length), (c) => c === 2, "personality saved without the plugin");
  await page.context().close();
});

test("Bots: several threads per project as cards above the sessions, clear/restart in one click, /clear & /new, and archive one thread", async () => {
  const fleet = structuredClone(dungeon);
  const project = fleet.projects[0];
  let seq = 1;
  const hq1 = {
    ...fleet.agents[0],
    id: "a-hq-1",
    projectId: project.projectId,
    hq: true,
    // Deliberately match the project name to verify we render "Project [HQ]", never "Project · Project".
    name: project.name,
    status: "closed",
    unread: false,
    createdAt: "2026-12-18T10:00:00Z",
  };
  fleet.agents.push(hq1);
  const requests: any[] = [];
  const page = await open({
    mac: true,
    fleet,
    accept: (path, body) => {
      if (path === "/api/hq") {
        requests.push(body);
        const b = body as any;
        if (b.remove) {
          fleet.agents = fleet.agents.filter((a) => a.id !== b.replace);
          return { removed: true, remaining: fleet.agents.filter((a) => a.hq).length };
        }
        if (b.spawn) {
          seq += 1;
          const next = {
            ...hq1,
            id: `a-hq-${seq}`,
            name: "HQ",
            createdAt: `2026-12-18T10:0${seq}:00Z`,
          };
          fleet.agents.push(next);
          return { agentId: next.id };
        }
        if (b.replace && b.quick) {
          seq += 1;
          const old = fleet.agents.find((a) => a.id === b.replace)!;
          fleet.agents = fleet.agents.filter((a) => a.id !== b.replace);
          const fresh = {
            ...old,
            id: `a-hq-${seq}`,
            name: "HQ",
            createdAt: old.createdAt,
          };
          fleet.agents.push(fresh);
          return { agentId: fresh.id };
        }
      }
      return true;
    },
  });

  await appEvent(page, "paseo:mode", { mode: "command" });
  const bots = page.getByRole("navigation", { name: "Crew list" }).getByRole("region", { name: "Bots" });
  const botCards = bots.locator(".crew-side-bot");
  await botCards.first().waitFor();
  // Its card is titled by its project alone (never "Project · Project"), and opens it in Command.
  assert.equal(await botCards.count(), 1);
  assert.equal(((await botCards.first().locator(".crew-side-bot-name").textContent()) ?? "").trim(), project.name);
  await botCards.first().click();
  const heading = page.locator(".crew-map .session-title h2");
  await heading.waitFor();
  assert.doesNotMatch((await heading.textContent()) ?? "", new RegExp(`${project.name}\\s*·\\s*${project.name}`));
  assert.equal(await page.getByRole("button", { name: "Archive bot thread" }).count(), 0);

  // A bot's subagents stay inside its tab. Managing roster/tool tabs never changes the bot's threads.
  const leadTab = page.locator('.crew-map .wt-tab[data-tab-id="agent:a-hq-1"]');
  await page.locator(".crew-map .subagents-trigger").click();
  await page.locator(".crew-map .subagent-row").first().click();
  await page.locator(".crew-map .subagent-session").waitFor();
  assert.equal(await page.locator('.crew-map .wt-tab[data-kind="subagent"]').count(), 0);
  await page.locator(".crew-map .subagent-back").click();
  await leadTab.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Close other tabs" }).click();
  assert.equal(await page.locator(".crew-map .wt-tab").count(), 1);
  await page.keyboard.press("Meta+k");
  await palette(page).getByRole("combobox").fill("Reopen closed tab");
  await palette(page).getByRole("option", { name: /Reopen closed tab.*Command/ }).waitFor();
  await page.keyboard.press("Escape");
  await palette(page).waitFor({ state: "hidden" });
  await page.locator(".crew-map .wt-pane-add").click();
  await page.getByRole("menuitem", { name: "Reset workspace layout" }).click();
  assert.equal(requests.length, 0);

  // 1-click spawn a second bot thread from the header toolbar.
  await page.getByRole("button", { name: "New bot thread", exact: true }).click();
  await waitFor(() => Promise.resolve(requests.length), (n) => n === 1, "spawned thread");
  assert.equal(requests[0].spawn, true);
  assert.equal(requests[0].from, "a-hq-1");
  // Two cards in the Bots section, the second "Project · Bot 2"; the tab bar has both threads + ONE Roster tab.
  await waitFor(() => botCards.count(), (n) => n === 2, "two bot cards");
  assert.equal(((await botCards.nth(1).locator(".crew-side-bot-name").textContent()) ?? "").trim(), `${project.name} · Bot 2`);
  assert.equal(await page.locator('.crew-map .wt-tab[data-kind="agent"]').count(), 2);
  assert.equal(await page.locator('.crew-map .wt-tab[data-tab-id="roster"]').count(), 1);
  // Several threads surface the 1-click Archive bot thread button.
  await page.getByRole("button", { name: "Archive bot thread" }).waitFor();

  // J steps through the Bots' cards, then on into the sessions below, in the order the list shows.
  const firstSession = page.locator(".crew-side-group:not(.crew-side-bots) .crew-side-card").first();
  await botCards.nth(0).click();
  await waitFor(() => botCards.nth(0).getAttribute("aria-current"), (v) => v === "true", "first thread open");
  await page.keyboard.press("j");
  await waitFor(() => botCards.nth(1).getAttribute("aria-current"), (v) => v === "true", "J: the second thread");
  await page.keyboard.press("j");
  await waitFor(() => firstSession.getAttribute("aria-current"), (v) => v === "true", "J: on into the sessions");
  await page.keyboard.press("k");
  await waitFor(() => botCards.nth(1).getAttribute("aria-current"), (v) => v === "true", "K: back to the second thread");

  // /clear and /new appear in the bot's composer autocomplete menu.
  const composer = page.locator(".crew-detail #composer");
  await composer.click();
  await composer.fill("/");
  await page.getByRole("option", { name: /\/clear/ }).waitFor();
  await page.getByRole("option", { name: /\/new/ }).waitFor();
  await page.getByRole("option", { name: /\/archive/ }).waitFor();
  await composer.fill("");

  // 1-click Clear & restart replaces the active thread in place (no modal) and preserves the sibling thread.
  await page.getByRole("button", { name: "Clear & restart conversation" }).click();
  await waitFor(() => Promise.resolve(requests.length), (n) => n === 2, "cleared thread");
  assert.equal(requests[1].replace, "a-hq-2");
  assert.equal(requests[1].confirm, true);
  assert.equal(requests[1].quick, true);
  await page.locator('.crew-map .wt-tab[data-tab-id="agent:a-hq-3"]').waitFor();
  assert.equal(await botCards.count(), 2);
  assert.equal(await page.locator('.crew-map .wt-tab[data-tab-id="agent:a-hq-1"]').count(), 1);

  // Archiving the extra thread removes only that thread and returns to the remaining one.
  await page.getByRole("button", { name: "Archive bot thread" }).click();
  await waitFor(() => Promise.resolve(requests.length), (n) => n === 3, "archived thread");
  assert.equal(requests[2].replace, "a-hq-3");
  assert.equal(requests[2].remove, true);
  assert.equal(requests[2].confirm, true);
  await waitFor(() => botCards.count(), (n) => n === 1, "one bot card left");
  assert.equal(await page.locator('.crew-map .wt-tab[data-kind="agent"]').count(), 1);
  await page.context().close();
});

test("in a browser: no HQ tab; ⌘K's Add bot (found by \"hq\" too) leaves Command and its draft alone", async () => {
  const calls: string[] = [];
  const page = await open({ accept: (path) => { calls.push(path); return true; } });
  await page.locator('.crew-node[data-state="idle"]').first().click();
  await page.locator("#composer").fill("Keep this draft");
  assert.equal(await page.getByRole("navigation", { name: "Pages" }).count(), 0);
  await page.keyboard.press("Meta+k");
  await palette(page).getByRole("combobox").fill("hq");
  await palette(page).getByRole("option", { name: /Add bot…/ }).click();
  await page.getByRole("dialog", { name: "Add bot" }).waitFor();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  assert.equal(await page.locator("#composer").inputValue(), "Keep this draft");
  assert.ok(!calls.includes("/api/hq"));
  await page.context().close();
});

test("conversations cap the chat history and input width and center them in their frame", async () => {
  const fleet = structuredClone(dungeon);
  const project = fleet.projects[0];
  fleet.agents.push({
    ...fleet.agents[0],
    id: "a-hq",
    projectId: project.projectId,
    hq: true,
    name: "Scout",
    status: "idle",
    unread: false,
  } as any);
  const longTimeline = Array.from({ length: 24 }, (_, i) => ({
    kind: i % 2 === 0 ? "user" : "assistant",
    text: `Message ${i + 1}: ${"readable conversation prose ".repeat(8)}`,
    messageId: `m-${i + 1}`,
  }));
  const fork = {
    id: "f-wide",
    agentId: fleet.agents[0].id,
    helperId: "helper-wide",
    question: "Why cap the reading width?",
    colour: 0,
    quotes: [{ replyKey: "m-2", text: "readable conversation prose", start: 0, end: 27 }],
    boundary: { messageId: "m-2" },
    createdAt: new Date().toISOString(),
  };
  const page = await open({
    mac: true,
    fleet,
    timeline: longTimeline,
    detail: {
      PendingPermissions: [
        {
          id: "perm-1",
          agentId: fleet.agents[0].id,
          name: "Bash",
          title: "Run tests",
          description: "Run npm test",
        },
      ],
    },
    routes: (id, sub) => {
      if (sub === "forks") return { supported: true, forks: id === fleet.agents[0].id ? [fork] : [] };
      return undefined;
    },
  });
  await page.setViewportSize({ width: 1600, height: 900 });
  await appEvent(page, "paseo:mode", { mode: "crew" });
  await map(page).locator(".crew-node").first().waitFor();
  await page.locator(".crew-node", { hasText: "api agent 1" }).first().click();
  await appEvent(page, "paseo:mode", { mode: "command" });
  await page.locator(".crew-detail .timeline-body").waitFor();

  const assertCenteredAndCapped = async (scope: string, maxWidth = 840) => {
    const timeline = (await page.locator(`${scope} .timeline`).boundingBox())!;
    const body = (await page.locator(`${scope} .timeline-body`).boundingBox())!;
    const footer = (await page.locator(`${scope} .session-footer, ${scope} .fork-footer`).boundingBox())!;
    const composer = (await page.locator(`${scope} .composer2`).boundingBox())!;
    assert.ok(timeline.width > maxWidth + 100, `${scope} frame should be wider than the cap (${timeline.width})`);
    assert.ok(Math.abs(footer.width - timeline.width) <= 2, `${scope} footer spans the frame`);
    assert.ok(body.width <= maxWidth + 1 && body.width >= maxWidth - 1, `${scope} timeline-body capped at ${maxWidth} (got ${body.width})`);
    assert.ok(composer.width <= maxWidth + 1 && composer.width >= maxWidth - 1, `${scope} composer capped at ${maxWidth} (got ${composer.width})`);
    const frameCenter = timeline.x + timeline.width / 2;
    assert.ok(Math.abs(body.x + body.width / 2 - frameCenter) <= 2, `${scope} timeline-body centered`);
    assert.ok(Math.abs(composer.x + composer.width / 2 - frameCenter) <= 2, `${scope} composer centered`);
    assert.ok(Math.abs(body.x - composer.x) <= 2, `${scope} history and input align horizontally`);
  };

  // Command tab (full width without tools): history, stage, preset bar, permission card and composer all cap and center.
  await assertCenteredAndCapped(".crew-detail");
  const [bodyBox, stageBox, presetBox, permBox] = await Promise.all([
    page.locator(".crew-detail .timeline-body").boundingBox(),
    page.locator(".crew-detail .crew-stage").boundingBox(),
    page.locator(".crew-detail .preset-dock").boundingBox(),
    page.locator(".crew-detail .permission").boundingBox(),
  ]);
  for (const [label, box] of [["stage", stageBox], ["presets", presetBox], ["permission", permBox]] as const) {
    assert.ok(box && bodyBox, `${label} present`);
    assert.ok(Math.abs(box.width - bodyBox.width) <= 2, `${label} matches capped width (${box.width} vs ${bodyBox.width})`);
    assert.ok(Math.abs(box.x - bodyBox.x) <= 2, `${label} aligns with timeline`);
  }

  // Scrolling up shows the Latest pill centered without stretching it to the column cap.
  const scroller = page.locator(".crew-detail .timeline");
  await scroller.hover();
  await page.mouse.wheel(0, -1200);
  const jump = page.locator(".crew-detail .jump-latest");
  await jump.waitFor();
  const [timelineBox, jumpBox] = await Promise.all([scroller.boundingBox(), jump.boundingBox()]);
  assert.ok(jumpBox && timelineBox && jumpBox.width < 200, `jump pill stays compact (got ${jumpBox?.width})`);
  assert.ok(Math.abs(jumpBox!.x + jumpBox!.width / 2 - (timelineBox!.x + timelineBox!.width / 2)) <= 2, "jump pill centered");

  // Full-width (maximized) fork tile caps and centers its context, history, and composer too.
  await page.locator(".crew-detail .fork-marker").first().click();
  await page.locator(".fork-pane .timeline-body").waitFor();
  await page.locator('.wt-pane[data-active-tab^="fork:"] button[aria-label="Maximize this tile"]').click();
  await assertCenteredAndCapped(".fork-pane");
  const [forkBody, forkCtx] = await Promise.all([
    page.locator(".fork-pane .timeline-body").boundingBox(),
    page.locator(".fork-pane .fork-context > *").first().boundingBox(),
  ]);
  assert.ok(forkBody && forkCtx && Math.abs(forkCtx.width - forkBody.width) <= 2 && Math.abs(forkCtx.x - forkBody.x) <= 2, "fork context aligns with fork history");
  await page.locator('.wt-pane[data-active-tab^="fork:"] .wt-tab-close').click();
  await page.locator(".fork-pane").waitFor({ state: "detached" });

  // A bot's conversation, opened from its card in Command, caps and centers its history and input too.
  const botCard = page.getByRole("region", { name: "Bots" }).locator(".crew-side-bot").first();
  await botCard.click();
  await page.locator(".crew-detail .hq-sessions-btn").waitFor();
  await page.locator(".crew-detail .timeline-body").waitFor();
  await assertCenteredAndCapped(".crew-detail");

  // New agent draft caps and centers its composer and inline pills inside the canvas.
  await appEvent(page, "paseo:mode", { mode: "command" });
  await page.keyboard.press("Meta+n");
  await page.locator(".new-agent .composer2").waitFor();
  const [draftStage, draftComposer, draftPills] = await Promise.all([
    page.locator(".new-agent .new-agent-stage").boundingBox(),
    page.locator(".new-agent .composer2").boundingBox(),
    page.locator(".new-agent .new-agent-pills").boundingBox(),
  ]);
  assert.ok(draftStage && draftComposer && draftPills);
  const draftCenter = draftStage.x + draftStage.width / 2;
  assert.ok(draftComposer.width <= 840 && draftComposer.width >= 600, `new agent composer capped (${draftComposer.width})`);
  assert.ok(Math.abs(draftComposer.x + draftComposer.width / 2 - draftCenter) <= 2, "new agent composer centered");
  assert.ok(draftPills.y >= draftComposer.y + draftComposer.height, "selector pills sit below composer");
  await page.keyboard.press("Escape");

  // Narrow frame: fills the available width cleanly without overflowing.
  await botCard.click();
  await page.locator(".crew-detail .hq-sessions-btn").waitFor();
  await page.setViewportSize({ width: 640, height: 800 });
  const [narrowTimeline, narrowBody, narrowComposer] = await Promise.all([
    page.locator(".crew-detail .timeline").boundingBox(),
    page.locator(".crew-detail .timeline-body").boundingBox(),
    page.locator(".crew-detail .composer2").boundingBox(),
  ]);
  assert.ok(narrowTimeline && narrowBody && narrowComposer);
  assert.ok(narrowBody.width <= narrowTimeline.width && narrowComposer.width <= narrowTimeline.width, "no overflow when narrow");
  assert.ok(narrowBody.x >= narrowTimeline.x && narrowBody.x + narrowBody.width <= narrowTimeline.x + narrowTimeline.width + 1);
  await page.context().close();
});

test("wide tables and code blocks break out past the prose cap and can open full width", async () => {
  const md = [
    "Warm cache timings across rounds:",
    "",
    "| Operation | Baseline (025246c124) | Round 1 (948f3eff8b) | Round 2 (19abd169a9) | Delta vs baseline |",
    "| --- | --- | --- | --- | --- |",
    "| Add resource field (POST .../fields) | 2,876.8 ms (14 HTTP) | 699.0 ms (3 HTTP) | 477.9 ms (2 HTTP) | -83.4% latency / -12 HTTP |",
    "| Edit resource field (PUT .../fields/{id}) | 2,678.8 ms (13 HTTP) | 628.9 ms (3 HTTP) | 519.1 ms (2 HTTP) | -80.6% latency / -11 HTTP |",
    "",
    "```ts",
    "export const wideLine = { operation: 'add-resource-field', baselineMs: 2876.8, round1Ms: 699.0, round2Ms: 477.9, requests: [14, 3, 2], note: 'all warm direct commits are now at the 2-HTTP floor' };",
    "```",
  ].join("\n");
  const page = await open({
    mac: true,
    timeline: [
      { kind: "user", text: "Show benchmark results." },
      { kind: "assistant", text: md },
    ],
  });
  await page.setViewportSize({ width: 1680, height: 960 });
  await appEvent(page, "paseo:mode", { mode: "command" });
  await page.locator(".crew-side-card").first().click();
  await page.locator(".crew-detail .md-table").waitFor();

  const [timeline, prose, tableCard, codeCard, overflow] = await Promise.all([
    page.locator(".crew-detail .timeline").boundingBox(),
    page.locator(".crew-detail .msg.assistant > .md > p").first().boundingBox(),
    page.locator(".crew-detail .md-table-card").boundingBox(),
    page.locator(".crew-detail .md-code").boundingBox(),
    page.locator(".crew-detail .timeline").evaluate((el) => el.scrollWidth - el.clientWidth),
  ]);
  assert.ok(timeline && prose && tableCard && codeCard);
  assert.ok(prose.width <= 840, `prose stays capped (${prose.width})`);
  assert.ok(tableCard.width > prose.width + 80, `wide table breaks out wider than prose (${tableCard.width} vs ${prose.width})`);
  assert.ok(codeCard.width > prose.width + 80, `wide code block breaks out wider than prose (${codeCard.width} vs ${prose.width})`);
  assert.ok(overflow <= 2, `timeline does not overflow horizontally (${overflow}px)`);

  // Open the table full width and verify cells lose their max-width clamp; Escape closes it.
  await page.locator(".crew-detail .md-table-card").hover();
  await page.getByRole("button", { name: "Open table full width" }).click();
  const tableDialog = page.getByRole("dialog", { name: "Full-width table" });
  await tableDialog.waitFor();
  assert.equal(await tableDialog.locator("td").first().evaluate((el) => getComputedStyle(el).maxWidth), "none");
  await page.keyboard.press("Escape");
  await tableDialog.waitFor({ state: "detached" });

  // Open the code block full width too and close with Escape.
  await page.getByRole("button", { name: "Open code block full width" }).click();
  const codeDialog = page.getByRole("dialog", { name: "Full-width code · ts" });
  await codeDialog.waitFor();
  assert.ok((await codeDialog.locator(".md-expanded-dialog").boundingBox())!.width > tableCard.width);
  await page.keyboard.press("Escape");
  await codeDialog.waitFor({ state: "detached" });

  await page.context().close();
});
