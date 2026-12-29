import assert from "node:assert/strict";
import { test } from "node:test";
import { context } from "../server/context";
import { BOT, HQ, MAIL } from "../server/delivery";
import { selectProfile } from "../server/profile";

const target = { host: "local", thread: "docs", project: "guide", bot: "bot_docs", name: "Docs" };
const source = { host: "local", thread: "sender", name: "Sender" };
const worker = { "paseo-command.handoff": target.bot, "paseo.parent-agent-id": target.thread };
const message = (text: string, type = "assistant_message") => ({ item: { type, text } });
function row(id: string, day: number, labels = {}, workspaceId = "w", remoteUrl?: string) {
  return {
    agent: {
      id,
      title: id,
      status: "idle",
      labels,
      workspaceId,
      updatedAt: new Date(Date.UTC(2026, 1, day)).toISOString(),
    },
    project: { checkout: { remoteUrl, currentBranch: "main" } },
  };
}

function fake(entries: ReturnType<typeof row>[] = []) {
  const reads: string[] = [];
  const api = {
    agents: {
      list: async (options: any) => {
        assert.equal(options.filter.includeArchived, true);
        assert(!options.filter.excludeSubagents);
        return { entries };
      },
      ref: (id: string) => ({
        timeline: {
          refetch: async (options: any) => {
            reads.push(id);
            assert.equal(options.direction, "tail");
            return {
              entries: [
                message("older"),
                message("Result for " + id + " " + "a".repeat(500)),
                message("never include", "tool_call"),
                message("user prompt", "user_message"),
              ],
            };
          },
        },
      }),
    },
    workspaces: {
      list: async () => ({ entries: [{ id: "w", projectId: "guide", branch: "topic" }] }),
      listArchived: async () => ({ workspaces: [{ workspaceId: "gone", projectId: "guide", branch: "old" }] }),
    },
  };
  return { reads, api };
}

function run(api: any, question = "What did you do?") {
  return context({ host: { id: "local", label: "Desk" }, paseo: api }, api, target, question, source);
}

test("bot.get is scoped to the target and ranks key, title and body matches ahead of newer notes", async () => {
  const { api } = fake();
  const calls: unknown[] = [];
  const result = await run(
    {
      ...api,
      invokePluginRpc: async (...args: unknown[]) => {
        calls.push(args);
        return {
          botId: target.bot,
          personality: "Answer briefly. " + "a".repeat(5000),
          memories: [
            { key: "other", updatedAt: "2026-04", content: "unrelated" },
            { key: "retry-limit", updatedAt: "2026-01", content: "three" },
            { key: "first", updatedAt: "2026-02", title: "Retry policy", content: "password=hidden" },
            { key: "second", updatedAt: "2026-03", content: "Retry twice." },
            null,
            {},
          ],
        };
      },
    },
    "What is the RETRY limit?",
  );
  assert.deepEqual(calls, [["bot-memory", "bot.get", { botId: target.bot }]]);
  assert.equal(result.personality?.length, 2000);
  assert.deepEqual(
    result.memories?.map((m) => m.key),
    ["second", "first", "retry-limit", "other"],
  );
  assert.doesNotMatch(JSON.stringify(result), /hidden/);
  assert.equal(selectProfile({ botId: "wrong" }, target.bot, ""), undefined);
  assert.equal(selectProfile({ sharing: false }, target.bot, ""), undefined);
});

test("tail pages keep recent user and assistant text in order, without roster, reasoning, tools or attachments", async () => {
  const { api } = fake();
  const result = await run({
    ...api,
    agents: {
      ...api.agents,
      ref: () => ({
        timeline: {
          refetch: async ({ direction }: any) =>
            direction === "before"
              ? { entries: [message("previous reply")] }
              : {
                  entries: [
                    {
                      item: {
                        type: "user_message",
                        text: "Question\n<paseo_hq_sessions>\nprivate roster\n</paseo_hq_sessions>",
                        images: ["secret"],
                      },
                    },
                    message("trace", "tool_call"),
                    message("thought", "reasoning"),
                    message("Done. Bearer sensitive123 data:image/png;base64,abcdefgh"),
                  ],
                  hasOlder: true,
                  startCursor: { epoch: "x", seq: 8 },
                },
        },
      }),
    },
  });
  assert.deepEqual(result.recentTurns, [
    { role: "assistant", text: "previous reply" },
    { role: "user", text: "Question" },
    { role: "assistant", text: "Done. [redacted] [attachment]" },
  ]);
});

test("budgets include JSON escapes, favour recent turns and bound excerpt concurrency", async () => {
  const { api } = fake(Array.from({ length: 40 }, (_, i) => row("job" + i, i, worker)));
  let active = 0,
    max = 0;
  const result = await run({
    ...api,
    invokePluginRpc: async () => ({
      personality: "p".repeat(16000),
      memories: Array.from({ length: 100 }, (_, n) => ({ key: "k" + n, content: "a".repeat(8000) })),
    }),
    agents: {
      ...api.agents,
      ref: (id: string) => ({
        timeline: {
          refetch: async () => {
            if (id === target.thread)
              return { entries: Array.from({ length: 50 }, (_, i) => message(i + '"'.repeat(4000))) };
            max = Math.max(max, ++active);
            await new Promise((resolve) => setTimeout(resolve, 5));
            active--;
            return { entries: [message("a".repeat(1000))] };
          },
        },
      }),
    },
  });
  assert(max > 0 && max <= 4);
  assert.equal(result.sessions?.length, 12);
  assert(result.recentTurns?.at(-1)?.text.startsWith("49"));
  assert(JSON.stringify(result.recentTurns).length <= 12000);
  assert(JSON.stringify(result.memories).length <= 4000);
  assert(JSON.stringify(result).length <= 25000);
});

test("only dispatched or project sessions get excerpts, with their own status and branch", async () => {
  const archived = row("old project", 5, {}, "gone");
  const active = row("worker", 7, worker, "other");
  Object.assign(archived.agent, { archivedAt: "2026-02-05" });
  active.agent.status = "running";
  const { api, reads } = fake([
    row("sender", 12),
    row("child", 13, { "paseo.parent-agent-id": target.thread }),
    row("docs", 11),
    row("another bot", 10, { [HQ]: "guide", [BOT]: "bot_other" }),
    row("mail", 9, { ...worker, [MAIL]: "ticket" }),
    row("helper", 8, { "paseo-command-summary": "true" }),
    row("unrelated", 6, {}, "other"),
    archived,
    row("project", 4),
    active,
  ]);
  const { sessions } = await run(api);
  assert.deepEqual(
    sessions?.map((s) => [s.title, s.kind, s.status, s.branch]),
    [
      ["worker", "dispatched worker", "running", "main"],
      ["old project", "other project session", "archived", "old"],
      ["project", "other project session", "idle", "topic"],
    ],
  );
  assert.equal(sessions?.[0].updatedAt, active.agent.updatedAt);
  for (const s of sessions!) {
    assert(s.lastAssistant?.startsWith("Result for " + s.title));
    assert(s.lastAssistant!.length <= 320);
  }
  assert.deepEqual(reads.sort(), ["docs", "old project", "project", "worker"]);
});

test("online peers match the exact repo or worker identity, skip offline hosts and dispose late clients", async () => {
  const { api } = fake([row("docs", 5, {}, "w", "git@github.com:acme/guide.git")]);
  const peer = fake([
    row("same", 1, {}, "w", "https://github.com/acme/guide"),
    row("fork", 2, {}, "w", "https://github.com/other/guide"),
    row("linked", 3, worker, "other"),
  ]);
  const calls: string[] = [];
  let disposed = 0;
  let late!: (api: unknown) => void;
  const client = {
    ...peer.api,
    dispose: async () => {
      disposed++;
    },
  };
  const result = await run({
    ...api,
    hosts: {
      list: async () => ({
        hosts: ["remote", "slow", "offline", "local"].map((serverId) => ({
          serverId,
          label: serverId.toUpperCase(),
          enabled: true,
          status: serverId === "offline" ? "offline" : "online",
        })),
      }),
      client: async (id: string) => {
        calls.push(id);
        if (id === "slow")
          return new Promise((resolve) => {
            late = resolve;
          });
        return client;
      },
    },
  });
  assert.deepEqual(calls, ["remote", "slow"]);
  assert.equal(disposed, 1);
  late(client);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(disposed, 2);
  assert.deepEqual(
    result.sessions?.map((s) => [s.title, s.host]),
    [
      ["linked", "REMOTE"],
      ["same", "REMOTE"],
    ],
  );
  assert(!peer.reads.includes("fork"));
});

test("missing plugins and failed timelines still leave the session list available", async () => {
  const { api } = fake([row("worker", 1, worker)]);
  const result = await run({
    ...api,
    invokePluginRpc: async () => {
      throw Error("unavailable");
    },
    agents: {
      ...api.agents,
      ref: () => ({
        timeline: {
          refetch: async () => {
            throw Error("private details");
          },
        },
      }),
    },
  });
  assert.deepEqual(result.recentTurns, []);
  assert.equal(result.sessions?.[0].title, "worker");
  assert.equal(result.sessions?.[0].lastAssistant, undefined);
  assert.doesNotMatch(JSON.stringify(result), /private details|memories/);
  assert.deepEqual(await run({}), { recentTurns: [], sessions: [] });
});

test("a remote recipient reads its own profile and timeline, with worker reports from the broker", async () => {
  const broker = fake([row("my worker", 4, worker, "other"), row("other", 8)]);
  const recipient = fake([row("their project", 3)]);
  const server = { host: { id: "broker", label: "Office" }, paseo: broker.api };
  const api = { ...recipient.api, invokePluginRpc: async () => ({ botId: target.bot, personality: "Brief." }) };
  const result = await context(server as any, api as any, target, "What happened?", source);
  assert.equal(result.personality, "Brief.");
  assert.deepEqual(broker.reads, ["my worker"]);
  assert.deepEqual(recipient.reads, [target.thread, "their project"]);
  assert.equal(result.sessions[0].host, "Office");
  assert.equal(result.sessions[0].kind, "dispatched worker");
});

test("slow reads survive a second of latency and stalled excerpts share a deadline", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const { api } = fake();
  const results = run({
    ...api,
    invokePluginRpc: async () => {
      await wait(2000);
      return { personality: "Concise." };
    },
    agents: {
      list: async () => {
        await wait(2400);
        return { entries: Array.from({ length: 12 }, (_, i) => row("worker" + i, i, worker)) };
      },
      ref: (id: string) => ({
        timeline: {
          refetch: async () => {
            await wait(id === target.thread || id === "worker11" ? 1100 : 30000);
            return { entries: [message(id)] };
          },
        },
      }),
    },
  });
  for (let elapsed = 0; elapsed < 6500; elapsed += 100) {
    t.mock.timers.tick(100);
    await new Promise((resolve) => setImmediate(resolve));
  }
  const result = await results;
  assert.equal(result.personality, "Concise.");
  assert.equal(result.recentTurns[0].text, target.thread);
  assert.equal(result.sessions.length, 12);
  assert.equal(result.sessions[0].lastAssistant, "worker11");
  assert.equal(result.sessions[1].lastAssistant, undefined);
});
