import {
  attachments as validAttachments,
  behavior as validBehavior,
  images as validImages,
} from "../daemon";
import { AGENT_SYSTEM_PROMPT, HANDOFF_LABEL } from "../agentPrompt";
import { contract, parseName } from "../../src/engine/contracts";
import { workspaceChange, dispatch as planDispatch, token } from "../../.blood/engine";

/** A request body: a JSON object, its fields not yet validated. */
export type Body = Record<string, unknown>;

export const MAX_PROMPT = contract.maxPrompt;
export function text(v: unknown, label: string, max = 12000) {
  if (typeof v !== "string" || !v.trim() || v.length > max || v.includes("\0"))
    throw new Error(`Invalid ${label}`);
  return v.trim();
}
export function id(v: unknown) {
  const s = text(v, "identifier", 100);
  if (!(token(s) & 1))
    throw new Error("Invalid identifier");
  return s;
}
/** Model, thinking option, or run mode: e.g. claude-opus-5-5, gpt-6, codex/gpt-6. */
export function option(v: unknown, label: string) {
  const s = text(v, label, 100);
  if (!(token(s) & 2))
    throw new Error(`Invalid ${label}`);
  return s;
}
function ref(v: unknown, label: string) {
  const s = text(v, label, 150);
  if (!(token(s) & 4)) throw new Error(`Invalid ${label}`);
  return s;
}
export const present = (v: unknown) =>
  v !== undefined && v !== null && v !== "";
export function query(url: URL, max = 200) {
  const q = url.searchParams.get("q") ?? "";
  if (q.length > max || q.includes("\0")) throw new Error("Invalid query");
  return q;
}
/** A provider feature's new value: a boolean, a number or a short string. */
export function featureValue(v: unknown) {
  if (
    !["boolean", "string", "number"].includes(typeof v) ||
    (typeof v === "string" && v.length > 200)
  )
    throw new Error("Invalid feature value");
  return v;
}

type Checked = { title: string; color: string; error: string };
function checked(request: Parameters<typeof workspaceChange>[0]) {
  const change = workspaceChange<Checked>(request);
  if (change.error) throw new Error(change.error);
  return change;
}

/** Check the user's confirmation against the daemon's current directory. */
export function workspaceArchiveCommand(
  workspaceId: string,
  body: Body,
  workspaces: { workspaceId: string; cwd: string }[],
) {
  const target = id(workspaceId);
  const workspace = workspaces.find(w => w.workspaceId === target);
  checked({
    operation: "archive", active: !!workspace, confirmed: body.confirm === true,
    expected: typeof body.expectedCwd === "string" ? body.expectedCwd : "", directory: workspace?.cwd,
  });
  return { workspaceId: target, cwd: workspace!.cwd };
}

export const MAX_NAME = contract.maxName;
export function newName(v: unknown) {
  if (typeof v !== "string") throw new Error("Invalid name");
  const result = parseName(v);
  if (result.error) throw new Error(result.error);
  return result.name;
}

export function workspaceRenameCommand(
  workspaceId: string,
  body: Body,
  workspaces: { workspaceId: string }[],
) {
  const target = id(workspaceId);
  const { title } = checked({
    operation: "rename", active: workspaces.some(w => w.workspaceId === target),
    name: typeof body.name === "string" ? body.name : null,
  });
  return { workspaceId: target, title };
}

export const LABEL_COLORS = contract.colors;
export function workspaceLabelCommand(
  workspaceId: string,
  body: Body,
  workspaces: { workspaceId: string }[],
  catalog: { name: string; color: string }[],
) {
  const target = id(workspaceId);
  const result = checked({
    operation: "label", active: workspaces.some(w => w.workspaceId === target),
    name: typeof body.name === "string" ? body.name : null,
    assigned: typeof body.assigned === "boolean" ? body.assigned : null,
    color: typeof body.color === "string" ? body.color : present(body.color) ? "invalid" : "",
    labels: catalog.map(({ name, color }) => ({ name, color })),
  });
  return {
    workspaceId: target,
    label: { name: result.title, color: result.color },
    assigned: body.assigned === true,
  };
}

export type DispatchPlan = {
  /** An existing workspace, or the source of a new one. */
  workspace:
    | { kind: "existing"; workspaceId: string; cwd: string }
    | { kind: "directory"; path: string }
    | {
        kind: "worktree";
        cwd: string;
        branchName: string;
        baseBranch?: string;
      }
    | {
        /** A worktree on a GitHub pull request's head branch. */
        kind: "pr";
        cwd: string;
        number: number;
        head?: string;
      };
  agent: {
    provider: string;
    model?: string;
    thinkingOptionId?: string;
    modeId?: string;
    featureValues?: Record<string, string | number | boolean>;
    title?: string;
    initialPrompt: string;
    clientMessageId?: string;
    labels?: Record<string, string>;
    systemPrompt: string;
    images?: { data: string; mimeType: string }[];
  };
};
/**
 * What `paseo run --no-wait` would do, validated against the host's
 * registered projects, available providers and active workspaces.
 */
export function dispatchPlan(
  body: Body,
  projects: { projectId: string; path: string }[],
  providers: { provider: string; status: string }[],
  workspaces: { workspaceId: string; cwd: string }[] = [],
): DispatchPlan {
  const hasProject = present(body.projectId),
    hasWorkspace = present(body.workspaceId);
  if (hasProject === hasWorkspace)
    throw new Error("Select exactly one project or workspace");
  const prompt = text(body.prompt, "prompt");
  const imgs = validImages(body.images);
  // Type/size checks at the HTTP boundary. Blood matches the selected
  // registry entry and decides which SDK source the daemon will receive.
  const pull = present(body.pr) ? Number(body.pr) : undefined;
  if (pull !== undefined && (!Number.isSafeInteger(pull) || pull <= 0))
    throw new Error("Invalid pull request number");
  if (hasProject && typeof body.projectId !== "string") throw new Error("Select a registered project");
  if (present(body.provider) && typeof body.provider !== "string") throw new Error("Provider is unavailable");
  const resolved = planDispatch<{
    workspace: DispatchPlan["workspace"]; provider: string; model: string; error: string;
  }>({
    form: {
      projectId: typeof body.projectId === "string" ? body.projectId : undefined,
      workspaceId: hasWorkspace ? id(body.workspaceId) : undefined,
      branch: present(body.branch) ? ref(body.branch, "branch name") : undefined,
      base: present(body.base) ? ref(body.base, "base ref") : undefined,
      pr: pull,
      prHead: pull && present(body.prHead) ? ref(body.prHead, "branch name") : undefined,
      provider: typeof body.provider === "string" ? body.provider : undefined,
      model: present(body.model) ? option(body.model, "model") : undefined,
    },
    projects: projects.map(p => ({ id: p.projectId, cwd: p.path })),
    workspaces: workspaces.map(w => ({ id: w.workspaceId, cwd: w.cwd })),
    available: providers.flatMap(p => p.status === "available" ? [p.provider] : []),
  });
  if (resolved.error) throw new Error(resolved.error);
  const { workspace } = resolved;
  return {
    workspace,
    agent: {
      provider: resolved.provider,
      ...(resolved.model ? { model: resolved.model } : {}),
      ...(present(body.thinking)
        ? { thinkingOptionId: option(body.thinking, "thinking option") }
        : {}),
      ...(present(body.mode) ? { modeId: option(body.mode, "mode") } : {}),
      ...(body.features !== undefined
        ? { featureValues: featureValues(body.features) }
        : {}),
      ...(present(body.title) ? { title: text(body.title, "title", 200) } : {}),
      initialPrompt: prompt,
      // Names the first message, so the page shows its remembered attachments.
      ...(present(body.messageId)
        ? { clientMessageId: id(body.messageId) }
        : {}),
      systemPrompt: AGENT_SYSTEM_PROMPT,
      // Dispatched from a bot: the same label as its own handoffs.
      ...(present(body.bot)
        ? { labels: { [HANDOFF_LABEL]: text(body.bot, "bot", 1024) } }
        : {}),
      ...(imgs?.length ? { images: imgs } : {}),
    },
  };
}

/** A profile's provider features, as `{ id: value }` (`fast_mode: true`). */
export function featureValues(v: unknown) {
  if (!v || typeof v !== "object" || Array.isArray(v))
    throw new Error("Invalid features");
  const entries = Object.entries(v as Record<string, unknown>);
  if (entries.length > 20) throw new Error("Invalid features");
  return Object.fromEntries(
    entries.map(([k, value]) => {
      option(k, "feature");
      if (typeof value === "string") return [k, option(value, "feature value")];
      if (typeof value === "boolean" || Number.isFinite(value))
        return [k, value as number | boolean];
      throw new Error("Invalid feature value");
    }),
  );
}

/** Agent commands, all over the daemon's socket. */
export const AGENT_COMMANDS = contract.commands;
/**
 * Everything a command's body can be refused for without asking the daemon,
 * checked before anything is issued or invalidated.
 */
export function validateAgentPost(action: string, body: Body) {
  switch (action) {
    case "send": {
      const prompt = typeof body.prompt === "string" ? body.prompt : "";
      if (prompt.length > MAX_PROMPT || prompt.includes("\0"))
        throw new Error("Invalid prompt");
      const imgs = validImages(body.images);
      const files = validAttachments(body.attachments);
      if (!prompt.trim() && !imgs?.length && !files?.length)
        throw new Error("Nothing to send");
      validBehavior(body.behavior);
      if (body.messageId !== undefined) id(body.messageId);
      return;
    }
    case "stop":
      if (body.confirm !== true) throw new Error("Stop requires confirmation");
      return;
    case "archive":
      if (body.confirm !== true)
        throw new Error("Archive requires confirmation");
      if (body.archiveEmptyWorkspace === true) {
        id(body.workspaceId);
        text(body.expectedCwd, "workspace directory");
      }
      return;
    case "mode":
      id(body.mode);
      return;
    case "allow":
    case "deny":
      id(body.requestId);
      return;
    case "respond":
      text(body.requestId, "request", 200);
      if (body.behavior !== "allow" && body.behavior !== "deny")
        throw new Error("Invalid decision");
      return;
    case "model":
      if (body.model !== null) option(body.model, "model");
      return;
    case "thinking":
      if (body.thinking !== null) option(body.thinking, "thinking option");
      return;
    case "feature": {
      id(body.featureId);
      featureValue(body.value);
      return;
    }
    case "rename":
      newName(body.name);
      return;
    case "cancel":
    case "read":
      return;
  }
  throw new Error("Unknown command");
}
