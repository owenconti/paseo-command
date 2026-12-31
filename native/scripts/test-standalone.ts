/** Exercise the real packaged CLI, a simulated first boot and the official
 * WebSocket SDK. There is no daemon worker in this disposable copy, and
 * neither the user's Paseo home nor a development server is involved. */
import assert from "node:assert/strict";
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
