import { test } from "node:test";
import assert from "node:assert/strict";
import {
  deleteBotEverything,
  deleteBotMemory,
  memoryOf,
  readBotMemory,
  saveBotMemory,
  saveBotPersonality,
  saveBotSharing,
  seedBotPersonality,
  type BotMemoryDeps,
} from "./botMemory";
import { fakeBotMemory } from "./fake-daemon";
import { hqConfigs, saveHQConfig } from "./settings";

const withPlugin = (host?: string) => {
  const fake = fakeBotMemory();
  const calls: { plugin: string; method: string; input: any }[] = [];
  const deps: BotMemoryDeps = {
    host,
    invoke: async (plugin, method, input) => {
      calls.push({ plugin, method, input });
      return fake.handler(method, input);
    },
  };
  return { fake, calls, deps };
};
const without: BotMemoryDeps = {
  invoke: async () => {
    throw new Error("Plugin bot-memory is not installed");
  },
};

test("the Memory tab reads, saves and deletes through the bot-memory plugin", async () => {
  const { calls, deps } = withPlugin();
  const botId = "bot_aaaaaaaaaaaa";
  assert.deepEqual(await readBotMemory(botId, deps), { available: true, personality: "", memories: [], sharing: true, remote: false });
  const saved = await saveBotPersonality(botId, { personality: "  Terse and kind.  " }, deps);
  assert.deepEqual(saved, { available: true, personality: "Terse and kind." });
  // Mirrored into settings.json, so the bot's system prompt and hosts without the plugin agree.
  assert.equal(hqConfigs()[botId]?.instructions, "Terse and kind.");

  const { memory } = await saveBotMemory(botId, { title: "Prefers pnpm", category: "preference", content: "Use pnpm." }, deps);
  assert.equal(memory.category, "preference");
  const edited = await saveBotMemory(botId, { key: memory.key, title: "Prefers pnpm", content: "Use pnpm, never npm." }, deps);
  assert.equal(edited.memory.key, memory.key);
  assert.equal(edited.memory.category, "preference");
  await saveBotMemory(botId, { title: "Ship on Fridays", content: "Never." }, deps);

  const read = await readBotMemory(botId, deps);
  assert.equal(read.personality, "Terse and kind.");
  assert.deepEqual(read.memories.map((m) => m.title), ["Ship on Fridays", "Prefers pnpm"]);
  assert.deepEqual(await deleteBotMemory(botId, memory.key, deps), { deleted: true });
  assert.equal((await readBotMemory(botId, deps)).memories.length, 1);
  assert.ok(calls.every((c) => c.plugin === "bot-memory"));
  assert.deepEqual(
    [...new Set(calls.map((c) => c.method))].sort(),
    ["bot.delete-memory", "bot.get", "bot.save-memory", "bot.set-personality"],
  );
});

test("the sessions a bot dispatches share its memory until that's switched off; an older plugin doesn't say", async () => {
  const { deps } = withPlugin();
  const botId = "bot_eeeeeeeeeeee";
  assert.deepEqual(await saveBotSharing(botId, { sharing: false }, deps), { sharing: false });
  assert.equal((await readBotMemory(botId, deps)).sharing, false);
  await assert.rejects(saveBotSharing(botId, { sharing: "no" }, deps), /Invalid sharing/);
  await assert.rejects(saveBotSharing(botId, { sharing: true }, without), /not installed/);
  const old: BotMemoryDeps = { invoke: async () => ({ personality: "", memories: [] }) };
  assert.equal("sharing" in (await readBotMemory(botId, old)), false);
  assert.equal("remote" in (await readBotMemory(botId, old)), false);
  const shared = fakeBotMemory(true);
  assert.equal((await readBotMemory(botId, { invoke: async (_, method, input) => shared.handler(method, input) })).remote, true);
  assert.equal("remote" in (await readBotMemory(botId, { invoke: async () => ({ remote: "true" }) })), false);
});

test("a host without the plugin still answers, with the personality settings.json keeps", async () => {
  const botId = "bot_bbbbbbbbbbbb";
  saveHQConfig(`srv_far|${botId}`, { instructions: "Speak like a pirate.", linkedProjects: ["p@srv_far"] });
  const read = await readBotMemory(botId, { ...without, host: "srv_far" });
  assert.equal(read.available, false);
  assert.equal(read.personality, "Speak like a pirate.");
  assert.deepEqual(read.memories, []);
  assert.match(read.error ?? "", /not installed/);

  const saved = await saveBotPersonality(botId, { personality: "Speak plainly." }, { ...without, host: "srv_far" });
  assert.equal(saved.available, false);
  assert.equal(hqConfigs()[`srv_far|${botId}`], undefined);
  assert.equal((await readBotMemory(botId, without)).personality, "Speak plainly.");
  assert.deepEqual(hqConfigs()[botId], { instructions: "Speak plainly.", linkedProjects: ["p@srv_far"] });
  await assert.rejects(saveBotMemory(botId, { title: "x", content: "y" }, without), /not installed/);
  assert.equal(await seedBotPersonality(botId, "Hi", without), false);
  assert.equal(await deleteBotEverything(botId, without), false);
});

test("a bot made before bots had their own id keeps its project's settings key", async () => {
  saveHQConfig("prj_old", { instructions: "Legacy." });
  const { deps, fake } = withPlugin();
  assert.equal((await readBotMemory("prj_old", deps)).personality, "Legacy.");
  // Only settings.json had it: the plugin has it from then on, for the bot's own tools.
  assert.equal(fake.bots.get("prj_old")?.personality, "Legacy.");
  await saveBotPersonality("prj_old", { personality: "Updated." }, deps);
  assert.equal(hqConfigs().prj_old?.instructions, "Updated.");
});

test("bad ids, keys, categories and plugin answers are refused or dropped", async () => {
  const { deps } = withPlugin();
  await assert.rejects(readBotMemory("../etc", deps), /Invalid bot id/);
  await assert.rejects(deleteBotMemory("bot_cccccccccccc", "Bad Key!", deps), /Invalid memory key/);
  await assert.rejects(saveBotMemory("bot_cccccccccccc", { title: "t", content: "c", category: "secret" }, deps), /Invalid category/);
  await assert.rejects(saveBotMemory("bot_cccccccccccc", { title: "", content: "c" }, deps), /title/);
  await assert.rejects(saveBotPersonality("bot_cccccccccccc", { personality: 5 }, deps), /Invalid personality/);
  assert.equal(memoryOf({ key: "ok", title: "" }), null);
  assert.equal(memoryOf({ key: "../x", title: "t" }), null);
  assert.equal(memoryOf({ key: "ok", title: "t", content: "c", category: "weird", createdAt: "a" })?.category, "note");
  const odd: BotMemoryDeps = { invoke: async () => ({ personality: 3, memories: [{ key: "Bad" }, { key: "fine", title: "T", content: "C" }] }) };
  const read = await readBotMemory("bot_dddddddddddd", odd);
  assert.equal(read.personality, "");
  assert.deepEqual(read.memories.map((m) => m.key), ["fine"]);
});
