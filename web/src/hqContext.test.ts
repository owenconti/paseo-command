import { test } from "node:test";
import assert from "node:assert/strict";
import { withProjectStatus, withoutProjectStatus } from "./hqContext";
import type { Agent } from "./types";

test("only HQ gets a project status snapshot, with no other project or transcript data", () => {
  const agent = {
    id: "lead",
    name: "HQ",
    projectId: "app",
    hq: true,
    status: "idle",
    cwd: "/private",
  } as Agent;
  const rows = [
    agent,
    { ...agent, hq: false, id: "worker", name: "Fix toolbar" },
    { ...agent, id: "foreign", projectId: "other", name: "Secret" },
  ];
  const prompt = "Who's working?";
  const message = withProjectStatus(prompt, rows, [{ agentId: "worker", kind: "question" }], "lead", "app");
  assert.match(message, /Fix toolbar.*question/);
  assert.doesNotMatch(message, /private|Secret|HQ/);
  assert.equal(withoutProjectStatus(message), prompt);
  assert.equal(withProjectStatus(prompt, rows, [], "worker", "app"), prompt);
  assert.equal(withProjectStatus(prompt, rows, [], "lead", "other"), prompt);
});

test("HQ snapshot spans linked projects across hosts with branch and PR without leaking paths", () => {
  const lead = {
    id: "lead",
    name: "HQ",
    projectId: "hub",
    hq: true,
    status: "closed",
    cwd: "/secret/hub",
  } as Agent;
  const localWorker = {
    id: "w1",
    name: "Fix toolbar",
    projectId: "diag",
    workspaceId: "ws1",
    status: "running",
    cwd: "/secret/diag",
  } as Agent;
  const remoteWorker = {
    id: "lab-1|w2",
    host: "lab-1",
    hostLabel: "diagonal-lab-1",
    name: "Speed up sync",
    projectId: "diag",
    workspaceId: "ws2",
    status: "closed",
    cwd: "/remote/secret/diag",
  } as Agent;
  const message = withProjectStatus("Status?", [lead, localWorker, remoteWorker], [], "lead", "hub", {
    monitoredKeys: new Set(["hub", "diag", "diag@lab-1"]),
    workspaces: [
      { workspaceId: "ws1", projectId: "diag", branch: "fix-toolbar", pr: { number: 42, state: "open", title: "Fix", url: "https://example.com" } },
      { workspaceId: "ws2", projectId: "diag", host: "lab-1", branch: "perf-sync" },
    ],
    projects: [
      { projectId: "hub", name: "Diagonal-HQ" },
      { projectId: "diag", name: "diagonal" },
      { projectId: "diag", host: "lab-1", name: "diagonal" },
    ],
  });
  assert.match(message, /Fix toolbar/);
  assert.match(message, /#42 \(open\)/);
  assert.match(message, /diagonal-lab-1/);
  assert.match(message, /"status":"idle"/);
  assert.doesNotMatch(message, /secret|closed/);
  assert.equal(withoutProjectStatus(message), "Status?");
});

test("a remote bot gets its default and routable online projects with host-wide running counts", () => {
  const lead = { id: "lead", host: "mini", name: "Bot", projectId: "home", hq: true, status: "idle" } as Agent;
  const rows = [
    lead,
    { ...lead, hq: false, id: "worker", projectId: "elsewhere", name: "Secret", status: "running" },
    { ...lead, hq: false, id: "gone", projectId: "home", status: "running", archived: true },
  ];
  const message = withProjectStatus("Dispatch", rows, [], "lead", "home", {
    monitoredKeys: new Set(["home@mini", "copy", "other@lab", "lost@offline"]),
    hostLabels: new Map([["mini", "macmini"], ["local", "local"], ["lab", "diagonal-lab-1"]]),
    localServerId: "studio",
    projects: [
      { projectId: "home", host: "mini", name: "App" },
      { projectId: "copy", name: "App" },
      { projectId: "other", host: "lab", name: "Linked" },
      { projectId: "unrelated", host: "lab", name: "Secret" },
      { projectId: "lost", host: "offline", name: "Offline" },
    ],
  });
  assert.doesNotMatch(message, /Secret|Offline/);
  const snapshot = JSON.parse(message.split("<paseo_hq_sessions>")[1].split("</paseo_hq_sessions>")[0]);
  assert.deepEqual(snapshot.dispatchTargets, [
    { label: "macmini", serverId: "mini", projectId: "home", project: "App", default: true, runningAgents: 1 },
    { label: "local", serverId: "studio", projectId: "copy", project: "App", default: false, runningAgents: 0 },
    { label: "diagonal-lab-1", serverId: "lab", projectId: "other", project: "Linked", default: false, runningAgents: 0 },
  ]);
});
