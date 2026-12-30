/**
 * The panel header's keyboard button lists the shortcuts in a dialog that
 * keeps the page's own keys out while it is open. Every /api request is
 * answered in the browser; none reaches a daemon.
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Browser } from "playwright";
import { appEvent, launch, mockApi, newContext, startApp } from "./harness";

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

test("the keyboard button opens the shortcuts, and Escape closes them", async () => {
  const context = await newContext(browser);
  const page = await context.newPage();
  await mockApi(page, { agents: () => [], projects: () => [] });
  await page.goto(app.url);
  const button = page.getByRole("button", { name: "Keyboard shortcuts" });
  await button.click();
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await dialog.waitFor();
  for (const label of ["Next agent (Right in Command)", "New agent", "New line"])
    await dialog.getByText(label, { exact: true }).waitFor();
  if (process.env.SHOT) await page.waitForTimeout(600), await page.screenshot({ path: process.env.SHOT });
  // D would start a new agent behind it; the dialog keeps it.
  const before = page.url();
  await page.keyboard.press("d");
  assert.equal(page.url(), before);
  assert.equal(await page.locator(".new-agent").count(), 0);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  await page.waitForFunction(
    () => document.activeElement?.getAttribute("aria-label") === "Keyboard shortcuts",
  );
  await context.close();
});

test("? opens the shortcuts from the page, but types in a text field", async () => {
  const context = await newContext(browser);
  const page = await context.newPage();
  await mockApi(page, {
    agents: () => [],
    projects: () => [
      { projectId: "prj_atlas", name: "atlas", kind: "git", path: "/work/atlas" },
    ],
  });
  await page.goto(app.url);
  await page.getByRole("button", { name: "Keyboard shortcuts" }).waitFor();
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await page.keyboard.press("?");
  await dialog.getByText("Show these shortcuts", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  // In the new agent's message box, ? is just a character.
  await page.locator("body").press("d");
  const composer = page.locator(".new-agent #composer");
  await composer.focus();
  await page.keyboard.press("?");
  assert.equal(await composer.inputValue(), "?");
  assert.equal(await dialog.count(), 0);
  await context.close();
});

test("in the macOS app, the mode bar's keys list its tabs in order, Settings being the gear", async () => {
  const context = await newContext(browser);
  const page = await context.newPage();
  await page.addInitScript(`
    window.webkit = { messageHandlers: { paseoWorld: { postMessage: () => {} } } };
  `);
  await mockApi(page, { agents: () => [], projects: () => [] });
  await page.goto(app.url);
  await page.locator(".crew-map").waitFor({ state: "attached" });
  await appEvent(page, "paseo:command", "show-shortcuts");
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await dialog.waitFor();
  // No integrations here: Command alone (HQ was blended into it).
  await dialog.getByText("Next in the map's place: Command", { exact: true }).waitFor();
  const tabs = dialog.locator("li, tr, div").filter({
    has: page.getByText("The mode bar's tab in that place: Command", { exact: true }),
  }).last();
  assert.doesNotMatch(await tabs.innerText(), /1…/);
  // No Terminal or Conquer tab any more: no ⌃`, no Conquer group.
  assert.equal(await dialog.getByText(/the Terminal tab|terminal panel/).count(), 0);
  assert.equal(await dialog.getByText(/Conquer/).count(), 0);
  await dialog.getByText("Settings (the bar's gear), or back from it; Esc goes back too", { exact: true }).waitFor();
  await context.close();
});

test("browser zoom fits the window, persists and leaves page text alone across modes", async () => {
  const context = await newContext(browser);
  const page = await context.newPage();
  await mockApi(page, { agents: () => [], lists: { settings: { integrations: { github: true, linear: true } } } });
  await page.goto(app.url);
  const shell = page.locator(".command-app");
  const check = async (zoom: number) => {
    await page.waitForFunction((z) => Number(getComputedStyle(document.documentElement).zoom) === z, zoom);
    const box = await shell.boundingBox();
    assert.ok(box && Math.abs(box.height - page.viewportSize()!.height) <= 1);
    assert.ok(Math.abs(box.width - page.viewportSize()!.width) <= 1);
    assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue("--page-text")), "2px");
  };
  const settings = page.locator(".app-bar-tools").getByRole("button", { name: "Settings", exact: true });
  await settings.waitFor();
  await page.keyboard.press("Meta+-");
  await page.keyboard.press("Meta+-");
  await check(0.8);
  const edge = page.getByRole("separator", { name: "Resize the crew list" });
  const start = (await edge.boundingBox())!;
  await page.mouse.move(start.x + start.width / 2, start.y + 70);
  await page.mouse.down();
  await page.mouse.move(start.x + start.width / 2 + 64, start.y + 70);
  await page.mouse.up();
  const end = (await edge.boundingBox())!;
  assert.ok(Math.abs(end.x - start.x - 64) < 2, "the divider follows the pointer");
  const releases = page.getByRole("button", { name: /What's new/ });
  await releases.click();
  const panel = (await page.locator(".releases-popover").boundingBox())!;
  const trigger = (await releases.boundingBox())!;
  assert.ok(Math.abs(panel.x + panel.width - trigger.x - trigger.width) < 2, "popover aligns with its button");
  await page.reload();
  await settings.waitFor();
  await check(0.8);
  for (const mode of ["github", "activity"]) {
    await page.keyboard.press("Meta+k");
    await page.getByRole("combobox", { name: "Search commands" }).fill(`Show ${mode}`);
    await page.keyboard.press("Enter");
    await page.locator(`.${mode}-view`).first().waitFor();
    await page.keyboard.press("Meta+=");
    await check(mode === "github" ? 0.9 : 1);
  }
  await page.keyboard.press("Meta+k");
  await page.getByRole("combobox", { name: "Search commands" }).fill("Show the conversation");
  await page.keyboard.press("Enter");
  await page.locator(".crew-map").waitFor();
  await settings.click();
  await page.locator(".settings-page").waitFor();
  await page.keyboard.press("Meta+Shift+=");
  await check(1.1);
  await page.keyboard.press("Meta+0");
  await check(1);
  await page.keyboard.press("Meta+k");
  await page.getByRole("combobox", { name: "Search commands" }).fill("Zoom in");
  await page.keyboard.press("Enter");
  await check(1.1);
  await context.close();
});

test("the macOS palette sends zoom to View and never applies browser zoom", async () => {
  const context = await newContext(browser);
  const page = await context.newPage();
  await page.addInitScript(`
    localStorage.setItem("paseo-command:app:zoom", "130");
    window.webkit = { messageHandlers: { paseoWorld: { postMessage(m) {
      if (m.type === "menu") document.documentElement.dataset.menu = m.action;
    } } } };
  `);
  await mockApi(page, { agents: () => [] });
  await page.goto(app.url);
  await page.locator(".crew-map").waitFor();
  await appEvent(page, "paseo:mode", { mode: "settings" });
  await page.locator(".settings-page").waitFor();
  await page.keyboard.press("Meta+=");
  for (const [name, action] of [["Zoom in", "zoom-in"], ["Zoom out", "zoom-out"], ["Actual size", "zoom-reset"]]) {
    await page.keyboard.press("Meta+k");
    await page.getByRole("combobox", { name: "Search commands" }).fill(name);
    await page.keyboard.press("Enter");
    await page.waitForFunction((a) => document.documentElement.dataset.menu === a, action);
  }
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).zoom), "1");
  assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue("--page-text")), "2px");
  await context.close();
});
