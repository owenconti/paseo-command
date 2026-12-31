import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { access, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, isAbsolute, join, sep } from "node:path";
import { defineRpc } from "@getpaseo/plugin";
import { spawnProcess, type PluginHandlerContext, type PluginServerContext } from "@getpaseo/plugin/server";
import { z } from "zod";
import { Session } from "./server/session";

export const commands = {
  typescript: ["typescript-language-server", "--stdio"],
  php: ["intelephense", "--stdio"],
  python: ["pyright-langserver", "--stdio"],
  go: ["gopls"],
  rust: ["rust-analyzer"],
  css: ["vscode-css-language-server", "--stdio"],
  html: ["vscode-html-language-server", "--stdio"],
  json: ["vscode-json-language-server", "--stdio"],
  yaml: ["yaml-language-server", "--stdio"],
  lua: ["lua-language-server"],
  ruby: ["ruby-lsp"],
  swift: ["sourcekit-lsp"],
  vue: ["vue-language-server", "--stdio"],
  blood: ["blood", "lsp"],
};
const group = z.enum(Object.keys(commands) as [keyof typeof commands, ...(keyof typeof commands)[]]);
const owner = ["daemon.manage"] as const;
const session = z.string().uuid();
const positive = z.number().int().nonnegative();
const id = z.object({ session });
const poll = id.extend({ after: positive, waitMs: positive.max(20000) });
const send = id.extend({ messages: z.array(z.string().min(1).max(8 * 1024 * 1024)).max(200) });
const result = z.object({
  alive: z.boolean(), exit: z.object({ reason: z.string() }).optional(),
  messages: z.array(z.object({ seq: positive, text: z.string() })),
});

async function project(cwd: string, { paseo }: PluginHandlerContext) {
  let cursor: string | undefined;
  for (let page = 0; page < 100; page++) {
    const { entries, pageInfo } = await paseo.workspaces.list({ page: { limit: 200, cursor } });
    if (entries.some(w => !w.archivingAt && w.workspaceDirectory === cwd)) return realpath(cwd);
    if (!pageInfo.nextCursor || pageInfo.nextCursor === cursor) break;
    cursor = pageInfo.nextCursor;
  }
  throw new Error("Open an active workspace to start a language server.");
}

// No commands, arguments, shell text or PATH overrides from the page. Ignore
// relative search paths and project-local executables, including symlinks.
export async function executable(name: string, cwd: string, path = process.env.PATH ?? "") {
  const search = path.split(delimiter).filter(isAbsolute);
  // The default Blood installer does not require the user to change PATH.
  if (name === "blood") search.push(join(homedir(), ".blood", "bin"));
  const folders: string[] = [];
  let program: string | undefined;
  for (const dir of search) {
    const folder = await realpath(dir).catch(() => "");
    if (!folder || folder === cwd || folder.startsWith(cwd + sep)) continue;
    folders.push(folder);
    if (program) continue;
    const file = join(folder, name);
    try {
      const target = await realpath(file);
      if (target.startsWith(cwd + sep) || !(await stat(target)).isFile()) continue;
      await access(target, constants.X_OK);
      program = file;
    } catch { /* Keep looking on the user's PATH. */ }
  }
  if (!program) throw new Error("Install " + name + " on this Mac to use it in Files.");
  return { program, path: folders.join(delimiter) };
}

export default function contribute(server: PluginServerContext) {
  const active = new Map<string, Session>();
  function find(id: string, ctx: PluginHandlerContext) {
    const current = active.get(id);
    if (!current || current.owner !== ctx.account.id) throw new Error("This language server session has expired.");
    current.lastUse = Date.now();
    return current;
  }
  function close(key: string) {
    active.get(key)?.close();
    active.delete(key);
  }
  const reap = setInterval(() => {
    for (const [key, value] of active) if (Date.now() - value.lastUse > 90000) close(key);
  }, 30000);
  reap.unref();

  server.handle(defineRpc({
    name: "lsp.start", permissions: owner, input: z.object({ cwd: z.string().max(4096).refine(isAbsolute), group }),
    output: id.extend({ server: z.object({ name: z.string() }) }),
  }), async (input, ctx) => {
    const cwd = await project(input.cwd, ctx);
    const [name, ...args] = commands[input.group];
    const { program, path } = await executable(name, cwd);
    if (active.size >= 16) throw new Error("Close a language server session before opening another.");
    const key = randomUUID();
    const processHandle = spawnProcess(program, args, {
      cwd, stdio: "pipe", shell: false, env: { ...process.env, PATH: path },
    });
    active.set(key, new Session(ctx.account.id, processHandle));
    return { session: key, server: { name } };
  });
  server.handle(defineRpc({ name: "lsp.poll", permissions: owner, input: poll, output: result }),
    async (body, ctx) => find(body.session, ctx).poll(body.after, body.waitMs));
  server.handle(defineRpc({ name: "lsp.send", permissions: owner, input: send, output: z.object({ sent: positive }) }),
    async (body, ctx) => find(body.session, ctx).send(body.messages));
  server.handle(defineRpc({
    name: "lsp.read", permissions: owner, input: id.extend({ uri: z.string().max(8192) }), output: z.object({ text: z.string() }),
  }), async (body, ctx) => find(body.session, ctx).read(body.uri));
  server.handle(defineRpc({ name: "lsp.stop", permissions: owner, input: id, output: z.object({ stopped: z.boolean() }) }),
    async (body, ctx) => {
      find(body.session, ctx);
      close(body.session);
      return { stopped: true };
    });
  return () => {
    clearInterval(reap);
    for (const key of active.keys()) close(key);
  };
}
