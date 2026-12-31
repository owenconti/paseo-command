import { test } from "node:test";
import assert from "node:assert/strict";
import { applyComplete, applyUpdate, emptyHistory, changesCursor, nextCursor, rowsOf, ticket } from "./history";

const item = (seq: number, last = seq) => ({ id: "row-" + seq, seq, last, text: "Version " + last });
test("history pages cannot resurrect a deleted row or erase a later version", () => {
  const h = emptyHistory();
  applyComplete(h, { epoch: "a", from: 5, to: 8, items: [item(5), item(6)], hasOlder: true });
  const issued = ticket(h);
  applyUpdate(h, { epoch: "a", from: 9, to: 12, remove: ["row-6"], upsert: [item(5, 12)] });
  applyComplete(h, { epoch: "a", from: 3, to: 10, items: [item(6), item(7, 10)] }, issued);
  assert.deepEqual(rowsOf(h), [item(5, 12), item(7, 10)]);
  applyComplete(h, { epoch: "a", from: 1, to: 8, items: [item(4), item(5), item(6)] }, issued);
  assert.deepEqual(rowsOf(h), [item(5, 12), item(7, 10)]);
  applyUpdate(h, { epoch: "a", from: 13, to: 13, upsert: [item(6, 13)] });
  assert.deepEqual(rowsOf(h), [item(5, 12), item(6, 13), item(7, 10)]);
});

test("a reconnect preserves the last page and asks for exactly the missing changes", () => {
  const h = emptyHistory();
  applyComplete(h, { epoch: "a", from: 5, to: 9, items: [item(7)], hasOlder: true });
  applyComplete(h, { epoch: "a", from: 15, to: 20, tail: true, items: [item(16)], hasOlder: true });
  assert.deepEqual(nextCursor(h), { epoch: "a", before: 15, gap: true });
  assert.deepEqual(changesCursor(h), { epoch: "a", after: 9, until: 14 });
  applyComplete(h, { epoch: "a", after: 9, from: 10, to: 14, items: [item(10)] }, ticket(h));
  assert.equal(changesCursor(h), undefined);
  assert.deepEqual(nextCursor(h), { epoch: "a", before: 5, gap: false });
  assert.equal(h.through, 20);
  assert.deepEqual(rowsOf(h), [item(7), item(10), item(16)]);
});

test("unavailable leaves the epoch in place and a retired epoch stays retired", () => {
  const h = emptyHistory();
  applyComplete(h, { epoch: "old", items: [item(1)], to: 1 });
  const late = ticket(h);
  applyComplete(h, { unavailable: "offline", stale: true });
  assert.equal(h.epoch, "old");
  assert.deepEqual(rowsOf(h), [item(1)]);
  applyComplete(h, { epoch: "new", items: [item(2)], to: 2 });
  assert.ok(!applyComplete(h, { epoch: "old", items: [item(1)] }, late));
  assert.ok(!applyComplete(h, { epoch: "old", items: [] }));
  assert.ok(!applyUpdate(h, { epoch: "old", remove: ["row-2"] }));
  assert.deepEqual(rowsOf(h), [item(2)]);
  assert.equal(h.unavailable, undefined);
});

test("large, duplicate and partial updates keep original row objects without copying message payloads", () => {
  const h = emptyHistory();
  const rows = Array.from({ length: 2000 }, (_, i) => item(i));
  const original = { ...rows[0], text: "🪁".repeat(100000) };
  rows[0] = original;
  applyComplete(h, { epoch: "e", from: 0, to: 1999, items: rows });
  applyUpdate(h, { epoch: "e", upsert: [item(0), item(1, 2000)] });
  assert.strictEqual(h.rows.get(original.id), original);
  assert.equal(h.rows.get("row-1")!.last, 2000);
  assert.equal(h.through, 1999);
  assert.equal(h.rows.size, rows.length);
});
