import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AGENT_SYSTEM_PROMPT,
  DISPATCH_SYSTEM_PROMPT,
  ORCHESTRATED_LABEL,
  ORCHESTRATE_PROMPT,
  WORKSPACE_TERMINAL,
} from "./agentPrompt";
import { dispatchPlan } from "./api/validate";

test("new agents are told to explain the context before asking a question", () => {
  const plan = dispatchPlan(
    { projectId: "p1", prompt: "Hello", provider: "claude" },
    [{ projectId: "p1", path: "/repo" }],
    [{ provider: "claude", status: "available" }],
  );
  assert.ok(plan.agent.systemPrompt.startsWith(AGENT_SYSTEM_PROMPT));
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

test("dispatched agents orchestrate, on their own model, with labelled subagents", () => {
  const plan = dispatchPlan(
    { projectId: "p1", prompt: "Build it", provider: "claude" },
    [{ projectId: "p1", path: "/repo" }],
    [{ provider: "claude", status: "available" }],
  );
  assert.equal(plan.agent.systemPrompt, DISPATCH_SYSTEM_PROMPT);
  assert.ok(DISPATCH_SYSTEM_PROMPT.endsWith(ORCHESTRATE_PROMPT));
  assert.match(ORCHESTRATE_PROMPT, /<paseo_command_orchestrate>[\s\S]*<\/paseo_command_orchestrate>$/);
  // No preset models: each agent of the run takes the session's own.
  assert.doesNotMatch(ORCHESTRATE_PROMPT, /GPT|Opus|Sonnet|gpt-|claude-/);
  assert.match(ORCHESTRATE_PROMPT, /paseo inspect "\$PASEO_AGENT_ID" --json/);
  assert.match(ORCHESTRATE_PROMPT, /--provider <Provider>\/<Model> --thinking <Thinking>/);
  // Every agent of the run is marked so the fleet nests it under its parent.
  assert.ok(ORCHESTRATE_PROMPT.includes(`paseo run --label ${ORCHESTRATED_LABEL}=true`));
  assert.ok(ORCHESTRATE_PROMPT.includes(`{"${ORCHESTRATED_LABEL}": "true"}`));
  assert.doesNotMatch(ORCHESTRATE_PROMPT, /\$\{/);
});

test("forks don't orchestrate", () => {
  assert.ok(!AGENT_SYSTEM_PROMPT.includes("paseo_command_orchestrate"));
});
