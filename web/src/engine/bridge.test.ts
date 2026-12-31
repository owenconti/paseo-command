import { test } from "node:test";
import assert from "node:assert/strict";
import { botId, navigate, rank, seed, token, unread } from "../../.blood/engine";
import { modelColor, robotColor } from "../model/fleet";

test("a high-bit u32 returned through the text ABI stays unsigned, including Unicode provider IDs", () => {
  for (const key of ["", "kimi", "mistral", "droid", "grok", "🪁", "新しいモデル", "Codex"]) {
    let value = 2166136261;
    for (const c of key) value = Math.imul(value ^ c.charCodeAt(0), 16777619);
    assert.equal(seed(key), value >>> 0);
    assert.ok(modelColor(key));
    assert.ok(robotColor(key));
  }
  assert.equal(seed(""), 2166136261);
  assert.equal(botId(""), false);
  assert.equal(token(""), 0);
});

test("large queries, growing guest memory and tiny calls can be interleaved", () => {
  const entries = Array.from({ length: 2500 }, (_, i) => ({
    label: "Fix the sidebar " + i + " 🧑🏻‍💻".repeat(20), terms: "", current: false, searchable: false,
  }));
  for (let pass = 0; pass < 3; pass++) {
    assert.deepEqual(rank<number[]>({ entries, words: ["sidebar"], limit: 3 }), [0, 1, 2]);
    assert.equal(token("agent_123"), 7);
    assert.equal(unread({ child: false, viewing: false, archived: false, failed: false,
      working: false, daemon: 1, cleared: false, local: false }), true);
  }
});

test("bad requests fail without corrupting the next typed call", () => {
  assert.throws(() => rank({} as never), /Invalid Blood request/);
  const state = navigate<{ focus: number; selected: { id: string } }>({
    state: {}, event: { kind: "select", selected: { kind: "agent", id: "agent_1" } },
  });
  assert.equal(state.focus, 1);
  assert.equal(state.selected.id, "agent_1");
});
