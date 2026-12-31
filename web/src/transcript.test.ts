import { test } from "node:test";
import assert from "node:assert/strict";
import { fromTimeline, toBlocks, parseTranscript, agentReport, eventBody, type TimelineItem } from "./transcript";

const items: TimelineItem[] = [
  { kind: "user", id: "1", text: "Inventory", messageId: "u1", seq: 1, last: 1 },
  { kind: "assistant", id: "2", text: "Each bundle ", messageId: "r1", seq: 2, last: 2 },
  { kind: "assistant", id: "3", text: "lives in two places.", messageId: "r1", seq: 3, last: 4 },
];

test("a merged reply carries its message id and its last row's position (not version)", () => {
  const entries = fromTimeline(items);
  assert.deepEqual(entries[1], {
    kind: "assistant",
    text: "Each bundle lives in two places.",
    messageId: "r1",
    seq: 3,
  });
});

test("a reply without a message id or sequence carries neither", () => {
  const entries = fromTimeline([{ kind: "assistant", id: "9", text: "Hi" }]);
  assert.deepEqual(entries, [{ kind: "assistant", text: "Hi" }]);
});

test("blocks pass the reply's message id and sequence through, keys unchanged", () => {
  const blocks = toBlocks(fromTimeline(items));
  const reply = blocks[1]!;
  assert.equal(reply.kind, "assistant");
  assert.equal((reply as { messageId?: string }).messageId, "r1");
  assert.equal((reply as { seq?: number }).seq, 3);
  assert.equal(reply.key, "assistant::Each bundle lives in two places.#1");
});

test("an agent_message result becomes the agent's report, out of the activity", () => {
  const blocks = toBlocks(
    fromTimeline([
      { kind: "tool", id: "5", name: "Bash", status: "completed", summary: "ls", detail: "" },
      {
        kind: "tool",
        id: "6",
        name: "agent_message",
        status: "completed",
        summary: "",
        detail:
          "Agent 5233e9ab-4a70 (Package release snapshot design spike) finished.\n\nServer: srv_bBKim4mfotpi\n\n<agent-response>\nPR CI is running.\n</agent-response>",
      },
    ]),
  );
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].kind, "activity");
  const { key: _key, ...report } = blocks[1];
  assert.deepEqual(report, {
    kind: "agent",
    agentId: "5233e9ab-4a70",
    title: "Package release snapshot design spike",
    verb: "finished",
    server: "srv_bBKim4mfotpi",
    text: "PR CI is running.",
  });
});

test("the spoken sender, notification and markdown lines of old logs retain their roles", () => {
  assert.deepEqual(parseTranscript([
    "[Message received] Scout", "Review this", "[Shell] cat", "[package]", "name = café", "", "", "OK",
    "[Agent finished] Agent a finished.", "<agent-response>", "All good.", "</agent-response>", "Done.",
  ], ["[package]", "name = café", "OK", "Done."]), [
    { kind: "user", from: "Scout", text: "Review this" },
    { kind: "tool", tool: "Shell", text: "cat" },
    { kind: "assistant", text: "[package]\nname = café\n\nOK" },
    { kind: "event", label: "Agent finished", text: "Agent a finished.\n<agent-response>\nAll good.\n</agent-response>" },
    { kind: "assistant", text: "Done." },
  ]);
  assert.deepEqual(eventBody("A notification\n  Body  "), { head: "A notification", body: "Body" });
  assert.deepEqual(agentReport("Agent naïve (UI (mobile)) finished.\nServer: héllo\n<agent-response>你好</agent-response>"),
    { agentId: "naïve", server: "héllo", title: "UI (mobile)", verb: "finished", text: "你好" });
});

test("streaming merges only contiguous messages and folds activity around file links and pages", () => {
  const rows = fromTimeline([
    { kind: "assistant", id: "a", text: "one", messageId: "m", seq: 0 },
    { kind: "assistant", id: "b", text: "!" },
    { kind: "assistant", id: "c", text: "two", messageId: "2" },
    { kind: "reasoning", id: "d", text: "review" },
    { kind: "tool", id: "e", name: "test", detail: "", summary: "ok", status: "completed" },
    { kind: "tool", id: "f", name: "show", detail: "", summary: "", status: "completed", files: { relative: "a", path: "/a", view: "file" } },
    { kind: "tool", id: "g", name: "page", detail: "", summary: "", status: "completed", visual: { page: "p", title: "Chart" } },
    { kind: "tool", id: "h", name: "test", detail: "", summary: "ok", status: "completed" },
  ]);
  assert.deepEqual(rows[0], { kind: "assistant", text: "one!", messageId: "m", seq: 0 });
  const blocks = toBlocks(rows);
  assert.deepEqual(blocks.map(b => b.kind), ["assistant", "assistant", "activity", "files", "visual", "activity"]);
  assert.deepEqual(blocks.slice(3).map(b => b.key), ["files:f", "visual:p", "tool:test:ok#2"]);
});
