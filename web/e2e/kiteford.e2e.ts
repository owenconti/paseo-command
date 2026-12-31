import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Browser } from "playwright";
import { detailOf, launch, mockApi, newContext, startApp, type Fleet } from "./harness";
import { DUNGEON_LINEAR_INBOX, dungeon } from "./fleets";

let browser: Browser;
let app: Awaited<ReturnType<typeof startApp>>;
before(async () => {
  [browser, app] = await Promise.all([launch(), startApp()]);
});
after(async () => {
  await browser?.close();
  await app?.stop();
  assert.deepEqual(app?.apiHits, []);
});

const fleet: Fleet = {
  agents: () => dungeon.agents,
  projects: () => dungeon.projects,
  workspaces: () => dungeon.workspaces,
  permissions: () => dungeon.permissions,
  hosts: () => dungeon.hosts,
  detail: id => detailOf(id, "idle"),
  timeline: () => ({ items: [{ kind: "assistant", text: "Local example" }] }),
  accept: () => true,
};

test("overview opens the actual conversation and the palette returns to a live overview", async t => {
  const context = await newContext(browser);
  t.after(() => context.close());
  const page = await context.newPage();
  await mockApi(page, fleet);
  await page.goto(app.url);
  const inbox = page.getByRole("region", { name: "Needs you" });
  await inbox.waitFor();
  assert.match(await page.title(), /Kiteford/);
  const task = inbox.locator("button").first();
  const title = await task.locator("b").innerText();
  await task.click();
  await page.locator('.crew-side-card[aria-current="true"]').waitFor();
  assert.match(await page.locator('.crew-side-card[aria-current="true"]').innerText(), new RegExp(title));
  await page.getByRole("button", { name: "Open command palette" }).click();
  const dialog = page.getByRole("dialog", { name: "Command palette" });
  await dialog.getByRole("combobox").fill("Show overview");
  await dialog.getByRole("option", { name: /^Show overview/ }).click();
  await inbox.waitFor();
});

test("narrow browser leaves the full width to the session, keeping the saved desktop list", async t => {
  const context = await newContext(browser);
  t.after(() => context.close());
  const page = await context.newPage();
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page, fleet);
  await page.goto(app.url);
  const trigger = page.getByRole("button", { name: "Show the crew list", exact: true });
  const list = page.getByRole("navigation", { name: "Crew list" });
  await trigger.waitFor();
  await page.locator(".overview-task").first().waitFor();
  assert.equal(await list.count(), 0);
  await trigger.click();
  await list.getByRole("searchbox").waitFor();
  await page.keyboard.press("Escape");
  await list.waitFor({ state: "detached" });
  await trigger.click();
  await list.locator(".crew-side-card").first().click();
  await list.waitFor({ state: "detached" });
  const session = page.locator(".wt-workspace");
  await session.waitFor();
  assert.ok((await session.boundingBox())!.width >= 385);
  await page.setViewportSize({ width: 1320, height: 800 });
  await list.waitFor();
  assert.ok((await session.boundingBox())!.x >= 290);
  assert.equal(await page.evaluate(() => localStorage.getItem("paseo-command:crew:sideHidden")), null);
});

test("fresh install shows actual local setup and can add the first project", async t => {
  const context = await newContext(browser);
  t.after(() => context.close());
  const page = await context.newPage();
  await mockApi(page, { agents: () => [], lists: { providers: [
    { provider: "codex", label: "Codex", status: "available", defaultMode: "default" },
    { provider: "claude", label: "Claude", status: "unavailable", defaultMode: "default" },
  ] } });
  await page.goto(app.url);
  await page.getByRole("heading", { name: "Start with a project" }).waitFor();
  await page.locator(".overview-setup").getByText("Codex").waitFor();
  assert.doesNotMatch(await page.locator(".overview-setup").innerText(), /Claude/);
  await page.getByRole("button", { name: "Add project", exact: true }).click();
  await page.getByRole("radiogroup", { name: "How to add it" }).waitFor();
});

test("only a local retry asks the bundled runtime to start, and no desktop-only launch is offered", async t => {
  const context = await newContext(browser);
  t.after(() => context.close());
  const page = await context.newPage();
  let starts = 0;
  await page.setViewportSize({ width: 320, height: 690 });
  await page.route(app.url, async route => {
    const index = await route.fetch();
    return route.fulfill({ response: index, body: (await index.text()).replace("<head>",
      '<head><meta name="kiteford-runtime" content="bundled">') });
  });
  const state = { localDaemon: "stopped", connectedDaemon: "unreachable", hostname: "test" };
  await page.route("**/__native/runtime", route => {
    if (route.request().method() === "POST") {
      starts++;
      state.localDaemon = "running";
      state.connectedDaemon = "reachable";
    }
    return route.fulfill({ json: { phase: starts ? "running" : "failed", managed: true, retry: true,
      command: "'/Applications/Kiteford.app/Contents/Resources/bin/kiteford' cli status --json" } });
  });
  await mockApi(page, { ...fleet, lists: { status: state } });
  await page.goto(app.url);
  const retry = page.locator(".connection-error").getByRole("button", { name: "Retry" });
  await retry.waitFor();
  const alert = page.locator(".connection-error");
  const copy = await alert.getByRole("button", { name: "Copy status command" }).boundingBox();
  const detail = await alert.locator("div").boundingBox();
  assert.ok(detail && copy && detail.width > 195 && copy.y >= detail.y + detail.height);
  assert.ok(copy.x >= 0 && (await retry.boundingBox())!.x < 290);
  assert.equal(starts, 0);
  await retry.click();
  await page.getByRole("region", { name: "Needs you" }).waitFor();
  assert.equal(starts, 1);
  await page.locator(".overview-task").first().click();
  await page.locator(".session").first().waitFor();
  assert.equal(await page.getByRole("button", { name: "Open in Paseo" }).count(), 0);
});

test("an app-managed daemon offers individual, reviewed plugins with current palette commands", async t => {
  const context = await newContext(browser);
  t.after(() => context.close());
  const page = await context.newPage();
  await page.route(app.url, async route => {
    const index = await route.fetch();
    return route.fulfill({ response: index, body: (await index.text()).replace("<head>",
      '<head><meta name="kiteford-runtime" content="bundled">') });
  });
  const statusCommand = "'/Applications/Kiteford.app/Contents/Resources/bin/kiteford' cli status --json";
  await page.addInitScript(() => {
    Clipboard.prototype.writeText = async text => { document.documentElement.dataset.copied = text; };
  });
  await page.route("**/__native/runtime", route =>
    route.fulfill({ json: { phase: "running", managed: true, retry: true, command: statusCommand } }));
  const { extensionPlan } = await import("../src/engine/extensions");
  const writes: unknown[] = [];
  await page.route("**/__native/extensions", route => {
    if (route.request().method() === "POST") writes.push(route.request().postDataJSON());
    const enabled = writes.length === 1;
    return route.fulfill({ json: extensionPlan({
      enabled: writes.length > 0 && writes.length < 3,
      entries: writes.length ? [{ id: "bot-memory", bundled: true, required: false, enabled, status: enabled ? "running" : "disabled" }] : [],
    }) });
  });
  await mockApi(page, fleet);
  await page.goto(app.url);
  const palette = async (label: string) => {
    await page.keyboard.press("Meta+k");
    const dialog = page.getByRole("dialog", { name: "Command palette" });
    await dialog.getByRole("combobox").fill(label);
    await dialog.getByRole("option", { name: new RegExp("^" + label) }).first().click();
  };
  await page.getByRole("region", { name: "Needs you" }).waitFor();
  await palette("Local daemon settings");
  const plugins = page.getByRole("region", { name: "Local plugins" });
  await plugins.getByText("Bot memory", { exact: true }).waitFor();
  assert.equal(await plugins.locator(".plugin-row").count(), 6);
  await page.getByRole("button", { name: "Copy status command" }).click();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.copied), statusCommand);
  assert.equal(writes.length, 0);
  await palette("Enable Bot memory");
  const review = plugins.getByRole("region", { name: "Review Bot memory" });
  await review.getByText(/without a sandbox/).waitFor();
  await review.getByText(/also turns on plugin support/).waitFor();
  await page.setViewportSize({ width: 360, height: 820 });
  const consent = review.getByRole("button", { name: "Allow and enable" });
  await consent.scrollIntoViewIfNeeded();
  const rect = await consent.boundingBox();
  assert.ok(rect && rect.x >= 0 && rect.x + rect.width <= 360);
  assert.equal(await review.evaluate(el => el.scrollWidth > el.clientWidth + 1), false);
  await page.setViewportSize({ width: 1180, height: 820 });
  await review.getByRole("button", { name: "Cancel" }).click();
  assert.equal(writes.length, 0);
  await plugins.getByRole("button", { name: "Enable Bot memory" }).click();
  await review.getByRole("button", { name: "Allow and enable" }).click();
  await plugins.getByText("Running", { exact: true }).waitFor();
  assert.deepEqual(writes, [{ id: "bot-memory", action: "install", allowHost: true, confirmed: true }]);
  await palette("Disable Bot memory");
  await plugins.getByRole("button", { name: "Turn off", exact: true }).click();
  await plugins.getByText("Off", { exact: true }).first().waitFor();
  await plugins.locator('[aria-label="Enable Bot memory"]:enabled').waitFor();
  assert.deepEqual(writes.slice(1), [
    { id: "bot-memory", action: "disable", allowHost: false, confirmed: true },
    { id: "", action: "turn-off", allowHost: false, confirmed: true },
  ]);
});

test("first run checks for newly installed providers and keeps an empty result separate from an error", async t => {
  const context = await newContext(browser);
  t.after(() => context.close());
  const page = await context.newPage();
  const calls: unknown[] = [];
  await mockApi(page, {
    agents: () => [], projects: () => [],
    lists: { providers: [] },
    accept: (path, body) => {
      if (path !== "/api/providers/refresh") return false;
      calls.push(body);
      return calls.length === 1 ? false : [{ provider: "codex", label: "Codex", defaultMode: "default", status: "available" }];
    },
  });
  await page.goto(app.url);
  const setup = page.locator(".overview-setup");
  await setup.getByText("None detected").waitFor();
  assert.equal(await setup.locator(".provider-guides button").count(), 3);
  assert.equal(calls.length, 0);
  await setup.getByRole("button", { name: "Check again" }).click();
  await setup.getByText("Check failed", { exact: true }).waitFor();
  assert.equal(await setup.locator(".provider-guides").count(), 0);
  await setup.getByRole("button", { name: "Check local providers" }).click();
  await setup.getByText("Codex", { exact: true }).waitFor();
  assert.deepEqual(calls, [{}, {}]);
  await page.keyboard.press("Meta+k");
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await palette.getByRole("combobox").fill("Local provider setup");
  await palette.getByRole("option", { name: /^Local provider setup/ }).first().click();
  await page.locator(".settings-page .provider-setup").getByText("Codex").waitFor();
});

test("overview and command search stay reachable when the list follows a distant agent", async t => {
  const context = await newContext(browser);
  t.after(() => context.close());
  const page = await context.newPage();
  await mockApi(page, fleet);
  await page.goto(app.url);
  await page.locator(".overview-task").first().click();
  await page.locator(".session").first().waitFor();
  await page.locator(".crew-side-list").evaluate(list => list.scrollTop = list.scrollHeight);
  const home = page.locator(".crew-side-overview");
  const before = await home.boundingBox();
  assert.ok(before && before.y < 130 && before.y >= 0);
  await home.click();
  await page.locator(".overview-task").first().waitFor();
});

test("a phone can change pages with a conversation selected, filter Activity and return to the same conversation", async t => {
  const context = await newContext(browser);
  t.after(() => context.close());
  const page = await context.newPage();
  await page.setViewportSize({ width: 360, height: 812 });
  await mockApi(page, { ...fleet, lists: { settings: { integrations: { github: true, linear: true } } } });
  await page.route("**/api/activity**", route => route.fulfill({ json: DUNGEON_LINEAR_INBOX }));
  await page.goto(app.url);
  await page.locator(".overview-task").first().click();
  const active = page.locator(".session").first();
  await active.waitFor();
  const name = await active.locator(".session-title > div").first().innerText();
  const mode = page.getByRole("combobox", { name: "Switch page" });
  await mode.selectOption("activity");
  const row = page.locator(".activity-row").first();
  await row.waitFor();
  assert.ok((await page.locator(".activity-main").boundingBox())!.width >= 355);
  await row.getByRole("button", { name: /mark .* done/i }).waitFor();
  await page.getByRole("navigation", { name: "Activity filters" }).getByRole("button", { name: /GitHub/ }).click();
  await page.locator(".activity-row").first().waitFor({ state: "hidden" });
  await mode.selectOption("command");
  await active.waitFor();
  assert.equal(await active.locator(".session-title > div").first().innerText(), name);
});

test("a local bot can reach plugin setup and returns to freshly loaded memory after explicit consent", async t => {
  const context = await newContext(browser);
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(7500);
  const { extensionPlan } = await import("../src/engine/extensions");
  const local = dungeon.agents.find(a => !a.host)!;
  const bot = { ...local, id: "agent-scout", name: "Scout", botId: "bot_0123456789ab", hq: true, status: "idle", unread: false };
  await mockApi(page, { ...fleet, agents: () => [bot] });
  let available = false;
  let reads = 0;
  await page.route(app.url, async route => {
    const index = await route.fetch();
    return route.fulfill({ response: index, body: (await index.text()).replace("<head>",
      '<head><meta name="kiteford-runtime" content="bundled">') });
  });
  await page.route("**/__native/runtime", route =>
    route.fulfill({ json: { phase: "running", managed: true, retry: true } }));
  await page.route("**/__native/extensions", route => {
    if (route.request().method() === "POST") {
      assert.deepEqual(route.request().postDataJSON(), { id: "bot-memory", action: "install", confirmed: true, allowHost: true });
      available = true;
    }
    return route.fulfill({ json: extensionPlan({
      enabled: available,
      entries: available ? [{ id: "bot-memory", required: false, bundled: true, enabled: true, status: "running" }] : [],
    }) });
  });
  await page.route("**/api/bots/*/memory*", route => {
    reads++;
    return route.fulfill({ json: { available, personality: "Write clearly.", memories: [], remote: false } });
  });
  await page.goto(app.url);
  await page.locator(".crew-side-bot").first().click();
  await page.locator('.wt-tab[data-tab-id="memory"] .wt-tab-btn').click();
  const memory = page.getByRole("region", { name: "Bot memory" });
  await memory.getByRole("button", { name: "Local daemon settings…" }).click();
  const initial = reads;
  const plugins = page.getByRole("region", { name: "Local plugins" });
  await plugins.getByRole("button", { name: "Enable Bot memory" }).click();
  assert.equal(available, false);
  await plugins.getByRole("button", { name: "Allow and enable" }).click();
  await plugins.getByText("Running", { exact: true }).waitFor();
  await page.locator(".settings-sidebar").getByRole("button", { name: "Close settings" }).click();
  await memory.getByRole("button", { name: /Add memory/ }).waitFor();
  assert.ok(reads > initial);
});
