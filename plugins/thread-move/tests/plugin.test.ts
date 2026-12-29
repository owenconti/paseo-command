import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import contribute from "../index.server";

test("the agent tool can only propose for its own thread and dismissal is scoped to that proposal", async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), "move-plugin-"));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  let hook: any, rpc: any, contract: any;
  contribute({
    dataDir,
    addHook: (_: string, h: any) => (hook = h),
    handle: (c: any, h: any) => {
      rpc = h;
      contract = c;
    },
  } as any);
  assert.deepEqual(contract.permissions, ["daemon.manage"]);
  const request = {
    capabilities: { tools: true, appendSystemPrompt: true },
    tools: [],
    agentId: "thread",
    labels: {},
  };
  assert.equal(
    await hook({ request: { ...request, background: true } }),
    undefined,
  );
  const result = await hook({ request });
  assert.match(result.appendSystemPrompt[0], /move_thread/);
  const [tool] = result.tools;
  assert.equal(tool.name, "move_thread");
  await assert.rejects(tool.execute({}, { agent: { id: "other" } }));
  await tool.execute({ target: "lab" }, { agent: { id: "thread" } });
  const pending = () => rpc({ op: "pending", agent: "thread" });
  const { value } = await pending();
  assert.equal(value.target, "lab");
  assert.equal((await rpc({ op: "pending", agent: "other" })).value, null);
  await rpc({ op: "dismiss", agent: "thread", token: "old" });
  assert.ok((await pending()).value);
  await rpc({ op: "dismiss", agent: "thread", token: value.token });
  assert.equal((await pending()).value, null);
});
