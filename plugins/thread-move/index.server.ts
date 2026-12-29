import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { defineRpc } from "@getpaseo/plugin";
import {
  defineAgentTool,
  type PluginServerContext,
} from "@getpaseo/plugin/server";
import { moveGit } from "./server/git";

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
const hash = z.string().regex(/^[0-9a-f]{40}$/);
const patch = z.object({
  head: hash,
  branch: z.string(),
  digest: z.string(),
  files: z.array(z.string()),
  staged: z.string(),
  unstaged: z.string(),
  untracked: z.array(z.string()),
  bundle: z.string().optional(),
});
const rpc = defineRpc({
  name: "move.v1",
  permissions: ["daemon.manage"],
  input: z.discriminatedUnion("op", [
    z.object({ op: z.literal("pending"), agent: id }),
    z.object({ op: z.literal("dismiss"), agent: id, token: z.string().uuid() }),
    z.object({ op: z.literal("available") }),
    z.object({ op: z.literal("history"), key: z.string().uuid() }),
    z.object({
      op: z.literal("store"),
      key: z.string().uuid(),
      history: z.string().max(1500000),
    }),
    z.object({
      op: z.literal("git"),
      workspace: id,
      repo: z.string().regex(/^[\w.-]+\/[\w.-]+$/),
      action: z.enum(["inspect", "base", "export", "import", "apply"]),
      head: hash.optional(),
      heads: z.array(hash).max(64).optional(),
      present: z.boolean().optional(),
      digest: z.string().optional(),
      branch: z.string().optional(),
      input: z
        .union([patch, patch.pick({ head: true, branch: true, bundle: true })])
        .optional(),
    }),
  ]),
  output: z.object({ value: z.unknown() }),
});

export default function contribute(server: PluginServerContext) {
  const pending = new Map<
    string,
    { token: string; target: string; at: number }
  >();
  const path = (key: string) => join(server.dataDir, key + ".json");
  server.handle(rpc, async (body, ctx) => {
    switch (body.op) {
      case "available":
        return { value: true };
      case "pending": {
        const request = pending.get(body.agent);
        return {
          value: request && Date.now() - request.at < 600000 ? request : null,
        };
      }
      case "dismiss":
        if (pending.get(body.agent)?.token === body.token)
          pending.delete(body.agent);
        return { value: true };
      case "store":
        writeFileSync(path(body.key), body.history, {
          flag: "wx",
          mode: 0o600,
        });
        return { value: true };
      case "history":
        return { value: readFileSync(path(body.key), "utf8") };
      case "git": {
        const ws = await ctx.paseo.workspaces.ref(body.workspace).refresh();
        if (
          !ws?.workspaceDirectory ||
          (body.action === "apply" && ws.workspaceKind !== "worktree")
        )
          throw Error("No matching workspace");
        if (body.input && JSON.stringify(body.input).length > 8 * 1024 * 1024)
          throw Error("Transfer too large");
        if (
          body.action === "apply" &&
          (!body.input || !("digest" in body.input))
        )
          throw Error("Missing changes.");
        return {
          value: moveGit(ws.workspaceDirectory, {
            ...body,
            input: body.input
              ? {
                  digest: "",
                  files: [],
                  staged: "",
                  unstaged: "",
                  untracked: [],
                  ...body.input,
                }
              : undefined,
          }),
        };
      }
    }
  });
  server.addHook("agent.open.before", async ({ request }) => {
    if (
      !request.capabilities.tools ||
      request.purpose === "history" ||
      request.background ||
      request.labels["paseo-command.hq"]
    )
      return;
    const move = defineAgentTool({
      name: "move_thread",
      description:
        "When the user asks to move this conversation to another machine, propose a move in Paseo Command. Use auto to pick the least busy matching host or pass the exact requested name. End the turn after proposing. Only the user can approve the transfer.",
      input: z.object({ target: z.string().trim().min(1).max(128).optional() }),
      async execute({ target }, { agent }) {
        if (agent.id !== request.agentId)
          throw Error("Only the current conversation can move.");
        for (const [key, p] of pending)
          if (Date.now() - p.at >= 600000) pending.delete(key);
        pending.set(agent.id, {
          token: randomUUID(),
          target: target || "auto",
          at: Date.now(),
        });
        return {
          text: "Move proposed. Finish this turn with a short handoff including decisions and next steps. The user must confirm in Command. Do not move files or start another agent.",
        };
      },
    });
    return {
      ...request,
      tools: [...request.tools, move],
      ...(request.capabilities.appendSystemPrompt
        ? {
            appendSystemPrompt: [
              ...(request.appendSystemPrompt ?? []),
              "If the user asks to move this thread off this machine or to another host, use move_thread once. Never perform the move yourself.",
            ],
          }
        : {}),
    };
  });
  return () => pending.clear();
}
