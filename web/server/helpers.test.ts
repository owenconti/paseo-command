import { test } from "node:test";
import assert from "node:assert/strict";
import { helperCandidates, runHelper, summaryCandidates, SUMMARY_LABEL } from "./helpers";
import type { DaemonClient } from "./api/hosts";
import type { AgentRecord } from "./api/agents";

const source: AgentRecord = {
  id: "source",
  status: "running",
  provider: "codex",
  model: "main",
  workspaceId: "existing",
  cwd: "/fake/work",
  lastUserMessageAt: "2026-10-27T00:00:00Z",
};
function fake() {
  const calls: { method: string; value?: any }[] = [];
  let reply: any = {
    status: "idle",
    lastMessage: "Fixing the map tooltip",
  };
  let configs = [
    { provider: "claude", model: "haiku-custom", thinkingOptionId: "low" },
  ];
  let failArchive = false;
  const client = {
    async getDaemonConfig() {
      calls.push({ method: "config" });
      return { config: { metadataGeneration: { providers: configs } } };
    },
    async getProvidersSnapshot() {
      return { entries: [] };
    },
    async createAgent(value: any) {
      calls.push({ method: "create", value });
      return { id: "actual-helper-id" };
    },
    async waitForFinish(id: string) {
      calls.push({ method: "wait", value: id });
      return reply;
    },
    async cancelAgent(id: string) {
      calls.push({ method: "cancel", value: id });
    },
    async archiveAgent(id: string) {
      calls.push({ method: "archive", value: id });
      if (failArchive) throw Error("offline");
    },
  } as unknown as DaemonClient;
  return {
    client,
    calls,
    reply: (v: any) => (reply = v),
    configs: (v: any) => (configs = v),
    failArchive: () => (failArchive = true),
  };
}
const task = {
  title: "Test helper",
  systemPrompt: "Read only.",
  prompt: "Fix the map tooltip",
  parse: (reply: string | null) => {
    if (!reply) throw new Error("No reply");
    return reply;
  },
};
async function run(f: ReturnType<typeof fake>, helpers = new Set<string>()) {
  const candidates = await helperCandidates(f.client, source);
  return runHelper(f.client, source, candidates, helpers, task);
}

test("runs in the existing workspace on the host metadata model and archives the returned helper ID", async () => {
  const f = fake();
  const helpers = new Set<string>();
  assert.equal(await run(f, helpers), "Fixing the map tooltip");
  const create = f.calls.find((c) => c.method === "create")!.value;
  assert.equal(create.workspaceId, "existing");
  assert.equal(create.callerAgentId, source.id);
  assert.equal(create.config.provider, "claude");
  assert.equal(create.config.model, "haiku-custom");
  assert.equal(create.config.thinkingOptionId, "low");
  assert.equal(create.config.title, "Test helper");
  assert.equal(create.labels[SUMMARY_LABEL], "true");
  assert.equal(create.initialPrompt, "Fix the map tooltip");
  assert.equal(create.worktree, undefined);
  assert.deepEqual(
    f.calls.filter((c) => c.method === "wait" || c.method === "archive"),
    [
      { method: "wait", value: "actual-helper-id" },
      { method: "archive", value: "actual-helper-id" },
    ],
  );
  assert.equal(helpers.size, 0);
});
test("permission, timeout, and error responses are cleaned up and never parsed", async () => {
  for (const status of ["permission", "timeout", "error"]) {
    const f = fake();
    f.reply({ status, lastMessage: "I completed everything" });
    await assert.rejects(run(f));
    assert.equal(f.calls.filter((c) => c.method === "archive").length, 1);
    assert.equal(
      f.calls.filter((c) => c.method === "cancel").length,
      status === "error" ? 0 : 1,
    );
  }
});
test("manual fallback preserves order and stops when helper cleanup fails", async () => {
  const f = fake();
  f.configs([
    { provider: "claude", model: "one" },
    { provider: "codex", model: "two" },
  ]);
  f.reply({ status: "error", lastMessage: null });
  f.failArchive();
  await assert.rejects(run(f));
  assert.deepEqual(
    f.calls
      .filter((c) => c.method === "create")
      .map((c) => c.value.config.model),
    ["one"],
  );
});
test("an unparsable reply tries the next manual candidate", async () => {
  const f = fake();
  f.configs([
    { provider: "claude", model: "one" },
    { provider: "codex", model: "two" },
  ]);
  f.reply({ status: "idle", lastMessage: null });
  await assert.rejects(run(f));
  assert.deepEqual(
    f.calls
      .filter((c) => c.method === "create")
      .map((c) => c.value.config.model),
    ["one", "two"],
  );
  assert.equal(f.calls.filter((c) => c.method === "archive").length, 2);
});
test("Automatic matches available small models then current selection; Manual never adds defaults", () => {
  const catalog: Parameters<typeof summaryCandidates>[1] = [
    {
      provider: "claude",
      enabled: true,
      status: "ready",
      models: [{ provider: "claude", id: "claude-haiku", label: "Haiku" }],
    },
  ];
  assert.deepEqual(
    summaryCandidates([], catalog, source).map((c) => c.model),
    ["claude-haiku", "main"],
  );
  assert.deepEqual(
    summaryCandidates(
      [{ provider: "other", model: "specific" }],
      catalog,
      source,
    ),
    [{ provider: "other", model: "specific" }],
  );
});
