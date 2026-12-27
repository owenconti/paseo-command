import assert from "node:assert/strict";
import { test } from "node:test";
import type { State } from "../model/fleet";
import { hiddenBots, isBotHidden, setBotHidden, shownBots, toggleBotHidden } from "./hiddenBots";

const bot = (id: string, state: State) => ({ key: `k-${id}`, id, state });
const idOf = (b: { id: string }) => b.id;
const keys = (r: ReturnType<typeof shownBots<ReturnType<typeof bot>>>) => r.shown.map((s) => `${s.bot.id}${s.hidden ? "~" : ""}`);

test("hidden bots tuck away unless active, open, searched for or revealed", () => {
  const bots = [bot("a", "idle"), bot("b", "idle"), bot("c", "offline")];
  assert.deepEqual(keys(shownBots(bots, idOf, [], {})), ["a", "b", "c"]);
  const none = shownBots(bots, idOf, ["b", "c"], {});
  assert.deepEqual(keys(none), ["a"]);
  assert.equal(none.tucked, 2);
  // Revealed: shown in place, dimmed.
  assert.deepEqual(keys(shownBots(bots, idOf, ["b", "c"], { reveal: true })), ["a", "b~", "c~"]);
  // Searching: every matched bot, the tucked ones dimmed.
  assert.deepEqual(keys(shownBots(bots, idOf, ["b"], { searching: true })), ["a", "b~", "c"]);
  // Open: shown as usual.
  assert.deepEqual(keys(shownBots(bots, idOf, ["b"], { selected: "k-b" })), ["a", "b", "c"]);
  for (const state of ["running", "done", "approval", "question", "asking", "failed"] as State[]) {
    const r = shownBots([bot("x", state)], idOf, ["x"], {});
    assert.deepEqual(keys(r), ["x"], state);
    assert.equal(r.tucked, 0);
  }
  // A bot without an id can't be hidden.
  assert.deepEqual(shownBots([{ key: "k", state: "idle" as State }], () => undefined, ["k"], {}).shown.length, 1);
});

test("the store keeps ids once, and toggles", () => {
  const was = [...hiddenBots()];
  setBotHidden("t1", true);
  setBotHidden("t1", true);
  assert.equal(hiddenBots().filter((x) => x === "t1").length, 1);
  assert.ok(isBotHidden("t1"));
  toggleBotHidden("t1");
  assert.ok(!isBotHidden("t1"));
  assert.deepEqual([...hiddenBots()], was);
});
