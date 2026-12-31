import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { mkdir, open, readFile, realpath, stat, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import { defineRpc } from "@getpaseo/plugin";
import { defineAgentTool, type AgentToolContext, type PluginServerContext } from "@getpaseo/plugin/server";
import { z } from "zod";

const pageId = z.string().regex(/^[a-f0-9]{24}$/);
const title = z.string().trim().min(1).max(120);
const page = z.object({ id: pageId, title, html: z.string().min(1) });
const source = z.object({ title: title.optional(), html: z.string().min(1).max(512_000) });
const line = z.number().int().positive().max(10_000_000);
const place = z.object({
  path: z.string().min(1).max(4096), line: line.optional(), endLine: line.optional(),
  view: z.enum(["file", "changes"]).default("file"),
});
const limit = 25 * 1024 * 1024;
const localImage = /<img\b[^>]*?\s+src\s*=\s*(["'])(\/(?!\/)[^"'\0<>]+\.(?:png|jpe?g|gif|webp))\1/gi;

async function workspaceFile(cwd: string, input: string) {
  const root = await realpath(cwd);
  const path = await realpath(resolve(cwd, input));
  const name = relative(root, path);
  if (!name || name === ".." || name.startsWith("../") || isAbsolute(name) || !(await stat(path)).isFile())
    throw new Error("Choose a file in this workspace.");
  return { path, relative: name };
}

async function inline(cwd: string, html: string) {
  let start = 0;
  let result = "";
  let count = 0;
  let room = limit - Buffer.byteLength(html);
  for (const match of html.matchAll(localImage)) {
    if (++count > 24) throw new Error("Use at most 24 workspace images.");
    const { path } = await workspaceFile(cwd, match[2].replaceAll("&amp;", "&"));
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const info = await file.stat();
      if (!info.isFile() || info.size * 4 / 3 > room) throw new Error("Use smaller images.");
      const bytes = Buffer.alloc(info.size);
      let received = 0;
      while (received < bytes.length) {
        const { bytesRead } = await file.read(bytes, received, bytes.length - received);
        if (!bytesRead) throw new Error("An image changed while reading.");
        received += bytesRead;
      }
      const mime = bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) ? "png"
        : bytes.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex")) ? "jpeg"
        : /^GIF8[79]a$/.test(bytes.toString("latin1", 0, 6)) ? "gif"
        : bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP" ? "webp" : "";
      if (!mime) throw new Error("Expected a PNG, JPEG, GIF or WebP image.");
      const data = "data:image/" + mime + ";base64," + bytes.toString("base64");
      room -= data.length;
      if (room < 0) throw new Error("Use smaller images.");
      const offset = match.index! + match[0].length - 1 - match[2].length;
      result += html.slice(start, offset) + data;
      start = offset + match[2].length;
    } finally { await file.close(); }
  }
  return result + html.slice(start);
}

export default function contribute(server: PluginServerContext) {
  const directory = join(server.dataDir, "pages");
  server.handle(defineRpc({
    name: "page.read", permissions: ["daemon.manage"], input: z.object({ id: pageId }), output: page,
  }), async ({ id }) => {
    const saved = page.parse(JSON.parse(await readFile(join(directory, id + ".json"), "utf8")));
    if (saved.id !== id || Buffer.byteLength(saved.html) > limit) throw new Error("Invalid page.");
    return saved;
  });

  server.addHook("agent.open.before", async ({ request }) => {
    if (!request.capabilities.tools || request.background || request.purpose !== "interactive") return;
    const cwd = ({ agent }: AgentToolContext) => {
      if (request.agentId !== agent.id || request.cwd !== agent.cwd || !isAbsolute(agent.cwd))
        throw new Error("This conversation has changed. Open the tool again.");
      return agent.cwd;
    };
    const tools = [
      defineAgentTool({
        name: "html_render", input: source,
        description: "Show a diagram, chart, comparison or mockup in the chat. Give a short title and a full self-contained HTML document. Use responsive widths, inline styles and scripts, var(--foreground), var(--background) and var(--border). No forms, frames, storage or local requests. Use absolute img src paths for PNG, JPEG, GIF or WebP files inside your workspace. The page runs in a sandbox.",
        async execute(input, ctx) {
          const html = await inline(cwd(ctx), input.html);
          const name = input.title || html.match(/<title>\s*([^<]+)<\/title>/i)?.[1].trim().slice(0, 120) || "Page";
          const id = randomBytes(12).toString("hex");
          const visualReply = { id, title: name };
          await mkdir(directory, { recursive: true, mode: 0o700 });
          await writeFile(join(directory, id + ".json"), JSON.stringify({ ...visualReply, html }), { flag: "wx", mode: 0o600 });
          return { text: "Published " + name + " (page " + id + ")", structuredContent: { visualReply } };
        },
      }),
      defineAgentTool({
        name: "show_in_files", input: place,
        description: "Show an existing workspace file in Kiteford at a one-based line or range. Set view to changes for its branch diff.",
        async execute(input, ctx) {
          if (input.endLine && (!input.line || input.endLine < input.line)) throw new Error("Choose a valid line range.");
          const showInFiles = { ...input, ...await workspaceFile(cwd(ctx), input.path) };
          return { text: "Opened " + showInFiles.relative, structuredContent: { showInFiles } };
        },
      }),
    ].filter(t => !request.capabilities.disabledTools.includes(t.name) && !request.tools.some(p => p.name === t.name));
    return { ...request, tools: [...request.tools, ...tools] };
  });
}
