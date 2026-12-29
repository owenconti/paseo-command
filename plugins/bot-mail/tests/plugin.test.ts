import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import contribute from "../index.server";
import { BOT, HQ, MAIL } from "../server/delivery";

test("the real hook, tools and owner RPC on a fake plugin host", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "mail-plugin-"));
  const profiles: Record<string, any> = {};
  for (const id of ["writer", "docs", "other"])
    profiles[id] = {
      id,
      title: id,
      provider: "codex",
      model: "gpt",
      workspaceId: "w",
      cwd: "/guide",
      status: "idle",
      labels: { [HQ]: "guide", [BOT]: "bot_" + id },
    };
  let hook: any,
    rpc: any,
    contract: any,
    launches = 0;
  const prompts: any[] = [];
  const api = {
    agents: {
      ref: (id: string) => ({
        timeline: {
          refetch: async () => ({ entries: [{ item: { type: "assistant_message", text: "I shipped " + id } }] }),
        },
        refresh: async () => ({ agent: profiles[id] }),
        waitForFinish: async () => ({ status: "idle", lastMessage: "Use three retries." }),
        archive: async () => {
          profiles[id].archived = true;
        },
      }),
    },
    workspaces: {
      ref: () => ({
        agents: {
          create: async (input: any) => {
            launches++;
            prompts.push(JSON.parse(input.prompt));
            assert.match(input.config.systemPrompt, /first person/);
            assert.match(input.config.systemPrompt, /No writes, network/);
            assert.deepEqual(input.config.mcpServers, {});
            assert.equal(input.config.options.sandbox_mode, "read-only");
            assert.equal(input.config.toolPolicy.unmatched, "deny");
            assert(input.background);
            profiles.worker = { id: "worker", labels: input.labels };
            return { id: "worker" };
          },
        },
      }),
    },
  };
  const server = {
    dataDir,
    host: { id: "studio" },
    paseo: api,
    addHook(name: string, fn: any) {
      assert.equal(name, "agent.open.before");
      hook = fn;
    },
    handle(c: any, fn: any) {
      contract = c;
      rpc = async (body: any) => c.output.parse(await fn(c.input.parse(body)));
    },
  };
  const cleanup = contribute(server as any);
  try {
    assert.deepEqual(contract.permissions, ["daemon.manage"]);
    const open = (labels: Record<string, string>) =>
      hook({
        request: {
          agentId: "writer",
          purpose: "interactive",
          tools: [],
          capabilities: { tools: true, appendSystemPrompt: true },
          labels,
        },
      });
    assert.equal(await open({ [MAIL]: "ticket" }), undefined);
    assert.equal(await open({ "paseo-command.handoff": "bot_writer" }), undefined);
    const {
      tools: [ask, read],
    } = await open(profiles.writer.labels);
    const caller = { agent: { id: "writer" }, paseo: api };
    await ask.execute({ thread: "docs", question: "How many retries?" }, caller);
    const [ticket] = (await rpc({ op: "list" })).tickets;
    assert.equal(ticket.state, "review");
    assert.equal(launches, 0);
    await assert.rejects(() => read.execute({ id: ticket.id }, { agent: { id: "other" } }));
    const profilesForDocs = [
      {
        host: "studio",
        thread: "docs",
        profile: {
          botId: "bot_docs",
          personality: "Be brief.",
          memories: [{ key: "retry", title: "Retries", content: "Use three retries." }],
        },
      },
    ];
    await rpc({
      op: "change",
      profiles: profilesForDocs,
      change: { id: ticket.id, revision: ticket.revision, action: "approve" },
    });
    const deadline = Date.now() + 8000;
    while (!profiles.worker?.archived && Date.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(launches, 1);
    assert(profiles.worker.archived);
    const reply = JSON.parse((await read.execute({ id: ticket.id }, caller)).text);
    assert.equal(reply.answer, "Use three retries.");
    assert.equal(reply.state, "answered");
    assert.equal(prompts[0].context.personality, "Be brief.");
    assert.equal(prompts[0].context.memories[0].content, "Use three retries.");
    assert.equal(prompts[0].context.recentTurns[0].text, "I shipped docs");
    assert.doesNotMatch(JSON.stringify(await rpc({ op: "list" })), /Be brief|I shipped/);

    const human = await rpc({
      op: "ask",
      profiles: profilesForDocs,
      request: {
        root: "mention",
        source: { host: "studio", thread: "human", name: "Human" },
        targets: [ticket.target],
        question: "What did you ship?",
      },
    });
    assert.doesNotMatch(JSON.stringify(human), /Be brief|I shipped/);
    while (launches < 2 && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(launches, 2);
    assert.equal(prompts[1].context.recentTurns[0].text, "I shipped docs");
    assert.equal(prompts[1].context.personality, "Be brief.");
  } finally {
    await cleanup();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
