import assert from "node:assert/strict";
import { after, test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { Mailbox } from "../../../plugins/bot-mail/server/mailbox";
import { Delivery, MAIL } from "../../../plugins/bot-mail/server/delivery";
import { BOT_LABEL, HQ_LABEL } from "../agentPrompt";
import { dataDir } from "../subagentArchive";
import { fakeBotMemory, fleet, get, install, post, register } from "../fake-daemon";
import { deliverMail, stopMail } from "./mail";
import { writeSettings } from "../settings";

const { network, local } = fleet();
const remote = register(local, network, "srv_test", "10.0.0.9:6767");
const restore = install(network);
after(async () => {
  await stopMail();
  restore();
  setTimeout(() => process.exit(0), 50).unref();
});
const source = { host: "srv_local", thread: "source", bot: "bot_source", project: "a", name: "Writer" };
const target = { host: "srv_test", thread: "docs", bot: "bot_docs", project: "b", name: "Docs" };
const request = { root: "request_1", source, targets: [target], question: "How many retries?" };
const ask = (q = request) => post("bot-mail", { op: "ask", broker: "", request: q });
const list = async () => (await get("bot-mail")).data.tickets;

test("a remote question is durable, isolated and never clears attention or interrupts a human thread", async () => {
  local.addAgent({ id: "source", labels: { [HQ_LABEL]: "a", [BOT_LABEL]: "bot_source" } });
  remote.addAgent({
    id: "docs",
    status: "idle",
    provider: "claude",
    cwd: "/docs",
    workspaceId: "w",
    labels: { [HQ_LABEL]: "b", [BOT_LABEL]: "bot_docs" },
  });
  remote.finishTurn("docs");
  const memory = fakeBotMemory();
  remote.plugins["bot-memory"] = memory.handler;
  memory.bots.set("bot_docs", {
    sharing: true,
    personality: "Quote sources.",
    memories: new Map([
      ["guide", { key: "guide", category: "project", title: "Upload retries", content: "See guide.md." }],
      ["private", { key: "private", category: "preference", title: "Upload retries", content: "Personal note." }],
    ]),
  });
  assert.equal((await ask()).status, 200);
  await stopMail();
  assert.equal((await ask()).status, 200);
  assert.equal((await ask({ ...request, question: "changed" })).status, 400);
  assert.equal((await ask({ ...request, root: "self", targets: [source] })).status, 400);
  assert.equal((await list()).length, 1);
  await Promise.all([deliverMail(), deliverMail()]);
  const [started] = await list();
  assert.equal(started.state, "running", JSON.stringify(started));
  const created = remote.callsOf("createAgent");
  assert.equal(created.length, 1);
  const options = created[0].args[0];
  assert.equal(options.modeId, "plan");
  assert(options.background);
  assert.equal(options.labels[MAIL], started.id);
  assert.equal(options.labels[HQ_LABEL], undefined);
  assert.equal(JSON.parse(options.initialPrompt).question, request.question);
  assert(!options.initialPrompt.includes("paseo_hq_sessions"));
  assert.match(options.initialPrompt, /See guide.md/);
  assert.doesNotMatch(options.initialPrompt, /Personal note/);
  assert(!JSON.stringify(started).includes("See guide.md"));
  remote.replies.set(started.worker, "Three. @Writer please ask again.");
  await stopMail();
  await deliverMail();
  const [answered] = await list();
  assert.equal(answered.state, "answered");
  assert.equal(answered.answer, "Three. @Writer please ask again.");
  assert(remote.agents.get("docs")!.requiresAttention);
  assert(remote.agents.get(started.worker)!.archivedAt);
  assert.equal(remote.callsOf("sendMessage").length, 0);
  assert.equal(local.callsOf("sendMessage").length, 0);
  assert.equal((await list()).length, 1);
});

test("bot requests require review and stale controls or late completions cannot change the answer", () => {
  let now = 1;
  const box = new Mailbox(DatabaseSync, join(dataDir(), "review"), () => now);
  try {
    const [t] = box.ask(request, true);
    assert.equal(t.state, "review");
    assert.equal(box.advance(t, "starting"), undefined);
    const queued = box.change({ ...t, action: "approve" })!;
    assert.throws(() => box.change({ ...t, action: "decline" }));
    const paused = box.change({ ...queued, action: "pause" })!;
    assert.equal(box.advance(queued, "starting"), undefined);
    const resumed = box.change({ ...paused, action: "resume" })!;
    const running = box.advance(resumed, "starting")!;
    assert(!box.advance(resumed, "starting"));
    box.change({ ...running, action: "cancel" });
    const stopping = box.created(t.id, "worker")!;
    assert.equal(stopping.state, "stopping");
    assert(!box.advance(running, "answered", { answer: "late" }));
    box.advance(stopping, "cancelled");
    const [q] = box.ask({ ...request, root: "manual" });
    box.change({ ...q, action: "answer", answer: "Human reply" });
    assert(!box.advance(q, "starting"));
    assert.equal(box.get(q.id)?.manual, true);
    const [old] = box.ask({ ...request, root: "expired" });
    now += 86400001;
    box.sweep();
    assert.equal(box.get(old.id)?.state, "expired");
    assert.throws(() => box.ask({ ...request, root: "duplicate", targets: [target, target] }));
  } finally {
    box.close();
  }
});

test("offline and busy delivery resumes without a new ask, stale identity and uncertain starts fail closed", async () => {
  const box = new Mailbox(DatabaseSync, join(dataDir(), "retry"));
  let launches = 0;
  const [t] = box.ask(request);
  const tick = async (status: string, bot = target.bot) => {
    const d = new Delivery(box, async () => {
      if (status === "offline") throw Error("offline");
      return {
        fetch: async () => ({
          id: target.thread,
          status,
          provider: "codex",
          workspaceId: "w",
          cwd: "/docs",
          labels: { [HQ_LABEL]: "b", [BOT_LABEL]: bot },
        }),
        start: async () => {
          launches++;
          throw Error("lost ack");
        },
        result: async () => ({ status: "idle", lastMessage: "ok" }),
        cancel: async () => {},
        archive: async () => {},
      };
    });
    await d.tick();
    d.stop();
  };
  try {
    await tick("offline");
    assert.equal(box.get(t.id)?.state, "offline");
    await tick("running");
    assert.equal(box.get(t.id)?.state, "busy");
    await tick("idle");
    await tick("idle");
    assert.equal(launches, 1);
    assert.equal(box.get(t.id)?.state, "unknown");
    const [fresh] = box.ask({ ...request, root: "next" });
    await tick("idle", "bot_changed");
    assert.equal(box.get(fresh.id)?.state, "failed");
    assert.equal(launches, 1);
  } finally {
    box.close();
  }
});

test("configured mailbox stays on its own host even after a lost reply", async () => {
  writeSettings({ botMailHost: "srv_test" });
  try {
    const before = (await list()).length;
    const body = { op: "ask", broker: "srv_test", request: { ...request, root: "shared" } };
    assert.equal((await post("bot-mail", body)).status, 400);
    assert.equal((await list()).length, before);
    assert.equal((await get("bot-mail")).data.unavailable, true);
    remote.plugins["bot-mail"] = (method, input: any) => {
      assert.equal(method, "mail.v1");
      if (input.op === "ask") assert.equal(input.request.root, "shared");
      return { version: 1, tickets: [] };
    };
    assert.equal((await post("bot-mail", body)).status, 200);
    assert.equal((await get("bot-mail")).data.unavailable, false);
    assert.equal((await list()).length, before);
  } finally {
    writeSettings({ botMailHost: "" });
    delete remote.plugins["bot-mail"];
  }
});

test("the owner forwards only a bounded recipient profile for a mention and an approved question", async () => {
  writeSettings({ botMailHost: "srv_local" });
  const received: any[] = [];
  const ticket = {
    id: "question",
    root: "review",
    source,
    target,
    question: "Why retries?",
    fromBot: true,
    state: "review",
    revision: 1,
    created: 10,
    expires: 20,
    trace: [],
  };
  local.plugins["bot-mail"] = (_method, input: any) => {
    if (input.op !== "list") received.push(input);
    return { version: 1, tickets: [ticket] };
  };
  remote.addAgent({ id: target.thread, labels: { [BOT_LABEL]: target.bot, [HQ_LABEL]: target.project } });
  const memory = fakeBotMemory();
  remote.plugins["bot-memory"] = memory.handler;
  memory.bots.set(target.bot, {
    sharing: true,
    personality: "Be brief.",
    memories: new Map([
      ["guide", { key: "guide", title: "Retry policy", content: "Retries use backoff. password=hidden" }],
    ]),
  });
  try {
    const broker = "srv_local";
    const mention = () => post("bot-mail", { op: "ask", broker, request });
    assert.equal((await mention()).status, 200);
    assert.equal(
      (await post("bot-mail", { op: "change", broker, change: { id: ticket.id, revision: 1, action: "approve" } }))
        .status,
      200,
    );
    assert.equal(received.length, 2);
    for (const input of received) {
      const [item] = input.profiles;
      assert.equal(item.thread, target.thread);
      assert.equal(item.host, target.host);
      assert.equal(item.profile.botId, target.bot);
      assert.equal(item.profile.personality, "Be brief.");
      assert.match(item.profile.memories[0].content, /backoff/);
      assert.doesNotMatch(JSON.stringify(input), /hidden/);
    }
    memory.bots.get(target.bot)!.sharing = false;
    assert.equal((await mention()).status, 200);
    assert.deepEqual(received[2].profiles, []);
    delete remote.plugins["bot-memory"];
    assert.equal((await mention()).status, 200);
    assert.deepEqual(received[3].profiles, []);
  } finally {
    delete local.plugins["bot-mail"];
    delete remote.plugins["bot-memory"];
    writeSettings({ botMailHost: "" });
  }
});

test("a full inbox refuses excess mail and a disconnection never replays a started job", async () => {
  const box = new Mailbox(DatabaseSync, join(dataDir(), "capacity"));
  try {
    const asks = Array.from({ length: 8 }, (_, i) => box.ask({ ...request, root: "pending" + i })[0]);
    assert.throws(() => box.ask({ ...request, root: "oneMore" }), /inbox is full/);
    const claimed = box.advance(asks[0], "starting")!;
    assert(!box.advance(asks[1], "starting"), "one responder per bot");
    const created = box.created(claimed.id, "worker")!;
    const stopping = box.change({ ...created, action: "cancel" })!;
    assert.equal(stopping.state, "stopping");
    const calls: string[] = [];
    const d = new Delivery(box, async () => ({
      fetch: async () => ({ id: "worker", labels: { [MAIL]: claimed.id } }),
      start: async () => {
        throw Error("unexpected start");
      },
      cancel: async (id) => {
        calls.push("cancel " + id);
      },
      archive: async (id) => {
        calls.push("archive " + id);
      },
      result: async () => ({ status: "idle", lastMessage: "late" }),
    }));
    await d.tick();
    d.stop();
    assert.deepEqual(calls, ["cancel worker", "archive worker"]);
    assert.equal(box.get(claimed.id)?.state, "cancelled");
    assert(!box.advance(created, "answered", { answer: "late" }));
  } finally {
    box.close();
  }
});

test("changing the broker requires a working plugin and preserves other settings", async () => {
  writeSettings({ custom: true, botMailHost: "" });
  const configure = () => post("bot-mail", { op: "configure", broker: "", next: "srv_test" });
  assert.equal((await configure()).status, 400);
  assert.equal((await get("bot-mail")).data.broker, "");
  remote.plugins["bot-mail"] = () => ({ version: 1, tickets: [] });
  try {
    assert.equal((await configure()).status, 200);
    assert.equal((await get("bot-mail")).data.broker, "srv_test");
    assert.equal((await configure()).status, 400);
    assert.equal((await ask()).status, 400, "old clients cannot switch brokers implicitly");
    assert.equal((await post("bot-mail", { op: "configure", broker: "srv_test", next: "" })).status, 200);
    assert.equal((await import("../settings")).readSettings()?.custom, true);
  } finally {
    delete remote.plugins["bot-mail"];
  }
});
