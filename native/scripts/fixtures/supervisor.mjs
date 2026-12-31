// This file replaces the supervisor in a test-only copy of the runtime.
// It answers status over a disposable socket. No agent or provider exists.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { appendFileSync, chmodSync, existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { WebSocketServer } from "ws";
import { acquirePidLock, releasePidLock, updatePidLock } from "../server/server/pid-lock.js";

const root = process.env.KITEFORD_TEST_ROOT;
assert.ok(root && realpathSync(root) === realpathSync(process.env.HOME));
const home = join(root, "data", "daemon");
assert.equal(realpathSync(home), realpathSync(process.env.PASEO_HOME));
assert.equal(realpathSync(home), process.cwd());
assert.equal(process.env.PASEO_AGENT_ID, undefined);
assert.equal(process.env.PASEO_HOST, undefined);
assert.equal(process.env.PASEO_LISTEN, undefined);
assert.equal(process.env.PASEO_RELAY_ENABLED, undefined);
assert.deepEqual(JSON.parse(readFileSync(join(home, "config.json"), "utf8")), {
  daemon: { listen: "127.0.0.1:0", relay: { enabled: false } },
});
appendFileSync(join(root, "launches"), process.pid + "\n");
const endpoint = join(root, "owner.sock");
const tcp = createServer();
const ipc = createServer();
const sockets = new WebSocketServer({ server: ipc });
const serverId = "local-fixture";
const version = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).version;
await acquirePidLock(home, null);
try {
  tcp.listen(0, "127.0.0.1");
  await once(tcp, "listening");
  const listen = "127.0.0.1:" + tcp.address().port;
  ipc.listen(endpoint);
  await once(ipc, "listening");
  chmodSync(endpoint, 0o600);
  let subscription = 0;
  const pageInfo = { nextCursor: null, prevCursor: null, hasMore: false, totalCount: 0 };
  const project = { projectId: "prj_example", projectDisplayName: "Sample project", projectRootPath: root, projectKind: "git" };
  sockets.on("connection", client => {
    const modern = !existsSync(join(root, "legacy"));
    const sync = modern ? {
      sync: { generation: "fixture", headSeq: 1, mode: "snapshot", removals: [] },
    } : {};
    const send = message => client.send(JSON.stringify({ type: "session", message }));
    client.on("message", raw => {
      const frame = JSON.parse(raw.toString());
      if (frame.type === "hello") {
        send({ type: "status", payload: {
          status: "server_info", version, serverId, hostname: "fixture",
          features: { daemonStatusRpc: true, workspaceMultiplicity: true, ownedSubscriptions: true,
            ...(modern ? { backgroundWorkspaces: true, directorySync: true } : {}) },
        } });
      } else if (frame.message?.type === "project.list.request") {
        send({ type: "project.list.response", payload: { requestId: frame.message.requestId, projects: [project], ...sync } });
      } else if (["fetch_agents_request", "fetch_workspaces_request"].includes(frame.message?.type)) {
        const { type, requestId, subscribe, includeBackground, filter } = frame.message;
        if (type === "fetch_agents_request") {
          assert.equal(!!(includeBackground || filter?.includeBackground), modern);
        }
        send({ type: type.replace("_request", "_response"), payload: {
          requestId, entries: [], pageInfo, ...sync,
          ...(subscribe ? { subscriptionId: "sub-" + (++subscription) } : {}),
        } });
      } else if (frame.message?.type === "daemon.get_status.request") {
        send({ type: "daemon.get_status.response", payload: {
          requestId: frame.message.requestId, serverId, version, pid: process.pid, nodePath: process.execPath,
          listen, providers: [{ provider: "fixture", available: true }],
        } });
      }
    });
  });
  await updatePidLock(home, { listen, serverId, ownerEndpoint: endpoint });
  const deadline = Date.now() + 60000;
  while (existsSync(root) && !existsSync(join(root, "finish")) && Date.now() < deadline) await pause(40);
} finally {
  for (const client of sockets.clients) client.terminate();
  sockets.close();
  tcp.close();
  ipc.close();
  await releasePidLock(home);
  if (existsSync(root)) writeFileSync(join(root, "finished"), "ok");
}
