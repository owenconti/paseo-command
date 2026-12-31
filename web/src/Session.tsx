import { bundled } from "./engine/runtime";
import { layoutPixels } from "./appZoom";
import { InlineMail, ProposedMail, useBotMail, type Row as MailRow } from "./BotMail";
import { MoveEvent, useMoveContext, type MoveRequest } from "./MoveThread";
import type { PastTurn } from "./threadMove";
import { hashText } from "./github/rows";
import { HQMenu, HQTools, type HQSession } from "./ProjectHQ";
import { PublishedPage } from "./visual/PublishedPage";
import { soundEvent } from "./soundCues";
import { daemonAgentId } from "./agentIdentity";
import { clearAgentMode, publishAgentMode } from "./agentModeStore";
import { askFilesTab } from "./code/filesAsks";
import { onOwnedAppCommand } from "./appCommands";
import { macApp, postAppMenu, postAppReveal } from "./worldBridge";
import { openChatLink, openInAgentBrowser } from "./chatLinks";
import { usePeers } from "./peers";
import { BotAvatar } from "./crew/BotAvatar";
import { useBotAvatars } from "./hqConfigStore";
import { Robot } from "./crew/parts";
import { robotColorOf } from "./crew/sheets";
import { MODEL_COLORS, modelColor } from "./model/fleet";
import { ChatDecorContext, ChatFooterContext, ChatHeaderMedalsContext } from "./chatDecor";
import { toggleConversationOnly, useConversationOnly } from "./chatView";
import {
  Fragment,
  memo,
  useContext,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MutableRefObject,
  type ReactNode,
} from "react";
import { AnimatePresence, useIsPresent } from "framer-motion";
import { PresenceDiv } from "./PresenceSurface";
import {
  Archive,
  ArrowDown,
  ArrowLeft,
  MonitorUp,
  ArrowUp,
  Brain,
  Check,
  ChevronRight,
  ExternalLink,
  FileText,
  GitBranch,
  ImagePlus,
  Laptop,
  LoaderCircle,
  MessageSquarePlus,
  MessageSquareText,
  MessagesSquare,
  Plug,
  Plus,
  RotateCcw,
  Send,
  Server,
  Terminal,
  Wrench,
} from "lucide-react";
import { Composer } from "./Composer";
import { LastMessage } from "./composer/LastMessage";
import { UserText } from "./UserText";
import {
  useAgentSession,
  type AgentSession,
  type Earlier,
  type Pending,
} from "./useAgentSession";
import { PermissionCard, type PermissionDecision } from "./PermissionCard";
import {
  api,
  errorMessage,
  readStore,
  retainSnapshot,
  writeStore,
} from "./api";
import { Markdown } from "./Markdown";
import { watchSession } from "./sessionPoll";
import { liveConnection } from "./live";
import type { HistoryPage } from "./history";
import { urlRuns } from "./urlRuns";
import type { AutolinkContext } from "./autolink";
import { Autolinks, useAutolinks } from "./autolinkStore";
import { enqueue, newMessageId, onQueueSent, toOutgoing } from "./queue";
import {
  eventBody,
  fromTimeline,
  parseTranscript,
  toBlocks,
  conversationBlocks,
  toolSummary,
  type Block,
  type Entry,
  type FilesPlace,
  type TimelineItem,
} from "./transcript";
import type { Agent, Detail, Mode, Permission, Workspace } from "./types";
import {
  hostQuery,
  isArchived,
  sameHost,
  shownStatus,
  isRunning,
  providerName,
} from "./types";
import { Badge, CopyButton, ProviderIcon } from "./ui";
import { InlineName } from "./InlineName";
import { agentRenameTarget, rename } from "./renames";
import { agentName, hostText, pathText, placeText } from "./names";
import {
  agentExcluded,
  agentIdentity,
  archiveAgent,
  onAgentArchived,
} from "./activeAgents";
import { SubagentsControl } from "./Subagents";
import { HeaderLinks } from "./HeaderLinks";
import type { DraftSettings } from "./Dispatch";
import { ForkPill } from "./forks/ForkPill";
import { ForkPane, ForkPieces } from "./forks/ForkPane";
import { forkName } from "./forks/types";
import { useForkLayout } from "./forks/layoutSetting";
import { SPLIT_MIN } from "./panelGeometry";
import { useReplyForks } from "./forks/useReplyForks";
import type { ForkRow } from "./forks/api";
import type { Asks } from "./asks/types";

type Confirm = "archive" | "fresh" | null;

/** A chat file link: a workspace file opens in Files at its line; another local
 * path reveals in Finder. Remote paths and plain browsers explain the limitation. */
export function openFileLink(e: React.MouseEvent, workspace: Workspace | undefined, onNotice: (message: string) => void): boolean {
  const link = (e.target as Element).closest?.("a[data-file-path]");
  if (!(link instanceof HTMLAnchorElement)) return false;
  e.preventDefault();
  if (e.button !== 0) return true;
  const path = link.dataset.filePath;
  if (!path) return true;
  if (link.dataset.fileReveal) {
    if (workspace?.host || link.dataset.fileHost) onNotice("This path is on the agent’s remote host; Finder can only show local files.");
    else if (!macApp()) onNotice("Showing files in Finder is available in the macOS app.");
    else postAppReveal(path);
    return true;
  }
  if (!macApp()) {
    onNotice("The Files tab, where files open, is the macOS app’s.");
    return true;
  }
  if (!workspace) return true;
  // In the Files tab beside the agent's conversation (main shows it and hands it the file), at its line or range
  // (an agent's show_in_files: maybe its changes, and named by its absolute path on the agent's host).
  const line = Number(link.dataset.fileLine) || undefined;
  const endLine = Number(link.dataset.fileEnd) || undefined;
  askFilesTab({
    workspace: workspace.workspaceId,
    ...(workspace.host ? { host: workspace.host } : {}),
    path: workspacePath(link.dataset.fileAbs, path, workspace),
    ...(line ? { line } : {}),
    ...(line && endLine ? { endLine } : {}),
    ...(link.dataset.fileView === "changes" ? { changes: true } : {}),
  });
  return true;
}

/** A place's path from the workspace's folder: its absolute path made relative there, else the path as given. */
export function workspacePath(absolute: string | undefined, relative: string, workspace: Pick<Workspace, "cwd">) {
  const cwd = workspace.cwd?.replace(/\/+$/, "");
  if (absolute && cwd && absolute.startsWith(`${cwd}/`)) return absolute.slice(cwd.length + 1);
  return relative;
}

/** What an agent's `show_in_files` showed, as words: "src/app.ts:3–9 · changes". */
export const placeLabel = (p: FilesPlace) =>
  `${p.relative}${p.line ? `:${p.line}${p.endLine ? `–${p.endLine}` : ""}` : ""}${p.view === "changes" ? " · changes" : ""}`;

/** In the macOS app, web links clicked in the chat go to the app: the robot's browser while it shows beside
 * the conversation (`chatLinks.ts`), else your default browser (a pull request the GitHub tab, a Linear issue Linear). */
export function openInAppBrowser(e: React.MouseEvent) {
  if (!macApp() || e.button !== 0 || e.altKey) return;
  const link = (e.target as Element).closest?.("a[href]");
  if (!(link instanceof HTMLAnchorElement) || !/^https?:$/.test(link.protocol)) return;
  if (link.origin === window.location.origin) return;
  e.preventDefault();
  // A tool row's links go to the agent's browser, shown for them.
  if (link.dataset.agentBrowser) openInAgentBrowser(link.href, link);
  else openChatLink(link.href, link);
}

/** A tool row's text with its web addresses as links to the agent's browser. In the row's summary (a button) they are
 *  spans, clicked without toggling the row; in what it returned, real links. */
function ToolText({ text, inButton }: { text: string; inButton?: boolean }) {
  const runs = urlRuns(text);
  if (!runs.some((r) => r.href)) return <>{text}</>;
  return (
    <>
      {runs.map((run, i) => {
        if (!run.href) return run.text;
        const r = { url: run.href };
        return inButton ? (
          <span
            key={i}
            className="tool-link"
            role="link"
            title={`Open ${r.url} in the agent’s browser`}
            onClick={(e) => {
              e.stopPropagation();
              openInAgentBrowser(r.url, e.currentTarget);
            }}
          >
            {r.url}
          </span>
        ) : (
          <a key={i} className="tool-link" href={r.url} target="_blank" rel="noopener noreferrer" data-agent-browser="true" title={`Open ${r.url} in the agent’s browser`}>
            {r.url}
          </a>
        );
      })}
    </>
  );
}

export type SessionProps = {
  /** Whether this session is in the focused tile and owns ⌘K commands & #composer. */
  active?: boolean;
  onMove?: (request: MoveRequest) => void;
  moveDisabled?: string;
  onProposal?: (proposal: MoveRequest | null) => void;
  /** When tiling manages reply forks, opening or drafting a fork opens a fork tile instead of an inline overlay. */
  onOpenFork?: (forkId: string) => void;
  hq?: HQSession;
  /** What its last reply asks of you, once judged. */
  asks?: Asks;
  agent: Agent;
  workspace?: Workspace;
  /** Resolved host label (from the fleet's host registry when available). */
  hostName?: string;
  waiting: boolean;
  online: boolean;
  /** Back to the fleet; absent where no list lies behind the conversation (the Dungeon Board's overlay). */
  onBack?: () => void;
  onSelectWorkspace: (id: string) => void;
  onNotice: (message: string) => void;
  onChanged: () => Promise<void> | void;
  /** Open a new draft in this agent's workspace (after archiving it). */
  onFreshDraft: (agent: Agent, settings?: DraftSettings) => void;
  /** Dispatch another agent into this agent's workspace (D). */
  onNewAgent: () => void;
  /** Open one of its subagents' conversations. */
  onOpenSubagent: (subagentId: string) => void;
};

/** What differs where the conversation shows somewhere other than the side panel (the Dungeon Board's
 * overlay, `worldChat/WorldChat.tsx`): the same component and features, in that surface's styling. */
export type SessionSurface = {
  className?: string;
  /** The composer's input, draft, label and hint (`Composer`'s own props). */
  inputId?: string;
  draftScope?: string;
  label?: string;
  placeholder?: string;
  /** A message went to the agent: sent, or queued while it works. */
  onSent?: () => void;
  /** Asks before archiving in the surface's own way, in place of the header's confirmation. */
  onConfirm?: (kind: "archive" | "fresh") => void;
  /** Filled with what Escape closes inside the conversation (an open fork), answering whether it closed one. */
  escape?: MutableRefObject<(() => boolean) | null>;
};

/** An agent's conversation in the side panel. */
export function Session(props: SessionProps) {
  const session = useAgentSession(props.agent, {
    onNotice: props.onNotice,
    onChanged: props.onChanged,
  });
  return <SessionView {...props} session={session} />;
}

/** The conversation itself, over a session its surface already follows (the board's dialogue box reads the
 * same one): header, timeline, reply forks, requests and the composer with everything above it. */
export function SessionView({
  active = true,
  onMove,
  moveDisabled,
  onProposal,
  onOpenFork,
  hq,
  asks,
  agent,
  workspace,
  hostName,
  waiting,
  online,
  onBack,
  onSelectWorkspace,
  onNotice,
  onFreshDraft,
  onNewAgent,
  onOpenSubagent,
  session,
  surface,
}: SessionProps & { session: AgentSession; surface?: SessionSurface }) {
  const chatFooter = useContext(ChatFooterContext);
  const headerMedals = useContext(ChatHeaderMedalsContext);
  const [drop, setDrop] = useState<{ files: File[]; at: number } | null>(null);
  const [answerQuote, setAnswerQuote] = useState<{ text: string; at: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const [cleanup, setCleanup] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const {
    detail,
    source,
    entries,
    unavailable,
    earlier,
    loadOlder,
    error,
    pending,
    busy,
    commands,
    running,
    archived,
    command,
    send,
    respond,
    promptHistory,
  } = session;
  const moved = useMoveContext(agent, active, running);
  useEffect(() => {
    if (!active || !moved.proposal || running || waiting || !onProposal) return;
    onProposal({ agent, proposal: moved.proposal });
    const off = onOwnedAppCommand("dismiss-move", moved.dismiss);
    return () => {
      off();
      onProposal(null);
    };
  }, [active, agent, moved.proposal, running, waiting, onProposal]);
  const reportReply = hq?.reportReply;
  const mail = useBotMail();
  const sourceAddress = mail?.source(agent);
  const questions = useMemo(() =>
    mail?.tickets.filter(t => t.source.host === sourceAddress?.host && t.source.thread === sourceAddress?.thread)
      .slice(0, 30).reverse(), [mail?.tickets, sourceAddress?.host, sourceAddress?.thread]);
  const lastBubble = useMemo(() => {
    for (let i = entries.length - 1; i >= 0; i--) {
      const e = entries[i];
      if ("messageId" in e && e.messageId) return e.messageId;
    }
  }, [entries]);
  const latest = hq && !running ? [...entries].reverse().find((e) => e.kind === "assistant" || e.kind === "user") : undefined;
  const brief = latest?.kind === "assistant" ? latest.text.trim() : "";
  useEffect(() => {
    if (!reportReply) return;
    reportReply(brief ? { id: agent.id, text: brief, key: `${agent.id}:${hashText(brief)}` } : null);
    return () => reportReply(null);
  }, [agent.id, reportReply, brief]);
  // An agent's show_in_files, as it arrives: the Files tab beside the conversation opens there (the newest call, once).
  // Calls already in the history when it loaded, and earlier pages loading in, never open anything.
  const filesSeen = useRef<Set<string> | null>(null);
  useEffect(() => {
    filesSeen.current = null;
  }, [agent.id]);
  useEffect(() => {
    if (source === null) return;
    const calls = entries.flatMap((e) => (e.kind === "tool" && e.files ? [e.files] : []));
    if (!filesSeen.current) {
      filesSeen.current = new Set(calls.map((c) => c.call));
      return;
    }
    const newest = calls.at(-1);
    const fresh = newest && !filesSeen.current.has(newest.call);
    calls.forEach((c) => filesSeen.current!.add(c.call));
    if (!fresh || !newest || !workspace || !macApp()) return;
    askFilesTab({
      workspace: workspace.workspaceId,
      ...(workspace.host ? { host: workspace.host } : {}),
      path: workspacePath(newest.path, newest.relative, workspace),
      ...(newest.line ? { line: newest.line } : {}),
      ...(newest.line && newest.endLine ? { endLine: newest.endLine } : {}),
      ...(newest.view === "changes" ? { changes: true } : {}),
    });
  }, [entries, source, workspace]);
  useEffect(() => setCleanup(false), [confirm]);
  // Any command that succeeds settles an open confirmation.
  useEffect(() => {
    setConfirm(null);
  }, [commands]);
  /** Ask before archiving: in the header, or as the surface asks. */
  const askConfirm = (kind: "archive" | "fresh") =>
    surface?.onConfirm ? surface.onConfirm(kind) : setConfirm(kind);
  const rawStatus = detail?.PendingPermissions.length
    ? "awaiting approval"
    : waiting
      ? "awaiting approval"
      : detail?.Archived
        ? "archived"
        : shownStatus(agent) || detail?.Status || "";
  const status = hq && rawStatus === "idle" ? "ready" : rawStatus;

  useEffect(() => {
    setConfirm(null);
  }, [agent.id]);
  const modes: Mode[] =
    detail?.AvailableModes ||
    readStore<Mode[]>(`modes:${providerName(agent.provider)}`, []);
  // The command palette's Interrupt, Open in Paseo, Archive and permission modes for this agent.
  // Shown twice (the panel and the board's overlay), the copy mounted last answers.
  const palette = useRef({ command, running, archived, busy, online, askConfirm, modes });
  palette.current = { command, running, archived, busy, online, askConfirm, modes };
  // ⌘K offers the modes other than this one while the conversation can change it.
  const modeNow = detail?.Mode;
  const modesKey = JSON.stringify(modes);
  useEffect(() => {
    if (!active) return;
    if (!online || archived || !modes.length) clearAgentMode(agent.id);
    else publishAgentMode({ agentId: agent.id, ...(modeNow ? { mode: modeNow } : {}), modes });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agent.id, modeNow, modesKey, online, archived, active]);
  useEffect(() => {
    if (!active) return;
    return () => clearAgentMode(agent.id);
  }, [agent.id, active]);
  useEffect(() => {
    if (!active) return;
    const offs = [
      onOwnedAppCommand("agent-mode", (arg) => {
        const { command, archived, online, modes } = palette.current;
        const chosen = modes.find((m) => m.id === arg);
        if (chosen && online && !archived) void command("mode", { mode: chosen.id }, `Mode set to ${chosen.label}`);
      }),
      onOwnedAppCommand("agent-interrupt", () => {
        const { command, running } = palette.current;
        if (running) void command("cancel", {}, "Agent interrupted");
      }),
      onOwnedAppCommand("agent-open-paseo", () => {
        const { command, busy } = palette.current;
        if (!bundled && !busy) void command("open", {}, "Opened in Paseo");
      }),
      onOwnedAppCommand("agent-archive", () => {
        const { running, archived, busy, online, askConfirm } = palette.current;
        if (running) onNotice("Stop the agent before archiving it.");
        else if (!archived && !busy && online) askConfirm("archive");
      }),
    ];
    return () => offs.forEach((off) => off());
  }, [onNotice, active]);

  // Reply forks: their pane sits beside the conversation when there's room.
  const root = useRef<HTMLDivElement>(null);
  // Linear keys, PR numbers and the workspace's file paths in the conversation link themselves.
  const autolinks = useAutolinks(workspace);
  // Wide enough for a fork beside the conversation (where the setting asks for it; else in its place).
  const [wide, setWide] = useState(false);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => setWide(el.clientWidth >= SPLIT_MIN);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const forkSetting = useForkLayout();
  const forkLayout = forkSetting === "beside" && wide ? "side" : "over";
  const forks = useReplyForks(agent, { root, onNotice, repaint: entries, onOpenFork });
  const { open: openFork } = forks;
  // Escape, where the surface owns it: an open fork goes back to the conversation first.
  const escape = surface?.escape;
  const openForks = useRef(forks);
  openForks.current = forks;
  useEffect(() => {
    if (!escape) return;
    escape.current = () => {
      if (!openForks.current.shown) return false;
      openForks.current.back();
      return true;
    };
    return () => {
      escape.current = null;
    };
  }, [escape]);
  const forkMarkers = useCallback(
    (block: Block) => {
      const here = forks.forks.filter((f) => forkUnder(f, block));
      const replyText = block.kind === "assistant" ? block.text.trim() : "";
      const canDispatchThis = Boolean(hq?.dispatch && !running && replyText);
      return here.length || canDispatchThis ? (
        <div className="fork-markers">
          {here.map((f) => (
            <button
              key={f.id}
              type="button"
              className={`fork-marker${f.closedAt ? " closed" : ""}`}
              style={{ "--fork": `var(--fork-${f.colour})` } as CSSProperties}
              aria-label={`Fork: ${forkName(f).slice(0, 40)}${f.waiting ? " · waiting" : ""}`}
              onClick={() => void openFork(f.id)}
            >
              {forkName(f).slice(0, 40)}
              {f.waiting && <span className="waiting">waiting</span>}
            </button>
          ))}
          {canDispatchThis && block.kind === "assistant" && block.messageId && replyText.includes("@") && (
            <ProposedMail agent={agent} text={replyText} after={block.messageId}/>
          )}
          {canDispatchThis && (
            <button
              type="button"
              className="hq-reply-dispatch"
              data-tip="Hand off this reply as a brief in a New agent tab"
              onClick={() =>
                hq?.dispatch?.({
                  key: `${agent.id}:${hashText(replyText)}`,
                  text: replyText,
                })
              }
            >
              <Send size={11} aria-hidden="true" />
              Dispatch
            </button>
          )}
        </div>
      ) : null;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [forks.forks, hq?.dispatch, running, agent.id],
  );

  // A session can be displayed under a synthetic workspace or one matched by directory alone.
  // Only offer cleanup for the actual workspace on this agent's host.
  const archiveTarget = workspace && agent.workspaceId === workspace.workspaceId && sameHost(agent, workspace)
    ? workspace
    : undefined;
  const archiveImpact = !archiveTarget
    ? "Archive this agent?"
    : !cleanup
      ? "Archive this agent? The workspace and its terminals will stay open."
      : archiveTarget.isolation === "worktree"
      ? "Archive this agent? After the last session, Paseo archives the workspace, closes its terminals and may remove its worktree. Uncommitted changes or unpushed commits keep it open."
      : "Archive this agent? If it’s the last session, Paseo will also archive the workspace and close its terminals. Your project folder stays on disk.";

  /** "clear" is "fresh" keeping the agent's settings, without asking. */
  const archiveNow = async (next: Confirm | "clear") => {
    // Read before archiving: the detail may change once it is archived.
    const settings: DraftSettings = {
      provider: detail?.Provider || agent.provider,
      model: detail?.Model || undefined,
      thinking: detail?.Thinking ?? agent.thinking,
      mode: detail?.Mode || undefined,
    };
    const ok = await command(
      "archive",
      next === "archive" && cleanup && archiveTarget
        ? { confirm: true, archiveEmptyWorkspace: true, workspaceId: archiveTarget.workspaceId, expectedCwd: archiveTarget.cwd }
        : { confirm: true },
      `Archived “${agentName(agent, workspace?.branch)}”`,
    );
    if (ok && next === "fresh") onFreshDraft(agent);
    if (ok && next === "clear") onFreshDraft(agent, settings);
  };

  // Its settings are offered only while it has no turn. Until the timeline
  // is known, it is taken as started (nearly every agent is).
  const started =
    source === null ||
    entries.length > 0 ||
    pending.length > 0 ||
    earlier.more ||
    Boolean(agent.lastUserMessageAt || detail?.LastUserMessageAt);
  const usage = detail?.LastUsage;
  // The title renames what it shows: the agent's own title, or its
  // workspace's when the agent is named by it.
  const renameTarget = agentRenameTarget(agent);

  const hostTarget = workspace?.host
    ? workspace
    : agent.host
      ? agent
      : null;
  const isRemoteHost = Boolean(hostTarget);
  const hostLabel = hostName || (hostTarget ? hostText(hostTarget) : "local");
  const hostStale = Boolean(!online || agent.stale || workspace?.stale);

  const hasFiles = (e: React.DragEvent) =>
    [...e.dataTransfer.types].includes("Files");
  return (
    <div
      ref={root}
      className={`session${surface?.className ? ` ${surface.className}` : ""}${forks.shown ? ` fork-open fork-${forkLayout}` : ""}`}
      onClickCapture={(e) => {
        if (!openFileLink(e, workspace, onNotice)) openInAppBrowser(e);
      }}
      onDragEnter={(e) => {
        if (!hasFiles(e) || archived) return;
        dragDepth.current++;
        setDragging(true);
      }}
      onDragOver={(e) => {
        if (!hasFiles(e)) return;
        // Always claim file drags, or the browser navigates to the dropped file.
        e.preventDefault();
        e.dataTransfer.dropEffect = archived ? "none" : "copy";
      }}
      onDragLeave={(e) => {
        if (!hasFiles(e)) return;
        if (--dragDepth.current <= 0) setDragging(false);
      }}
      onDrop={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        if (archived) return;
        dragDepth.current = 0;
        setDragging(false);
        setDrop({ files: [...e.dataTransfer.files], at: Date.now() });
      }}
    >
      {dragging && (
        <div className="drop-overlay">
          <span>
            <ImagePlus size={26} />
            Drop images or files here
          </span>
        </div>
      )}
      <header className="session-header">
        <div className="session-top">
          {onBack && (
            <button
              className="ghost-btn session-back"
              onClick={onBack}
              aria-description="Back to fleet (Esc)"
            >
              <ArrowLeft size={15} />
              Fleet
            </button>
          )}
          <div className="session-title">
            <div>
              {hq ? (
                <InlineName
                  kind={renameTarget.kind}
                  renameKey={renameTarget.key}
                  shown={hq.labels.heading}
                  value={hq.labels.renameValue}
                  badge={hq.labels.isDefault ? <span className="hq-title-tag">Bot</span> : undefined}
                  disabled={archived || !online}
                  onSave={(name) => void rename(renameTarget, name, onNotice)}
                />
              ) : (
                <InlineName
                  kind={renameTarget.kind}
                  renameKey={renameTarget.key}
                  shown={agentName(agent, workspace?.branch)}
                  value={renameTarget.value || agentName(agent, workspace?.branch)}
                  disabled={archived || !online}
                  onSave={(name) => void rename(renameTarget, name, onNotice)}
                />
              )}
              {/* The issue key is the Linear chip's (HeaderLinks); the ID is behind "Copy agent ID". */}
            </div>
          </div>
          <span className="session-tools">
            <ConversationOnlyButton />
            {hq ? (
              <>
                <button
                  type="button"
                  className="icon-btn"
                  data-tip="New bot thread"
                  aria-label="New bot thread"
                  disabled={!online || !!hq.busy || !hq.spawn}
                  onClick={() => hq.spawn?.()}
                >
                  <MessageSquarePlus size={14} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  data-tip={
                    running || waiting
                      ? "Stop the bot before clearing"
                      : "Clear & restart conversation (same settings)"
                  }
                  aria-label="Clear & restart conversation"
                  disabled={!online || !!hq.busy || running || waiting || !hq.clear}
                  onClick={() => hq.clear?.()}
                >
                  <RotateCcw size={14} />
                </button>
                {hq.threadCount > 1 && (
                  <button
                    type="button"
                    className="icon-btn"
                    data-tip={
                      running || waiting
                        ? "Stop the bot before archiving"
                        : "Archive this bot thread"
                    }
                    aria-label="Archive bot thread"
                    disabled={!online || !!hq.busy || running || waiting || !hq.archiveThread}
                    onClick={() => hq.archiveThread?.()}
                  >
                    <Archive size={14} />
                  </button>
                )}
              </>
            ) : (
              !agent.hq && (
                <button
                  className="icon-btn"
                  data-tip="New agent in this workspace (D)"
                  aria-label="New agent in this workspace"
                  aria-keyshortcuts="D"
                  disabled={!online}
                  onClick={onNewAgent}
                >
                  <Plus size={14} />
                </button>
              )
            )}
            {onMove && !archived && !agent.hq && <button className="icon-btn" aria-label="Move to another host…"
              data-tip={moveDisabled || (waiting ? "Resolve pending requests before moving" : "Move to another host…")}
              disabled={!online || !!moveDisabled || running || waiting || !!busy} onClick={() => onMove({ agent })}>
              <MonitorUp size={14}/>
            </button>}
            <CopyButton value={daemonAgentId(agent)} label="Copy agent ID" />
            {!bundled && <button
              className="icon-btn"
              data-tip="Open in Paseo"
              aria-label="Open in Paseo"
              disabled={!!busy}
              onClick={() => void command("open", {}, "Opened in Paseo")}
            >
              <ExternalLink size={14} />
            </button>}
            {hq && <HQMenu hq={hq} />}
            {!archived && !agent.hq && (
              <button
                className="icon-btn"
                data-tip={
                  running
                    ? "Stop the agent before archiving it"
                    : "Archive agent"
                }
                aria-label="Archive agent"
                disabled={!!busy || !online || running}
                onClick={() => askConfirm("archive")}
              >
                <Archive size={14} />
              </button>
            )}
          </span>
        </div>
        <div className="session-meta">
          <ProviderIcon provider={agent.provider} />
          <Badge status={status} />
          <span
            className={`host-chip session-host${isRemoteHost ? "" : " local"}${hostStale ? " stale" : ""}`}
            data-host={hostLabel}
            aria-description={
              hostStale
                ? `${hostLabel} isn’t answering; showing its last-known state.`
                : isRemoteHost
                  ? `Workspace on remote host ${hostLabel}`
                  : "Workspace on this machine (local)"
            }
          >
            {isRemoteHost ? <Server size={11} /> : <Laptop size={11} />}
            <span>{hostLabel}</span>
          </span>
          <SubagentsControl
            agent={agent}
            onOpen={onOpenSubagent}
            onNotice={onNotice}
          />
        </div>
        <div className="session-links">
          {(() => {
            const branchLabel = placeText(
              (hq && workspace?.branch) ||
                workspace?.name ||
                workspace?.branch ||
                agent.cwd.split("/").pop(),
              "workspace",
            );
            const hideRedundantHQBranch =
              Boolean(hq) &&
              !workspace?.branch &&
              branchLabel.toLowerCase() === placeText(hq!.project.name, "Project").toLowerCase();
            if (hideRedundantHQBranch) return null;
            return (
              <button
                className="branch-chip"
                disabled={!workspace}
                onClick={() =>
                  workspace && onSelectWorkspace(workspace.workspaceId)
                }
                aria-description={pathText(detail?.Cwd || agent.cwd, [
                  agent.id,
                  agent.shortId,
                  workspace?.workspaceId,
                ])}
              >
                <GitBranch size={11} />
                {branchLabel}
              </button>
            );
          })()}
          <HeaderLinks agent={agent} workspace={workspace} />
          {headerMedals && <span className="session-medals">{headerMedals}</span>}
          {hq && <HQTools hq={hq} />}
        </div>
        <AnimatePresence>
          {confirm && (
            <PresenceDiv
              className="inline-confirm"
              role="alertdialog"
              onKeyDown={(e) => {
                if (e.key !== "Escape") return;
                // Close the confirmation, not the whole session.
                e.nativeEvent.stopPropagation();
                setConfirm(null);
              }}
              aria-label="Confirm archive"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0, transition: { duration: 0.12 } }}
            >
              <p>
                {confirm === "fresh"
                  ? "Archive this agent and start a fresh draft in the same workspace?"
                  : archiveImpact}
              </p>
              {confirm === "archive" && archiveTarget && (
                <label>
                  <input type="checkbox" checked={cleanup} onChange={(e) => setCleanup(e.target.checked)} />
                  Also archive the workspace if empty
                </label>
              )}
              <div>
                <button
                  aria-description="Keep the agent (Esc)"
                  className="secondary"
                  autoFocus
                  onClick={() => setConfirm(null)}
                >
                  Cancel
                </button>
                <button
                  aria-description={
                    confirm === "fresh"
                      ? "Archive this agent, then start a new draft in its workspace"
                      : archiveImpact
                  }
                  className="danger"
                  disabled={!!busy}
                  onClick={() => void archiveNow(confirm)}
                >
                  {busy ? (
                    <LoaderCircle size={13} className="spinning" />
                  ) : (
                    <Archive size={13} />
                  )}
                  {confirm === "fresh"
                    ? "Archive and start fresh"
                    : "Archive agent"}
                </button>
              </div>
            </PresenceDiv>
          )}
        </AnimatePresence>
      </header>
      <Timeline
        key={agent.id}
        entries={entries}
        past={moved.history}
        questions={questions}
        emptyMessage={hq ? "Discuss ideas here, check on project sessions, or ask the bot to dispatch work to a new agent." : undefined}
        loading={source === null && !error}
        imageHost={agent.host}
        running={running}
        pending={pending}
        unavailable={unavailable}
        error={error}
        earlier={earlier}
        onEarlier={loadOlder}
        replyExtra={forkMarkers}
        links={autolinks}
      />
      <ForkPill
        root={root}
        supported={forks.supported}
        onAsk={forks.askAbout}
        onAnswer={(q) => setAnswerQuote({ text: q.text, at: Date.now() })}
      />
      {forks.shown && (
        <ForkPane
          layout={forkLayout}
          agentId={agent.id}
          host={agent.host}
          forks={forks.forks}
          shown={forks.shown}
          collected={forks.collected}
          draftColour={forks.draftColour}
          busy={forks.busy}
          onBack={forks.back}
          onAsk={forks.ask}
          onRemove={forks.removeCollected}
          onClose={(id) => void forks.close(id)}
          onRename={(id, title) => void forks.rename(id, title)}
          onSendBack={(id) => void forks.sendBack(id, { running })}
          onNotice={onNotice}
        />
      )}
      <footer className="session-footer">
        {moved.error && <p role="alert">{moved.error}</p>}
        {onMove && moved.proposal && !running && !waiting && <div className="move-request">
          <MonitorUp size={15}/><span>Move to {moved.proposal.target === "auto" ? "the best available host" : moved.proposal.target}?</span>
          <button className="ghost-btn" onClick={moved.dismiss}>Dismiss</button>
          <button className="secondary" onClick={() => onMove({ agent, proposal: moved.proposal })}>Review move</button>
        </div>}
        {detail?.PendingPermissions.map((p, i) => (
          <PermissionCard
            imageHost={agent.host}
            key={p.id || i}
            permission={p}
            busy={!!busy}
            paletteToggle={active && i === 0}
            onRespond={(decision) => void respond(p, decision)}
          />
        ))}
        <Composer
          mailEnabled={!surface?.draftScope}
          mailAfter={lastBubble}
          activity={
            <>
              {forks.collected.length > 0 && forks.shown !== "draft" && (
                <ForkPieces
                  quotes={forks.collected}
                  label="Collected pieces"
                  onRemove={forks.removeCollected}
                  action={
                    <button
                      type="button"
                      className="ghost-btn fork-ask"
                      onClick={() => forks.show("draft")}
                    >
                      <MessagesSquare size={14} aria-hidden="true" />
                      Start thread
                    </button>
                  }
                />
              )}
              {chatFooter}
              <LastMessage
                message={session.lastMessage}
                imageHost={agent.host}
                active={active && !forks.shown}
                links={autolinks}
              />
            </>
          }
          key={agent.id}
          agent={agent}
          running={running}
          disabled={!online || archived}
          disabledReason={
            archived ? "This agent is archived." : "Paseo is offline."
          }
          started={started}
          modes={modes}
          mode={detail?.Mode}
          onSetMode={(mode) =>
            void command(
              "mode",
              { mode },
              `Mode set to ${modes.find((m) => m.id === mode)?.label || mode}`,
            )
          }
          onSend={async (message) => {
            const ok = await send(message);
            if (ok) surface?.onSent?.();
            return ok;
          }}
          onQueued={surface?.onSent}
          onCancel={async () => {
            await command("cancel", {}, "Agent interrupted");
          }}
          onNotice={onNotice}
          onArchive={() =>
            hq
              ? running || waiting
                ? onNotice("Stop the bot before archiving it.")
                : hq.archiveThread?.()
              : running
                ? onNotice("Stop the agent before archiving it.")
                : askConfirm("archive")
          }
          onFreshDraft={(keepSettings) =>
            hq
              ? keepSettings
                ? running || waiting
                  ? onNotice("Stop the bot before clearing it.")
                  : hq.clear?.()
                : hq.spawn?.()
              : running
                ? onNotice("Stop the agent before archiving it.")
                : keepSettings
                  ? void archiveNow("clear")
                  : askConfirm("fresh")
          }
          canArchivePinned={Boolean(hq && hq.threadCount > 1)}
          promptHistory={promptHistory}
          dropFiles={drop}
          answerQuote={answerQuote}
          replyAsks={running || waiting ? undefined : asks}
          inputId={surface?.inputId ?? (active ? "composer" : `composer-${agent.id}`)}
          active={active}
          draftScope={surface?.draftScope}
          label={surface?.label}
          placeholder={hq ? "Message the bot about this project…" : surface?.placeholder}
          pullRequest={workspace?.pr ?? undefined}
          usage={usage}
        />
      </footer>
    </div>
  );
}

export type { Earlier };
/** Whether a fork's marker stands under this reply: the reply it was cut
 *  after (else its last quoted one). */
const forkUnder = (f: ForkRow, block: Block) =>
  block.kind === "assistant" &&
  (f.boundary.messageId
    ? block.messageId === f.boundary.messageId
    : f.quotes[f.quotes.length - 1]?.replyKey === block.key);
/** A row's distance from the top of the scrolling view. */
const offsetIn = (view: Element, node: Element) =>
  layoutPixels(node.getBoundingClientRect().top - view.getBoundingClientRect().top);

export const Timeline = memo(function Timeline({
  past,
  emptyMessage,
  questions,
  entries,
  loading,
  imageHost,
  running,
  pending,
  unavailable,
  error,
  earlier,
  onEarlier,
  replyExtra,
  links,
}: {
  entries: Entry[];
  past?: PastTurn[];
  questions?: MailRow[];
  emptyMessage?: string;
  loading: boolean;
  imageHost?: string;
  running: boolean;
  pending: Pending[];
  unavailable: string;
  error: string;
  earlier: Earlier;
  onEarlier: () => Promise<void> | void;
  /** Shown under a reply (its forks' markers). */
  replyExtra?: (block: Block) => ReactNode;
  /** What its Linear keys and PR numbers link to (src/autolink.ts). */
  links?: AutolinkContext;
}) {
  const decor = useContext(ChatDecorContext);
  const scroller = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  // When the reader last scrolled (wheel, touch, keys, scrollbar, focus).
  const userScroll = useRef(-Infinity);
  const intend = useCallback(() => {
    userScroll.current = performance.now();
  }, []);
  /**
   * While earlier rows load: the row the reader is looking at and its
   * distance from the top of the view. Whatever changes around it (rows
   * added above, a live reply growing below, an image decoding), it stays
   * where it was.
   */
  const anchor = useRef<{ node: Element; offset: number } | null>(null);
  const [showJump, setShowJump] = useState(false);
  const allBlocks = useMemo(() => toBlocks(entries), [entries]);
  // Conversation only (chatView.ts): the agent's thinking and tool calls left out.
  const only = useConversationOnly();
  const blocks = useMemo(() => (only ? conversationBlocks(allBlocks) : allBlocks), [allBlocks, only]);
  const mailAt = new Map<number, MailRow[]>();
  const anchors = new Map<string, number>();
  if (questions?.length) blocks.forEach((b, i) => {
    if ("messageId" in b && b.messageId) anchors.set(b.messageId, i);
  });
  for (const item of questions ?? []) {
    const at = item.after ? anchors.get(item.after) ?? -1 : -1;
    const index = at < 0 ? blocks.length : at;
    mailAt.set(index, [...(mailAt.get(index) ?? []), item]);
  }
  /** Hold the anchored row in place, or keep a pinned view at the bottom. */
  const settle = useCallback((el: HTMLDivElement) => {
    const held = anchor.current;
    if (held) {
      if (held.node.isConnected)
        el.scrollTop += offsetIn(el, held.node) - held.offset;
    } else if (pinned.current) el.scrollTop = el.scrollHeight;
  }, []);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    settle(el);
    if (!earlier.loading) anchor.current = null;
  }, [blocks, pending.length, earlier.loading, settle]);
  // Content also grows without new entries (images loading, details opening):
  // a view pinned to the latest stays there, an anchored one stays put.
  useEffect(() => {
    const el = scroller.current;
    const content = body.current;
    if (!el || !content || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => settle(el));
    ro.observe(content);
    ro.observe(el);
    return () => ro.disconnect();
  }, [settle]);
  const loadEarlier = () => {
    const el = scroller.current;
    if (!earlier.more || earlier.loading) return;
    if (el) {
      // The first row the reader can see.
      const top = el.getBoundingClientRect().top;
      const node = [...(body.current?.children ?? [])].find(
        (c) => c.getBoundingClientRect().bottom > top + 1,
      );
      anchor.current = node ? { node, offset: offsetIn(el, node) } : null;
    }
    void onEarlier();
  };
  // The reader scrolling themselves takes over from the anchor.
  const takeOver = () => {
    intend();
    anchor.current = null;
  };
  return (
    <div
      className="timeline"
      ref={scroller}
      // While pinned, the browser's scroll anchoring would move the view when
      // content grows; the effects above keep the bottom instead. Unpinned,
      // anchoring keeps the reader's place.
      style={{ overflowAnchor: showJump ? "auto" : "none" }}
      onWheel={takeOver}
      onTouchMove={takeOver}
      onPointerDown={intend}
      onKeyDown={intend}
      onFocusCapture={intend}
      onScroll={(e) => {
        const el = e.currentTarget;
        if (el.scrollHeight - el.scrollTop - el.clientHeight < 60)
          pinned.current = true;
        // Only the reader unpins: layout (a placeholder giving way to an image
        // that is still decoding) also moves scrollTop.
        else if (performance.now() - userScroll.current < 500)
          pinned.current = false;
        else if (pinned.current && !anchor.current)
          el.scrollTop = el.scrollHeight;
        setShowJump(!pinned.current);
        // Reaching the top reads the page before it.
        if (el.scrollTop < 40 && !pinned.current && !earlier.error)
          loadEarlier();
      }}
    >
      {earlier.more && !loading && (
        <div className="load-earlier-row">
          <button
            type="button"
            className="load-earlier"
            onClick={loadEarlier}
            // Not \`disabled\`: that would take keyboard focus away mid-load.
            aria-disabled={earlier.loading}
            aria-busy={earlier.loading}
            aria-description={
              earlier.error && !earlier.loading
                ? "Try loading earlier messages again"
                : undefined
            }
            aria-label={
              earlier.loading
                ? "Loading earlier messages"
                : earlier.error
                  ? "Retry loading earlier messages"
                  : "Load earlier messages"
            }
          >
            {earlier.loading ? (
              <LoaderCircle size={13} className="spinning" />
            ) : (
              <ArrowUp size={13} />
            )}
            {earlier.loading
              ? "Loading earlier…"
              : earlier.error
                ? "Retry earlier messages"
                : "Load earlier messages"}
          </button>
          {earlier.error && (
            <p className="load-earlier-error" role="alert">
              {earlier.error}
            </p>
          )}
        </div>
      )}
      <div className="timeline-body" ref={body}>
        {error && <p className="error-inline">{error}</p>}
        {unavailable && <p className="timeline-note">{unavailable}</p>}
        {loading ? (
          <p className="loading">
            <LoaderCircle size={14} />
            Reading timeline…
          </p>
        ) : (
          !blocks.length && !questions?.length && !past?.length &&
          !unavailable &&
          !pending.length && (
            <p className="timeline-note">
              {allBlocks.length ? "Only thinking and tool calls so far, which are hidden." : emptyMessage || "No activity reported yet."}
            </p>
          )
        )}
        <Autolinks.Provider value={links}>
          {!earlier.more && past?.map((turn, i) => turn.kind === "moved"
            ? <MoveEvent key={i} from={turn.from} to={turn.to}/>
            : <TimelineBlock key={i} block={{ ...turn, key: "past-" + i }} live={false}/>)}
          {blocks.map((block, i) => (
            <Fragment key={block.key}>
              <TimelineBlock
                block={block}
                imageHost={imageHost}
                live={running && i === blocks.length - 1}
                extra={replyExtra?.(block)}
              />
              {mailAt.has(i) && <InlineMail rows={mailAt.get(i)!} />}
            </Fragment>
          ))}
          {mailAt.has(blocks.length) && <InlineMail rows={mailAt.get(blocks.length)!} />}
          {pending.map((p) => (
            <div className="msg user pending" key={p.at}>
              <UserText text={p.text} pendingImages={p.images} />
              <small>Sending…</small>
            </div>
          ))}
        </Autolinks.Provider>
        {running && (
          <div className="working-row">
            {decor.working ?? (
              <span className="activity-bars">
                <i />
                <i />
                <i />
              </span>
            )}
            Working…
          </div>
        )}
      </div>
      {showJump && (
        <button
          aria-description="Jump to the latest message"
          className="jump-latest"
          onClick={() => {
            const el = scroller.current;
            if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
          }}
        >
          <ArrowDown size={13} />
          Latest
        </button>
      )}
    </div>
  );
});

const TimelineBlock = memo(function TimelineBlock({
  block,
  live,
  imageHost,
  extra,
}: {
  block: Block;
  live: boolean;
  imageHost?: string;
  extra?: ReactNode;
}) {
  const decor = useContext(ChatDecorContext);
  if (block.kind === "user")
    return (
      <div className="msg user">
        {block.from && <small className="msg-from">From {block.from}</small>}
        <UserText
          text={block.text}
          imageHost={imageHost}
          messageId={block.messageId}
        />
      </div>
    );
  if (block.kind === "todo")
    return (
      <div className="todo-card">
        <b>Tasks</b>
        <ul>
          {block.items.map((t, i) => (
            <li key={i} className={t.done ? "done" : ""}>
              {t.done ? <Check size={13} /> : <span>○</span>}
              {t.text}
            </li>
          ))}
        </ul>
      </div>
    );
  if (block.kind === "assistant")
    return (
      <>
        <div
          className="msg assistant"
          data-reply-key={block.key}
          data-message-id={block.messageId}
          data-seq={block.seq}
          data-live={live ? "true" : undefined}
        >
          {decor.replyAvatar && (
            <span className="msg-avatar" aria-hidden="true">
              {decor.replyAvatar(live)}
            </span>
          )}
          <Markdown text={block.text} imageHost={imageHost} streaming={live} />
        </div>
        {extra}
      </>
    );
  if (block.kind === "agent")
    return <AgentReportCard block={block} imageHost={imageHost} />;
  if (block.kind === "files") {
    const p = block.place;
    return (
      <div className="msg files-shown">
        <a
          href={`#files:${p.relative}`}
          data-file-path={p.relative}
          data-file-abs={p.path}
          {...(p.line ? { "data-file-line": String(p.line) } : {})}
          {...(p.endLine ? { "data-file-end": String(p.endLine) } : {})}
          data-file-view={p.view}
          title="Open it in Files again"
        >
          {p.view === "changes" ? <GitBranch size={13} aria-hidden="true" /> : <FileText size={13} aria-hidden="true" />}
          <span className="files-shown-place">{placeLabel(p)}</span>
        </a>
        <span className="files-shown-note">shown in Files</span>
      </div>
    );
  }
  if (block.kind === "visual")
    return (
      <div className="msg visual-reply">
        <div className="md">
          <PublishedPage page={block.page} title={block.title} host={imageHost} />
        </div>
      </div>
    );
  if (block.kind === "event") {
    const { head, body } = eventBody(block.text);
    return (
      <details className="msg event">
        <summary
          aria-description={`Show or hide this ${block.label.toLowerCase()} in full`}
        >
          <span className="event-label">{block.label}</span>
          {head}
        </summary>
        {body && <Markdown text={body} imageHost={imageHost} />}
      </details>
    );
  }
  return block.kind === "activity" ? (
    <Activity steps={block.steps} live={live} />
  ) : null;
});

/** Conversation only: hides the agent's thinking and tool calls in every conversation, or shows them again. */
function ConversationOnlyButton() {
  const only = useConversationOnly();
  return (
    <button
      className="icon-btn conversation-only"
      data-tip={only ? "Show thinking and tool calls" : "Show only the conversation (hide thinking and tool calls)"}
      aria-label="Show only the conversation"
      aria-pressed={only}
      onClick={toggleConversationOnly}
    >
      <MessageSquareText size={14} />
    </button>
  );
}

/** Another agent's report: its robot, and what it said in a quote. */
function AgentReportCard({
  block,
  imageHost,
}: {
  block: Extract<Block, { kind: "agent" }>;
  imageHost?: string;
}) {
  const peers = usePeers();
  const peer = peers?.find(block.agentId);
  const look = useBotAvatars()(peer);
  const name = peer?.title || block.title || peer?.name || block.agentId.slice(0, 8);
  return (
    <figure
      className="agent-report"
      style={
        peer
          ? ({ "--robot": `#${MODEL_COLORS[modelColor(peer.provider ?? "")].toString(16).padStart(6, "0")}` } as CSSProperties)
          : undefined
      }
    >
      <span className="agent-report-robot" aria-hidden="true">
        {peer &&
          (look === undefined ? (
            <Robot color={robotColorOf(peer.provider ?? "")} state="idle" size={40} />
          ) : (
            <BotAvatar avatar={look} state="idle" size={40} />
          ))}
      </span>
      <div className="agent-report-card">
        <figcaption>
          {peer && peers ? (
            <button
              type="button"
              className="agent-report-name"
              aria-description="Open this agent's conversation"
              onClick={() => peers.open(peer)}
            >
              {name}
            </button>
          ) : (
            <b className="agent-report-name">{name}</b>
          )}
          <span>{block.verb}</span>
        </figcaption>
        <blockquote>
          <Markdown text={block.text} imageHost={imageHost} />
        </blockquote>
      </div>
    </figure>
  );
}

function stepIcon(entry: Entry) {
  if (entry.kind === "thought") return <Brain size={12} />;
  if (entry.kind !== "tool") return <Wrench size={12} />;
  if (entry.tool === "Shell" || entry.tool === "Bash")
    return <Terminal size={12} />;
  if (/^(Read|Edit|Write|MultiEdit|NotebookEdit)$/.test(entry.tool))
    return <FileText size={12} />;
  if (entry.tool.startsWith("mcp__")) return <Plug size={12} />;
  return <Wrench size={12} />;
}

function Activity({ steps, live }: { steps: Entry[]; live: boolean }) {
  const [open, setOpen] = useState(false);
  const visible = open ? steps : steps.slice(live ? -4 : -2);
  const hidden = steps.length - visible.length;
  const counts = new Map<string, number>();
  for (const s of steps) {
    const name =
      s.kind === "tool" ? toolSummary(s.tool, s.text).name : "Thought";
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  return (
    <div className={`activity ${live ? "live" : ""}`}>
      {hidden > 0 && (
        <button
          aria-description={`Show the ${hidden} earlier ${hidden === 1 ? "step" : "steps"}`}
          className="activity-summary"
          onClick={() => setOpen(true)}
        >
          <ChevronRight size={12} />
          {hidden} earlier {hidden === 1 ? "step" : "steps"}
          <span>
            {[...counts]
              .sort((a, b) => b[1] - a[1])
              .slice(0, 3)
              .map(([n, c]) => `${n} ×${c}`)
              .join(" · ")}
          </span>
        </button>
      )}
      {open && steps.length > 2 && (
        <button
          aria-description="Collapse these steps"
          className="activity-summary"
          onClick={() => setOpen(false)}
        >
          <ChevronRight size={12} style={{ transform: "rotate(90deg)" }} />
          Collapse {steps.length} steps
        </button>
      )}
      {visible.map((step, i) => (
        // Absolute index: an expanded step stays expanded as new steps arrive.
        <Step key={hidden + i} step={step} />
      ))}
    </div>
  );
}

function Step({ step }: { step: Entry }) {
  const [open, setOpen] = useState(false);
  if (step.kind === "thought")
    return (
      <button
        aria-description={
          open ? "Collapse this thought" : "Show this thought in full"
        }
        className={`step thought ${open ? "open" : ""}`}
        onClick={() => setOpen(!open)}
      >
        {stepIcon(step)}
        <span>{step.text}</span>
      </button>
    );
  if (step.kind !== "tool") return null;
  const { name, source } = toolSummary(step.tool, step.text);
  return (
    <>
      <button
        className={`step tool ${open ? "open" : ""}`}
        onClick={() => setOpen(!open)}
        // A short, stable hint (the row and its detail hold the full text).
        aria-description={
          step.detail
            ? `${open ? "Hide" : "Show"} what ${name} was given and returned`
            : `${name}${step.status && step.status !== "completed" ? ` · ${step.status}` : ""}${step.text ? `: ${step.text}` : ""}`
        }
      >
        {stepIcon(step)}
        <b>{name}</b>
        {source && <small>{source}</small>}
        <code>
          <ToolText text={step.text} inButton />
        </code>
        {step.status && step.status !== "completed" && (
          <span className={`tool-status ${step.status}`}>{step.status}</span>
        )}
      </button>
      {open && step.detail && (
        <pre className="step-detail">
          <ToolText text={step.detail} />
        </pre>
      )}
    </>
  );
}
