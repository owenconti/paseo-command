import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { pathToFileURL } from "node:url";
import type { AgentToolContext, AgentToolDefinition, PluginServerContext, PluginSessionOpenRequest } from "@getpaseo/plugin/server";
import type { ZodType } from "zod";
import memory from "../extensions/bot-memory/index.server";
import visual from "../extensions/visual-replies/index.server";
import stats from "../extensions/host-stats/index.server";
import languages, { commands, executable } from "../extensions/language-servers/index.server";
import { Frames, Session } from "../extensions/language-servers/server/session";
import { readBotMemory, saveBotSharing } from "./botMemory";
import { SERVER_GROUPS } from "./lsp";
import { publishedPage, readVisualPage, shownInFiles } from "./visual";

function scratch(t: TestContext) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "kiteford extension ")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// A local implementation of the public plugin contract. No daemon, login or
// plugin installation. The fake checks permissions and both wire schemas.
function mount(t: TestContext, plugin: (s: PluginServerContext) => void | (() => void), dataDir = scratch(t), workspace?: string) {
  const methods = new Map<string, (input: unknown) => Promise<unknown>>();
  let open: ((input: { request: PluginSessionOpenRequest }) => Promise<PluginSessionOpenRequest | undefined>) | undefined;
  const dispose = plugin({
    dataDir,
    handle({ name, permissions, input, output }: { name: string; permissions: string[]; input: ZodType; output: ZodType },
      fn: (body: unknown, context: unknown) => Promise<unknown>) {
      assert.deepEqual(permissions, ["daemon.manage"]);
      methods.set(name, async body => output.parse(await fn(input.parse(body), {
        account: { id: "owner" }, paseo: { workspaces: { list: async () => ({ entries: workspace ? [{ workspaceDirectory: workspace }] : [], pageInfo: {} }) } },
      })));
    },
    addHook(name: string, fn: typeof open) { assert.equal(name, "agent.open.before"); open = fn; },
  } as unknown as PluginServerContext);
  let closed = false;
  function close() { if (!closed) dispose?.(); closed = true; }
  t.after(close);
  async function tools(cwd: string, labels = {}, overrides: Partial<PluginSessionOpenRequest> = {}) {
    const request = {
      cwd, labels, agentId: "current", tools: [], capabilities: { tools: true, disabledTools: [], appendSystemPrompt: true },
      purpose: "interactive", ...overrides,
    } as unknown as PluginSessionOpenRequest;
    const session = await open!({ request });
    const byName = new Map<string, AgentToolDefinition>(session?.tools.map(t => [t.name, t]));
    return {
      byName, prompt: session?.appendSystemPrompt?.join("\n"),
      async run(name: string, body: unknown, agent = "current") {
        const tool = byName.get(name);
        assert.ok(tool, "tool is registered");
        return await tool.execute(tool.input.parse(body), { agent: { id: agent, cwd } } as AgentToolContext);
      },
    };
  }
  const invoke = async (_: string, name: string, input: unknown) => methods.get(name)!(input);
  return { invoke, tools, close, dataDir };
}

test("bot tools stay with a single bot, persist across reloads and obey disabled tools and sharing changes", async t => {
  const plugin = mount(t, memory);
  const bot = "bot_abc01";
  const labels = { "paseo-command.hq": "p", "paseo-command.bot": bot };
  const handed = { "paseo-command.handoff": bot };
  const current = await plugin.tools(plugin.dataDir, labels);
  const write = { title: "Naming", key: "name", content: "Name things for the reader.", category: "decision" };
  await current.run("bot_memory_save", write);
  await current.run("bot_memory_save", { ...write, content: "Keep names short." });
  await current.run("bot_personality_update", { personality: "Write simply." });
  const own = await readBotMemory(bot, plugin);
  assert.equal(own.memories.length, 1);
  assert.equal(own.memories[0].content, "Keep names short.");
  assert.equal(own.remote, false);
  assert.equal((await readBotMemory("other", plugin)).memories.length, 0);
  const worker = await plugin.tools(plugin.dataDir, handed);
  assert.match(worker.prompt!, /Write simply/);
  assert.match(worker.prompt!, /Naming/);
  assert.match((await worker.run("bot_memory_read", { query: "keep" })).text!, /names short/);
  await assert.rejects(worker.run("bot_memory_save", write, "intruder"));
  await saveBotSharing(bot, { sharing: false }, plugin);
  await assert.rejects(worker.run("bot_memory_read", {}));
  assert.equal((await plugin.tools(plugin.dataDir, handed)).byName.size, 0);
  for (const extra of [{ purpose: "history" as const }, { background: true }])
    assert.equal((await plugin.tools(plugin.dataDir, labels, extra)).byName.size, 0);
  assert.equal((await plugin.tools(plugin.dataDir)).byName.size, 0);
  const limited = await plugin.tools(plugin.dataDir, labels, {
    capabilities: { tools: true, appendSystemPrompt: true, mcpServers: false, disabledTools: ["bot_memory_delete"] },
  });
  assert.equal(limited.byName.has("bot_memory_delete"), false);
  plugin.close();
  assert.equal(statSync(join(plugin.dataDir, "kiteford.sqlite")).mode & 0o777, 0o600);
  const restored = mount(t, memory, plugin.dataDir);
  assert.deepEqual(await readBotMemory(bot, restored), { ...own, sharing: false });
  await restored.invoke("bot-memory", "bot.delete", { botId: bot });
  assert.equal((await readBotMemory(bot, restored)).memories.length, 0);
});

test("visual replies round trip through the timeline, keep only raster images and open only workspace files", async t => {
  const cwd = scratch(t);
  const plugin = mount(t, visual);
  const ui = await plugin.tools(cwd);
  const file = join(cwd, "hello.ts");
  writeFileSync(file, "let x = 1;");
  const output = await ui.run("show_in_files", { path: "./hello.ts", line: 2, endLine: 4, view: "changes" });
  assert.deepEqual(shownInFiles("show_in_files", { output }), { path: file, relative: "hello.ts", view: "changes", line: 2, endLine: 4 });
  const png = join(cwd, "example.png");
  writeFileSync(png, Buffer.from("89504e470d0a1a0a0000", "hex"));
  const html = '<title>Test</title><img src="' + png + '"><img src="https://example.org/image.png">';
  const reply = await ui.run("html_render", { html });
  const stored = publishedPage("html_render", { output: reply })!;
  assert.equal(stored.title, "Test");
  assert.equal(publishedPage("html_render", { output: reply.text })?.page, stored.page);
  const page = await readVisualPage(stored.page, plugin);
  assert.equal(page.html, html.replace(png, "data:image/png;base64,iVBORw0KGgoAAA=="));
  assert.equal(statSync(join(plugin.dataDir, "pages", page.id + ".json")).mode & 0o777, 0o600);
  await assert.rejects(plugin.invoke("visual-replies", "page.read", { id: "../bad" }));
  await assert.rejects(ui.run("show_in_files", { path: "hello.ts", line: 4, endLine: 1 }));
  await assert.rejects(ui.run("show_in_files", { path: "hello.ts" }, "other"));
  const link = join(cwd, "outside.png");
  const elsewhere = join(scratch(t), "outside.png");
  writeFileSync(elsewhere, "outside");
  symlinkSync(elsewhere, link);
  await assert.rejects(ui.run("show_in_files", { path: link }));
  await assert.rejects(ui.run("html_render", { html: html.replace(png, link) }));
  writeFileSync(png, "text");
  await assert.rejects(ui.run("html_render", { html }));
  assert.equal((await plugin.tools(cwd, {}, { purpose: "history" })).byName.size, 0);
});

test("host load RPC returns only aggregate percentages", async t => {
  const host = mount(t, stats);
  assert.deepEqual(Object.keys(await host.invoke("host-stats", "stats.cpu", { sampleMs: 100 }) as object), ["usagePercent"]);
  assert.deepEqual(Object.keys(await host.invoke("host-stats", "stats.memory", {}) as object), ["usedPercent"]);
  await assert.rejects(host.invoke("host-stats", "stats.cpu", { sampleMs: 2_000 }));
});

test("the language server bridge validates the workspace and ignores project-local and relative executables", async t => {
  const project = scratch(t);
  const outside = scratch(t);
  const plugin = mount(t, languages);
  assert.deepEqual(Object.keys(commands), [...SERVER_GROUPS]);
  await assert.rejects(plugin.invoke("", "lsp.start", { group: "typescript", cwd: project }), /active workspace/);
  await assert.rejects(plugin.invoke("", "lsp.start", { group: "other", cwd: project }));
  writeFileSync(join(project, "fixture"), "", { mode: 0o700 });
  symlinkSync(join(project, "fixture"), join(outside, "fixture"));
  await assert.rejects(executable("fixture", project, [".", project, outside].join(":")), /Install fixture/);
  writeFileSync(join(outside, "good"), "", { mode: 0o700 });
  assert.equal((await executable("good", project, project + ":" + outside)).program, join(outside, "good"));
});

test("language server handles split UTF-8, consecutive frames and invalid lengths", () => {
  const sample = JSON.stringify({ jsonrpc: "2.0", result: "🌲" });
  const frame = Buffer.from("Content-Length: " + Buffer.byteLength(sample) + "\r\n\r\n" + sample);
  for (let i = 0; i <= frame.length; i++) {
    const frames = new Frames();
    const received: string[] = [];
    frames.accept(frame.subarray(0, i), msg => received.push(msg));
    frames.accept(Buffer.concat([frame.subarray(i), frame]), msg => received.push(msg));
    assert.deepEqual(received, [sample, sample]);
  }
  assert.throws(() => new Frames().accept(Buffer.from("Content-Length: 999999999\r\n\r\n"), assert.fail));
});

test("an isolated fake language server allows reads only for returned definitions and wakes the final poll", async t => {
  const cwd = scratch(t);
  const source = join(cwd, "example.ts");
  const uri = pathToFileURL(source).href;
  writeFileSync(source, "const check = true;");
  const fake = spawn(process.execPath, ["-e", [
    'process.stdin.once("data", () => {',
    'const text = JSON.stringify({jsonrpc: "2.0", id: 1, result: {uri: process.argv[1]}});',
    'process.stdout.write("Content-Length: " + Buffer.byteLength(text) + "\\r\\n\\r\\n" + text); });',
  ].join("\n"), uri], { cwd, stdio: "pipe", env: {} });
  const session = new Session("owner", fake);
  t.after(() => session.close());
  const request = (method: string) => JSON.stringify({ jsonrpc: "2.0", id: 1, method });
  await assert.rejects(session.read(uri));
  await assert.rejects(session.send([request("workspace/executeCommand")]));
  const poll = session.poll(0, 5000);
  await session.send([request("textDocument/definition")]);
  const response = await poll;
  assert.equal(response.messages.length, 1);
  assert.equal(JSON.parse(response.messages[0].text).result.uri, uri);
  assert.deepEqual((await session.poll(0, 1)).messages, response.messages);
  assert.deepEqual(await session.read(uri), { text: "const check = true;" });
  await assert.rejects(session.read(pathToFileURL(cwd).href));
  const waiting = session.poll(1, 5000);
  session.close();
  assert.equal((await waiting).alive, false);
});

test("the private language plugin resolves a real Blood definition over an isolated fake workspace", async t => {
  const cwd = scratch(t);
  const home = scratch(t);
  const plugin = mount(t, languages, scratch(t), cwd);
  const installed = join(homedir(), ".blood/bin/blood");
  const source = "namespace example\npub fn twice(n: i32) -> i32 { n * 2 }\npub fn four() -> i32 { twice(2) }\n";
  const main = join(cwd, "src", "main.blood");
  mkdirSync(join(cwd, "src"));
  writeFileSync(join(cwd, "package.blood"), 'Package { name: "example" }\n');
  writeFileSync(main, source);
  // Only the language server subprocess sees this temporary HOME. Its
  // compiler, source folder and all cache writes are separate from user work.
  const tool = process.env.BLOOD_BIN || (existsSync(installed) ? installed :
    (await executable("blood", cwd)).program);
  mkdirSync(join(home, ".blood/bin"), { recursive: true });
  symlinkSync(realpathSync(tool), join(home, ".blood/bin/blood"));
  const saved = process.env;
  let session: string;
  try {
    process.env = { HOME: home, PATH: "/usr/bin:/bin" };
    const ready = await plugin.invoke("", "lsp.start", { cwd, group: "blood" }) as { session: string };
    session = ready.session;
  } finally {
    process.env = saved;
  }
  const uri = pathToFileURL(main).href;
  let after = 0;
  const send = async (messages: object[]) => plugin.invoke("", "lsp.send", {
    session, messages: messages.map(m => JSON.stringify({ jsonrpc: "2.0", ...m })),
  });
  const response = async (id: number) => {
    const end = Date.now() + 10_000;
    while (Date.now() < end) {
      const result = await plugin.invoke("", "lsp.poll", { session, after, waitMs: 1000 }) as {
        alive: boolean; messages: { seq: number; text: string }[];
      };
      for (const entry of result.messages) {
        after = entry.seq;
        const body = JSON.parse(entry.text);
        if (body.id === id) return body.result;
      }
      assert.equal(result.alive, true, "Blood language server stopped");
    }
    assert.fail("No language server response");
  };
  await send([{ id: 1, method: "initialize", params: { processId: null, rootUri: pathToFileURL(cwd).href, capabilities: {} } }]);
  const init = await response(1);
  assert.equal(init.serverInfo.name, "blood");
  assert.equal(init.capabilities.definitionProvider, true);
  await send([
    { method: "initialized", params: {} },
    { method: "textDocument/didOpen", params: { textDocument: { uri, languageId: "blood", version: 1, text: source } } },
    { id: 2, method: "textDocument/definition", params: { textDocument: { uri }, position: { line: 2, character: 25 } } },
  ]);
  const target = await response(2);
  assert.equal(target.uri, uri);
  assert.equal(target.range.start.line, 1);
  assert.deepEqual(await plugin.invoke("", "lsp.read", { session, uri }), { text: source });
  await send([{ id: 3, method: "shutdown", params: {} }]);
  await response(3);
  await send([{ method: "exit", params: {} }]);
  assert.deepEqual(await plugin.invoke("", "lsp.stop", { session }), { stopped: true });
});
