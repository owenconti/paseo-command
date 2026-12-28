import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AGENT_SYSTEM_PROMPT,
  WORKSPACE_TERMINAL,
} from "./agentPrompt";
import { HANDOFF_LABEL, hqPrompt } from "./agentPrompt";
import { dispatchPlan } from "./api/validate";

test("new agents are told to explain the context before asking a question", () => {
  const plan = dispatchPlan(
    { projectId: "p1", prompt: "Hello", provider: "claude" },
    [{ projectId: "p1", path: "/repo" }],
    [{ provider: "claude", status: "available" }],
  );
  assert.equal(plan.agent.systemPrompt, AGENT_SYSTEM_PROMPT);
  assert.match(AGENT_SYSTEM_PROMPT, /visible message/);
  assert.match(AGENT_SYSTEM_PROMPT, /do not see your reasoning/);
  // Every question goes through the question tool, never plain text (Gemini asked in plain text).
  assert.match(AGENT_SYSTEM_PROMPT, /ask it with\nyour ask-question tool[\s\S]*never in plain text/);
  assert.match(AGENT_SYSTEM_PROMPT, /Ask in plain text only if you have no such tool/);
});

test("new agents are told how to answer with a visual reply", async () => {
  const { VISUAL_LANG, VISUAL_CSP } = await import("../src/visual/page");
  assert.match(AGENT_SYSTEM_PROMPT, new RegExp("```" + VISUAL_LANG + "\\n<!doctype html>"));
  // What the prompt promises is what the frame allows.
  assert.match(AGENT_SYSTEM_PROMPT, /over https/);
  assert.match(AGENT_SYSTEM_PROMPT, /If you have an html_render tool, call it/);
  assert.match(VISUAL_CSP, /script-src 'unsafe-inline' 'unsafe-eval' https:/);
  for (const name of ["--background", "--foreground", "--chart-1", "--font-mono"])
    assert.ok(AGENT_SYSTEM_PROMPT.includes(name), name);
});

test("new agents are told that the browser tabs they open are shown to the user", () => {
  assert.match(AGENT_SYSTEM_PROMPT, /<paseo_command_browser>[\s\S]*browser_new_tab[\s\S]*<\/paseo_command_browser>/);
  assert.match(AGENT_SYSTEM_PROMPT, /Without those tools, give the user the address/);
});

test("new agents are told how to find and drive the Terminal tab's shell", () => {
  assert.match(AGENT_SYSTEM_PROMPT, /<paseo_command_terminal>[\s\S]*send_terminal_keys[\s\S]*<\/paseo_command_terminal>/);
  assert.ok(AGENT_SYSTEM_PROMPT.includes(`"${WORKSPACE_TERMINAL}"`));
  assert.match(AGENT_SYSTEM_PROMPT, /rather than creating a terminal of that name/);
});

test("new agents are told to show code and changes in the Files tab with show_in_files", () => {
  assert.match(AGENT_SYSTEM_PROMPT, /<paseo_command_files>[\s\S]*show_in_files[\s\S]*"changes"[\s\S]*<\/paseo_command_files>/);
  assert.match(AGENT_SYSTEM_PROMPT, /src\/app\.ts:12/);
});

test("dispatched agents are not forced to orchestrate", () => {
  const plan = dispatchPlan(
    { projectId: "p1", prompt: "Build it", provider: "claude" },
    [{ projectId: "p1", path: "/repo" }],
    [{ provider: "claude", status: "available" }],
  );
  assert.equal(plan.agent.systemPrompt, AGENT_SYSTEM_PROMPT);
  assert.ok(!plan.agent.systemPrompt.includes("paseo_command_orchestrate"));
});

test("an agent dispatched from a bot carries which bot; any other carries no labels", () => {
  const plan = (more: object) =>
    dispatchPlan(
      { projectId: "p", prompt: "Go", provider: "claude", ...more },
      [{ projectId: "p", path: "/p" }],
      [{ provider: "claude", status: "available" }],
    ).agent;
  assert.deepEqual(plan({ bot: "bot_0123456789ab" }).labels, { [HANDOFF_LABEL]: "bot_0123456789ab" });
  assert.equal(plan({}).labels, undefined);
  assert.throws(() => plan({ bot: { id: "bot" } }));
});

test("a bot defaults to its own project and keeps the handoff on an explicit host override", () => {
  const prompt = hqPrompt("prj_home", "bot_scout", "");
  assert.match(prompt, /default to your own host and projectId "prj_home"/);
  assert.match(prompt, /Only switch when the user asks/);
  assert.match(prompt, /free host, compare runningAgents/);
  assert.match(prompt, /serverId to both create_workspace and create_agent/);
  assert.ok(prompt.includes('labels {"paseo-command.handoff":"bot_scout"}'));
});
