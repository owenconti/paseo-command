import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Browser } from "playwright";
import { BIG_PNG, detailOf, launch, mockApi, newContext, startApp, waitFor, type Fleet } from "./harness";
import { small } from "./fleets";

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

async function open(overrides: Partial<Fleet>, agent = "a-idle") {
  const context = await newContext(browser);
  const page = await context.newPage();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mockApi(page, {
    agents: () => small.agents,
    projects: () => small.projects,
    workspaces: () => small.workspaces,
    hosts: () => small.hosts,
    detail: (id) => detailOf(id, id === "a-running" ? "running" : "idle"),
    ...overrides,
  });
  await page.goto(`${app.url}?agent=${agent}`);
  await page.locator("#composer").waitFor();
  return page;
}

test("the latest prompt stays above the input, expands without losing the draft, and follows the focused pane", async () => {
  const prompt = "Can you check this view?\n" + "Keep the long lines readable. ".repeat(50) + "\nThe last line.";
  const page = await open({
    timeline: (id) => ({ items: [
      { kind: "user", text: "Earlier message" },
      { kind: "assistant", text: "First reply." },
      { kind: "user", text: id === "a-idle" ? prompt : "Separate task", messageId: "u2" },
      ...Array.from({ length: 32 }, (_, i) => ({ kind: "assistant", text: `Progress ${i}`, messageId: `r${i}` })),
    ] }),
  });
  const preview = page.locator(".last-message");
  const toggle = preview.getByRole("button", { name: "Expand your last message" });
  await toggle.waitFor();
  const summary = preview.locator(".last-message-summary");
  assert.equal(await summary.textContent(), prompt);
  assert.ok(await summary.evaluate((el) => el.scrollWidth > el.clientWidth && el.clientHeight < 25));
  const top = (await toggle.boundingBox())!.y;
  const timeline = page.locator(".timeline");
  await timeline.hover();
  await page.mouse.wheel(0, -450);
  await page.locator(".jump-latest").waitFor();
  assert.equal((await toggle.boundingBox())!.y, top);
  const composer = page.locator("#composer");
  await composer.fill("Unsent words");
  await toggle.click();
  const body = preview.getByRole("region", { name: "Your last message" });
  assert.equal(await body.innerText(), prompt);
  assert.equal(await body.locator(".clamped").count(), 0);
  assert.ok(await body.evaluate((el) => el.scrollHeight > el.clientHeight));
  assert.equal(await composer.inputValue(), "Unsent words");
  await page.setViewportSize({ width: 390, height: 680 });
  await page.waitForFunction(() => document.querySelector(".command-app")!.getBoundingClientRect().height === innerHeight);
  assert.ok(await composer.evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight));
  await page.setViewportSize({ width: 800, height: 540 });
  await page.waitForFunction(() => document.querySelector(".command-app")!.getBoundingClientRect().height === innerHeight);
  assert.ok(await composer.evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight));
  assert.ok((await body.boundingBox())!.y < (await preview.boundingBox())!.y);
  await body.press("Escape");
  await toggle.waitFor();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('.wt-tab[data-tab-id="agent:a-running"] .wt-tab-btn').click({ modifiers: ["Alt"] });
  const focused = page.locator(".wt-pane[data-focused]");
  await focused.locator(".last-message-summary", { hasText: "Separate task" }).waitFor();
  await page.keyboard.press("Meta+k");
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await palette.getByRole("combobox").fill("Expand your last message");
  await palette.getByRole("option", { name: /Expand your last message/ }).click();
  await focused.locator(".last-message-body").waitFor();
  assert.equal(await page.locator(".last-message-body").count(), 1);
  await page.context().close();
});

test("sending refreshes the preview, a failed send restores it, and attachments work without text", async () => {
  const items = [{ kind: "user", text: "![screenshot](/tmp/example.png)", messageId: "u1" }];
  const page = await open({
    timeline: () => ({ items }),
    accept: (path, body) => {
      if (!path.endsWith("/send") || body.prompt === "Failed") return false;
      items.push({ kind: "user", text: body.prompt, messageId: body.messageId });
      return true;
    },
  });
  const summary = page.locator(".last-message-summary");
  await summary.waitFor();
  assert.equal(await summary.innerText(), "1 image");
  const composer = page.locator("#composer");
  await composer.fill("Failed");
  await composer.press("Enter");
  await waitFor(() => composer.inputValue(), (value) => value === "Failed", "failed delivery");
  await waitFor(() => summary.innerText(), (s) => s === "1 image", "restore previous preview");
  await composer.fill("Next task");
  await composer.press("Enter");
  await waitFor(() => summary.innerText(), (s) => s === "Next task", "updated preview");
  await page.locator(".timeline .msg.user:not(.pending)", { hasText: "Next task" }).waitFor();
  assert.equal(await summary.innerText(), "Next task");
  await page.context().close();
});

test("pending and sent images open in the lightbox, including from the last message", async () => {
  const delivery = Promise.withResolvers<void>();
  const items: { kind: "user"; text: string; messageId: string }[] = [];
  const page = await open({
    timeline: () => ({ items }),
    accept: async (path, body) => {
      if (!path.endsWith("/send")) return false;
      await delivery.promise;
      items.push({ kind: "user", text: body.prompt, messageId: body.messageId });
      return true;
    },
  });
  await page.locator('.composer2 input[accept^="image/"]').setInputFiles({
    name: "screen.png", mimeType: "image/png", buffer: BIG_PNG,
  });
  await page.locator(".attachment-tray img").waitFor();
  await page.locator("#composer").fill("Check this screenshot");
  await page.locator("#composer").press("Enter");

  const dialog = page.getByRole("dialog", { name: "Attached image" });
  const view = async (selector: string) => {
    const button = page.locator(selector).getByRole("button", { name: "View attached image" });
    const src = await button.locator("img").getAttribute("src");
    assert.match(src!, /^data:image\//);
    await button.click();
    await dialog.waitFor();
    const image = dialog.getByRole("img", { name: "Attached image" });
    assert.equal(await image.getAttribute("src"), src);
    await image.evaluate((img: HTMLImageElement) => img.decode());
    assert.equal(await dialog.getByRole("link").count(), 0);
  };
  await view(".timeline .msg.user.pending");
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  delivery.resolve();
  await view(".timeline .msg.user:not(.pending)");
  await dialog.getByRole("button", { name: "Close image" }).click();
  await dialog.waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Expand your last message" }).click();
  await view(".last-message-body");
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  assert.ok(await page.locator(".last-message-body").isVisible());
  await page.context().close();
});

test("a tool-heavy turn finds the prompt on an older page without expanding the transcript", async () => {
  const page = await open({
    routes: (_id, sub, url) => {
      if (sub !== "timeline") return;
      return url.searchParams.get("before") === "50"
        ? { epoch: "long", from: 0, to: 49, items: [{ id: "u", seq: 1, kind: "user", text: "Earlier page" }] }
        : { epoch: "long", from: 50, to: 51, hasOlder: true, items: [{ id: "r", seq: 50, kind: "assistant", text: "Recent progress" }] };
    },
  }, "a-running");
  await page.locator(".last-message-summary", { hasText: "Earlier page" }).waitFor();
  assert.equal(await page.locator(".timeline .msg.user").count(), 0);
  await page.getByRole("button", { name: "Load earlier messages" }).click();
  await page.locator(".timeline .msg.user").waitFor();
  assert.equal(await page.locator(".last-message-summary").innerText(), "Earlier page");
  await page.context().close();
});
