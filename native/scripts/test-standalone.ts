/** Exercise the real packaged CLI, a simulated first boot and the official
 * WebSocket SDK. There is no daemon worker in this disposable copy, and
 * neither the user's Paseo home nor a development server is involved. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { constants, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { bundledProcess, BundledDaemon } from "../../web/server/runtime";
import { daemon, release } from "../../web/server/daemon";

const res = resolve(process.argv[2], "Contents/Resources");
const root = mkdtempSync(join(tmpdir(), "kf tests "));
const resources = join(root, "Contents", "Resources");
const data = join(root, "data");
const socket = join(root, "owner.sock");
// Run the shipping server on its own port with the already prepared fake
// home. The first API read must reach the daemon without manual setup.
async function checkServer() {
  assert.ok(existsSync(join(data, "daemon/config.json")));
  const service = spawn(join(resources, "node/node"), [join(resources, "server/server.mjs")], {
    env: {
      HOME: root, PATH: "/usr/bin:/bin", KITEFORD_TEST_ROOT: root, PASEO_COMMAND_DATA: data,
      PASEO_NATIVE_PORT: "0", PASEO_NATIVE_HEADLESS: "1", PASEO_NATIVE_UI: join(resources, "ui"),
      PASEO_COMMAND_PR_LABELS: "off", PASEO_COMMAND_AGY_USAGE: "off", PASEO_COMMAND_AUTOMATIC_NAMES: "off",
    },
    cwd: root, stdio: ["ignore", "pipe", "inherit"], timeout: 25000,
  });
  const exited = once(service, "exit");
  try {
    let origin = "";
    for await (const line of createInterface({ input: service.stdout })) {
      if (!line.startsWith("{")) continue;
      const info = JSON.parse(line);
      if (info.event === "ready") { origin = info.origin; break; }
    }
    assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
    assert.ok(!["4310", "4321"].includes(new URL(origin).port));
    const read = async (path: string) => {
      const response = await fetch(origin + path, { signal: AbortSignal.timeout(9000) });
      const value = await response.json();
      assert.ok(response.ok, path + " " + JSON.stringify(value));
      return value;
    };
    const html = await (await fetch(origin)).text();
    assert.match(html, /kiteford-runtime/);
    assert.match(html, /Kiteford/);
    assert.equal((await read("/__native/health")).pid, service.pid);
    assert.equal((await read("/api/status")).connectedDaemon, "reachable");
    assert.equal((await read("/__native/runtime")).managed, true);
    assert.equal((await read("/api/projects"))[0]?.name, "Sample project");
    assert.deepEqual(await read("/api/agents"), []);
  } finally {
    service.kill("SIGTERM");
    const [code] = await exited;
    assert.equal(code, 0);
  }
}

let launching = false;
try {
  assert.ok(Buffer.byteLength(socket) <= 103, "Use a shorter temporary directory for Unix sockets.");
  const packageRoot = join(resources, "daemon/node_modules/@getpaseo/server");
  const script = join(packageRoot, "dist/scripts/supervisor-entrypoint.js");
  const clone = { recursive: true, mode: constants.COPYFILE_FICLONE };
  mkdirSync(join(resources, "bin"), { recursive: true });
  cpSync(join(res, "bin/paseo"), join(resources, "bin/paseo"));
  cpSync(join(res, "node"), join(resources, "node"), clone);
  cpSync(join(res, "daemon"), join(resources, "daemon"), {
    ...clone,
    filter: path => !/\/(supervisor-entrypoint|daemon-worker)\.(js|ts)$/.test(path),
  });
  assert.ok(!existsSync(script) && !existsSync(join(packageRoot, "dist/server/server/daemon-worker.js")));
  const fake = readFileSync(fileURLToPath(new URL("./fixtures/supervisor.mjs", import.meta.url)));
  writeFileSync(script, fake, { flag: "wx" });
  const invoke = bundledProcess(join(resources, "bin/paseo"), {
    HOME: root, PATH: "/usr/bin:/bin", KITEFORD_TEST_ROOT: root,
    PASEO_AGENT_ID: "fixture", PASEO_HOST: "ignored", PASEO_HOME: "ignored",
    PASEO_RELAY_ENABLED: "1", PASEO_LISTEN: "ignored",
  });
  const cli = async (args: string[], home?: string) => {
    if (args[0] === "daemon") {
      assert.deepEqual(args, ["daemon", "start", "--timeout", "45"]);
      assert.equal(home, join(data, "daemon"));
      assert.deepEqual(readFileSync(script), fake);
      launching = true;
    } else assert.deepEqual(args, ["status", "--json"]);
    return invoke(args, home);
  };

  const first = new BundledDaemon(data, cli);
  assert.deepEqual(await Promise.all([first.start(), first.start(), first.target()]), [socket, socket, socket]);
  assert.equal(first.status.managed, true);
  const reported = JSON.parse(await invoke(["status", "--json"], join(data, "daemon")));
  assert.equal(reported.connectedDaemon, "reachable");
  assert.equal(reported.serverId, "local-fixture");
  const connected = await daemon(await first.target());
  const status = await connected.getDaemonStatus({ timeout: 3000 });
  assert.equal(status.serverId, "local-fixture");
  assert.deepEqual(status.providers, [{ provider: "fixture", available: true }]);
  assert.match(status.listen!, /^127\.0\.0\.1:\d+$/);
  first.close();
  release(socket);

  const second = new BundledDaemon(data, cli);
  assert.equal(await second.start(), socket);
  second.close();
  for (const part of ["ui", "server"]) cpSync(join(res, part), join(resources, part), clone);
  await checkServer();
  writeFileSync(join(root, "legacy"), "omit background workspaces");
  await checkServer();
  console.log("The packaged server read projects through the SDK with and without background workspace support.");
  assert.match(readFileSync(join(root, "launches"), "utf8"), /^\d+\n$/);
  console.log("The bundled CLI started the fake supervisor once, reused its home and connected the SDK over private IPC.");
} finally {
  release(socket);
  try {
    if (launching && existsSync(join(root, "launches"))) {
      writeFileSync(join(root, "finish"), "ok");
      for (let i = 0; i < 80 && !existsSync(join(root, "finished")); i++) await pause(40);
      assert.ok(existsSync(join(root, "finished")), "Fake supervisor did not finish.");
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
}
