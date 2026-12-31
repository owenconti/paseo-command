import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { ApiError } from "./api";
import type { Agent } from "./types";
import {
  ATTEMPTS, GRACE, PendingReceiptError, QueueRunner, enqueue, readQueue,
  type RunnerDeps,
} from "./queue";

const storage = new Map<string, string>();
const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
beforeEach(() => {
  storage.clear();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  });
});
afterEach(() => {
  if (previous) Object.defineProperty(globalThis, "localStorage", previous);
  else Reflect.deleteProperty(globalThis, "localStorage");
});

function harness(id: string, extra: Partial<RunnerDeps> = {}) {
  const agent = { id, name: "Helper", status: "idle" } as Agent;
  const sent: string[] = [];
  let now = 20000;
  const runner = new QueueRunner({
    now: () => now,
    delivered: async () => false,
    post: async (_, message) => { sent.push(message.text); },
    ...extra,
  });
  const tick = (status = "idle") => runner.tick([{ ...agent, status }], a => a.status === "idle");
  return { runner, agent, sent, tick, advance: (ms: number) => { now += ms; } };
}

test("each idle turn claims just one message, even with overlapping ticks", async () => {
  const h = harness("queue-turns");
  await enqueue(h.agent.id, "first", []);
  await enqueue(h.agent.id, "second", []);
  await Promise.all([h.tick(), h.tick()]);
  await h.tick();
  assert.deepEqual(h.sent, ["first"]);
  h.advance(100);
  await h.tick("running");
  await h.tick();
  assert.deepEqual(h.sent, ["first", "second"]);
});

test("a timeout checks delivery and never blindly resends an unconfirmed message", async () => {
  let attempts = 0;
  let visible = false;
  const h = harness("queue-timeout", {
    post: async () => { attempts++; throw new Error("network timeout"); },
    delivered: async () => visible,
  });
  await enqueue(h.agent.id, "check once", []);
  await h.tick();
  assert.equal(readQueue(h.agent.id)[0].uncertain, true);
  h.advance(GRACE + 1);
  await h.tick();
  h.advance(GRACE + 1);
  visible = true;
  await h.tick();
  assert.equal(readQueue(h.agent.id).length, 0);
  assert.equal(attempts, 1);
});

test("a definite pre-send refusal retries the same ID up to the limit", async () => {
  const ids: string[] = [];
  const h = harness("queue-refusal", {
    post: async (_, message) => { ids.push(message.messageId!); throw new ApiError("unavailable", 503); },
  });
  await enqueue(h.agent.id, "try again", []);
  for (let i = 0; i <= ATTEMPTS; i++) {
    h.advance(GRACE + 1);
    await h.tick();
  }
  assert.equal(ids.length, ATTEMPTS);
  assert.equal(new Set(ids).size, 1);
  assert.match(readQueue(h.agent.id)[0].error!, /unavailable/);
});

test("a pending receipt requires an explicit new send, with a new ID", async () => {
  const ids: string[] = [];
  const h = harness("queue-receipt", {
    post: async (_, message) => {
      ids.push(message.messageId!);
      if (ids.length === 1) throw new ApiError("OUTCOME_UNKNOWN", 400);
    },
  });
  await enqueue(h.agent.id, "do it", []);
  await h.tick();
  const [queued] = readQueue(h.agent.id);
  assert.equal(queued.pendingReceipt, true);
  await assert.rejects(h.runner.sendNow(h.agent, queued.id), PendingReceiptError);
  await h.runner.sendNow(h.agent, queued.id, undefined, { asNew: true });
  assert.equal(ids.length, 2);
  assert.notEqual(ids[0], ids[1]);
  assert.equal(readQueue(h.agent.id).length, 0);
});
