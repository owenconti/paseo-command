import { test } from "node:test";
import assert from "node:assert/strict";
import { access, chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { once } from "node:events";
import { WebSocketServer } from "ws";
import { join } from "node:path";
import { daemon, release } from "./daemon";
import { tmpdir } from "node:os";
import { BundledDaemon, bundledProcess } from "./runtime";
import { localStatusCommand, resolveNativeCli, startNativeHelper, validateNativeConfig } from "./native";

const directory = async (t: { after: (cb: () => Promise<void>) => void }) => {
  const root = await mkdtemp(join(tmpdir(), "kiteford tests "));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
};
const stopped = { localDaemon: "stopped", listen: null, pid: null, desktopManaged: false, configuredListen: "127.0.0.1:0" };
const running = { ...stopped, localDaemon: "running", listen: "127.0.0.1:56756", pid: 123 };
const json = JSON.stringify;

test("custom installations take priority, a fresh Mac needs only the bundled wrapper", async t => {
  const home = await directory(t);
  const bundledCli = join(home, "App Bundle", "bin", "paseo");
  await mkdir(join(home, "App Bundle", "bin"), { recursive: true });
  await writeFile(bundledCli, "#!/bin/sh\nexit 1\n", { mode: 0o700 });
  const options = { env: { PATH: "" }, applicationDirs: [], home, bundledCli };
  assert.equal(await resolveNativeCli(options), bundledCli);
  assert.equal(await resolveNativeCli({ ...options, env: { PASEO_COMMAND_CLI: "/explicit" } }), "/explicit");
  await mkdir(join(home, ".local/bin"), { recursive: true });
  const existing = join(home, ".local/bin/paseo");
  await writeFile(existing, "test", { mode: 0o700 });
  assert.equal(await resolveNativeCli(options), existing);
  assert.equal(await resolveNativeCli({ ...options, preferBundled: true }), bundledCli);
});

test("first launch starts one private loopback daemon, discovers its port and keeps its settings", async t => {
  const data = await directory(t);
  const calls: [string[], string | undefined][] = [];
  let active = false;
  const daemon = new BundledDaemon(data, async (args, home) => {
    calls.push([args, home]);
    if (args[0] === "daemon") { active = true; return "started"; }
    return json(active ? running : stopped);
  });
  assert.deepEqual(await Promise.all([daemon.start(), daemon.start(), daemon.target()]), Array(3).fill(running.listen));
  assert.deepEqual(daemon.status, { phase: "running", managed: true });
  const home = join(data, "daemon");
  assert.deepEqual(calls, [
    [["status", "--json"], undefined],
    [["status", "--json"], home],
    [["daemon", "start", "--timeout", "45"], home],
    [["status", "--json"], home],
  ]);
  const file = join(home, "config.json");
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  assert.deepEqual(JSON.parse(await readFile(file, "utf8")), { daemon: { listen: "127.0.0.1:0", relay: { enabled: false } } });
  await writeFile(file, '{"custom":true}');
  await daemon.start();
  assert.equal(await readFile(file, "utf8"), '{"custom":true}');
  assert.equal(calls.filter(([args]) => args[0] === "daemon").length, 1);
  active = false;
  await assert.rejects(daemon.target(), /offline/);
  assert.equal(calls.filter(([args]) => args[0] === "daemon").length, 1);
});

test("a live standard daemon works even without its desktop or CLI installed", async t => {
  const data = await directory(t);
  const daemon = new BundledDaemon(data, async (args, home) => {
    assert.deepEqual(args, ["status", "--json"]);
    assert.equal(home, undefined);
    return json(running);
  });
  assert.equal(await daemon.start(), running.listen);
  assert.equal(daemon.status.managed, false);
  await assert.rejects(access(join(data, "daemon")));
});

test("ambiguous, unreachable and nonlocal status never trigger a start or leak CLI output", async t => {
  const data = await directory(t);
  for (const raw of ["bad json", "{}", json({ ...stopped, desktopManaged: true }),
    json({ ...stopped, pid: 5 }), json({ ...running, listen: "other:6767" }),
    json({ ...running, localDaemon: "not_ready" }), json({ ...running, listen: "127.0.0.1:70000" })]) {
    const calls: string[] = [];
    const daemon = new BundledDaemon(data, async args => { calls.push(args[0]); return raw; });
    await assert.rejects(daemon.start(), /Could not start/);
    assert.deepEqual(calls, ["status"]);
    assert.equal(daemon.status.phase, "failed");
  }
  await assert.rejects(access(join(data, "daemon")));
});

test("closing during discovery and a launch failure never take over someone else's service", async t => {
  const data = await directory(t);
  const closed = new BundledDaemon(data, async () => { closed.close(); return json(stopped); });
  await assert.rejects(closed.start());
  await assert.rejects(access(join(data, "daemon")));
  let attempts = 0;
  const failed = new BundledDaemon(data, async args => {
    if (args[0] === "daemon") { attempts++; throw new Error("private log data"); }
    return json(attempts ? running : stopped);
  });
  await assert.rejects(failed.start(), error => !String(error).includes("private log data"));
  assert.equal(failed.status.phase, "failed");
  assert.equal(await failed.start(), running.listen);
  assert.equal(attempts, 1);
});

test("the bundled CLI runs with the selected home and no inherited host or agent identity", async t => {
  const data = await directory(t);
  const cli = join(data, "fake cli");
  await writeFile(cli, '#!/bin/sh\nprintf "%s;%s;%s;%s" "$PASEO_HOME" "$PASEO_AGENT_ID" "$PASEO_HOST" "$1"\n', { mode: 0o700 });
  const invoke = bundledProcess(cli, { PASEO_AGENT_ID: "old", PASEO_HOME: "old", PASEO_HOST: "remote" });
  assert.equal(await invoke(["status"], data), data + ";;;status");
});

test("the native server starts only after binding, reports health and requires a local JSON retry", async t => {
  const data = await directory(t);
  const previous = { cwd: process.cwd(), env: { ...process.env } };
  t.after(async () => { process.chdir(previous.cwd); process.env = previous.env; });
  await writeFile(join(data, "index.html"), "<html><head></head></html>");
  process.env.PASEO_COMMAND_CLI = "/usr/bin/false";
  process.env.PASEO_COMMAND_PR_LABELS = "off";
  const config = validateNativeConfig({ PASEO_COMMAND_DATA: data, PASEO_NATIVE_UI: data,
    PASEO_NATIVE_HEADLESS: "1", PASEO_NATIVE_PORT: "0" });
  let probes = 0;
  const runtime = new BundledDaemon(data, async () => { probes++; return json(running); });
  const connect = (async () => { throw new Error("fake daemon"); }) as never;
  const helper = await startNativeHelper(config, { runtime, connect });
  t.after(async () => { await helper.close(); });
  const url = helper.origin + "/__native/runtime";
  assert.ok((await (await fetch(helper.origin)).text()).includes("kiteford-runtime"));
  const state = await (await fetch(url)).json();
  assert.deepEqual(state, { phase: "running", managed: false, retry: true });
  assert.equal((await fetch(helper.origin + "/__native/extensions")).status, 409);
  assert.equal((await fetch(url, { method: "POST" })).status, 403);
  assert.equal((await fetch(url, { method: "POST", headers: { Origin: "https://example.org" } })).status, 403);
  assert.equal((await fetch(url, { method: "POST", headers: { Origin: helper.origin, "Content-Type": "application/json" } })).status, 200);
  assert.ok(probes > 0);
  let otherProbes = 0;
  const other = new BundledDaemon(data, async () => { otherProbes++; return json(stopped); });
  await assert.rejects(startNativeHelper({ ...config, port: Number(new URL(url).port) }, { runtime: other, connect }), /EADDRINUSE/);
  assert.equal(otherProbes, 0);
});

test("the status command quotes an app path as one shell argument", () => {
  assert.equal(localStatusCommand("/Applications/Owner's Mac/Kiteford.app/Contents/Resources/bin/kiteford"),
    "'/Applications/Owner'\\''s Mac/Kiteford.app/Contents/Resources/bin/kiteford' cli status --json");
});

test("the real SDK speaks to a fake daemon over the app home’s private socket", async t => {
  const data = await directory(t);
  const home = join(data, "daemon");
  await mkdir(home, { mode: 0o700 });
  await writeFile(join(home, "config.json"), "{}");
  const endpoint = join(data, "test.sock");
  const server = createServer();
  const socket = new WebSocketServer({ server });
  socket.on("connection", client => client.once("message", frame => {
    assert.equal(JSON.parse(frame.toString()).type, "hello");
    client.send(json({ type: "session", message: { type: "status",
      payload: { status: "server_info", serverId: "local-fake", version: "0.23.2" } } }));
  }));
  server.listen(endpoint);
  await once(server, "listening");
  t.after(async () => {
    release(endpoint);
    for (const client of socket.clients) client.terminate();
    socket.close();
    await new Promise<void>(done => server.close(() => done()));
  });
  await chmod(endpoint, 0o600);
  let reported = home;
  const runtime = new BundledDaemon(data, async (args, chosen) => {
    assert.deepEqual(args, ["status", "--json"]);
    assert.equal(chosen, home);
    return json({ ...running, home: reported, ownerEndpoint: endpoint });
  });
  assert.equal(await runtime.start(), endpoint);
  const client = await daemon(await runtime.target());
  assert.equal(client.getLastServerInfoMessage()?.serverId, "local-fake");
  await chmod(endpoint, 0o666);
  await assert.rejects(runtime.target(), /offline/);
  await chmod(endpoint, 0o600);
  reported = data;
  await assert.rejects(runtime.start(), /Could not start/);
});

test("a private supervisor that has not published its port is probed again, never started twice", async t => {
  const data = await directory(t);
  let count = 0;
  const runtime = new BundledDaemon(data, async (args, home) => {
    assert.deepEqual(args, ["status", "--json"]);
    if (!home) return json(stopped);
    count++;
    return json(count === 1 ? { ...stopped, pid: 42, localDaemon: "not_ready" } : running);
  });
  const start = runtime.start();
  assert.equal(await runtime.target(), running.listen);
  assert.equal(await start, running.listen);
  assert.equal(count, 2);
});

test("a private installation never adopts a socket from a standard daemon", async t => {
  const data = await directory(t);
  const runtime = new BundledDaemon(data, async () => json({
    ...running, home: data, ownerEndpoint: "/tmp/never-used.sock",
  }));
  assert.equal(await runtime.start(), running.listen);
  assert.equal(runtime.status.managed, false);
  runtime.close();
  await assert.rejects(runtime.start(), /Could not start/);
});
