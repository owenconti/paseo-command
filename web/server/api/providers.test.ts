import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { fleet, get, install, post } from "../fake-daemon";

const { network, local } = fleet();
let uninstall: () => void;
before(() => { uninstall = install(network); });
after(() => { uninstall(); setTimeout(() => process.exit(0), 50).unref(); });

test("the local provider check refreshes cached snapshots without turning disabled providers on", async () => {
  const old = await get("providers");
  assert.equal(old.status, 200);
  assert.equal(old.data[0].status, "available");
  local.providers[0].enabled = false;
  local.providers[1].status = "ready";
  assert.equal((await get("providers")).data[0].status, "available");
  const result = await post("providers/refresh", {});
  assert.equal(result.status, 200);
  assert.equal(result.data[0].status, "disabled");
  assert.equal(result.data[1].status, "available");
  assert.deepEqual((await get("providers")).data, result.data);
  assert.equal(local.callsOf("refreshProvidersSnapshot").length, 1);
  const invalid = await post("providers/refresh", { host: "srv_other" });
  assert.equal(invalid.status, 400);
  assert.equal(local.callsOf("refreshProvidersSnapshot").length, 1);
  assert.equal(local.callsOf("patchDaemonConfig").length, 0);
});
