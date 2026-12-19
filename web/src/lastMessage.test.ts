import assert from "node:assert/strict";
import { test } from "node:test";
import { earlierUserMessage, lastUserMessage } from "./lastMessage";

test("only the most recent user message counts, even with no text or another agent's message after it", () => {
  const user = { kind: "user", text: "", messageId: "image" } as const;
  assert.equal(lastUserMessage([
    { kind: "user", text: "Older" },
    user,
    { kind: "user", from: "Researcher", text: "Report" },
    { kind: "assistant", text: "Reply" },
  ]), user);
  assert.equal(lastUserMessage([{ kind: "assistant", text: "Reply" }]), undefined);
});

test("look back through long turns without mistaking an older update for the last prompt", async () => {
  const reads: number[] = [];
  const prompt = await earlierUserMessage({ epoch: "a", before: 900 }, async ({ before }) => {
    reads.push(before);
    return {
      epoch: "a", from: before - 300, hasOlder: true,
      items: before === 900
        ? [{ id: "1", kind: "user", text: "Old edit", seq: 1 }]
        : [{ id: "310", kind: "user", text: "Older", seq: 310 },
           { id: "311", kind: "user", text: "Last prompt", messageId: "u2", seq: 311 }],
    };
  });
  assert.deepEqual(reads, [900, 600]);
  assert.deepEqual(prompt, { text: "Last prompt", messageId: "u2" });
});

test("stop at a rewind or a page that doesn't advance", async () => {
  for (const page of [{ epoch: "b", from: 0 }, { epoch: "a", from: 20 }]) {
    const result = await earlierUserMessage({ epoch: "a", before: 20 }, async () => ({
      ...page, hasOlder: true, items: [{ id: "u", kind: "user", text: "Wrong turn" }],
    }));
    assert.equal(result, undefined);
  }
});
