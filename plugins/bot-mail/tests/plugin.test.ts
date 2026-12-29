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
  const api = {
    agents: {
      ref: (id: string) => ({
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
    await rpc({ op: "change", change: { id: ticket.id, revision: ticket.revision, action: "approve" } });
    const deadline = Date.now() + 8000;
    while (!profiles.worker?.archived && Date.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(launches, 1);
    assert(profiles.worker.archived);
    const reply = JSON.parse((await read.execute({ id: ticket.id }, caller)).text);
    assert.equal(reply.answer, "Use three retries.");
    assert.equal(reply.state, "answered");
  } finally {
    await cleanup();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
