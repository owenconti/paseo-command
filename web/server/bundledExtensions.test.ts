import assert from "node:assert/strict";
import test from "node:test";
import { join } from "node:path";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { applyExtension, inspect, type ExtensionClient } from "./bundledExtensions";
import { startNativeHelper, validateNativeConfig } from "./native";
import { BundledDaemon } from "./runtime";

type Plugin = Awaited<ReturnType<ExtensionClient["listPlugins"]>>[number];
function fake() {
  const actions: string[] = [];
  const plugins = new Map<string, Plugin>();
  let enabled = false;
  const config = () => ({ config: { pluginsEnabled: enabled }, requestId: "test" });
  function toggle(id: string, on: boolean) {
    const item = plugins.get(id)!;
    item.enabled = on;
    item.status = on && enabled ? "running" : "disabled";
    return item;
  }
  const client: ExtensionClient = {
    async getDaemonConfig() { return config(); },
    async listPlugins() { return [...plugins.values()]; },
    async patchDaemonConfig(patch) {
      actions.push("pluginsEnabled " + String(patch.pluginsEnabled));
      enabled = patch.pluginsEnabled === true;
      for (const item of plugins.values()) toggle(item.id, item.enabled);
      return config();
    },
    async installDirectoryPlugin(path, id) {
      assert.ok(id);
      assert.ok(path.endsWith("/daemon/extensions/" + id));
      actions.push("install " + id);
      plugins.set(id, { id, path, enabled: true, status: "disabled" });
      return toggle(id, true);
    },
    async enablePlugin(id) { actions.push("enable " + id); return toggle(id, true); },
    async reloadPlugin(id) { actions.push("reload " + id); return toggle(id, true); },
    async disablePlugin(id) { actions.push("disable " + id); return toggle(id, false); },
  };
  return { client, actions, plugins };
}
const allow = { id: "bot-memory", action: "install", allowHost: true, confirmed: true };
test("only a reviewed catalog entry can start, disable and resume on the managed daemon", async () => {
  const { client, actions, plugins } = fake();
  assert.equal((await inspect(client)).items.length, 6);
  for (const params of [{ id: "../../bad" }, { id: "unknown" }, { allowHost: false }, { confirmed: false },
    { path: "/another" }, { action: "enable" }])
    await assert.rejects(applyExtension(client, { ...allow, ...params }));
  assert.deepEqual(actions, []);
  const result = await applyExtension(client, allow);
  assert.equal(result.items[0].state, "running");
  assert.deepEqual(actions, ["pluginsEnabled true", "install bot-memory"]);
  await assert.rejects(applyExtension(client, allow), /changed/);
  const change = (action: string, id = allow.id) => applyExtension(client, { ...allow, action, id, allowHost: false });
  await assert.rejects(change("turn-off", ""));
  plugins.get(allow.id)!.status = "failed";
  assert.equal((await change("reload")).items[0].state, "running");
  assert.equal((await change("disable")).canDisable, true);
  assert.equal((await change("enable")).items[0].state, "running");
  await change("disable");
  assert.equal((await change("turn-off", "")).enabled, false);
  assert.deepEqual(actions.slice(2), ["reload bot-memory", "disable bot-memory", "enable bot-memory", "disable bot-memory", "pluginsEnabled false"]);
});

test("existing directory, git, required or other enabled plugins cannot be replaced or started implicitly", async () => {
  const { client, actions, plugins } = fake();
  plugins.set("different", { id: "different", path: "/external", enabled: true, status: "disabled" });
  await assert.rejects(applyExtension(client, allow));
  assert.deepEqual(actions, []);
  plugins.clear();
  await applyExtension(client, allow);
  const own = { ...plugins.get(allow.id)! };
  for (const patch of [{ path: "/elsewhere" }, { source: "git" as const }, { required: true }]) {
    plugins.set(allow.id, { ...own, ...patch });
    assert.equal((await inspect(client)).items[0].state, "external");
    await assert.rejects(applyExtension(client, { ...allow, action: "disable", allowHost: false }));
  }
  assert.equal(actions.length, 2);
});

test("the native server protects plugin RPCs and verifies each change with the private fake daemon", async t => {
  const data = await mkdtemp(join(tmpdir(), "kiteford extension api "));
  const previous = { env: { ...process.env }, cwd: process.cwd() };
  t.after(async () => { process.env = previous.env; process.chdir(previous.cwd); await rm(data, { recursive: true, force: true }); });
  await writeFile(join(data, "index.html"), "<html><head></head></html>");
  process.env.PASEO_COMMAND_CLI = "/usr/bin/false";
  process.env.PASEO_COMMAND_PR_LABELS = "off";
  const config = validateNativeConfig({ PASEO_COMMAND_DATA: data, PASEO_NATIVE_UI: data,
    PASEO_NATIVE_HEADLESS: "1", PASEO_NATIVE_PORT: "0" });
  const { client, actions } = fake();
  let running = false;
  const runtime = new BundledDaemon(data, async args => {
    if (args[0] === "daemon") running = true;
    return JSON.stringify({ desktopManaged: false, configuredListen: "127.0.0.1:0",
      localDaemon: running ? "running" : "stopped", listen: running ? "127.0.0.1:50003" : null, pid: running ? 123 : null });
  });
  const mock = { ...client, connect: async () => {}, close: async () => {}, isConnected: true };
  const helper = await startNativeHelper(config, { runtime, connect: (() => mock) as never });
  t.after(() => helper.close());
  await runtime.start();
  const state = await (await fetch(helper.origin + "/__native/runtime")).json();
  assert.match(state.command, /bin\/kiteford' cli status --json$/);
  const endpoint = helper.origin + "/__native/extensions";
  const post = (headers: Record<string, string>, body = allow) => fetch(endpoint, {
    method: "POST", headers, body: JSON.stringify(body),
  });
  const headers = { "Content-Type": "application/json", Origin: helper.origin };
  assert.equal((await fetch(endpoint)).status, 200);
  assert.equal((await post({})).status, 403);
  assert.equal((await post({ ...headers, Origin: "https://example.org" })).status, 403);
  assert.equal((await post({ ...headers, "X-Forwarded-For": "100.64.0.2" })).status, 403);
  assert.equal((await post({ ...headers, "Content-Type": "text/plain" })).status, 403);
  assert.equal((await post(headers, { ...allow, confirmed: false })).status, 409);
  assert.deepEqual(actions, []);
  assert.equal((await post(headers)).status, 200);
  assert.deepEqual(actions, ["pluginsEnabled true", "install bot-memory"]);
  assert.equal((await post(headers)).status, 409);
});
