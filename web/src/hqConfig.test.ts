import { test } from "node:test";
import assert from "node:assert/strict";
import { botAvatarOf, botConfigKey, botConfigOf, botIdOf, cleanAvatar, botTilingKey, isBotId, monitoredProjects, projectRepo, sanitizeHQConfig, sanitizeHQConfigs } from "./hqConfig";

test("sanitizeHQConfig validates bounds, deduplicates linkedProjects, and rejects corrupt values", () => {
  assert.equal(sanitizeHQConfig(null), null);
  assert.equal(sanitizeHQConfig([]), null);
  assert.deepEqual(
    sanitizeHQConfig({
      linkedProjects: ["prj_a", " prj_a ", "", "srv_1|prj_b", 42],
      instructions: "  Focus on tests. ",
      profile: "fast-claude",
      thinking: "high",
      mode: "plan",
    }),
    {
      linkedProjects: ["prj_a", "srv_1|prj_b"],
      instructions: "Focus on tests.",
      profile: "fast-claude",
      thinking: "high",
      mode: "plan",
    },
  );
  assert.deepEqual(sanitizeHQConfigs({ "prj_hq": { linkedProjects: ["srv_1|prj_a"] }, "": { instructions: "bad" } }), {
    prj_hq: { linkedProjects: ["srv_1|prj_a"] },
  });
});

test("monitoredProjects auto-matches same Git repo across hosts and merges explicit linkedProjects", () => {
  const projects = [
    { projectId: "prj_hq", host: undefined },
    { projectId: "prj_diag_local", host: undefined },
    { projectId: "prj_diag_remote", host: "lab-1" },
    { projectId: "prj_other", host: "lab-1" },
  ];
  const workspaces = [
    { projectId: "prj_diag_local", host: undefined, repo: "diagonal-hq/diagonal" },
    { projectId: "prj_diag_remote", host: "lab-1", repo: "Diagonal-HQ/Diagonal" },
    { projectId: "prj_other", host: "lab-1", repo: "acme/other" },
  ];
  // Auto-match across hosts when repo matches.
  assert.equal(projectRepo(projects[1], workspaces), "diagonal-hq/diagonal");
  const auto = monitoredProjects(projects[1], projects, workspaces);
  assert.deepEqual([...auto.keys].sort(), ["prj_diag_local", "prj_diag_remote@lab-1"]);
  assert.deepEqual([...auto.autoKeys], ["prj_diag_remote@lab-1"]);
  assert.deepEqual([...auto.linkedKeys], []);

  // Hub repo (no repo match of its own) explicitly linking both local and remote diagonal projects.
  const hub = monitoredProjects(projects[0], projects, workspaces, ["prj_diag_local", "prj_diag_remote@lab-1", "prj_hq"]);
  assert.deepEqual([...hub.keys].sort(), ["prj_diag_local", "prj_diag_remote@lab-1", "prj_hq"]);
  assert.deepEqual([...hub.linkedKeys].sort(), ["prj_diag_local", "prj_diag_remote@lab-1"]);
});

test("each bot keys its settings and tab bar by its own id; a bot made before bots had one keeps its project's", () => {
  assert.equal(isBotId("bot_0123456789ab"), true);
  assert.equal(isBotId("prj_app"), false);
  assert.equal(botIdOf({ botId: "bot_0123456789ab", projectId: "prj_app" }), "bot_0123456789ab");
  assert.equal(botIdOf({ projectId: "prj_app" }), "prj_app");
  assert.equal(botConfigKey(undefined, "bot_0123456789ab"), "bot_0123456789ab");
  assert.equal(botConfigKey("srv_1", "bot_0123456789ab"), "bot_0123456789ab");
  // Legacy: exactly the key every bot had (`projectKey`), so its linked projects and instructions stay.
  assert.equal(botConfigKey(undefined, "prj_app"), "prj_app");
  assert.equal(botConfigKey("srv_1", "prj_app"), "prj_app@srv_1");
  assert.equal(botTilingKey(undefined, "bot_0123456789ab"), "bot:local:bot_0123456789ab");
  assert.equal(botTilingKey("srv_1", "prj_app"), "hq:prj_app@srv_1");
  assert.notEqual(botTilingKey(undefined, "bot_aaaaaaaaaaaa"), botTilingKey(undefined, "bot_bbbbbbbbbbbb"));
});

test("a personality up to 16,000 characters survives sanitizing", () => {
  const long = "x".repeat(16000);
  assert.equal(sanitizeHQConfig({ instructions: long })?.instructions, long);
  assert.deepEqual(sanitizeHQConfig({ instructions: long + "x" }), {});
});

test("a bot's avatar: its own when saved, else drawn from its id; a recipe is checked but unknown parts are kept", () => {
  const avatar = { v: 1, seed: "bot_0123456789ab", mix: "k3", o: { top: "antenna", hue: 200.5, partOfTomorrow: "wings" } };
  assert.deepEqual(sanitizeHQConfig({ avatar })?.avatar, avatar);
  for (const bad of [null, "scout", [], {}, { v: 1, seed: "" }, { v: 1, seed: "x".repeat(201) }]) assert.equal(cleanAvatar(bad), undefined);
  assert.deepEqual(
    cleanAvatar({ v: "2", seed: "a", mix: 4, more: 1, o: { hue: NaN, top: { x: 1 }, "bad key": 1, side: "x".repeat(65), arms: 6 } }),
    { v: 1, seed: "a", o: { arms: 6 } },
  );
  assert.equal(Object.keys(cleanAvatar({ v: 1, seed: "a", o: Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`k${i}`, i])) })!.o!).length, 64);
  const configs = { "srv_1|bot_0123456789ab": { avatar } };
  assert.deepEqual(botAvatarOf(configs, { id: "t1", host: "srv_1", botId: "bot_0123456789ab", projectId: "prj_app" }), avatar);
  // Before migration only the original host sees its old entry. A global entry wins everywhere.
  const global = { ...configs, bot_0123456789ab: { avatar: { v: 1, seed: "new" }, linkedProjects: ["p"] } };
  for (const host of [undefined, "srv_1", "other"]) {
    assert.deepEqual(botConfigOf(global, host, "bot_0123456789ab"), global.bot_0123456789ab);
    assert.equal(botAvatarOf(global, { id: "t1", host, botId: "bot_0123456789ab" }).seed, "new");
  }
  assert.deepEqual(botAvatarOf(configs, { id: "t1", botId: "bot_0123456789ab", projectId: "prj_app" }), { v: 1, seed: "bot_0123456789ab" });
  assert.deepEqual(botAvatarOf({}, { id: "t1", projectId: "prj_app" }), { v: 1, seed: "prj_app" });
});
