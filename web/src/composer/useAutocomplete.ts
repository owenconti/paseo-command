import { useEffect, useMemo, useState } from "react";
import { api, errorMessage } from "../api";
import { composerTrigger } from "../trigger";
import { hostQuery } from "../types";
import { refreshPresets, usePresetList } from "../presetsStore";
import type { Recipient } from "../BotMail";
import type { Command } from "./types";

export type FileEntry = { path: string; kind: string };
export type Match =
  | { key: string; bot: Recipient; command?: undefined; file?: undefined }
  | { key: string; command: Command; file?: undefined }
  | { key: string; file: FileEntry; command?: undefined };

const CLIENT_COMMANDS: Command[] = [
  {
    name: "archive",
    description: "Archive this agent and clean up its workspace if empty",
    argumentHint: "",
    kind: "client",
  },
  {
    name: "new",
    description: "Archive this agent and start a fresh draft",
    argumentHint: "",
    kind: "client",
  },
  {
    name: "clear",
    description:
      "Archive this agent and start an empty conversation with its settings",
    argumentHint: "",
    kind: "client",
  },
];

const HQ_CLIENT_COMMANDS: Command[] = [
  {
    name: "clear",
    description: "Clear this bot thread and start fresh with the same settings",
    argumentHint: "",
    kind: "client",
  },
  {
    name: "new",
    description: "Start a new bot thread for this project",
    argumentHint: "",
    kind: "client",
  },
  {
    name: "archive",
    description: "Archive this bot thread",
    argumentHint: "",
    kind: "client",
  },
];

/** An agent not yet dispatched: its folder and settings. */
export type DraftSource = {
  cwd: string;
  provider: string;
  model?: string;
  mode?: string;
  thinking?: string;
};

/** Suggestions for the /command or @file being typed before the caret, for an
 * agent (`agentId`) or for a dispatch still being written (`draft`). */
export function useAutocomplete({
  bots,
  pinned,
  canArchivePinned,
  agentId,
  draft,
  host,
  before,
  focused,
}: {
  bots?: Recipient[];
  pinned?: boolean;
  canArchivePinned?: boolean;
  agentId?: string;
  draft?: DraftSource;
  host?: string;
  /** The draft up to the caret. */
  before: string;
  focused: boolean;
}) {
  // Where suggestions come from; a new source starts its lists afresh.
  const draftQuery = draft
    ? new URLSearchParams({
        cwd: draft.cwd,
        provider: draft.provider,
        ...(draft.model ? { model: draft.model } : {}),
        ...(draft.mode ? { mode: draft.mode } : {}),
        ...(draft.thinking ? { thinking: draft.thinking } : {}),
        ...(host ? { host } : {}),
      }).toString()
    : "";
  const source = draft ? `draft:${draftQuery}` : `agent:${agentId}:${host ?? ""}`;
  const commandsPath = draft
    ? `drafts/commands?${draftQuery}`
    : `agents/${agentId}/commands${hostQuery(host)}`;
  const filesPath = (q: string) =>
    draft
      ? `drafts/files?${new URLSearchParams({ cwd: draft.cwd, q, ...(host ? { host } : {}) })}`
      : `agents/${agentId}/files${hostQuery(host)}${host ? "&" : "?"}q=${encodeURIComponent(q)}`;
  // App commands (/new, /clear, /archive): a draft has none; HQ offers /clear, /new, and /archive when sibling threads exist.
  const clientCommands = draft
    ? []
    : pinned
      ? HQ_CLIENT_COMMANDS.filter((c) => c.name !== "archive" || canArchivePinned)
      : CLIENT_COMMANDS;
  // Preset prompts (settings.json) for a conversation already started; New agent has them as buttons.
  const presetList = usePresetList();
  const presets = useMemo(
    (): Command[] =>
      draft
        ? []
        : presetList.map((p) => ({
            name: p.name,
            description: p.prompt.split("\n").find((l) => l.trim())?.trim() ?? "",
            argumentHint: "",
            kind: "preset",
            prompt: p.prompt,
          })),
    [draft, presetList],
  );
  const trigger = useMemo(() => composerTrigger(before), [before]);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const triggerKey = trigger ? `${trigger.type}:${trigger.start}` : null;
  const open = Boolean(trigger && focused && dismissed !== triggerKey);
  // Escape dismisses this trigger only: once it ends (or another starts),
  // typing "/" or "@" again reopens suggestions.
  useEffect(() => {
    if (dismissed !== null && triggerKey !== dismissed) setDismissed(null);
  }, [triggerKey, dismissed]);
  const [commands, setCommands] = useState<Command[] | null>(null);
  const [commandError, setCommandError] = useState("");
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [active, setActive] = useState(0);
  useEffect(() => {
    setCommands(null);
    setCommandError("");
  }, [source]);
  // Read settings.json again as the / menu opens, so presets edited elsewhere show.
  const commandMenu = open && trigger?.type === "command";
  useEffect(() => {
    if (commandMenu && !draft) void refreshPresets();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commandMenu]);
  useEffect(() => {
    if (!open || trigger?.type !== "command" || commands) return;
    let live = true;
    api<{ commands: Command[]; error: string | null }>(commandsPath)
      .then((r) => {
        if (!live) return;
        // Here /clear is /new: a provider's own /clear isn't offered.
        setCommands([
          ...r.commands.filter(
            (c) => draft || c.kind === "skill" || c.name !== "clear",
          ),
          ...clientCommands,
        ]);
        setCommandError(r.error || "");
      })
      .catch((e: unknown) => {
        if (!live) return;
        setCommands(clientCommands);
        setCommandError(errorMessage(e));
      });
    return () => {
      live = false;
    };
    // The source names everything the request uses.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, trigger?.type, commands, source]);
  useEffect(() => {
    if (!open || trigger?.type !== "file") return;
    const controller = new AbortController();
    setFilesLoading(true);
    const t = setTimeout(
      () => {
        api<{ entries: FileEntry[] }>(
          filesPath(trigger.query),
          undefined,
          controller.signal,
        )
          .then((r) => setFiles(r.entries))
          .catch(() => setFiles([]))
          .finally(() => setFilesLoading(false));
      },
      trigger.query ? 120 : 0,
    );
    return () => {
      clearTimeout(t);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by `source`
  }, [open, trigger?.type, trigger?.query, source]);
  const matches = useMemo((): Match[] => {
    if (!open || !trigger) return [];
    if (trigger.type === "file") {
      const term = trigger.query.toLowerCase();
      const people = (bots ?? []).filter(b => [b.address.name, b.projectName, b.hostLabel].some(s => s.toLowerCase().includes(term)))
        .map(bot => ({ key: "bot:" + bot.address.host + ":" + bot.address.thread, bot }));
      const paths = files.map(file => ({ key: "file:" + file.path, file }));
      return [...people, ...paths];
    }
    const q = trigger.query.toLowerCase();
    // App commands (/new, /archive) replace the whole draft, so only at the start.
    const scored = [...(commands || []), ...presets]
      .filter((c) => c.kind !== "client" || trigger.start === 0)
      .map((c) => {
        const n = c.name.toLowerCase();
        // Prefix, then word-boundary ("security-review" for "rev"), then substring, then description.
        const score = !q
          ? 1
          : n.startsWith(q)
            ? 0
            : n.split(/[-_:/]/).some((w) => w.startsWith(q))
              ? 1
              : n.includes(q)
                ? 2
                : c.description.toLowerCase().includes(q)
                  ? 3
                  : 9;
        return { c, score };
      })
      .filter((x) => x.score < 9)
      .sort((a, b) => a.score - b.score || a.c.name.localeCompare(b.c.name));
    // A skill can share a name with a command (or /new, /archive).
    return scored.map(({ c }, i) => ({ key: `${c.name}:${i}`, command: c }));
  }, [open, trigger, bots, files, commands, presets]);
  useEffect(() => setActive(0), [triggerKey, trigger?.query]);
  return {
    trigger,
    triggerKey,
    open,
    dismiss: () => setDismissed(triggerKey),
    commands,
    commandError,
    filesLoading,
    matches,
    active,
    setActive,
  };
}
