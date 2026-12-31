import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanName, rename, resetRenames, withRenames } from "./renames";

test("a late rename failure cannot roll back a newer edit with the same text", async t => {
  const before = globalThis.fetch;
  t.after(() => { globalThis.fetch = before; resetRenames(); });
  const responses: ((r: Response) => void)[] = [];
  globalThis.fetch = () => new Promise(resolve => responses.push(resolve));
  const target = { kind: "agent" as const, id: "one", key: "one" };
  const notices: string[] = [];
  const save = (value: string) => rename(target, value, text => notices.push(text));
  const current = () => withRenames([{ name: "old" }], "agent", () => "one")[0].name;
  const a = save("Main"), b = save("Temporary"), c = save("  Main  ");
  assert.equal(cleanName("Main   thread"), "Main thread");
  assert.equal(current(), "Main");
  responses[0](Response.json({ error: "refused" }, { status: 400 }));
  assert.equal(await a, false);
  assert.equal(current(), "Main");
  responses[1](Response.json({ name: "Temporary" }));
  responses[2](Response.json({ name: "Main" }));
  assert.equal(await b, true);
  assert.equal(await c, true);
  assert.deepEqual(notices, []);
  assert.equal(current(), "Main");
});
