/** Regenerate the product tour from the real interface, with fictional work
 * and the browser test harness's API tripwire. Never capture a user session. */
import { fileURLToPath } from "node:url";
import { agentRow, detailOf, launch, mockApi, newContext, startApp } from "../e2e/harness";

const app = await startApp();
try {
  const browser = await launch();
  try {
    const context = await newContext(browser);
    const page = await context.newPage();
    await page.setViewportSize({ width: 1280, height: 844 });
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    const stamp = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
    const projects = ["Harbor", "Workshop", "Field notes"].map((name, index) => ({
      projectId: "project_" + index, name, path: "/work/" + name, kind: "git",
    }));
    const workspaces = ["checkout", "account", "notifications", "command-palette", "exports"].map((name, i) => {
      const project = projects[[0, 0, 1, 1, 2][i]];
      return {
        project: project.name, projectId: project.projectId, workspaceId: "workspace_" + i,
        name, cwd: project.path + "/" + name, isolation: "worktree", branch: "feat/" + name,
      };
    });
    const descriptions = [
      [0, "Fix the tax preview", "idle", "claude/claude-sonnet-4-6", 2],
      [0, "Test the checkout flow", "running", "codex/gpt-6", 4],
      [1, "Polish the profile page", "idle", "gemini/gemini-3-pro", 12],
      [2, "Add email preferences", "idle", "claude/claude-opus-4-6", 5],
      [2, "Trim duplicate alerts", "running", "codex/gpt-6", 7],
      [3, "Keyboard navigation", "idle", "claude/claude-sonnet-4-6", 18],
      [4, "Handle timestamps in CSV", "idle", "codex/gpt-6", 9],
      [4, "Document the export API", "running", "gemini/gemini-3-pro", 31],
    ] as const;
    const agents = descriptions.map(([ws, name, status, provider, age], index) => ({
      ...agentRow("agent_" + index, status, name), provider, ...{
        workspaceId: workspaces[ws].workspaceId, projectId: workspaces[ws].projectId, cwd: workspaces[ws].cwd,
      }, unread: index === 2 || index === 5, updatedAt: stamp(age), createdAt: stamp(age + 4),
    }));
    const permissions = [
      { id: "request_1", agentId: "agent_3", kind: "question", name: "Email frequency", description: "Choose a default" },
      { id: "request_2", agentId: "agent_6", kind: "tool", name: "Bash", description: "Run the export tests" },
    ];
    await mockApi(page, {
      agents: () => agents, projects: () => projects, workspaces: () => workspaces, permissions: () => permissions,
      hosts: () => [{ serverId: "studio", label: "Studio", local: true, status: "online", state: "online" }],
      lists: {
        settings: { integrations: { github: true, linear: false, typesafe: false } },
        providers: [{ provider: "claude", label: "Claude", status: "available", defaultMode: "default" }],
      },
      detail: id => detailOf(id, "idle", { Name: agents.find(a => a.id === id)?.name, Model: "claude-sonnet-4-6" }),
      timeline: () => ({ items: [
        { kind: "user", text: "The checkout preview drops the tax after I switch currencies. Find out why, fix it and add a regression test." },
        { kind: "assistant", text: "I reproduced it by switching from CAD to USD, then back. The address stayed the same, so the tax query reused the first result.\n\nI added the currency to the cache key in `checkout/tax.ts`. The preview now refreshes as soon as the currency changes." },
        { kind: "user", text: "Does the discount still apply before tax?" },
        { kind: "assistant", text: "Yes. The new test checks both steps with a **$50 order** and a **$10 discount**.\n\n| Step | Amount |\n| --- | ---: |\n| Discounted subtotal | $40.00 |\n| Tax at 5% | $2.00 |\n| Total | **$42.00** |\n\nAll 28 checkout tests passed, including the currency switch." },
      ] }),
      accept: () => true,
    });
    await page.goto(app.url);
    await page.locator(".overview-task").first().waitFor();
    const shot = async (name: string) => {
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(300);
      await page.screenshot({ path: fileURLToPath(new URL("../landing/shots/" + name + ".jpg", import.meta.url)),
        type: "jpeg", quality: 94 });
    };
    await shot("overview");
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await page.locator(".crew-side-card").filter({ hasText: "Fix the tax preview" }).click();
    await page.getByText("All 28 checkout tests passed", { exact: false }).waitFor();
    await shot("session");
    await page.getByRole("navigation", { name: "Crew list" }).getByRole("button", { name: "New agent", exact: true }).click();
    await page.locator(".new-agent #composer").fill("Add a receipt download to checkout. Use the existing invoice template and cover the empty state.");
    await shot("dispatch");
    await context.close();
  } finally { await browser.close(); }
} finally {
  await app.stop();
  if (app.apiHits.length) throw new Error("Unexpected API calls during the tour.");
}
