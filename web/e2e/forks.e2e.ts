/**
 * Reply forks: highlight parts of an agent's reply, ask about them in a
 * short side conversation (a helper agent), and send its conclusion back.
 * Every /api request is answered in the browser; no request reaches the app
 * server or a daemon.
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Browser, Page } from "playwright";
import {
  agentRow,
  detailOf,
  launch,
  mockApi,
  newContext,
  sleep,
  startApp,
} from "./harness";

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

const FIRST = "Some tools are already Rust. Each bundle lives in two places.";
const SECOND = "I didn't trace the GitHub CI workflows step by step.";
const CONCLUSION =
  "From a side conversation about:\n> Each bundle lives in two places.\n\nTwo checks call build:*.";

type Fork = Record<string, any>;
/** What `read` finds, once it finds something. */
async function waitFor<T>(read: () => T | undefined, ms = 10000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = read();
    if (v !== undefined) return v;
    if (Date.now() > end) throw new Error("Timed out waiting");
    await sleep(100);
  }
}
/** Until `check` holds (10 s at most). */
async function until(check: () => Promise<boolean>, ms = 10000) {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) throw new Error("Timed out waiting");
    await sleep(100);
  }
}
function world(
  opts: { running?: boolean; supported?: boolean; waiting?: boolean; startOnConclude?: boolean } = {},
) {
  const posts: { path: string; body: any }[] = [];
  const forks: Fork[] = [];
  const filler = Array.from({ length: 30 }, (_, i) => [
    { kind: "user", text: `Earlier question ${i}` },
    { kind: "assistant", text: `Earlier answer ${i}. `.repeat(8), messageId: `old${i}` },
  ]).flat();
  const main = [
    ...filler,
    { kind: "user", text: "Inventory", messageId: "u1" },
    { kind: "assistant", text: FIRST, messageId: "r1" },
    { kind: "user", text: "More", messageId: "u2" },
    { kind: "assistant", text: SECOND, messageId: "r2" },
  ];
  let status = opts.running ? "running" : "idle";
  const fleet = {
    agents: () => [agentRow("a1", status, "Forking agent")],
    detail: (id: string) =>
      id === "h1"
        ? detailOf("h1", "idle", {
            PendingPermissions: opts.waiting
              ? [{ id: "p1", name: "Bash", kind: "tool", title: "Run ls", input: {} }]
              : [],
          })
        : detailOf(id, status),
    timeline: (id: string) => ({
      items:
        id === "h1"
          ? [
              {
                kind: "user",
                text: "This is a short side conversation forked from the conversation above. The user highlighted these parts of your reply:\n\n> Each bundle lives in two places.\n\nTheir question: Why two places?",
              },
              { kind: "assistant", text: "Fork answer about bundles." },
              { kind: "user", text: "And the CI?" },
            ]
          : main,
    }),
    routes: (_id: string, sub: string) =>
      sub === "forks"
        ? {
            supported: opts.supported ?? true,
            forks: forks.map((f) => ({ ...f, waiting: Boolean(opts.waiting) })),
          }
        : undefined,
    accept: (path: string, body: any) => {
      posts.push({ path, body });
      if (path === "/api/agents/a1/forks") {
        const fork = {
          id: `fork_${forks.length + 1}`,
          host: null,
          agentId: "a1",
          helperId: "h1",
          boundary: body.boundary,
          quotes: body.quotes,
          question: body.question,
          colour: forks.length,
          createdAt: new Date().toISOString(),
        };
        forks.push(fork);
        return fork;
      }
      const m = /^\/api\/forks\/([^/]+)\/(\w+)$/.exec(path);
      if (m) {
        const fork = forks.find((f) => f.id === m[1])!;
        if (m[2] === "conclude") {
          if (!opts.startOnConclude) return { text: CONCLUSION };
          // The main agent starts a turn while the fork writes its conclusion.
          status = "running";
          return sleep(1000).then(() => ({ text: CONCLUSION }));
        }
        if (m[2] === "close") fork.closedAt = new Date().toISOString();
        if (m[2] === "reopen") delete fork.closedAt;
        if (m[2] === "sent") fork.sentBackAt = new Date().toISOString();
        if (m[2] === "rename") {
          if (body.title && body.title !== fork.question) (fork as any).title = body.title;
          else delete (fork as any).title;
        }
        return fork;
      }
      if (path === "/api/agents/a1/send" || path === "/api/agents/h1/send") return true;
      return false;
    },
  };
  return { fleet, posts, forks };
}

async function open(
  w: ReturnType<typeof world>,
  panelWidth?: number,
  windowWidth?: number,
  colorScheme?: "light" | "dark",
) {
  const context = await newContext(browser);
  if (panelWidth)
    await context.addInitScript((width) => {
      localStorage.setItem(
        "paseo-command:unity-sidebar",
        JSON.stringify({ width, mode: "compact", collapsed: false, side: "left" }),
      );
      // On the Command tab the conversation is in Crew's drawer.
      localStorage.setItem("paseo-command:crew:drawerWidth", JSON.stringify(width));
    }, panelWidth);
  const page = await context.newPage();
  if (colorScheme) await page.emulateMedia({ colorScheme });
  // An agent opens in focus, the conversation the window's width: a narrow conversation is a narrow window.
  if (windowWidth) await page.setViewportSize({ width: windowWidth, height: 900 });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await mockApi(page, w.fleet as never);
  await page.goto(`${app.url}?agent=a1`);
  await page.locator(".msg.assistant", { hasText: SECOND }).waitFor();
  // Let font loading and the initial pin-to-bottom scroll finish before hovering.
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
  });
  return { page, errors, close: () => context.close() };
}

/** Select `text` inside a reply, as a reader's drag would. */
async function select(page: Page, text: string) {
  await page.evaluate((t) => {
    for (const el of document.querySelectorAll(".session .msg.assistant")) {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let n: Node | null;
      while ((n = walker.nextNode())) {
        const i = (n as Text).data.indexOf(t);
        if (i < 0) continue;
        const r = document.createRange();
        r.setStart(n, i);
        r.setEnd(n, i + t.length);
        const s = getSelection()!;
        s.removeAllRanges();
        s.addRange(r);
        document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
        return;
      }
    }
    throw new Error(`no reply text ${t}`);
  }, text);
}
const pill = (page: Page) => page.getByRole("toolbar", { name: "Selection actions" });
const pane = (page: Page) => page.getByRole("region", { name: "Fork" });

/** Ask in the fork's chat input, as in any conversation. */
async function ask(page: Page, question: string) {
  const input = pane(page).getByRole("textbox", { name: "First message in thread" });
  await input.fill(question);
  await input.press("Enter");
}

test("select text in a reply shows the pill; Thread then a question creates a fork", async () => {
  const w = world();
  const { page, errors, close } = await open(w);
  await select(page, "Each bundle lives in two places.");
  await pill(page).getByRole("button", { name: "Thread", exact: true }).click();
  await pane(page).getByText("Each bundle lives in two places.").waitFor();
  await ask(page, "Why two places?");
  const create = await waitFor(() => w.posts.find((p) => p.path === "/api/agents/a1/forks"));
  assert.equal(create.body.question, "Why two places?");
  assert.deepEqual(create.body.boundary, { messageId: "r1" });
  assert.equal(create.body.quotes.length, 1);
  assert.equal(create.body.quotes[0].text, "Each bundle lives in two places.");
  assert.equal(create.body.quotes[0].messageId, "r1");
  assert.equal(
    FIRST.slice(create.body.quotes[0].start, create.body.quotes[0].end),
    "Each bundle lives in two places.",
  );
  await pane(page).getByText("Fork answer about bundles.").hover();
  assert.equal(await hoverBar(page).count(), 0, "no block actions inside a side thread");
  assert.deepEqual(errors, []);
  await close();
});

test("Thread on two selections from different replies creates one fork", async () => {
  const w = world();
  const { page, close } = await open(w);
  await select(page, "Each bundle lives in two places.");
  await pill(page).getByRole("button", { name: "Thread" }).click();
  await pane(page).getByText("Each bundle lives in two places.").waitFor();
  await select(page, "GitHub CI workflows");
  await pill(page).getByRole("button", { name: "Thread", exact: true }).click();
  await pane(page).getByText("GitHub CI workflows").waitFor();
  assert.equal(w.forks.length, 0);
  await ask(page, "Do these interact?");
  const create = await waitFor(() => w.posts.find((p) => p.path === "/api/agents/a1/forks"));
  assert.equal(w.forks.length, 1);
  assert.deepEqual(
    create.body.quotes.map((q: { text: string }) => q.text),
    ["Each bundle lives in two places.", "GitHub CI workflows"],
  );
  // Cut after the newer of the two replies.
  assert.deepEqual(create.body.boundary, { messageId: "r2" });
  await close();
});

test("closing a draft keeps its pieces removable and Start thread reopens it", async () => {
  const w = world();
  const { page, close } = await open(w);
  await select(page, "Each bundle lives in two places.");
  await pill(page).getByRole("button", { name: "Thread" }).click();
  await page.getByRole("button", { name: "Close New thread" }).click();
  const tray = page.getByRole("region", { name: "Collected pieces" });
  await tray.getByText("Each bundle lives in two places.").waitFor();
  assert.equal(await pane(page).count(), 0);
  await select(page, "GitHub CI workflows");
  await pill(page).getByRole("button", { name: "Thread" }).click();
  await pane(page).getByText("Each bundle lives in two places.").waitFor();
  await page.getByRole("button", { name: "Close New thread" }).click();
  await tray.getByText("GitHub CI workflows").waitFor();
  await tray.getByRole("button", { name: /Remove “Each bundle/ }).click();
  await tray.getByText("Each bundle lives in two places.").waitFor({ state: "detached" });
  await tray.getByRole("button", { name: "Start thread" }).click();
  await ask(page, "What about CI?");
  const create = await waitFor(() => w.posts.find((p) => p.path === "/api/agents/a1/forks"));
  assert.deepEqual(
    create.body.quotes.map((q: { text: string }) => q.text),
    ["GitHub CI workflows"],
  );
  await tray.waitFor({ state: "detached" });
  await close();
});

test("no pill on a live reply", async () => {
  const w = world({ running: true });
  const { page, close } = await open(w);
  await select(page, "GitHub CI workflows");
  await sleep(400);
  assert.equal(await pill(page).count(), 0);
  // A settled reply above it still offers one.
  await select(page, "Each bundle lives in two places.");
  await pill(page).waitFor();
  await close();
});

test("the fork opens in a side tile; closing its tab leaves the conversation in the same place", async () => {
  const w = world();
  const { page, close } = await open(w, undefined, 1280);
  const reply = page.locator(".msg.assistant", { hasText: "Earlier answer 12." });
  // Where the reply stands in the conversation's view.
  const place = () =>
    reply.evaluate((el) => {
      const view = el.closest(".timeline")!;
      return Math.round(el.getBoundingClientRect().top - view.getBoundingClientRect().top);
    });
  // Scrolled up to the reply as a reader does (the wheel), which unpins the view
  // from the latest; a script's scrollIntoView isn't the reader, and a pinned view
  // keeps the bottom as the composer grows.
  const timeline = page.locator(".session > .timeline");
  await reply.waitFor();
  await timeline.hover();
  const middle = (await timeline.evaluate((el) => el.clientHeight)) / 2;
  await page.mouse.wheel(0, (await place()) - middle);
  await page.locator(".jump-latest").waitFor();
  // Where it rests once nothing moves it (layout settling, a smooth scroll).
  const settled = async () => {
    const end = Date.now() + 10000;
    for (let last = await place(); ; ) {
      assert.ok(Date.now() < end, "the conversation never came to rest");
      await sleep(150);
      const now = await place();
      if (now === last) return now;
      last = now;
    }
  };
  const before = await settled();
  assert.ok(Math.abs(before - middle) < middle, `the reply in view (${before})`);
  await select(page, "Earlier answer 12.");
  await pill(page).getByRole("button", { name: "Thread", exact: true }).click();
  const p = pane(page);
  await p.waitFor();
  // Closing the draft fork tile tab keeps the collected piece above the main composer.
  await page.getByRole("button", { name: "Close New thread" }).click();
  await p.waitFor({ state: "detached" });
  await page.locator(".fork-pieces").waitFor();
  const after = await settled();
  assert.ok(Math.abs(after - before) <= 2, `${after} vs ${before}`);
  await close();
});

test("a fork opens tiled beside the conversation; its split divider resizes and double-click resets", async () => {
  const w = world();
  const { page, close } = await open(w, undefined, 1400);
  await select(page, "Each bundle lives in two places.");
  await pill(page).getByRole("button", { name: "Thread", exact: true }).click();
  const p = pane(page);
  await p.waitFor();
  assert.equal(await p.getAttribute("data-layout"), "tile");
  await p.getByText("New thread").waitFor();
  const before = (await p.boundingBox())!;
  const timeline = (await page.locator(".session > .timeline").boundingBox())!;
  assert.ok(before.x >= timeline.x + timeline.width - 2, "the conversation keeps to the fork's left");
  // The split divider drags the fork wider; double-click resets the split to 50/50.
  const divider = page.getByRole("separator", { name: "Resize split columns" });
  const d = (await divider.boundingBox())!;
  await page.mouse.move(d.x + d.width / 2, d.y + 200);
  await page.mouse.down();
  await page.mouse.move(d.x + d.width / 2 - 220, d.y + 200, { steps: 6 });
  await page.mouse.up();
  const after = (await p.boundingBox())!;
  assert.ok(after.width > before.width + 180, `${after.width} vs ${before.width}`);
  await divider.dblclick();
  const reset = (await p.boundingBox())!;
  const resetChat = (await page.locator('.wt-pane[data-active-tab^="agent:"]').boundingBox())!;
  assert.ok(Math.abs(reset.width - resetChat.width) <= 8, `50/50 after double-click: ${reset.width} vs ${resetChat.width}`);
  await close();
});

test("dragging a fork tab onto the conversation pane stacks it in the same tile", async () => {
  const w = world();
  const { page, close } = await open(w, undefined, 1280);
  await select(page, "Each bundle lives in two places.");
  await pill(page).getByRole("button", { name: "Thread", exact: true }).click();
  const p = pane(page);
  await p.waitFor();
  assert.equal(await page.locator(".wt-pane").count(), 2);
  // Drag the fork's tab onto the center of the main conversation pane to stack them together.
  const forkTab = (await page.locator('.wt-tab[data-tab-id^="fork:"]').boundingBox())!;
  const agentBody = (await page.locator('.wt-pane[data-active-tab^="agent:"] .wt-pane-body').boundingBox())!;
  await page.mouse.move(forkTab.x + forkTab.width / 2, forkTab.y + forkTab.height / 2);
  await page.mouse.down();
  await page.mouse.move(agentBody.x + agentBody.width / 2, agentBody.y + agentBody.height / 2, { steps: 8 });
  await page.locator('.wt-drop-preview[data-zone="center"]').waitFor();
  await page.mouse.up();
  assert.equal(await page.locator(".wt-pane").count(), 1, "stacked into a single full-width pane");
  assert.equal(await page.locator(".wt-pane .wt-tab").count(), 2);
  // Clicking the main agent's tab returns to the main conversation.
  await page.locator('.wt-tab[data-tab-id^="agent:"] .wt-tab-btn').click();
  await p.waitFor({ state: "detached" });
  await page.locator(".session .msg.assistant").first().waitFor();
  await close();
});

async function forked(w: ReturnType<typeof world>) {
  const opened = await open(w);
  await select(opened.page, "Each bundle lives in two places.");
  await pill(opened.page).getByRole("button", { name: "Thread", exact: true }).click();
  await ask(opened.page, "Why two places?");
  await pane(opened.page).getByText("Fork answer about bundles.").waitFor();
  return opened;
}

test("the fork's question and replies use the standard chat input", async () => {
  const w = world();
  const { page, close } = await open(w);
  await select(page, "Each bundle lives in two places.");
  await pill(page).getByRole("button", { name: "Thread", exact: true }).click();
  const question = pane(page).locator(".composer2 textarea");
  assert.equal(await question.getAttribute("aria-label"), "First message in thread");
  // Its own input: the main conversation's keeps the shortcuts' id.
  assert.notEqual(await question.getAttribute("id"), "composer");
  await ask(page, "Why two places?");
  await pane(page).getByText("Fork answer about bundles.").waitFor();
  // The prompt that started it isn't repeated: the pane's header asks it.
  assert.equal(await pane(page).getByText(/short side conversation/).count(), 0);
  await pane(page).locator(".msg.user", { hasText: "And the CI?" }).waitFor();
  assert.equal(await pane(page).locator(".last-message-summary").innerText(), "And the CI?");
  const reply = pane(page).locator(".composer2 textarea");
  assert.equal(await reply.getAttribute("aria-label"), "Reply in fork");
  await reply.fill("And the CI?");
  await reply.press("Enter");
  const sent = await waitFor(() => w.posts.find((p) => p.path === "/api/agents/h1/send"));
  assert.equal(sent.body.prompt, "And the CI?");
  await close();
});

test("send back while idle sends to the main agent", async () => {
  const w = world();
  const { page, close } = await forked(w);
  await pane(page).getByRole("button", { name: "Send back" }).click();
  const send = await waitFor(() => w.posts.find((p) => p.path === "/api/agents/a1/send"));
  assert.equal(send.body.prompt, CONCLUSION);
  await waitFor(() => w.posts.find((p) => p.path === "/api/forks/fork_1/sent"));
  await pane(page).getByText(/^Sent back/).waitFor();
  await close();
});

test("send back queues while running", async () => {
  const w = world({ running: true });
  const { page, close } = await forked(w);
  await pane(page).getByRole("button", { name: "Send back" }).click();
  await waitFor(() => w.posts.find((p) => p.path === "/api/forks/fork_1/sent"));
  assert.equal(w.posts.filter((p) => p.path === "/api/agents/a1/send").length, 0);
  const queued = await page.evaluate(() =>
    Object.keys(localStorage)
      .filter((k) => k.includes("queue"))
      .map((k) => localStorage.getItem(k) ?? "")
      .join("\n"),
  );
  assert.match(queued, /Two checks call build/);
  await close();
});

test("send back never interrupts: a turn started meanwhile gets it queued", async () => {
  const w = world({ startOnConclude: true });
  const { page, close } = await forked(w);
  await pane(page).getByRole("button", { name: "Send back" }).click();
  await waitFor(() => w.posts.find((p) => p.path === "/api/forks/fork_1/sent"));
  await sleep(500);
  assert.equal(w.posts.filter((p) => p.path === "/api/agents/a1/send").length, 0);
  const queued = await page.evaluate(() =>
    Object.keys(localStorage)
      .filter((k) => k.includes("queue"))
      .map((k) => localStorage.getItem(k) ?? "")
      .join("\n"),
  );
  assert.match(queued, /Two checks call build/);
  await close();
});

test("close leaves a marker; clicking it reopens the fork", async () => {
  const w = world();
  const { page, close } = await forked(w);
  await pane(page).getByRole("button", { name: "Close fork" }).click();
  await waitFor(() => w.posts.find((p) => p.path === "/api/forks/fork_1/close"));
  await pane(page).waitFor({ state: "hidden" });
  const marker = page.getByRole("button", { name: /Fork: Why two places\?/ });
  await marker.click();
  await waitFor(() => w.posts.find((p) => p.path === "/api/forks/fork_1/reopen"));
  await pane(page).getByText("Fork answer about bundles.").waitFor();
  await close();
});

test("a fork is renamed in its heading (the pencil, or ⌘K); its marker takes the name, its question stays beneath", async () => {
  const w = world();
  const { page, close } = await forked(w);
  const p = pane(page);
  await p.getByRole("heading", { name: "Why two places?" }).hover();
  await p.getByRole("button", { name: "Rename fork" }).click();
  const field = p.getByRole("textbox", { name: "Rename fork" });
  await field.fill("Bundle storage");
  await field.press("Enter");
  const renamed = await waitFor(() => w.posts.find((x) => x.path === "/api/forks/fork_1/rename"));
  assert.equal(renamed.body.title, "Bundle storage");
  await p.getByRole("heading", { name: "Bundle storage" }).waitFor();
  await p.locator(".fork-asked", { hasText: "Why two places?" }).waitFor();
  // ⌘K asks for the same field.
  await page.keyboard.press("Meta+k");
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await palette.getByRole("combobox").fill("rename the fork");
  await palette.getByRole("option", { name: /Rename the fork/ }).click();
  await p.getByRole("textbox", { name: "Rename fork" }).waitFor();
  await page.keyboard.press("Escape");
  // The main conversation is visible beside the fork, and both its marker and the fork tab take the new name.
  await page.getByRole("button", { name: /Fork: Bundle storage/ }).waitFor();
  await page.locator('.wt-tab[data-kind="fork"]', { hasText: "Bundle storage" }).waitFor();
  await close();
});

test("marker reads waiting while the helper has a pending permission", async () => {
  const w = world({ waiting: true });
  const { page, close } = await forked(w);
  await pane(page).getByRole("button", { name: "Close fork" }).click();
  await page.getByRole("button", { name: /Fork: Why two places\?.*waiting/ }).waitFor();
  await close();
});

test("unsupported host disables Thread", async () => {
  const w = world({ supported: false });
  const { page, close } = await open(w);
  await select(page, "Each bundle lives in two places.");
  const ask = pill(page).getByRole("button", { name: "Thread", exact: true });
  await ask.waitFor();
  assert.equal(await ask.isDisabled(), true);
  assert.equal(await ask.getAttribute("title"), "Forks aren't supported on this host.");
  // Answering needs no fork.
  assert.equal(
    await pill(page).getByRole("button", { name: "Answer" }).isDisabled(),
    false,
  );
  await close();
});

test("Answer quotes questions into the message, each with its own answer, without a fork", async () => {
  const w = world();
  const { page, errors, close } = await open(w);
  const answerIt = async (text: string) => {
    await select(page, text);
    await pill(page).getByRole("button", { name: "Answer" }).click();
    // Its answer field takes the focus.
    await page.waitForFunction(
      (t) => document.activeElement?.getAttribute("aria-label") === `Answer to “${t}”`,
      text,
    );
  };
  await answerIt("Each bundle lives in two places.");
  const first = page.getByRole("textbox", { name: "Answer to “Each bundle lives in two places.”" });
  await first.fill("Keep one.");
  await answerIt("GitHub CI workflows");
  await answerIt("Some tools are already Rust.");
  const list = page.getByRole("list", { name: "Questions to answer" });
  await list.getByRole("button", { name: /Remove “GitHub CI/ }).click();
  await list.getByText("GitHub CI workflows").waitFor({ state: "detached" });
  // Left unanswered: dropped from the message.
  await page.locator("#composer").fill("Thanks.");
  // A refresh keeps the questions and answers.
  await page.reload();
  await page.getByRole("textbox", { name: "Answer to “Each bundle lives in two places.”" }).waitFor();
  assert.equal(
    await page.getByRole("textbox", { name: "Answer to “Each bundle lives in two places.”" }).inputValue(),
    "Keep one.",
  );
  await page.locator("#composer").press("Enter");
  const send = await waitFor(() => w.posts.find((p) => p.path === "/api/agents/a1/send"));
  assert.equal(send.body.prompt, "> Each bundle lives in two places.\nKeep one.\n\nThanks.");
  await page.getByRole("list", { name: "Questions to answer" }).waitFor({ state: "detached" });
  assert.equal(w.posts.filter((p) => p.path === "/api/agents/a1/forks").length, 0);
  assert.equal(await pane(page).count(), 0);
  assert.deepEqual(errors, []);
  await close();
});

const paragraph = (page: Page, text: string) =>
  page.locator(".session .msg.assistant p", { hasText: text });

test("click a paragraph in a reply: the pill takes it whole, to answer or to fork", async () => {
  const w = world();
  const { page, errors, close } = await open(w);
  await paragraph(page, FIRST).click();
  await pill(page).getByRole("button", { name: "Answer" }).click();
  await page.getByRole("textbox", { name: `Answer to “${FIRST.slice(0, 60)}”` }).waitFor();
  assert.equal(await pill(page).count(), 0);
  await paragraph(page, FIRST).click();
  await pill(page).getByRole("button", { name: "Thread", exact: true }).click();
  await ask(page, "Why?");
  const create = await waitFor(() => w.posts.find((p) => p.path === "/api/agents/a1/forks"));
  assert.equal(create.body.quotes.length, 1);
  assert.equal(create.body.quotes[0].text, FIRST);
  assert.equal(create.body.quotes[0].messageId, "r1");
  assert.deepEqual(errors, []);
  await close();
});

test("a picked block's pill goes with Escape or a click elsewhere; none on a live reply", async () => {
  const w = world({ running: true });
  const { page, close } = await open(w);
  await paragraph(page, FIRST).click();
  await pill(page).waitFor();
  await page.keyboard.press("Escape");
  await pill(page).waitFor({ state: "detached" });
  await paragraph(page, FIRST).click();
  await pill(page).waitFor();
  await page.locator(".msg.user", { hasText: "More" }).click();
  await pill(page).waitFor({ state: "detached" });
  await paragraph(page, SECOND).click();
  await sleep(300);
  assert.equal(await pill(page).count(), 0);
  // Dragging over part of a block still picks just that part.
  await select(page, "Each bundle lives in two places.");
  await pill(page).getByRole("button", { name: "Answer" }).click();
  await page.getByRole("textbox", { name: "Answer to “Each bundle lives in two places.”" }).waitFor();
  await close();
});

const hoverBar = (page: Page) => page.getByRole("toolbar", { name: "Reply block actions" });

for (const colorScheme of ["light", "dark"] as const) {
  test(`reply block actions stay reachable in the gutter and a split (${colorScheme})`, async () => {
    const { page, errors, close } = await open(world(), undefined, 1600, colorScheme);
    await page.locator(`html[data-theme="${colorScheme === "dark" ? "galaxy" : "light"}"]`).waitFor();
    const bar = hoverBar(page);
    const moveToAction = async (text: string, name: string, split: boolean) => {
      const block = paragraph(page, text);
      await block.hover();
      await bar.waitFor();
      const b = (await block.boundingBox())!;
      const a = (await bar.boundingBox())!;
      const view = (await page.locator(".session:not(.fork-pane) > .timeline").boundingBox())!;
      assert.ok(a.x + a.width <= view.x + view.width - 12);
      assert.ok(a.y >= view.y && a.y + a.height <= view.y + view.height);
      assert.ok(split ? a.x > b.x + b.width / 2 : a.x > b.x + b.width);
      if (split) assert.ok(a.y + a.height <= b.y + 1, "the icons clear the text");
      assert.equal(await bar.innerText(), "");
      assert.deepEqual(
        await bar.locator("button").evaluateAll((buttons) => buttons.map((b) => b.getAttribute("aria-label"))),
        ["Thread", "Answer"],
      );
      assert.equal(await bar.locator("button[data-tip]").count(), 2);
      assert.equal(await pill(page).count(), 0);
      if (process.env.FORK_SHOTS) await page.screenshot({ path: `${process.env.FORK_SHOTS}/${colorScheme}-${split ? "split" : "wide"}.png` });
      const button = bar.getByRole("button", { name, exact: true });
      const target = (await button.boundingBox())!;
      if (!split) {
        await page.mouse.move(a.x - 3, a.y + a.height / 2, { steps: 20 });
        await sleep(180);
        assert.ok(await bar.isVisible(), "the gap is part of the toolbar");
      }
      await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 10 });
      assert.ok(await button.evaluate((el) => el.matches(":hover")));
      await page.mouse.down();
      await page.mouse.up();
    };
    await moveToAction(FIRST, "Thread", false);
    await pane(page).getByText("New thread").waitFor();
    await page.setViewportSize({ width: 1140, height: 1050 });
    await moveToAction(SECOND, "Thread", true);
    await pane(page).getByText(SECOND).waitFor();
    await pane(page).getByText(FIRST).waitFor();
    await moveToAction(SECOND, "Answer", true);
    await page.getByRole("textbox", { name: `Answer to “${SECOND}”` }).waitFor();
    // The answer field grows the composer and the pinned timeline scrolls.
    // Move again after the layout settles, just as a reader would.
    await paragraph(page, SECOND).hover({ trial: true });
    await paragraph(page, SECOND).hover();
    await bar.waitFor();
    await select(page, "Each bundle lives in two places.");
    await pill(page).waitFor();
    await paragraph(page, SECOND).hover();
    assert.equal(await bar.count(), 0);
    assert.deepEqual(await pill(page).locator("button").allTextContents(), ["Thread", "Answer"]);
    if (process.env.FORK_SHOTS) await page.screenshot({ path: `${process.env.FORK_SHOTS}/${colorScheme}-selection.png` });
    assert.deepEqual(errors, []);
    await close();
  });
}

test("hover clears on leaving or scrolling and excludes live replies", async () => {
  const { page, close } = await open(world({ running: true }));
  const bar = hoverBar(page);
  await paragraph(page, FIRST).hover();
  await bar.waitFor();
  await paragraph(page, SECOND).hover();
  await bar.waitFor({ state: "detached" });
  await paragraph(page, FIRST).hover();
  await bar.waitFor();
  await page.mouse.wheel(0, -120);
  await bar.waitFor({ state: "detached" });
  await close();
});

test("New thread in the palette opens collected pieces through the old search terms", async () => {
  const { page, close } = await open(world());
  await paragraph(page, FIRST).hover();
  await hoverBar(page).getByRole("button", { name: "Thread" }).click();
  await page.getByRole("button", { name: "Close New thread" }).click();
  await page.keyboard.press("Meta+k");
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await palette.getByRole("combobox").fill("ask question");
  await palette.getByRole("option", { name: /New thread/ }).click();
  await pane(page).getByText(FIRST).waitFor();
  await close();
});

test("hover targets the individual Markdown block and quotes only the chosen list item", async () => {
  const w = world();
  w.fleet.timeline("a1").items.find((item) => item.text === FIRST)!.text = [
    "# Heading", "## Two", "### Three", "#### Four", "##### Five", "###### Six",
    "> A quote", "```js\nconst x = 1;\n```", "| One | Two |\n| --- | --- |\n| Red | Blue |",
    "- First item\n- Second item",
  ].join("\n\n");
  const { page, close } = await open(w, undefined, 1600);
  await page.setViewportSize({ width: 1600, height: 1400 });
  const reply = page.locator('.msg.assistant[data-message-id="r1"]');
  const bar = hoverBar(page);
  for (const selector of ["h3", "h4", "h5", "h6", "blockquote", "pre", "tbody tr", "li"]) {
    const block = reply.locator(selector).last();
    await block.hover();
    await bar.waitFor({ timeout: 3000 });
    const b = (await block.boundingBox())!;
    const a = (await bar.boundingBox())!;
    assert.ok(Math.abs(a.y + a.height / 2 - b.y - b.height / 2) < 3, selector);
  }
  await bar.getByRole("button", { name: "Thread" }).click();
  await pane(page).getByText("Second item", { exact: true }).waitFor();
  await close();
});
