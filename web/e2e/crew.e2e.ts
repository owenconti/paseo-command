/**
 * Command (src/crew/): the fleet as a chat app, drawn by the page in the map's place, in a plain browser as in the
 * macOS app (the Crew map was removed at the user's request). The crew list down the left holds the Bots above the
 * sessions, each a card with its robot (the board's robots, marks and PR medallions); picking one opens the app's own
 * detail beside it (one copy: the side panel is absent). With the app's bridge stubbed, it tells the app that the fleet
 * is in and where the map's place is, and shows the open agent's browser beside its conversation.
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
const crewList = (page: Page) => page.getByRole("navigation", { name: "Crew list" });

test("in a browser: Command is the crew list and what is open beside it, with no map and no side panel", async () => {
  const page = await open();
  await crewList(page).locator(".crew-side-card").first().waitFor();
  // Every agent once, as a card; running ones in their work pose. No map, no Crew map button.
  assert.equal(await page.locator(".crew-side-card").count(), dungeon.agents.filter((a) => !(a as { child?: unknown }).child).length);
  assert.ok((await page.locator('.crew-side-card[data-state="running"] .crew-bot.work').count()) > 0);
  assert.equal(await page.locator(".crew-board, .crew-host, .crew-node").count(), 0, "no map");
  assert.equal(await page.getByRole("button", { name: "Show the crew map" }).count(), 0);
  await page.locator(".crew-command-empty").waitFor();
  assert.doesNotMatch(await page.locator(".crew-command-empty").innerText(), /map/i);
  // No side panel, no panel buttons in the bar, no notice.
  await page.locator('.floating-command[data-absent="true"]').waitFor({ state: "attached" });
  assert.equal(await page.getByRole("button", { name: /session panel/ }).count(), 0);
  assert.equal(await page.locator(".atlas-world-notice").count(), 0, "no 'drawn by the macOS app' notice");
  // ⌘K has no Crew map.
  await page.keyboard.press("Meta+k");
  await palette(page).getByRole("combobox").fill("crew map");
  await page.waitForTimeout(100);
  assert.equal(await palette(page).getByRole("option", { name: /Show the crew map/ }).count(), 0);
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
  assert.equal(await crewList(page).locator(".crew-glance").count(), 0, "not in the crew list");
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
  await crewList(page).locator(".crew-side-card").first().waitFor();
  await page.waitForTimeout(300);
  assert.equal(await page.locator(".crew-glance").count(), 0);
  assert.equal(asked, 0);
  await page.context().close();
});

test("in a browser, picking a card opens it beside the crew list, its robot above the message box and beside its replies; Esc leaves the message box and the conversation stays", async () => {
  const page = await open();
  const card = page.locator('.crew-side-card[data-state="idle"]').first();
  const name = (await card.locator(".crew-side-card-title").textContent())!;
  await card.click();
  await page.locator(".wt-workspace .crew-detail .session").waitFor();
  assert.equal(await page.locator(".session").count(), 1, "one copy of the conversation");
  // The tiled workspace stands right of the crew list, to the window's right edge; no strip above it.
  const [side, drawer] = await Promise.all([crewList(page), page.locator(".wt-workspace")].map((l) => l.evaluate((el) => el.getBoundingClientRect().toJSON())));
  assert.ok(drawer.left >= side.right - 1 && drawer.top <= side.top + 1, `the conversation right of the list: ${JSON.stringify({ side, drawer })}`);
  assert.equal(await page.locator(".crew-focus-strip").count(), 0);
  assert.equal(await page.locator(".wt-workspace .session-back").isVisible(), false);
  // The robot, its state and progress sit at the foot, above the message box.
  const stage = page.locator(".crew-detail .session-footer .crew-stage");
  assert.equal(await stage.getAttribute("data-state"), "idle");
  const [strip, input] = await Promise.all([stage, page.locator(".crew-detail .session-footer textarea").first()].map((l) => l.evaluate((el) => el.getBoundingClientRect().toJSON())));
  assert.ok(strip.bottom <= input.top + 1, "above the message box");
  await page.locator(".crew-detail .msg.assistant .msg-avatar .crew-bot").waitFor();
  assert.match((await page.locator(".crew-detail .session-title").textContent())!, new RegExp(name));
  assert.equal(await page.locator(".crew-stage button").count(), 0, "no buttons on the card");
  // Esc in the message box only leaves it; the next Esc leaves the conversation open, as in the macOS app.
  const box = page.locator(".crew-detail .session-footer textarea").first();
  await box.focus();
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.activeElement?.matches("textarea"));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
  assert.equal(await page.locator(".wt-workspace").count(), 1, "still open");
  await page.context().close();
});

test("a started conversation's permission mode still changes, from its message box and from ⌘K", async () => {
  const posts: { path: string; body: any }[] = [];
  const page = await open({
    detail: { Mode: "default", AvailableModes: [{ id: "default", label: "Always Ask" }, { id: "acceptEdits", label: "Accept Edits" }, { id: "plan", label: "Plan" }] },
    accept: (path, body) => (posts.push({ path, body }), true),
  });
  await page.locator('.crew-side-card[data-state="idle"]').first().click();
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

test("the pages keep the Galaxy theme on Command, whatever tab shows", async () => {
  const page = await open();
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await crewList(page).locator(".crew-side-card").first().waitFor();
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
  const card = crewList(page).locator(".crew-ws-head").filter({ has: page.locator('.crew-medals .crew-status[data-tip^="CI running"]') }).first();
  const medal = card.locator(".crew-medals .crew-status").first();
  await medal.waitFor();
  await medal.hover();
  const tip = page.locator(".tooltip.shown");
  await tip.waitFor();
  assert.match((await tip.textContent())!, /^CI running/);
  await card.locator(".crew-medals .crew-status").nth(1).hover();
  await page.waitForFunction(() => /^Awaiting review/.test(document.querySelector(".tooltip.shown")?.textContent ?? ""));
  await page.context().close();
});

test("the conversation's chat input shows how full its context window is, and workspace medallions sit in the header", async () => {
  const page = await open({ usage: { ContextUsedTokens: 150_000, ContextMaxTokens: 200_000, InputTokens: 1200, CachedTokens: 48_000, OutputTokens: 900, CostUsd: 0.4 } });
  await page.locator('.crew-side-card[data-state="idle"]').first().click();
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
  const remote = crewList(page).locator(".crew-workspace")
    .filter({ has: page.locator(".crew-ws-host", { hasText: /^(staging|prod)$/i }) })
    .locator(".crew-side-card").first();
  await remote.click();
  await hostChip.waitFor();
  const remoteHost = (await hostChip.textContent())?.trim();
  assert.ok(remoteHost && remoteHost !== "local" && remoteHost !== "remote host", `expected resolved remote host label, got ${remoteHost}`);
  await page.context().close();
});

test("without a context limit, the composer keeps last-turn details in a tooltip", async () => {
  const page = await open({ usage: { OutputTokens: 2400, CostUsd: 1.25 } });
  await page.locator('.crew-side-card[data-state="idle"]').first().click();
  const usage = page.getByRole("img", { name: "Last turn usage" });
  await usage.waitFor();
  assert.equal(await usage.textContent(), "");
  assert.equal(await usage.locator(".context-ring").count(), 0);
  await usage.hover();
  await page.locator(".tooltip.shown", { hasText: "Last turn: 2.4k out · $1.25" }).waitFor();
  await page.context().close();
});

test("hosts reorder from ⌘K, the crew list's host groups following, and keep their order", async () => {
  const page = await open({ fleet: sideBySide });
  await crewList(page).locator(".crew-side-card").first().waitFor();
  // Group the crew list by host: its heads are the hosts, in the order.
  await crewList(page).getByRole("button", { name: "Display preferences" }).click();
  await crewList(page).getByRole("group", { name: "Group by" }).getByRole("menuitemradio", { name: "Host" }).click();
  await page.keyboard.press("Escape");
  const order = async () => (await crewList(page).locator(".crew-side-group-head .crew-side-group-name").allInnerTexts()).filter((h) => h !== "Bots").map((h) => h.toLowerCase());
  await waitFor(order, (o) => o.length === 2 && o[0] === "local", "this Mac first");
  await page.keyboard.press("Meta+k");
  await palette(page).getByRole("combobox").fill("Move host");
  assert.deepEqual(
    (await palette(page).getByRole("option", { name: /^Move host/ }).allTextContents()).map((t) => t.replace(/Command.*$/, "").trim()).sort(),
    ["Move host “DIAGONAL-LAB-1” earlier", "Move host “LOCAL” later"],
  );
  await palette(page).getByRole("option", { name: /Move host “DIAGONAL-LAB-1” earlier/ }).click();
  await waitFor(order, (o) => o[0] === "diagonal-lab-1", "the lab first");
  // Kept across a reload.
  await page.reload();
  await crewList(page).locator(".crew-side-card").first().waitFor();
  await waitFor(order, (o) => o[0] === "diagonal-lab-1", "the lab still first");
  // And back to the fleet's order (J/K follow it too: conversationOrder.test.ts).
  await page.keyboard.press("Meta+k");
  await palette(page).getByRole("combobox").fill("Reset the host order");
  await palette(page).getByRole("option", { name: /Reset the host order/ }).click();
  await waitFor(order, (o) => o[0] === "local", "the fleet's order again");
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
  await crewList(page).locator(".crew-side-card").first().waitFor();
  await page.locator('.crew-side-card[data-state="idle"]').first().click();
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
  await crewList(page).locator(".crew-side-card").first().waitFor();
  await page.locator('.crew-side-card[data-state="idle"]').first().click();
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
  assert.equal(await page.locator(".crew-focus-strip").count(), 0);
  await appEvent(page, "paseo:command", "tools-toggle");
  await page.locator(".crew-files").waitFor({ state: "detached" });
  assert.equal(await page.locator(".wt-pane").count(), 1);
  // Esc on the Command tab stays there (the user's call): the conversation stays open.
  await page.locator(".crew-detail textarea").first().evaluate((el) => (el as HTMLElement).blur());
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
  await page.locator(".crew-detail .session").waitFor();
  assert.equal((await sent(page, "menu")).filter((m) => (m as { action?: string }).action === "crew").length, 0, "nothing asks for a Crew tab");
  // Another card opens its agent in place.
  await page.locator('.crew-side-card[data-state="running"]').first().click();
  await page.locator(".crew-detail .session").waitFor();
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
  await crewList(page).locator(".crew-side-card").first().waitFor();
  await waitFor(() => sent(page, "loaded"), (m) => m.length > 0, "loaded");
  // The map's place: as it moves, the app lays your editor and the agent's browser over their boxes again.
  await waitFor(() => sent(page, "viewport"), (m) => (m.at(-1)?.width ?? 0) > 0 && (m.at(-1)?.height ?? 0) > 0, "the viewport");
  assert.equal((await sent(page, "art")).length, 0, "no native world");
  assert.equal((await sent(page, "pageMap")).length, 0, "nothing to switch off: the page always draws the map");
  await waitFor(() => sent(page, "barState"), (m) => m.at(-1)?.panelAbsent === true, "the bar's panel buttons go");
  // No Terminal tab follows the selection any more: the page tells the app no workspace.
  await page.locator(".crew-side-card").first().click();
  await page.locator(".crew-detail").first().waitFor();
  assert.equal((await sent(page, "workspace")).length, 0);
  // No map styles are offered.
  await page.keyboard.press("Meta+k");
  await palette(page).getByRole("combobox").fill("map");
  await palette(page).getByRole("option").first().waitFor();
  assert.equal(await palette(page).getByRole("option", { name: /Use the .* map/ }).count(), 0);
  await page.context().close();
});


test("while Probe reviews a workspace's pull request, its cards say so: a ring round the medallion", async () => {
  const ws = dungeon.workspaces[0]!;
  const page = await open({ lists: { probe: { [`${ws.host || "local"}:${ws.workspaceId}`]: { state: "reviewing" } } } });
  const medal = crewList(page).locator(".crew-probe-reviewing .crew-status").first();
  await medal.waitFor();
  assert.equal(await medal.getAttribute("data-tip"), "Probe: reviewing the pull request now.");
  await page.context().close();
});

test("the Command tab with nothing open says so, centred in the space beside the crew list", async () => {
  const page = await open({ mac: true });
  await crewList(page).locator(".crew-side-card").first().waitFor();
  const empty = page.locator(".crew-command-empty");
  await empty.waitFor();
  assert.doesNotMatch(await empty.innerText(), /map/i);
  // An old app's `crew` mode is Command.
  await appEvent(page, "paseo:mode", { mode: "crew" });
  await page.waitForTimeout(100);
  await empty.waitFor();
  const side = (await page.getByRole("navigation", { name: "Crew list" }).boundingBox())!;
  const frame = (await page.locator(".crew-map").boundingBox())!;
  const word = (await empty.locator("p").first().boundingBox())!;
  const free = (side.x + side.width + frame.x + frame.width) / 2;
  assert.ok(Math.abs(word.x + word.width / 2 - free) < 2, `the word at ${word.x + word.width / 2}, the free space's middle at ${free}`);
  await page.context().close();
});

test("in the macOS app the Command tab has the crew as a list on its left; ⌘S hides and shows it", async () => {
  const page = await open({ mac: true });
  await crewList(page).locator(".crew-side-card").first().waitFor();
  await page.locator('.crew-side-card[data-state="idle"]').first().click();
  const side = page.getByRole("navigation", { name: "Crew list" });
  await side.waitFor();
  await page.locator(".crew-detail .session").waitFor();
  assert.equal(await side.getByRole("button", { name: "Show the crew map" }).count(), 0, "no Crew map button");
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
  const wheres = await side.locator(".crew-ws-host").allInnerTexts();
  assert.equal(wheres.length, dungeon.workspaces.length);
  assert.equal(wheres.filter((w) => w === "local").length, dungeon.workspaces.filter((w) => !w.host).length);
  assert.ok(wheres.every((w) => /^(local|staging|prod)$/i.test(w)));
  assert.equal(await side.locator(".crew-side-card .crew-medals, .crew-side-card .crew-ws-host").count(), 0);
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
  await side.getByRole("button", { name: "New agent", exact: true }).click();
  await page.locator(".new-agent .new-agent-pills").waitFor();
  await page.context().close();
});

test("J/K and ↓/↑ step through the crew list in the order it shows, not the fleet's roster", async () => {
  const page = await open({ mac: true });
  await crewList(page).locator(".crew-side-card").first().waitFor();
  await page.locator('.crew-side-card[data-state="idle"]').first().click();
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
  await crewList(page).locator(".crew-side-card").first().waitFor();
  await page.locator('.crew-side-card[data-state="idle"]').first().click();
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
  assert.equal(await side.locator(".crew-ws-host").count(), 0);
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
  await crewList(page).locator(".crew-side-card").first().waitFor();
  await page.locator('.crew-side-card[data-state="idle"]').first().click();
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
  await crewList(page).locator(".crew-side-card").first().waitFor();
  const openAgent = async (name: string) => {
    await page.locator(".crew-side-card", { hasText: name }).first().click();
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
  await crewList(page).locator(".crew-side-card").first().waitFor();
  await page.locator('.crew-side-card[data-state="idle"]').first().click();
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
  await crewList(page).locator(".crew-side-card").first().waitFor();
  await page.locator(".crew-side-card", { hasText: "api agent 1" }).first().click();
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

test("Bots sit above the sessions in Command's crew list: add one, open it in place with its roster sidebar and tools, view a worker beside the bot, edit and link, dispatch, and remove", async () => {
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
  // A bot's workspace has Files, Terminal and Browser, and no Roster tab: its roster is a sidebar attached between the
  // crew list and the working panel.
  await page.locator('.crew-map .wt-tab[data-tab-id="tool:files"]').waitFor();
  assert.equal(await page.locator('.crew-map .wt-tab[data-tab-id="roster"]').count(), 0);
  const roster = page.locator(".crew-bot-roster");
  await roster.waitFor();
  const [sideBox, rosterBox, panelBox] = await Promise.all([
    side.boundingBox(),
    roster.boundingBox(),
    page.locator(".crew-map .wt-workspace").first().boundingBox(),
  ]);
  assert.ok(rosterBox!.x >= sideBox!.x + sideBox!.width - 2, "the roster sits right of the crew list");
  assert.ok(panelBox!.x >= rosterBox!.x + rosterBox!.width - 2, "the working panel sits right of the roster");
  const botRow = roster.locator(".hq-roster-bot");
  assert.equal(await botRow.getAttribute("aria-current"), "true");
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

  // A worker in the roster: the bot stays selected and the roster stays, only the working panel swaps to the worker's
  // conversation and its workspace's tabs (no Memory tab).
  const workerCard = roster.locator(".hq-worker-card").first();
  await workerCard.waitFor();
  const workerId = (await workerCard.getAttribute("data-agent"))!;
  const workerTab = page.locator(`.crew-map .wt-tab[data-tab-id="agent:${encodeURIComponent(workerId)}"]`);
  const memoryTab = page.locator('.crew-map .wt-tab[data-tab-id="memory"]');
  await memoryTab.waitFor();
  await workerCard.locator(".hq-worker-main").click();
  await workerTab.waitFor();
  await waitFor(() => workerCard.locator(".hq-worker-main").getAttribute("aria-current"), (v) => v === "true", "worker marked");
  assert.equal(await botCards.first().getAttribute("aria-current"), "true");
  assert.equal(await botRow.getAttribute("aria-current"), null);
  assert.equal(await memoryTab.count(), 0);
  assert.equal(await title.count(), 0);
  assert.equal(await sessions.and(page.locator("[aria-current=true]")).count(), 0);
  await roster.waitFor();
  // The roster's Bot row takes the panel back to the bot's conversation and Memory tab.
  await botRow.click();
  await title.waitFor();
  await memoryTab.waitFor();
  assert.equal(await botRow.getAttribute("aria-current"), "true");
  // So does the bot's tile in the crew list.
  await workerCard.locator(".hq-worker-main").click();
  await workerTab.waitFor();
  await botCards.first().click();
  await title.waitFor();
  await memoryTab.waitFor();
  // The roster tucks away (its ×), and comes back from the sessions pill and ⌘K.
  await roster.getByRole("button", { name: "Hide roster" }).click();
  await roster.waitFor({ state: "hidden" });
  await page.locator(".hq-sessions-btn").click();
  await roster.waitFor();
  await page.keyboard.press("Meta+k");
  await palette(page).getByRole("combobox").fill("hide bot roster");
  await palette(page).getByRole("option", { name: /Hide bot roster/ }).click();
  await roster.waitFor({ state: "hidden" });
  await page.keyboard.press("Meta+k");
  await palette(page).getByRole("combobox").fill("show bot roster");
  await palette(page).getByRole("option", { name: /Show bot roster/ }).click();
  await roster.waitFor();
  // A regular session has no roster beside it.
  await sessions.first().click();
  await roster.waitFor({ state: "hidden" });
  await botCards.first().click();
  await title.waitFor();
  await roster.waitFor();

  // Bot options: Bot settings opens the Settings tab, which links another project in place, without archiving.
  await page.getByRole("button", { name: "Bot options" }).click();
  await page.getByRole("menuitem", { name: "Bot settings" }).click();
  const settingsTab = page.getByRole("region", { name: "Bot settings" });
  if (otherProject) {
    await settingsTab.locator(".hq-link-row", { hasText: otherProject.name }).locator("input[type=checkbox]").check();
  } else {
    await settingsTab.getByLabel("Name").fill("Renamed");
  }
  await settingsTab.getByRole("button", { name: "Save", exact: true }).click();
  await waitFor(() => Promise.resolve(requests.length), (n) => n === 2, "the settings saved");
  await page.locator('.crew-map .wt-tab[data-kind="agent"]').first().click();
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
  await palette(page).getByRole("option", { name: /Show bot settings/ }).waitFor();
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
  // It names the bot (made before bots had ids, so by its project).
  assert.equal(requests[2].bot, project.projectId);
  // Stays with the bot, its roster beside, and shows the new worker in the working panel.
  await roster.locator(".hq-worker-card[data-selected]").waitFor();
  assert.equal(await botCards.first().getAttribute("aria-current"), "true");
  assert.equal(await page.evaluate(() => localStorage.getItem("paseo-command:draft:dispatch")), JSON.stringify("Unrelated draft"));

  // Back to Scout from the roster, and remove the bot from its menu.
  await botRow.click();
  await title.waitFor();
  await page.getByRole("button", { name: "Bot options" }).click();
  await page.getByRole("menuitem", { name: "Remove bot…" }).click();
  await page.getByRole("button", { name: "Remove and archive" }).click();
  await waitFor(() => botCards.count(), (n) => n === 0, "bot removed");
  assert.equal(requests[3].remove, true);
  // There's no Crew map to go to.
  assert.equal(await side.getByRole("button", { name: "Show the crew map" }).count(), 0);
  await page.context().close();
});

test("Dispatch worker starts on the bot’s host and follows its repo and handoff when switching hosts", async () => {
  const fleet = structuredClone(dungeon);
  const home = fleet.projects[0];
  const other = fleet.projects.find((p) => p.name === "experiments")!;
  const repo = "acme/platform";
  Object.assign(fleet.workspaces[0], { repo });
  Object.assign(fleet.workspaces.find((w) => w.projectId === other.projectId)!, { repo: repo.toUpperCase() });
  const bot = { ...fleet.agents[1], id: "a-bot", projectId: home.projectId, hq: true, botId: "bot_scout", name: "Scout" };
  fleet.agents.push(bot);
  const requests: any[] = [];
  const page = await open({
    mac: true, fleet,
    accept: (path, body) => {
      if (path !== "/api/dispatch") return true;
      requests.push(body);
      return { agentId: "a-events-0" };
    },
  });
  await appEvent(page, "paseo:mode", { mode: "command" });
  await page.locator(".crew-side-bot").click();
  await page.locator(".crew-bot-roster").getByRole("button", { name: "Dispatch worker" }).first().click();
  const draft = page.locator(".crew-map .new-agent");
  const host = draft.getByLabel("Host", { exact: true });
  const where = draft.getByLabel("Where", { exact: true });
  assert.equal(await host.inputValue(), "local");
  assert.equal(await where.inputValue(), `p:${home.projectId}`);
  await host.selectOption(other.host!);
  assert.equal(await where.inputValue(), `p:${other.projectId}@${other.host}`);
  await host.selectOption("local");
  assert.equal(await where.inputValue(), `p:${home.projectId}`);
  await host.selectOption(other.host!);
  await draft.locator("#composer").fill("Check the build");
  await draft.locator("#composer").press("Enter");
  await waitFor(() => Promise.resolve(requests.length), (n) => n === 1, "dispatched");
  assert.equal(requests[0].host, other.host);
  assert.equal(requests[0].projectId, other.projectId);
  assert.equal(requests[0].bot, bot.botId);
  await page.context().close();
});

test("Bots: a roster worker's subagent opens inside the bot's view, and an archived worker falls back to the bot", async () => {
  const fleet = structuredClone(dungeon);
  const project = fleet.projects[0];
  const base = { ...fleet.agents[0], projectId: project.projectId, hq: true, status: "closed", unread: false };
  delete (base as { subagents?: unknown }).subagents;
  fleet.agents.push({ ...base, id: "a-hq-scout", name: "Scout", createdAt: "2026-12-18T10:00:00Z" });
  const page = await open({ mac: true, fleet });
  await appEvent(page, "paseo:mode", { mode: "command" });
  const bot = page.locator(".crew-side-bot").first();
  await bot.click();
  const roster = page.locator(".crew-bot-roster");
  await roster.waitFor();
  // A worker with subagents: its subagent opens in the working panel, the bot still selected and the roster beside.
  const worker = roster.locator(".hq-worker-card", { hasText: "api agent 1" });
  const workerId = (await worker.getAttribute("data-agent"))!;
  await worker.locator(".hq-worker-main").click();
  await page.locator(".crew-map .subagents-trigger").click();
  await page.locator(".crew-map .subagent-row").first().click();
  await page.locator(".crew-map .subagent-session").waitFor();
  assert.equal(await bot.getAttribute("aria-current"), "true");
  assert.equal(await worker.locator(".hq-worker-main").getAttribute("aria-current"), "true");
  await roster.waitFor();
  // Back to the worker from its subagent, still in the bot's view.
  await page.locator(".crew-map .subagent-back").click();
  await page.locator(".crew-map .subagent-session").waitFor({ state: "detached" });
  await page.locator(`.crew-map .wt-tab[data-tab-id="agent:${encodeURIComponent(workerId)}"]`).waitFor();
  assert.equal(await bot.getAttribute("aria-current"), "true");
  // An idle worker archived: the panel falls back to the bot.
  const idle = roster.locator(".hq-worker-card", { hasText: "api agent 2" });
  const idleId = (await idle.getAttribute("data-agent"))!;
  await idle.locator(".hq-worker-main").click();
  await page.locator(`.crew-map .wt-tab[data-tab-id="agent:${encodeURIComponent(idleId)}"][data-selected]`).waitFor();
  await page.locator(".crew-map .session-tools").getByRole("button", { name: "Archive agent" }).click();
  await page.locator(".inline-confirm").getByRole("button", { name: "Archive agent" }).click();
  await page.getByRole("heading", { name: `${project.name} · Scout` }).waitFor();
  await page.locator('.crew-map .wt-tab[data-tab-id="memory"]').waitFor();
  assert.equal(await roster.locator(".hq-roster-bot").getAttribute("aria-current"), "true");
  assert.equal(await roster.locator(`.hq-worker-card[data-agent="${idleId}"]`).count(), 0);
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
  // At the list's default 300 px only one ~150 px column fits: the two stack, each the whole width.
  const [b1, b2] = [(await tiles.nth(0).boundingBox())!, (await tiles.nth(1).boundingBox())!];
  assert.ok(Math.abs(b1.x - b2.x) < 1 && b2.y > b1.y, "tiles stack in a narrow list");
  assert.ok(Math.abs(b1.width - b2.width) < 1, `two tiles, the same width (${b1.width}, ${b2.width})`);
  assert.equal(await bots.locator(".crew-side-bots-grid").getAttribute("data-cols"), "1");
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
  // Its right-click menu floats above the bot's roster beside the list, even from the tile's right edge.
  const roster = page.locator(".crew-bot-roster");
  await roster.waitFor();
  const tileBox = (await rareTile.boundingBox())!;
  await rareTile.click({ button: "right", position: { x: tileBox.width - 4, y: tileBox.height / 2 } });
  const botMenu = page.locator(".crew-side-bot-menu");
  await botMenu.waitFor();
  assert.equal(await botMenu.evaluate((el) => el.parentElement === document.body), true, "portaled to the body");
  const [menuBox, rosterBox] = [(await botMenu.boundingBox())!, (await roster.boundingBox())!];
  assert.ok(menuBox.x + menuBox.width > rosterBox.x + 20, `the menu reaches over the roster (${JSON.stringify({ menuBox, rosterBox })})`);
  const hit = await page.evaluate(
    ([x, y]) => {
      const el = document.elementFromPoint(x, y);
      return { menu: !!el?.closest(".crew-side-bot-menu"), item: el?.closest("button")?.textContent?.trim() ?? "", roster: !!el?.closest(".crew-bot-roster") };
    },
    [menuBox.x + menuBox.width - 10, menuBox.y + menuBox.height - 16],
  );
  assert.deepEqual(hit, { menu: true, item: "Show in Bots", roster: false }, "the menu's right side is the menu, not the roster");
  // Scrolling the list puts it away.
  await side.locator(".crew-side-list").dispatchEvent("scroll");
  await botMenu.waitFor({ state: "detached" });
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

test("a bot's Settings tab: its name, avatar, linked projects and sharing, saved in place; it replaces the Edit bot dialog", async () => {
  const fleet = structuredClone(dungeon);
  const project = fleet.projects[0];
  const other = fleet.projects.find((p) => p.name !== project.name)!;
  const base = { ...fleet.agents[0], projectId: project.projectId, hq: true, botId: "bot_0123456789ab", status: "closed", unread: false };
  delete (base as { subagents?: unknown }).subagents;
  const scout = { ...base, id: "a-hq-scout", name: "Scout", createdAt: "2026-12-18T10:00:00Z" };
  fleet.agents.push(scout, { ...base, id: "a-hq-writer", botId: "bot_bbbbbbbbbbbb", name: "Writer", createdAt: "2026-12-18T10:02:00Z" });
  const requests: any[] = [];
  let hqConfig: any = {};
  let plugin: "new" | "local" | "old" | "none" = "new";
  let sharing = true;
  const page = await open({
    mac: true, fleet,
    accept: (path, body) => {
      const b = body as any;
      if (path === "/api/bots/bot_0123456789ab/sharing") {
        requests.push({ path, ...b });
        sharing = b.sharing;
        return { sharing };
      }
      if (path !== "/api/hq") return true;
      requests.push(b);
      if (b.name !== undefined) fleet.agents.find((a) => a.id === scout.id)!.name = b.name || "HQ";
      if (b.linkedProjects) hqConfig = { ...hqConfig, linkedProjects: b.linkedProjects };
      if (b.avatar) hqConfig = { ...hqConfig, avatar: b.avatar };
      return { agentId: scout.id, hq: { bot_0123456789ab: hqConfig }, botId: "bot_0123456789ab" };
    },
  });
  await page.route("**/api/bots/*/memory*", (route) =>
    route.fulfill({
      json: plugin === "none"
        ? { available: false, personality: "", memories: [], error: "Plugin bot-memory is not installed" }
        : { available: true, personality: "", memories: [], ...(plugin === "new" || plugin === "local" ? { sharing, remote: plugin === "new" } : {}) },
    }),
  );
  await appEvent(page, "paseo:mode", { mode: "command" });
  const side = crewList(page);
  const tile = (name: string) => side.locator(".crew-side-bot").filter({ has: page.getByText(name, { exact: true }) });
  await tile("Scout").click();
  // Beside its threads and Memory; an ordinary session has none.
  const tab = page.locator('.crew-map .wt-tab[data-tab-id="bot-settings"]');
  await tab.click();
  const settings = page.getByRole("region", { name: "Bot settings" });
  const save = settings.getByRole("button", { name: "Save", exact: true });
  const name = settings.getByLabel("Name");
  assert.equal(await name.inputValue(), "Scout");
  assert.equal(await save.isDisabled(), true, "nothing to save yet");

  // Changes wait for Save, through a look at another tab, and Discard drops them.
  await name.fill("Ranger");
  await settings.getByText("Unsaved").waitFor();
  await page.locator('.crew-map .wt-tab[data-tab-id="memory"]').click();
  await tab.click();
  assert.equal(await name.inputValue(), "Ranger");
  await settings.getByRole("button", { name: "Discard" }).click();
  assert.equal(await name.inputValue(), "Scout");

  // ⌘S saves only what changed (never the crew list's ⌘S here).
  await settings.locator(".hq-link-row", { hasText: other.name }).first().locator("input").check();
  await name.fill("Ranger");
  await name.press("Meta+s");
  await waitFor(() => Promise.resolve(requests.length), (n) => n === 1, "saved");
  assert.equal(requests[0].edit, true);
  assert.equal(requests[0].replace, scout.id);
  assert.equal(requests[0].name, "Ranger");
  assert.equal(requests[0].linkedProjects.length, 1);
  assert.equal("avatar" in requests[0], false);
  assert.equal("instructions" in requests[0], false);
  await settings.getByText("Unsaved").waitFor({ state: "detached" });
  await tile("Ranger").waitFor();
  assert.equal(await side.isVisible(), true);
  await settings.getByRole("button", { name: "Shuffle" }).click();
  await save.click();
  await waitFor(() => Promise.resolve(requests.length), (n) => n === 2, "the avatar saved");
  assert.ok(requests[1].avatar.mix);
  assert.equal("name" in requests[1], false);

  // Sharing with the sessions it dispatches is a switch of its own, saved at once.
  const share = settings.getByRole("switch", { name: "Share with the sessions it dispatches" });
  await settings.getByText(/any host connected to the shared bot-memory store/).waitFor();
  assert.equal(await settings.getByText(/Only sessions on/).count(), 0);
  assert.equal(await share.isChecked(), true);
  await share.click();
  await waitFor(() => share.isChecked(), (on) => !on, "sharing off");
  assert.equal(requests[2].sharing, false);

  // Hidden from the grid, and Reset and Remove as in Bot options.
  await settings.getByRole("switch", { name: "Show in Bots" }).click();
  assert.equal(await page.evaluate(() => localStorage.getItem("paseo-command:crew:hiddenBots")), '["a-hq-scout"]');
  await settings.getByRole("switch", { name: "Show in Bots" }).click();
  await settings.getByRole("button", { name: "Remove bot…" }).click();
  await page.getByRole("dialog", { name: "Remove bot" }).getByRole("button", { name: "Cancel" }).click();
  await settings.getByRole("button", { name: "Open Memory" }).click();
  const memoryRegion = page.getByRole("region", { name: "Bot memory" });
  await memoryRegion.waitFor();

  // An older plugin, or none: the switch says what it needs.
  for (const [state, words] of [["local", /Only sessions on this Mac/], ["old", /newer bot-memory plugin/], ["none", /Needs the bot-memory plugin/]] as const) {
    plugin = state;
    await memoryRegion.getByRole("button", { name: "Refresh memory" }).click();
    if (state === "none") await memoryRegion.getByText(/plugin isn’t running/).waitFor();
    else await waitFor(() => memoryRegion.getByRole("button", { name: "Refresh memory" }).isEnabled(), Boolean, "read again");
    await tab.click();
    await settings.getByText(words).waitFor();
    assert.equal(await share.isDisabled(), state !== "local");
    await page.locator('.crew-map .wt-tab[data-tab-id="memory"]').click();
  }

  // The roster's Link projects opens it too, from a worker's panel; ⌘K finds it.
  const roster = page.locator(".crew-bot-roster");
  await roster.locator(".hq-worker-card .hq-worker-main").first().click();
  await tab.waitFor({ state: "detached" });
  await roster.getByRole("button", { name: "Link projects" }).click();
  await settings.waitFor();
  await page.locator('.crew-map .wt-tab[data-kind="agent"]').first().click();
  await page.keyboard.press("Meta+k");
  await palette(page).getByRole("combobox").fill("bot settings");
  await palette(page).getByRole("option", { name: /Show bot settings/ }).click();
  await settings.waitFor();
  await page.context().close();
});

test("Reset bot: the bot's own personality is there to edit, projects to link are searched, and its memories are kept unless you say so", async () => {
  const fleet = structuredClone(dungeon);
  const project = fleet.projects[0];
  const scout = { ...fleet.agents[0], id: "a-hq-scout", name: "Scout", projectId: project.projectId, hq: true, botId: "bot_0123456789ab", status: "closed", unread: false, createdAt: "2026-12-18T10:00:00Z" };
  delete (scout as { subagents?: unknown }).subagents;
  fleet.agents.push(scout);
  for (let i = 1; i <= 14; i++) fleet.projects.push({ ...fleet.projects[0], projectId: `prj_x${i}`, name: `tool-${i}` });
  const requests: any[] = [];
  let answers = true;
  const page = await open({
    mac: true, fleet,
    accept: (path, body) => {
      if (path !== "/api/hq") return true;
      requests.push(body);
      return { agentId: scout.id, botId: scout.botId };
    },
  });
  const memories = [1, 2, 3].map((n) => ({ key: `m${n}`, title: `Memory ${n}`, category: "fact", content: "x", createdAt: "2026-12-18T10:00:00Z", updatedAt: "2026-12-18T10:00:00Z" }));
  await page.route("**/api/bots/*/memory*", (route) =>
    route.fulfill({
      json: answers
        ? { available: true, personality: "You scout for risks.", memories, sharing: true }
        : { available: false, personality: "An old copy.", memories: [], error: "The host took too long to answer." },
    }),
  );
  await appEvent(page, "paseo:mode", { mode: "command" });
  await crewList(page).locator(".crew-side-bot").first().click();
  const reset = async () => {
    await page.getByRole("button", { name: "Bot options" }).click();
    await page.getByRole("menuitem", { name: "Reset bot…" }).click();
    return page.getByRole("dialog", { name: "Reset bot" });
  };
  let dialog = await reset();
  const personality = dialog.getByLabel("Personality & instructions");
  await waitFor(() => personality.inputValue(), (v) => v === "You scout for risks.", "its personality");
  assert.ok((await dialog.boundingBox())!.width > 800, "a wide dialog");

  // Search by name or host; Esc clears it before it closes the dialog.
  const search = dialog.getByRole("searchbox", { name: "Search projects to link" });
  const rows = dialog.locator(".hq-link-row");
  const all = await rows.count();
  await search.fill("tool-12");
  assert.equal(await rows.count(), 1);
  await rows.first().locator("input").check();
  await dialog.getByText("1 linked").waitFor();
  await search.fill("nothing here");
  await dialog.getByText("No projects match “nothing here”.").waitFor();
  await search.press("Escape");
  assert.equal(await rows.count(), all);
  assert.equal(await dialog.isVisible(), true);

  // Kept by default; unticked, it says what goes.
  const keep = dialog.getByRole("checkbox", { name: "Keep its memories" });
  assert.equal(await keep.isChecked(), true);
  await dialog.getByText("It has 3 saved").waitFor();
  await keep.uncheck();
  await dialog.getByText(/All 3 will be deleted for good/).waitFor();
  await dialog.getByRole("button", { name: "Reset and forget" }).click();
  await dialog.waitFor({ state: "hidden" });
  assert.equal(requests[0].forgetMemories, true);
  assert.equal(requests[0].instructions, "You scout for risks.");
  assert.deepEqual(requests[0].linkedProjects.length, 1);

  // Its host didn't answer: nothing here overwrites what the bot has.
  answers = false;
  dialog = await reset();
  await waitFor(() => personality.inputValue(), (v) => v === "An old copy.", "the saved copy");
  await dialog.getByText(/didn’t give its memory/).waitFor();
  assert.equal(await keep.isDisabled(), true);
  assert.equal(await keep.isChecked(), true);
  await dialog.getByRole("button", { name: "Reset bot", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  assert.equal("forgetMemories" in requests[1], false);
  assert.equal("instructions" in requests[1], false);
  await page.context().close();
});

test("each bot has its own avatar: rolled in Add bot, customized from its tile, Bot options or ⌘K, and shared by its threads; agents keep their robots", async () => {
  const fleet = structuredClone(dungeon);
  const project = fleet.projects[0];
  const base = { ...fleet.agents[0], projectId: project.projectId, hq: true, botId: "bot_0123456789ab", status: "closed", unread: false };
  delete (base as { subagents?: unknown }).subagents;
  fleet.agents.push(
    { ...base, id: "a-hq-scout", name: "Scout", createdAt: "2026-12-18T10:00:00Z" },
    { ...base, id: "a-hq-scout-2", name: "Scout two", createdAt: "2026-12-18T10:01:00Z" },
    { ...base, id: "a-hq-writer", botId: "bot_bbbbbbbbbbbb", name: "Writer", createdAt: "2026-12-18T10:02:00Z" },
  );
  const requests: any[] = [];
  const hqConfigs: Record<string, any> = {};
  const page = await open({
    mac: true, fleet,
    accept: (path, body) => {
      if (path !== "/api/hq") return true;
      const b = body as any;
      requests.push(b);
      if (b.edit) hqConfigs["local|bot_0123456789ab"] = b.avatar ? { avatar: b.avatar } : {};
      return { agentId: b.replace ?? "a-hq-scout", hq: hqConfigs, botId: "bot_0123456789ab" };
    },
  });
  await appEvent(page, "paseo:mode", { mode: "command" });
  const side = page.getByRole("navigation", { name: "Crew list" });
  const tile = (name: string) => side.locator(".crew-side-bot").filter({ has: page.getByText(name, { exact: true }) });
  await tile("Writer").waitFor();
  // What a tile's avatar shows: its strip's pixels.
  const drawn = (id: string) =>
    tile(id).locator("bot-avatar").evaluate((el) => (el.shadowRoot ?? el).querySelector("canvas")!.toDataURL());
  const plain = await drawn("Scout");
  assert.equal(await drawn("Scout two"), plain, "a bot's threads look alike");
  assert.notEqual(await drawn("Writer"), plain, "another bot doesn't");
  assert.equal(await side.locator(".crew-side-bot .crew-bot").count(), 0);
  assert.equal(await side.locator(".crew-side-card bot-avatar").count(), 0, "agents keep their robots");
  assert.ok((await side.locator(".crew-side-card .crew-bot").count()) > 0);

  // From its tile: shuffle, save; it changes at once for both threads, and nothing opens.
  await tile("Scout").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Customize avatar…" }).click();
  const dialog = page.getByRole("dialog", { name: "Customize avatar" });
  await dialog.locator("bot-studio").getByRole("button", { name: "Shuffle", exact: true }).click();
  assert.equal(requests.length, 0);
  await dialog.getByRole("button", { name: "Save avatar" }).click();
  await dialog.waitFor({ state: "detached" });
  assert.equal(requests[0].edit, true);
  assert.equal(requests[0].replace, "a-hq-scout");
  assert.equal(requests[0].avatar.seed, "bot_0123456789ab");
  assert.ok(requests[0].avatar.mix);
  assert.equal(requests[0].name, undefined);
  await waitFor(() => drawn("Scout"), (d) => d !== plain, "the new look shows");
  assert.equal(await drawn("Scout two"), await drawn("Scout"));
  assert.equal(await page.locator(".session-title").count(), 0, "nothing opened");

  // Open: its avatar in the roster and above the message box; ⌘K opens the editor, where Reset gives its first look back.
  await tile("Scout").click();
  await page.locator(".hq-roster-bot bot-avatar").waitFor();
  await page.locator(".crew-stage bot-avatar").waitFor();
  assert.equal(await page.locator(".crew-stage .crew-bot").count(), 0);
  await page.keyboard.press("Meta+k");
  await palette(page).getByRole("combobox").fill("avatar");
  await palette(page).getByRole("option", { name: /Customize the bot’s avatar/ }).click();
  await dialog.locator("bot-studio").getByRole("button", { name: "Reset", exact: true }).click();
  // A drag that ends outside the dialog keeps it open; Esc leaves without saving.
  const box = (await dialog.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 12);
  await page.mouse.down();
  await page.mouse.move(box.x - 8, box.y + 12);
  await page.mouse.up();
  assert.equal(await dialog.count(), 1);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  assert.equal(requests.length, 1);
  await page.getByRole("button", { name: "Bot options" }).click();
  // The menu's panel holds all its items, each on one line.
  const options = page.getByRole("menu", { name: "Bot options" });
  const panel = (await options.boundingBox())!;
  for (const item of await options.getByRole("menuitem").all()) {
    const b = (await item.boundingBox())!;
    assert.ok(b.y >= panel.y && b.y + b.height <= panel.y + panel.height && b.x >= panel.x && b.x + b.width <= panel.x + panel.width, "inside the panel");
    assert.ok(b.height < 40, "on one line");
  }
  await page.getByRole("menuitem", { name: "Customize avatar…" }).click();
  await dialog.locator("bot-studio").getByRole("button", { name: "Reset", exact: true }).click();
  await dialog.getByRole("button", { name: "Save avatar" }).click();
  await waitFor(() => drawn("Scout"), (d) => d === plain, "its first look again");
  assert.equal(requests[1].avatar, null);

  // Add bot starts with a look of its own; Shuffle rolls another, the editor opens in place.
  await side.getByRole("button", { name: "Add bot" }).click();
  const add = page.getByRole("dialog", { name: "Add bot" });
  await add.getByRole("combobox", { name: "Project", exact: true }).selectOption(project.projectId);
  await add.getByRole("combobox", { name: "Provider", exact: true }).selectOption("claude");
  const field = add.getByRole("group", { name: "Avatar", exact: true });
  await field.locator("bot-avatar").waitFor();
  // Beneath the name, and drawn from it as it's typed.
  const nameField = add.getByLabel("Agent name");
  assert.ok((await nameField.boundingBox())!.y < (await field.boundingBox())!.y, "the name comes first");
  const look = () => field.locator("bot-avatar").evaluate((el) => (el.shadowRoot ?? el).querySelector("canvas")!.toDataURL());
  const unnamed = await look();
  await nameField.fill("Archivist");
  await waitFor(look, (d) => d !== unnamed, "the name draws it");
  const named = await look();
  await nameField.fill("");
  await waitFor(look, (d) => d === unnamed, "no name, the first again");
  await nameField.fill("Archivist");
  await waitFor(look, (d) => d === named, "the same name, the same look");
  await field.getByRole("button", { name: "Shuffle" }).click();
  await waitFor(look, (d) => d !== named, "shuffled");
  // A look chosen stays, whatever the name becomes.
  const shuffled = await look();
  await nameField.fill("Archivist II");
  assert.equal(await look(), shuffled);
  await field.getByRole("button", { name: "Customize…" }).click();
  await field.locator("bot-studio").waitFor();
  await field.getByRole("button", { name: "Hide the editor" }).click();
  await add.getByRole("button", { name: "Create bot" }).click();
  await add.waitFor({ state: "detached" });
  assert.equal(requests[2].provider, "claude");
  assert.equal(requests[2].name, "Archivist II");
  assert.equal(requests[2].avatar.seed, "Archivist");
  assert.ok(requests[2].avatar.mix);
  await page.context().close();
});

test("the Bots grid fills the crew list's width in ~150 px columns, 2 → 1 as it narrows; the arrow keys follow its rows", async () => {
  const fleet = structuredClone(dungeon);
  const project = fleet.projects[0];
  const base = { ...fleet.agents[0], projectId: project.projectId, hq: true, status: "closed", unread: false };
  delete (base as { subagents?: unknown }).subagents;
  const names = ["Alpha", "Bravo", "Charlie", "Delta"];
  fleet.agents.push(...names.map((name, i) => ({ ...base, id: `a-hq-${name.toLowerCase()}`, name, createdAt: `2026-12-18T10:0${i}:00Z` })));
  const page = await open({ mac: true, fleet });
  const side = crewList(page);
  const bots = side.getByRole("region", { name: "Bots" });
  const tiles = bots.locator(".crew-side-bot");
  await waitFor(() => tiles.count(), (n) => n === 4, "four bot tiles");
  /** The grid's columns, and its tiles' rows (left edges), widths and how much of the grid's width each row fills. */
  const layout = () =>
    bots.locator(".crew-side-bots-grid").evaluate((grid) => {
      const g = grid.getBoundingClientRect();
      const cols = getComputedStyle(grid).gridTemplateColumns.split(" ").filter(Boolean).length;
      const gap = parseFloat(getComputedStyle(grid).columnGap) || 0;
      const boxes = [...grid.querySelectorAll(".crew-side-bot")].map((t) => t.getBoundingClientRect());
      const rows = new Map<number, DOMRect[]>();
      for (const b of boxes) rows.set(Math.round(b.top), [...(rows.get(Math.round(b.top)) ?? []), b]);
      const firstRow = [...rows.values()][0]!;
      const filled = firstRow.reduce((n, b) => n + b.width, 0) + gap * (firstRow.length - 1);
      return { cols, perRow: [...rows.values()].map((r) => r.length), width: g.width, filled, widths: boxes.map((b) => Math.round(b.width)), lefts: boxes.map((b) => Math.round(b.left - g.left)) };
    });
  const hide = async () => {
    await tiles.last().click({ button: "right" });
    await page.getByRole("menuitem", { name: "Hide from Bots" }).click();
  };
  const rowsOf = (count: number, cols: number) => Array.from({ length: Math.ceil(count / cols) }, (_, i) => Math.min(cols, count - i * cols));
  const check = async (count: number, fit: number, why: string) => {
    await waitFor(() => tiles.count(), (n) => n === count, `${why}: ${count} tiles`);
    const l = await layout();
    const cols = Math.min(count, fit);
    assert.equal(l.cols, cols, `${why}: ${cols} column(s): ${JSON.stringify(l)}`);
    assert.deepEqual(l.perRow, rowsOf(count, cols), `${why}: rows of up to ${cols}`);
    assert.ok(Math.abs(l.filled - l.width) <= 1, `${why}: the first row fills the grid's width (${l.filled} of ${l.width})`);
    assert.ok(Math.max(...l.widths) - Math.min(...l.widths) <= 1, `${why}: equal tiles ${l.widths}`);
    if (count > cols) assert.equal(l.lefts[cols], l.lefts[0], `${why}: the second row lines up under the first`);
    if (cols > 1) assert.ok(Math.min(...l.widths) >= 148, `${why}: no tile narrower than ~150 px (${l.widths})`);
    return l;
  };
  const sizes = async (fit: number, why: string) => {
    const four = await check(4, fit, why);
    // ↓ from the first tile goes to the one under it, ↑ back; ←/→ step in reading order and stay in the grid.
    await tiles.nth(0).focus();
    await page.keyboard.press("ArrowDown");
    assert.equal(await tiles.nth(fit).evaluate((el) => el === document.activeElement), true, `${why}: ↓ to the tile beneath`);
    await page.keyboard.press("ArrowUp");
    assert.equal(await tiles.nth(0).evaluate((el) => el === document.activeElement), true, `${why}: ↑ back`);
    await tiles.nth(2).focus();
    await page.keyboard.press("ArrowRight");
    assert.equal(await tiles.nth(3).evaluate((el) => el === document.activeElement), true, `${why}: → on to the next tile`);
    await page.keyboard.press("ArrowRight");
    assert.equal(await tiles.nth(3).evaluate((el) => el === document.activeElement), true, `${why}: → stops at the last tile`);
    assert.equal(await bots.locator('.crew-side-bot[aria-current="true"]').count(), 0, `${why}: moving through the grid opens nothing`);
    await hide();
    await check(3, fit, why);
    await hide();
    const two = await check(2, fit, why);
    await hide();
    const one = await check(1, fit, why);
    await tiles.nth(0).focus();
    await page.keyboard.press("ArrowRight");
    assert.equal(await tiles.nth(0).evaluate((el) => el === document.activeElement), true, `${why}: → stays on a lone tile`);
    // Back to four: "3 hidden" shows them, dimmed, and each is shown in Bots again.
    await bots.getByRole("button", { name: "3 hidden" }).click();
    for (let i = 0; i < 3; i++) {
      await bots.locator(".crew-side-bot[data-hidden]").first().click({ button: "right" });
      await page.getByRole("menuitem", { name: "Show in Bots" }).click();
    }
    await waitFor(() => bots.locator(".crew-side-bot:not([data-hidden])").count(), (n) => n === 4, `${why}: four again`);
    await waitFor(() => bots.locator(".crew-side-bots-reveal").count(), (n) => n === 0, `${why}: nothing hidden`);
    return { four, two, one };
  };
  const edge = side.getByRole("separator", { name: "Resize the crew list" });
  const width = () => side.evaluate((el) => Math.round(el.getBoundingClientRect().width));
  const resize = async (key: string, times: number, ok: (w: number) => boolean, why: string) => {
    await edge.focus();
    for (let i = 0; i < times; i++) await page.keyboard.press(key);
    await waitFor(width, ok, why);
  };
  // The default 300 px: one column.
  assert.equal(await width(), 300);
  const def = await sizes(1, "default width");
  // Narrowest (240 px): still one column, each tile the whole width.
  await resize("Shift+ArrowLeft", 2, (w) => w === 240, "the list narrowest");
  const narrow = await sizes(1, "narrow");
  assert.ok(Math.abs(narrow.four.widths[0]! - narrow.four.width) <= 1, "one column fills the grid");
  // Medium (368 px): two columns.
  await resize("ArrowRight", 8, (w) => w === 368, "the list medium");
  const medium = await sizes(2, "medium");
  // Widest (480 px): still two across, never more.
  await resize("Shift+ArrowRight", 3, (w) => w === 480, "the list widest");
  const wide = await sizes(2, "wide");
  assert.ok(wide.one.width > def.one.width + 100, "a lone bot fills the wider list");
  assert.ok(Math.abs(medium.two.widths[0]! - wide.two.widths[0]!) > 20, "two bots split the width between them, wide or medium");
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

test("Bots: several threads per project as cards above the sessions, clear/restart in one click, /clear & /new, and archive one thread", async t => {
  const fleet = structuredClone(dungeon);
  const project = fleet.projects[0];
  let seq = 1;
  let acknowledge!: () => void;
  const reply = new Promise<void>(resolve => { acknowledge = resolve; });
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
          return reply.then(() => ({ removed: true, remaining: fleet.agents.filter((a) => a.hq).length }));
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

  t.after(async () => { acknowledge(); await page.context().close(); });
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

  // A bot's subagents stay inside its tab. Managing tool tabs never changes the bot's threads.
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
  // Two cards in the Bots section, the second "Project · Bot 2"; the tab bar has both threads and no Roster tab.
  await waitFor(() => botCards.count(), (n) => n === 2, "two bot cards");
  assert.equal(((await botCards.nth(1).locator(".crew-side-bot-name").textContent()) ?? "").trim(), `${project.name} · Bot 2`);
  assert.equal(await page.locator('.crew-map .wt-tab[data-kind="agent"]').count(), 2);
  assert.equal(await page.locator('.crew-map .wt-tab[data-tab-id="roster"]').count(), 0);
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
  // The fleet can change before the archive request resolves. Hold the
  // acknowledgment until the first thread is visibly selected again.
  await page.evaluate(async src => (await import(src)).liveConnection().refresh(), "/src/live.ts");
  await waitFor(() => botCards.count(), (n) => n === 1, "one bot card left");
  await waitFor(() => botCards.first().getAttribute("aria-current"), v => v === "true", "surviving bot is selected");
  await leadTab.locator('[aria-selected="true"]').waitFor();
  acknowledge();
  await page.getByText("Archived the bot thread", { exact: true }).first().waitFor();
  assert.equal(await page.locator('.crew-map .wt-tab[data-kind="agent"]').count(), 1);
});

test("in a browser: no HQ tab; ⌘K's Add bot (found by \"hq\" too) leaves Command and its draft alone", async () => {
  const calls: string[] = [];
  const page = await open({ accept: (path) => { calls.push(path); return true; } });
  await page.locator('.crew-side-card[data-state="idle"]').first().click();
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
  await crewList(page).locator(".crew-side-card").first().waitFor();
  await page.locator(".crew-side-card", { hasText: "api agent 1" }).first().click();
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

test("bot mail mentions share the file picker, survive drafts and return inline without sending to the human thread", async () => {
  const fleet = structuredClone(dungeon);
  const base = { ...fleet.agents[0], projectId: fleet.projects[0].projectId, hq:true, status:"idle", unread:false };
  delete (base as {subagents?:unknown}).subagents;
  for (const [id,name,botId] of [["writer","Writer","bot_writer"],["docs","Docs","bot_docs"],["other","Other thread","bot_docs"],["ops","Ops","bot_ops"]]) {
    fleet.agents.push({...base,id,name,botId,createdAt:"2026-12-18T10:00:00Z"} as typeof base);
  }
  const state = {broker:"",unavailable:false,tickets:[] as any[]};
  const sent:string[]=[];
  const page=await open({fleet,lists:{"bot-mail":state},
    timeline:[{kind:"assistant",text:"@Docs: How many retries?",messageId:"r1"}],
    routes:(_,sub)=>sub==="files"?{entries:[{path:"docs.md",kind:"file"}]}:undefined,
    accept:(path,body:any)=>{
      if(path.endsWith("/send"))sent.push(path);
      if(path!=="/api/bot-mail")return true;
      if(body.op==="ask"){
        for(const target of body.request.targets)state.tickets.push({...body.request,target,
          id:target.thread,state:"queued",created:Date.now(),trace:[],revision:1,broker:""});
      }else{
        const t=state.tickets.find(t=>t.id===body.change.id);
        t.state=body.change.action==="pause"?"paused":"answered";t.revision++;
        if(body.change.answer){t.answer=body.change.answer;t.manual=true}
      }
      return {ok:true};
    }});
  try{
    page.setDefaultTimeout(8000);
    const writer=page.locator(".crew-side-bot").filter({hasText:"Writer"});
    await writer.click();
    const area=page.locator(".session-footer textarea").first();
    await page.getByRole("button",{name:"Ask @Docs once"}).waitFor();
    assert.equal(state.tickets.length,0,"assistant text cannot start a request");
    await area.fill("@Doc");
    await page.getByRole("option",{name:/docs.md/}).waitFor();
    const docs=page.getByRole("option",{name:/@Docs/});
    await docs.click();
    await page.getByRole("button",{name:"Remove Docs"}).waitFor();
    await page.locator(".crew-side-bot").filter({hasText:"Ops"}).click();
    await writer.click();
    await page.getByRole("button",{name:"Remove Docs"}).waitFor();
    await area.fill("@Ops");
    await page.getByRole("option",{name:/@Ops/}).waitFor();
    await area.press("Enter");
    await area.fill("What is the retry limit?");
    await page.getByRole("button",{name:"Ask selected bots"}).click();
    await page.locator(".timeline .mail-item").nth(1).waitFor();
    assert.equal(sent.length,0);
    assert.equal(state.tickets.length,2);
    assert.equal(state.tickets[0].question,"What is the retry limit?");
    assert.equal(state.tickets[0].source.thread,"writer");
    assert.equal(state.tickets[0].after,"r1");
    await page.getByRole("button",{name:"Bot inbox",exact:true}).click();
    const dialog=page.getByRole("dialog",{name:"Bot inbox"});
    const item=dialog.locator(".mail-item").filter({hasText:"Docs"});
    await dialog.getByLabel("Filter inbox by bot").selectOption("bot_docs");
    assert.equal(await dialog.locator(".mail-item").count(),1);
    await dialog.getByLabel("Filter inbox by bot").selectOption("");
    await item.getByRole("button",{name:"Pause"}).click();
    await item.getByText("Paused",{exact:true}).waitFor();
    await item.getByRole("button",{name:"Answer yourself"}).click();
    await item.getByLabel("Your answer").fill("Three retries.");
    await item.getByRole("button",{name:"Send answer"}).click();
    await item.getByText("Three retries.").waitFor();
    await dialog.getByRole("button",{name:"Close inbox"}).click();
    await page.locator(".timeline .mail-item").getByText("Three retries.").waitFor();
    await page.getByRole("button",{name:"Ask @Docs once"}).click();
    await waitFor(()=>Promise.resolve(state.tickets.length),n=>n===3,"approved proposal");
    assert.equal(state.tickets[2].question,"How many retries?");
    assert.equal(sent.length,0);
  }finally{await page.context().close()}
});

test("move thread shows agent proposals, requires file consent and switches to the restored conversation",async()=>{
  const fleet=structuredClone(dungeon);
  const a=fleet.agents.find(a=>!a.host && a.workspaceId && a.status==="idle" && !fleet.permissions.some(p=>p.agentId===a.id))!;
  const ws=fleet.workspaces.find(w=>w.workspaceId===a.workspaceId && !w.host)!;
  const repo="https://github.com/acme/app";
  Object.assign(ws,{repo});
  const host="srv_lab";
  fleet.hosts.push({serverId:host,label:"bb-1",local:false,status:"online",state:"online"});
  fleet.projects.push({projectId:"lab",name:"App",host,path:"/lab/app",kind:"git"});
  fleet.workspaces.push({...ws,host,projectId:"lab",workspaceId:"target",cwd:"/lab/app",...{repo}});
  const context:any={history:[],proposal:{target:"bb-1",token:"proposal"}};
  let confirmed=0;
  const page=await open({fleet,lists:{"move-context":context},accept:(path,body:any)=>{
    if(path==="/api/move-preview") return {source:"lightbook",repo:"acme/app",provider:"claude",branch:"feature/cards",files:[" M web/src/cards.tsx","?? web/src/cards.test.ts"],head:"12345678",digest:"s",choices:[
      {label:"bb-1",serverId:host,projectId:"lab",running:0,cpu:16,ram:58},
      {label:"Worker",serverId:"worker",projectId:"worker",running:3,reason:"claude unavailable"}]};
    if(path==="/api/move-thread"){
      assert.equal(body.target,host);
      assert.equal(body.includeFiles,true);
      confirmed++;
      delete context.proposal;
      context.history=[{kind:"user",text:"Fix these cards"},{kind:"assistant",text:"I’ll keep the icons."},{kind:"moved",from:"lightbook",to:"bb-1"}];
      Object.assign(a,{id:"moved",host,workspaceId:"target",cwd:"/lab/app",moveKey:"moved-key"});
      return {agentId:"moved",host};
    }
    return true;
  }});
  await page.locator(".crew-side-card",{hasText:a.name}).first().click();
  await page.getByRole("button",{name:"Review move"}).click();
  await page.getByRole("radio",{name:/bb-1.*running/}).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("button",{name:"Move to another host…"}).click();
  await page.getByRole("button",{name:"Cancel",exact:true}).click();
  await page.keyboard.press("Meta+k");
  await palette(page).getByRole("combobox").fill("Move to another host");
  await palette(page).getByRole("option",{name:/Move to another host/}).click();
  const dialog=page.getByRole("dialog",{name:"Move to another host"});
  const go=dialog.getByRole("button",{name:"Move to bb-1"});
  await go.waitFor();
  assert.ok(await go.isDisabled());
  assert.equal(confirmed,0);
  await dialog.getByRole("checkbox").check();
  await go.click();
  await page.locator(".move-event").getByText("bb-1").waitFor();
  await page.getByText("Fix these cards",{exact:true}).waitFor();
  assert.equal(confirmed,1);
  await page.context().close();
});

test("workspace headers resume tools and drafts, agent rows focus conversations, and search reveals folded and empty checkouts", async () => {
  const fleet = structuredClone(dungeon);
  fleet.workspaces.push(
    { ...fleet.workspaces[0], workspaceId: "wks_empty", name: "Empty worktree", branch: "feat/new", cwd: "/work/core-platform/empty", labels: [] },
    { ...fleet.workspaces[0], workspaceId: "wks_root", name: "Local checkout", branch: "main", cwd: "/work/core-platform", isolation: "local", labels: [] },
  );
  const page = await open({ mac: true, fleet });
  try {
    const side = crewList(page);
    const ws = (name: string) => side.locator(".crew-workspace").filter({ has: page.getByRole("button", { name: "Open workspace " + name, exact: true }) });
    await page.route("**/api/changes?**", (route) => route.fulfill({
      json: { cwd: "/work/core-platform/empty", branch: "feat/new", baseRef: "main", mode: "all", files: [] },
    }));
    const api = ws("api");
    const empty = ws("Empty worktree");
    const root = ws("Local checkout");
    const search = side.getByRole("searchbox");
    await empty.waitFor();
    assert.equal(await root.count(), 0);
    assert.equal(await api.locator(".crew-side-card").count(), 3);
    assert.equal(await api.locator(".crew-medals").count(), 1);
    assert.equal(await ws("cli").locator(".crew-side-card").count(), 1);
    await api.locator(".crew-side-card", { hasText: "api agent 2" }).click();
    const active = (tab: string) => page.locator(`.wt-pane[data-focused][data-active-tab="${tab}"]`);
    await active("agent:a-api-1").waitFor();
    await page.locator('[data-tab-id="tool:files"] .wt-tab-btn').click();
    await api.locator(".crew-ws-fold").click();
    assert.equal(await api.locator(".crew-side-card").count(), 0);
    assert.equal(await api.locator(".crew-ws-count").innerText(), "3");
    await empty.locator(".crew-ws-open").click();
    await active("tool:files").locator(".wt-empty-draft").waitFor();
    assert.equal(await page.locator(".wt-pane-add").count(), 0, "just one + when there are no other actions");
    await active("tool:files").locator(".files-view").waitFor();
    assert.deepEqual(await page.locator(".wt-tab-label").allTextContents(), ["Files", "Terminal", "Browser"]);
    await page.locator('[data-tab-id="tool:browser"] .wt-tab-btn').click();
    await page.locator(".board-browser.crew").waitFor();
    await api.locator(".crew-ws-open").click();
    await active("tool:files").waitFor();
    await search.fill("api agent 1");
    await api.locator(".crew-side-card").click();
    await active("agent:a-api-0").waitFor();
    await search.fill("feat/new");
    await empty.locator(".crew-ws-head").hover();
    await empty.locator(".crew-ws-add").click();
    const target = page.locator('.wt-pane[data-active-tab^="draft:"] select[name=target]');
    await target.waitFor({ state: "attached" });
    assert.equal(await target.inputValue(), "w:wks_empty");
    await search.fill("main");
    await root.locator(".crew-ws-open").click();
    await search.fill("");
    await root.waitFor();
    await empty.locator(".crew-ws-open").click();
    await target.waitFor({ state: "attached" });
    assert.equal(await root.count(), 0);
    await page.reload();
    await empty.waitFor();
    assert.equal(await api.locator(".crew-side-card").count(), 0);
    await api.locator(".crew-ws-open").click();
    await active("agent:a-api-0").waitFor();
    await api.locator(".crew-ws-open").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Rename workspace" }).click();
    await page.getByRole("textbox", { name: "Rename workspace" }).waitFor();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await empty.locator(".crew-ws-open").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Archive workspace" }).click();
    await page.getByRole("dialog", { name: "Archive this workspace?" }).waitFor();
  } finally {
    await page.context().close();
  }
});

test("sidebar + targets the correct remote workspace and replaces its draft on dispatch", async () => {
  const fleet = structuredClone(dungeon);
  const remote = fleet.workspaces.find((w) => w.host === "srv_staging")!;
  const posts: any[] = [];
  const page = await open({
    fleet,
    accept: (path, body) => {
      if (path !== "/api/dispatch") return true;
      posts.push(body);
      fleet.agents.push({
        ...fleet.agents[0], id: "new-remote", name: "New teammate", status: "idle",
        host: remote.host, workspaceId: remote.workspaceId, cwd: remote.cwd,
      });
      return { agentId: "new-remote" };
    },
  });
  try {
    const side = crewList(page);
    await side.locator(".crew-side-card", { hasText: "api agent 2" }).click();
    await side.getByRole("button", { name: `New agent in ${remote.name}`, exact: true }).click();
    const draft = page.locator(".wt-pane .new-agent");
    await draft.locator("#composer").fill("Review these changes");
    await draft.getByRole("button", { name: "Send message" }).click();
    await waitFor(() => Promise.resolve(posts.length), (n) => n === 1, "dispatch request");
    assert.equal(posts[0].workspaceId, remote.workspaceId);
    assert.equal(posts[0].host, remote.host);
    await page.locator('.wt-tab[data-selected]', { hasText: "New teammate" }).waitFor();
    assert.equal(await page.locator('.wt-tab[data-kind="draft"]').count(), 0);
    await side.getByRole("button", { name: "Open workspace api", exact: true }).click();
    await page.locator('.wt-tab[data-selected][data-tab-id="agent:a-api-1"]').waitFor();
  } finally {
    await page.context().close();
  }
});
