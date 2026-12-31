/**
 * Exercise the actual WKWebView, menu keys and SwiftTerm together. This test
 * only starts a worktree's Dev app with a disposable data directory. The
 * packaged CLI may only read status from empty test homes. Daemon starts and
 * all SDK calls are simulated, and no provider is started.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { fleet } from "../../web/server/fake-daemon";
import { startNativeHelper, validateNativeConfig } from "../../web/server/native";
import { bundledProcess, BundledDaemon } from "../../web/server/runtime";

const root = realpathSync(fileURLToPath(new URL("../..", import.meta.url)));
const run = (file: string, ...args: string[]) =>
  execFileSync(file, args, { cwd: root, encoding: "utf8", timeout: 10_000 }).trim();
const main = run("git", "worktree", "list", "--porcelain").split("\n")[0].slice(9);
assert.notEqual(realpathSync(main), root, "Use a worktree for native app checks.");
const app = join(root, "native/build/Paseo Command Dev.app");
assert.equal(realpathSync(app), app);
const value = (key: string) => run("/usr/libexec/PlistBuddy", "-c", "Print :" + key, join(app, "Contents/Info.plist"));
assert.equal(value("PaseoCommandFlavor"), "dev");
assert.equal(realpathSync(value("PaseoCommandCheckout")), root);
assert.equal(realpathSync(value("PaseoCommandMainCheckout")), realpathSync(main));

const { network, local } = fleet();
const cwd = "/home/review/example";
local.addProject({ projectId: "prj_example", path: cwd, name: "Example" });
local.addWorkspace({ projectId: "prj_example", id: "wks_example", name: "Main", cwd });
local.addAgent({ id: "agent_example", title: "Example agent", cwd, workspaceId: "wks_example" });
local.trees.set(cwd, new Map([["main.blood", "namespace example\npub fn twice(x: i32) -> i32 { x * 2 }\n"]]));

const temp = mkdtempSync(join(tmpdir(), "kiteford-desktop-"));
const key = "kiteford-" + randomUUID();
const file = (extension: string) => join(temp, key + "." + extension);
const read = (ext: string) => readFileSync(file(ext), "utf8");
const signal = (name: string) => run("/usr/bin/notifyutil", "-p", "com.paseo.command.native." + name + "." + key);
const erase = (ext: string) => rmSync(file(ext), { force: true });
const metadata = () => JSON.parse(read("json"));
const request = async (name: string, text = "") => {
  if (name === "eval") { erase("out"); writeFileSync(file("js"), text); }
  if (name === "info") erase("json");
  if (name === "key") writeFileSync(file("key"), text);
  signal(name);
  const ext = name === "eval" ? "out" : "json";
  for (let i = 0; i < 150; i++) {
    await pause(30);
    try { return read(ext); } catch { /* Waiting for the window's answer. */ }
  }
  throw new Error("No answer to " + name);
};
const evaluate = (source: string) => request("eval", source);
const waitFor = async (name: string, check: () => boolean | Promise<boolean>, ms = 12000) => {
  const until = Date.now() + ms;
  do {
    if (await check()) return;
    await pause(100);
  } while (Date.now() < until);
  const state = await evaluate('return document.body.innerText.slice(-360)').catch(() => "");
  throw new Error("Timed out waiting for " + name + ". " + state);
};
const visible = (selector: string) => waitFor(selector, async () =>
  (await evaluate("return String(!!document.querySelector(" + JSON.stringify(selector) + "))")) === "true");

async function smoke() {
  const data = join(temp, "server");
  const config = validateNativeConfig({
    PASEO_COMMAND_DATA: data, PASEO_NATIVE_HEADLESS: "1",
    PASEO_NATIVE_UI: join(app, "Contents/Resources/ui"), PASEO_NATIVE_PORT: "0",
  });
  process.env.PASEO_COMMAND_CLI = "/usr/bin/false";
  process.env.PASEO_COMMAND_PR_LABELS = "off";
  delete process.env.PASEO_COMMAND_DAEMON;
  delete process.env.PASEO_HOST;
  delete process.env.PASEO_HOME;
  const check = bundledProcess(join(app, "Contents/Resources/bin/paseo"), { HOME: temp, PATH: "/usr/bin:/bin" });
  const checkedHomes: (string | undefined)[] = [];
  let starts = 0;
  const runtime = new BundledDaemon(data, async (args, home) => {
    if (args[0] === "daemon") {
      assert.deepEqual(args, ["daemon", "start", "--timeout", "45"]);
      assert.equal(home, join(data, "daemon"));
      starts++;
      return "";
    }
    assert.deepEqual(args, ["status", "--json"]);
    if (!starts) {
      assert.equal(home, checkedHomes.length === 0 ? undefined : join(data, "daemon"));
      checkedHomes.push(home);
      return check(args, home);
    }
    return JSON.stringify({ desktopManaged: false, configuredListen: "127.0.0.1:0",
      localDaemon: "running", listen: "127.0.0.1:6767", pid: 123 });
  });
  const server = await startNativeHelper(config, { runtime, connect: target => network.connect(String(target)) });
  let launched = false;
  let pid: number | undefined;
  try {
    assert(![4310, 4321].includes(Number(new URL(server.origin).port)));
    run("/usr/bin/open", "-g", "-n", app, "--args", "--info", file("json"),
      "--background", "--ignore-occlusion", "--no-server", "--size", "1330x850", "--url", server.origin + "/");
    launched = true;
    await waitFor("the isolated Dev app to launch", () => {
      try { pid = metadata().pids.app; return !!pid; } catch { return false; }
    });
    await visible(".overview-task");
    assert.match(await evaluate("return document.title"), /Kiteford/);
    assert.deepEqual(checkedHomes, [undefined, join(data, "daemon")]);
    assert.equal(starts, 1);
    assert.equal(runtime.status.managed, true);
    await evaluate("document.querySelector('.overview-task').click(); return true");
    await visible(".session");
    assert.equal(await evaluate('return String(!!document.querySelector(\'[aria-label="Open in Paseo"]\'))'), "false");
    console.log("Private first run, overview and conversation passed.");

    await request("key", "cmd+shift+f");
    await visible(".files-view");
    await evaluate('Array.from(document.querySelectorAll(\'.files-side [role="radio"]\')).find(b=>b.textContent.includes("All files"))?.click(); return true');
    await visible(".files-tree button");
    await evaluate('Array.from(document.querySelectorAll(".files-tree button")).find(b=>b.textContent.includes("main.blood"))?.click(); return true');
    await visible(".files-editor .cm-content");
    assert.match(await evaluate('return document.querySelector(".files-editor .cm-content").textContent'), /twice/);
    console.log("Native menu shortcut and Blood source editor passed.");

    await request("key", "cmd+shift+t");
    await waitFor("a terminal attached to the fake daemon", () => [...local.terminals.values()].some(t => t.watchers.size > 0));
    const [id, terminal] = [...local.terminals].find(([, t]) => t.watchers.size > 0)!;
    local.print(id, "\x1b[c\x1b[6n\x1b]11;?\x07\x1b[>c\x1b[>q\r\nKITEFORD_FIXTURE\r\n$ ");
    const editor = async () => JSON.parse(await request("info")).editor;
    await waitFor("SwiftTerm and Blood to handle live queries", async () => {
      const e = await editor();
      return e.visible && e.queries?.removed >= 3 && e.queries?.answered >= 2 && e.text.includes("KITEFORD_FIXTURE");
    });
    assert.equal(terminal.input.filter(v => v.type === "input").length, 2);
    assert.deepEqual(network.refused, []);
    console.log("SwiftTerm, binary WebSocket relay and terminal query filtering passed.");
    await request("gear");
    await visible(".settings-page");
    await visible('.settings-nav-item[data-section="runtime"]');
    await request("gear");
    await visible(".session");
    console.log("Local daemon settings and return to the workspace passed.");
  } finally {
    if (launched) {
      signal("quit");
      if (pid) await waitFor("the check app to exit", () => {
        try { process.kill(pid!, 0); return false; } catch { return true; }
      }, 8000);
    }
    await server.close();
    process.chdir(root);
    rmSync(temp, { force: true, recursive: true });
    if (pid) rmSync(join(tmpdir(), "paseo-command-check-" + key), { force: true, recursive: true });
  }
}

smoke().then(() => process.exit(0), error => { console.error(error); process.exit(1); });
