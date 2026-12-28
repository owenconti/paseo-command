import { test } from "node:test";
import assert from "node:assert/strict";
import { ALIKE, difference } from "@diagonal-hq/bot-studio/distinct";
import { anotherLook, firstLook } from "./botLooks";

test("a new bot's look, and each shuffle, stand apart from the team's; a shuffle keeps whose it is", () => {
  const team = ["bot_a", "bot_b", "bot_c", "bot_d"].map((seed) => ({ v: 1, seed }));
  const first = firstLook("add-1", team);
  assert.equal(first.seed, "add-1");
  for (const other of team) assert.ok(difference(first, other) >= ALIKE);
  let n = 0;
  const next = anotherLook({ ...first, o: { hue: 10 } }, team, () => `roll${n++}`);
  assert.equal(next.seed, "add-1");
  assert.match(next.mix!, /^roll/);
  assert.equal(next.o, undefined);
  for (const other of [first, ...team]) assert.ok(difference(next, other) > 0);
  // Every roll the same as one there already: still an answer.
  assert.equal(anotherLook({ v: 1, seed: "x", mix: "same" }, [], () => "same").mix, "same");
});
