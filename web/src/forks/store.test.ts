import assert from "node:assert/strict";
import { test } from "node:test";
import { addForkDraftQuote, clearForkDraft, getForkDraft, removeForkDraftQuote } from "./store";

test("one thread draft keeps distinct pieces in order and ignores repeat picks", (t) => {
  const agent = "a1";
  t.after(() => clearForkDraft(agent));
  const first = { replyKey: "r1", text: "First", start: 0, end: 5 };
  const second = { replyKey: "r2", text: "Second", start: 0, end: 6 };
  addForkDraftQuote(agent, first, { messageId: "r1" });
  addForkDraftQuote(agent, second, { messageId: "r2" });
  addForkDraftQuote(agent, { ...first }, { messageId: "r2" });
  assert.deepEqual(getForkDraft(agent).quotes, [first, second]);
  assert.deepEqual(getForkDraft(agent).boundary, { messageId: "r2" });

  removeForkDraftQuote(agent, 0);
  assert.deepEqual(getForkDraft(agent).quotes, [second]);
});
