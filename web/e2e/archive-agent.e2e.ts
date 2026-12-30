import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Browser } from "playwright";
import { small } from "./fleets";
import { detailOf, launch, mockApi, newContext, startApp, waitFor } from "./harness";

let app: Awaited<ReturnType<typeof startApp>>;
let browser: Browser;
before(async () => {
  [app, browser] = await Promise.all([startApp(), launch()]);
});
after(async () => {
  await browser?.close();
  await app?.stop();
  assert.deepEqual(app?.apiHits, []);
});

async function open(workspaceCleanup?: string) {
  const context = await newContext(browser);
  const page = await context.newPage();
  const posts: unknown[] = [];
  const agent = small.agents.find((a) => a.id === "a-idle")!;
  const workspace = { ...small.workspaces.find((w) => w.workspaceId === agent.workspaceId)!, isolation: "worktree" };
  await mockApi(page, {
    hosts: () => small.hosts,
    projects: () => small.projects,
    agents: () => posts.length ? [] : [agent],
    workspaces: () => posts.length && workspaceCleanup === "archived" ? [] : [workspace],
    detail: (id) => detailOf(id, "idle"),
    timeline: () => ({ items: [{ kind: "user", text: "Review the patch." }] }),
    accept: (path, body) => {
      if (path !== "/api/agents/a-idle/archive") return false;
      posts.push(body);
      return { status: "archived", workspaceCleanup };
    },
  });
  await page.goto(`${app.url}?agent=a-idle`);
  await page.locator(".session .msg.user").waitFor();
  return { page, posts, close: () => context.close() };
}

test("Archive agent confirms workspace cleanup once and reports its outcome", async () => {
  const { page, posts, close } = await open("archived");
  try {
    await page.getByRole("button", { name: "Archive agent" }).click();
    const confirmation = page.locator(".inline-confirm");
    await confirmation.getByRole("checkbox").check();
    await confirmation.getByText(/last session.*terminals.*worktree/).waitFor();
    await confirmation.getByRole("button", { name: "Cancel" }).click();
    await confirmation.waitFor({ state: "detached" });
    assert.deepEqual(posts, []);
    await page.keyboard.press("Meta+k");
    const palette = page.getByRole("dialog", { name: "Command palette" });
    await palette.getByRole("combobox").fill("archive agent");
    await palette.getByRole("option", { name: /Archive “Idler”/ }).click();
    await confirmation.getByRole("checkbox").check();
    await confirmation.getByRole("button", { name: "Archive agent" }).click();
    await page.locator(".toast", { hasText: /Archived .* and its workspace/ }).waitFor();
    assert.deepEqual(posts, [{ confirm: true, archiveEmptyWorkspace: true, workspaceId: "wks_a", expectedCwd: "/work/atlas/a" }]);
  } finally {
    await close();
  }
});

test("/archive reports when uncommitted changes keep the workspace open", async () => {
  const { page, posts, close } = await open("dirty");
  try {
    await page.locator("#composer").fill("/archive");
    await page.getByRole("option", { name: /\/archive/ }).click();
    await page.locator(".inline-confirm").getByRole("checkbox").check();
    await page.locator(".inline-confirm").getByRole("button", { name: "Archive agent" }).click();
    await page.locator(".toast", { hasText: /Archived .*Kept the workspace.*uncommitted changes/ }).waitFor();
    assert.equal(posts.length, 1);
  } finally {
    await close();
  }
});

for (const command of ["/new", "/clear"]) {
  test(`${command} leaves the workspace available to the fresh draft`, async () => {
    const { page, posts, close } = await open();
    try {
      await page.locator("#composer").fill(command);
      await page.getByRole("option", { name: new RegExp(command) }).first().click();
      if (command === "/new") await page.getByRole("button", { name: "Archive and start fresh" }).click();
      await waitFor(() => Promise.resolve(posts.length), (count) => count === 1, "agent archived");
      assert.deepEqual(posts, [{ confirm: true }]);
      await page.locator(".new-agent #composer").waitFor();
    } finally {
      await close();
    }
  });
}

test("Archiving the last agent keeps its worktree open on Files by default", async () => {
  const { page, posts, close } = await open();
  try {
    await page.getByRole("button", { name: "Archive agent" }).click();
    await page.locator(".inline-confirm").getByRole("button", { name: "Archive agent" }).click();
    await page.locator('.wt-pane[data-active-tab="tool:files"] .wt-empty-draft').waitFor();
    assert.deepEqual(posts, [{ confirm: true }]);
    assert.equal(await page.locator(".crew-side-card").count(), 0);
  } finally {
    await close();
  }
});
