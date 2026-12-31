import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import WebSocket from "ws";
import { fleet, get, install, post, register, serve, until } from "../fake-daemon";
import { WORKSPACE_TERMINAL } from "../agentPrompt";
import { snapshotBytes } from "./terminals";

// Only fake daemons: install() points the app's connector at them.
const { network, local } = fleet();
const remote = register(local, network, "srv_remote", "10.0.0.9:6767");
let uninstall: () => void;
let server: Awaited<ReturnType<typeof serve>>;
before(async () => {
  uninstall = install(network);
  local.addProject({ projectId: "prj_app", path: "/home/review/code" });
  local.addWorkspace({ id: "wks_app", projectId: "prj_app", cwd: "/home/review/code" });
  remote.addProject({ projectId: "prj_far", path: "/srv/far" });
  remote.addWorkspace({ id: "wks_far", projectId: "prj_far", cwd: "/srv/far" });
  server = await serve();
});
after(async () => {
  await server?.close();
  uninstall();
  // The API keeps live connections and timers; nothing else runs here.
  setTimeout(() => process.exit(0), 50).unref();
});

/** A terminal's socket, as the macOS app opens it: same-origin, binary out. */
async function attach(terminalId: string, host = "") {
  const origin = server.url;
  const ws = new WebSocket(`${server.url.replace("http", "ws")}/api/terminal?id=${terminalId}${host ? `&host=${host}` : ""}`, {
    headers: { origin },
  });
  let received = "";
  let closed: string | null = null;
  // Every frame in order: binary ones as their text, text ones (the relay's marks) as `{type}`.
  const frames: string[] = [];
  ws.on("message", (data, binary) => {
    const text = Buffer.from(data as Buffer).toString("utf8");
    frames.push(binary ? text : `{${JSON.parse(text).type}}`);
    if (binary) received += text;
  });
  ws.on("close", (_code, reason) => (closed = String(reason)));
  await new Promise((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  return { ws, text: () => received, closed: () => closed, frames };
}

test("a workspace's terminals: listed, created in its folder, ended", async () => {
  const empty = await get("terminals?workspace=wks_app");
  assert.equal(empty.status, 200, JSON.stringify(empty.data));
  assert.deepEqual(empty.data, { cwd: "/home/review/code", terminals: [] });
  const made = await post("terminals/create", { workspace: "wks_app", rows: 30, cols: 100 });
  assert.equal(made.status, 200, JSON.stringify(made.data));
  const created = local.calls.find((c) => c.method === "createTerminal")!;
  assert.deepEqual(created.args, ["/home/review/code", { workspaceId: "wks_app", size: { rows: 30, cols: 100 } }]);
  // Named, so the workspace's agents can find the Terminal tab's shell (agentPrompt.ts).
  assert.equal(made.data.terminal.name, WORKSPACE_TERMINAL);
  const listed = await get("terminals?workspace=wks_app");
  assert.deepEqual(listed.data.terminals.map((t: { id: string }) => t.id), [made.data.terminal.id]);
  const ended = await post("terminals/kill", { id: made.data.terminal.id });
  assert.equal(ended.status, 200, JSON.stringify(ended.data));
  assert.deepEqual((await get("terminals?workspace=wks_app")).data.terminals, []);
});

test("only a workspace the fleet lists is opened, on its own host", async () => {
  assert.equal((await get("terminals?workspace=wks_none")).status, 400);
  // The remote's workspace isn't the local daemon's.
  assert.equal((await get("terminals?workspace=wks_far")).status, 400);
  const far = await get("terminals?workspace=wks_far&host=srv_remote");
  assert.equal(far.status, 200, JSON.stringify(far.data));
  assert.equal(far.data.cwd, "/srv/far");
  assert.equal((await post("terminals/create", { workspace: "wks_far", host: "srv_remote" })).status, 200);
  assert.ok(remote.calls.some((c) => c.method === "createTerminal"));
});

test("the relay replays the screen, then carries output, keys and resizes", async () => {
  const { data } = await post("terminals/create", { workspace: "wks_app" });
  const terminalId = data.terminal.id;
  local.print(terminalId, "hello\r\n$ ");
  const t = await attach(terminalId);
  await until(() => t.text().includes("hello"), 3000, "the replayed screen");
  t.ws.send(JSON.stringify({ type: "input", data: "ls\r" }));
  await until(() => t.text().endsWith("ls\r"), 3000, "the echoed keys");
  t.ws.send(JSON.stringify({ type: "resize", rows: 40, cols: 120 }));
  await until(
    () => local.terminals.get(terminalId)!.input.some((m) => m.type === "resize" && m.rows === 40 && m.cols === 120),
    3000,
    "the resize",
  );
  // Malformed messages go nowhere.
  t.ws.send("not json");
  t.ws.send(JSON.stringify({ type: "resize", rows: -1, cols: 5 }));
  // The terminal ends: its socket closes.
  await post("terminals/kill", { id: terminalId });
  await until(() => t.closed() !== null, 3000, "the socket to close");
  assert.equal(local.terminals.get(terminalId), undefined);
});

test("the relay marks its replay, and drops an answer to a query from a program that has since finished", async () => {
  const { data } = await post("terminals/create", { workspace: "wks_app" });
  const terminalId = data.terminal.id;
  local.print(terminalId, "old\x1b[c\r\n$ ");
  const t = await attach(terminalId);
  await until(() => t.frames.includes("{live}"), 3000, "the replay");
  // The replay alone sits between the marks: frame 0.
  assert.deepEqual(t.frames.slice(0, 3), ["{replay}", "$ old\x1b[c\r\n$ ", "{live}"]);
  const input = () => local.terminals.get(terminalId)!.input.filter((m) => m.type === "input").map((m) => m.data);
  // nvim asks and quits (frame 1), the shell's prompt marks follow (frame 2): an answer naming frame 1 is dropped.
  t.ws.send(JSON.stringify({ type: "input", data: "nvim\r" }));
  await until(() => t.text().includes("[nvim]"), 3000, "the fake nvim");
  t.ws.send(JSON.stringify({ type: "input", data: ":q\r" }));
  await until(() => t.text().includes("\x1b]633;A\x07$ "), 3000, "the prompt after it");
  const asked = t.frames.filter((f) => !f.startsWith("{")).findIndex((f) => f.includes("\x1b[>q"));
  t.ws.send(JSON.stringify({ type: "input", data: "\x1b[>0;276;0c", reply: asked }));
  // An answer to a query after the prompt goes, as keys do.
  t.ws.send(JSON.stringify({ type: "input", data: "queries\r" }));
  await until(() => input().includes("queries\r"), 3000, "the keys");
  const later = t.frames.filter((f) => !f.startsWith("{")).length - 1;
  t.ws.send(JSON.stringify({ type: "input", data: "\x1bP>|SwiftTerm\x1b\\", reply: later }));
  await until(() => input().some((d) => d.startsWith("\x1bP>|")), 3000, "the live answer");
  assert.deepEqual(input(), ["nvim\r", ":q\r", "queries\r", "\x1bP>|SwiftTerm\x1b\\"]);
  // Echoed with ESC as "^[", as a tty does.
  await until(() => t.text().includes("^[P>|SwiftTerm"), 3000, "the echo");
  await post("terminals/kill", { id: terminalId });
});

test("the relay refuses another origin", async () => {
  const ws = new WebSocket(`${server.url.replace("http", "ws")}/api/terminal?id=term-1`, {
    headers: { origin: "http://evil.example" },
  });
  const status = await new Promise<number>((resolve) => ws.once("unexpected-response", (_req, res) => resolve(res.statusCode!)));
  assert.equal(status, 403);
});

test("a cell snapshot becomes the bytes that draw it", () => {
  const bytes = snapshotBytes({
    scrollback: [[{ char: "a" }]],
    grid: [[{ char: "b", fg: 1, bold: true }, { char: "c", bg: 200, bgMode: 1 }]],
    cursor: { row: 0, col: 2 },
  }).toString("utf8");
  assert.ok(bytes.startsWith("\x1b[0m\x1b[2J"));
  assert.ok(bytes.includes("\x1b[0;1;31mb"), JSON.stringify(bytes));
  assert.ok(bytes.includes("\x1b[0;48;5;200mc"), JSON.stringify(bytes));
  assert.ok(bytes.endsWith("\x1b[1;3H"));
});

test("a send the daemon's gone connection refuses closes the terminal's socket, not the server", async () => {
  const made = await post("terminals/create", { workspace: "wks_app" });
  const id = made.data.terminal.id;
  const t = await attach(id);
  await until(() => t.frames.includes("{live}"), 3000, "attached");
  local.transportGone = true;
  try {
    t.ws.send(JSON.stringify({ type: "resize", rows: 50, cols: 120 }));
    await until(() => t.closed() !== null, 3000, "the socket closed");
    assert.match(t.closed()!, /Transport not connected/);
  } finally {
    local.transportGone = false;
  }
  // The server is still up.
  assert.equal((await get("terminals?workspace=wks_app")).status, 200);
});

test("chunked replay stays inside one pair of markers before live output", async () => {
  const made = await post("terminals/create", { workspace: "wks_app" });
  const id = made.data.terminal.id;
  const terminal = local.terminals.get(id)!;
  terminal.printed = "12345678";
  terminal.replayChunk = 2;
  const relay = await attach(id);
  await until(() => relay.frames.includes("{live}"), 3000, "all replay chunks");
  assert.deepEqual(relay.frames, ["{replay}", "12", "34", "56", "78", "{live}"]);
  local.print(id, "live");
  await until(() => relay.text().endsWith("live"), 3000, "live terminal");
  for (const receive of terminal.watchers) receive({ type: "exit", terminalId: id });
  await until(() => relay.closed() !== null, 3000, "exited");
  assert.equal(relay.closed(), "The terminal ended");
  await post("terminals/kill", { id });
});

test("a prompt split across output chunks still retires earlier terminal query answers", async () => {
  const made = await post("terminals/create", { workspace: "wks_app" });
  const id = made.data.terminal.id;
  const relay = await attach(id);
  await until(() => relay.frames.includes("{live}"), 3000, "initial screen");
  local.print(id, "\x1b[>q");
  local.print(id, "\x1b]63");
  local.print(id, "3;D\x07");
  await until(() => relay.text().endsWith("3;D\x07"), 3000, "split marker");
  relay.ws.send(JSON.stringify({ type: "input", data: "old reply", reply: 1 }));
  relay.ws.send(JSON.stringify({ type: "input", data: "a key" }));
  const inputs = () => local.terminals.get(id)!.input.filter(m => m.type === "input").map(m => m.data);
  await until(() => inputs().includes("a key"), 3000, "ordinary input");
  assert.deepEqual(inputs(), ["a key"]);
  await post("terminals/kill", { id });
});
