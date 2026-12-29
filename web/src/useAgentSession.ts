/**
 * One agent's session as the panel shows it: its detail and conversation
 * (pushed, polled when the stream drops), earlier history on demand, sent
 * messages shown until the timeline reports them, and its commands. Used by
 * `Session` and by a reply fork's pane (its helper agent).
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useIsPresent } from "framer-motion";
import type { Outgoing } from "./Composer";
import type { PermissionDecision } from "./PermissionCard";
import { moveMarker } from "./threadMove";
import { withoutProjectStatus } from "./hqContext";
import { sendBody } from "./sent";
import { api, errorMessage, retainSnapshot, writeStore } from "./api";
import { watchSession } from "./sessionPoll";
import { liveConnection } from "./live";
import type { HistoryPage } from "./history";
import { earlierUserMessage, lastUserMessage, type PromptCursor, type UserMessage } from "./lastMessage";
import { newMessageId, onQueueSent } from "./queue";
import {
  fromTimeline,
  parseTranscript,
  type Entry,
  type TimelineItem,
} from "./transcript";
import type { Detail, Permission, WorkspaceCleanup } from "./types";
import { hostQuery, isArchived, isRunning, providerName } from "./types";
import { soundEvent } from "./soundCues";
import {
  agentExcluded,
  agentIdentity,
  archiveAgent,
  onAgentArchived,
} from "./activeAgents";

const cleanupNotices: Record<WorkspaceCleanup, string> = {
  archived: " and its workspace.",
  "in-use": ". Other sessions are still in this workspace.",
  changed: ". The workspace changed, so it was left alone.",
  dirty: ". Kept the workspace because the worktree has uncommitted changes.",
  unpushed: ". Kept the workspace because the branch has unpushed commits.",
  unverified: ". Couldn’t check the worktree for changes, so the workspace was kept.",
  failed: ". Couldn’t confirm workspace cleanup. Check the workspace before retrying.",
};

export type Earlier = { more: boolean; loading: boolean; error: string };
/** `seen`: how many matching prompts the timeline already had when this one was sent.
 *  `messageId`: the ID it was sent with; the timeline's prompt carries it. */
export type Pending = {
  text: string;
  images: string[];
  at: number;
  seen: number;
  messageId?: string;
};
export type Source =
  | { source: "timeline"; items: TimelineItem[]; cursor?: PromptCursor }
  | { source: "logs"; lines: string[]; assistant?: string[] };
const sameMessage = (logged: string, sent: string) => {
  const a = logged.trim().slice(0, 60),
    b = sent.trim().slice(0, 60);
  return Boolean(a) && (a.startsWith(b) || b.startsWith(a));
};

export type SessionTarget = {
  moveKey?: string;
  id: string;
  host?: string;
  provider?: string;
  /** The fleet's status; without it, the detail's. */
  status?: string;
  hq?: boolean;
  archived?: boolean;
  archivedAt?: string | null;
};

function historyPath(id: string, host?: string) {
  return `agents/${id}/timeline${hostQuery(host)}${host ? "&" : "?"}limit=300`;
}

export function useAgentSession(
  agent: SessionTarget,
  {
    onNotice,
    onChanged,
    onCommand,
  }: {
    onNotice: (message: string) => void;
    onChanged?: () => Promise<void> | void;
    /** After any command succeeds. */
    onCommand?: () => void;
  },
) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const present = useIsPresent();
  const [source, setSource] = useState<Source | null>(null);
  const [unavailable, setUnavailable] = useState("");
  // Earlier history: paged in on demand (the session sends only its newest
  // rows within a byte budget).
  const [earlier, setEarlier] = useState<Earlier>({
    more: false,
    loading: false,
    error: "",
  });
  const loadOlder = useRef<(() => Promise<void>) | null>(null);
  // Each stream keeps its own error, so one's success can't hide the other's.
  const [detailError, setDetailError] = useState("");
  const [conversationError, setConversationError] = useState("");
  const error = conversationError || detailError;
  const [pending, setPending] = useState<Pending[]>([]);
  const [olderPrompt, setOlderPrompt] = useState<{ epoch: string; message: UserMessage }>();
  const [busy, setBusy] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  // How many commands have succeeded: a view given this session (rather than calling the hook) follows them by it.
  const [commands, setCommands] = useState(0);
  const host = agent.host;
  const onCommandRef = useRef(onCommand);
  onCommandRef.current = onCommand;
  const status = agent.status ?? detail?.Status ?? "";
  const running = isRunning(status);
  const archived =
    Boolean(detail?.Archived) || isArchived({ ...agent, status });

  useEffect(() => {
    setDetail(null);
    setSource(null);
    setUnavailable("");
    setDetailError("");
    setConversationError("");
    setPending([]);
    setOlderPrompt(undefined);
  }, [agent.id]);

  // Read when a fallback poll is scheduled, so a status change doesn't
  // reopen the stream.
  const runningRef = useRef(running);
  runningRef.current = running;
  useLayoutEffect(() => {
    if (!present || agentExcluded({ ...agent, status })) {
      loadOlder.current = null;
      return;
    }
    const controller = new AbortController();
    const stopArchived = onAgentArchived((id, archivedHost) => {
      if (agentIdentity(id, archivedHost) !== agentIdentity(agent.id, host))
        return;
      controller.abort();
      loadOlder.current = null;
    });
    const showTimeline = (t: {
      items: TimelineItem[];
      unavailable?: string;
      hasOlder?: boolean;
      cursor?: PromptCursor;
    }) => {
      setEarlier((e) =>
        e.more === Boolean(t.hasOlder)
          ? e
          : { ...e, more: Boolean(t.hasOlder) },
      );
      setSource((previous) =>
        retainSnapshot(previous, {
          source: "timeline",
          items: t.items,
          cursor: t.cursor,
        } as Source),
      );
      setUnavailable(t.unavailable || "");
    };
    // The header and the conversation are pushed; if the stream drops they
    // poll independently: a slow or failing one never delays the other, and
    // neither clears the other's error.
    setEarlier({ more: false, loading: false, error: "" });
    const session = watchSession(
      {
        detail: {
          fetch: (signal) =>
            api<Detail>(
              `agents/${agent.id}${hostQuery(host)}`,
              undefined,
              signal,
            ),
          apply: (d: Detail) => {
            if (d.Archived) {
              archiveAgent(agent.id, host);
              return;
            }
            setDetail((previous) => retainSnapshot(previous, d));
            if (d.AvailableModes?.length)
              writeStore(
                `modes:${providerName(agent.provider ?? "")}`,
                d.AvailableModes,
              );
          },
          error: setDetailError,
        },
        conversation: {
          fetch: (signal) =>
            api<{ items: TimelineItem[]; unavailable?: string }>(
              historyPath(agent.id, host),
              undefined,
              signal,
            ),
          apply: showTimeline,
          error: setConversationError,
        },
      },
      {
        subscribe: (h) => liveConnection().watch(agent.id, host, h),
        // The daemon's timeline rows, held as they arrived.
        timeline: (items, unavailable, hasOlder, cursor) =>
          showTimeline({
            items: items as TimelineItem[],
            unavailable,
            hasOlder,
            cursor: cursor?.gap ? undefined : cursor,
          }),
        // An older page, or the changes after a sequence (repair).
        older: ({ epoch, before, after, until }) =>
          api<HistoryPage>(
            `${historyPath(agent.id, host)}&epoch=${encodeURIComponent(epoch)}&${after !== undefined ? `after=${after}&until=${until}` : `before=${before}`}`,
            undefined,
            controller.signal,
          ),
        hidden: () => document.hidden,
        interval: () =>
          document.hidden ? 30000 : runningRef.current ? 5000 : 15000,
        signal: controller.signal,
      },
    );
    loadOlder.current = () => {
      setEarlier((e) => ({ ...e, loading: true, error: "" }));
      return session.loadOlder().then(
        () => setEarlier((e) => ({ ...e, loading: false })),
        (err: unknown) => {
          if (controller.signal.aborted) return;
          setEarlier((e) => ({
            ...e,
            loading: false,
            error: errorMessage(err) || "Couldn't load earlier messages.",
          }));
        },
      );
    };
    return () => {
      stopArchived();
      controller.abort();
      loadOlder.current = null;
    };
    // Reload for a different agent, not for each poll of the same one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agent.id, host, reload, agent.provider, present]);

  const entries = useMemo(
    () => {
      if (!source) return [];
      const rows = source.source === "timeline"
        ? fromTimeline(source.items)
        : parseTranscript(source.lines, source.assistant);
      if (agent.moveKey) {
        const marker = moveMarker(agent.moveKey);
        return rows.filter((e) => e.kind !== "user" || !e.text.startsWith(marker));
      }
      return agent.hq ? rows.map((e) => e.kind === "user" ? { ...e, text: withoutProjectStatus(e.text) } : e) : rows;
    },
    [source, agent.hq, agent.moveKey],
  );
  // Optimistic follow-ups disappear once the timeline reports them: by the
  // message ID they were sent with, or else by their text (an image-only
  // prompt has none, and a queued one can be logged before it is tracked).
  const userEntries = useMemo(
    () =>
      entries.filter(
        (e): e is Extract<Entry, { kind: "user" }> => e.kind === "user",
      ),
    [entries],
  );
  const recent = pending.at(-1) ?? lastUserMessage(userEntries);
  const cursor = !recent && source?.source === "timeline" && !unavailable ? source.cursor : undefined;
  const epoch = cursor?.epoch;
  const before = cursor?.before;
  useEffect(() => {
    if (!epoch || !before || olderPrompt?.epoch === epoch) return;
    const controller = new AbortController();
    void earlierUserMessage({ epoch, before }, (page) =>
      api<HistoryPage>(
        `${historyPath(agent.id, host)}&epoch=${encodeURIComponent(page.epoch)}&before=${page.before}`,
        undefined,
        controller.signal,
      ),
    ).then((message) => {
      if (!message || controller.signal.aborted || (agent.moveKey && message.text.startsWith(moveMarker(agent.moveKey)))) return;
      const text = agent.hq ? withoutProjectStatus(message.text) : message.text;
      setOlderPrompt({ epoch, message: { ...message, text } });
    }).catch(() => {
      // A failed background read leaves the timeline's normal Load earlier action available.
    });
    return () => controller.abort();
  }, [agent.id, agent.hq, agent.moveKey, host, epoch, before, olderPrompt?.epoch]);
  const lastMessage = recent ?? (olderPrompt?.epoch === epoch ? olderPrompt?.message : undefined);
  const userTexts = useMemo(() => userEntries.map((e) => e.text), [userEntries]);
  const userTextsRef = useRef(userTexts);
  userTextsRef.current = userTexts;
  const loggedIdsRef = useRef(new Set<string>());
  loggedIdsRef.current = useMemo(
    () => new Set(userEntries.flatMap((e) => (e.messageId ? [e.messageId] : []))),
    [userEntries],
  );
  useEffect(() => {
    if (!pending.length) return;
    const prune = () =>
      setPending((current) => {
        const next = current.filter(
          (p) =>
            Date.now() - p.at < 90000 &&
            !(p.messageId && loggedIdsRef.current.has(p.messageId)) &&
            userTextsRef.current.filter((u) => sameMessage(u, p.text)).length <=
              p.seen,
        );
        return next.length === current.length ? current : next;
      });
    prune();
    const timer = setInterval(prune, 5000);
    return () => clearInterval(timer);
  }, [pending.length, userTexts]);

  const command = useCallback(
    async (action: string, body: Record<string, unknown>, success: string) => {
      setBusy(action);
      try {
        const result = await api<{ workspaceCleanup?: WorkspaceCleanup }>(
          `agents/${agent.id}/${action}`,
          host ? { ...body, host } : body,
        );
        if (action === "archive") archiveAgent(agent.id, host);
        if (action === "send") soundEvent("sent");
        const cleanup = action === "archive" && result?.workspaceCleanup;
        if (success) onNotice(cleanup ? success + cleanupNotices[cleanup] : success);
        onCommandRef.current?.();
        setCommands((n) => n + 1);
        await onChanged?.();
        setReload((n) => n + 1);
        return true;
      } catch (e) {
        soundEvent("actionFailed");
        onNotice(errorMessage(e));
        return false;
      } finally {
        setBusy(null);
      }
    },
    [agent.id, host, onChanged, onNotice],
  );

  /** Shows a sent message until the timeline reports it. */
  const track = useCallback((message: Outgoing) => {
    const seen = userTextsRef.current.filter((u) =>
      sameMessage(u, message.text),
    ).length;
    const at = Date.now();
    setPending((p) => [
      ...p,
      {
        text: message.text,
        images: message.images.map((i) => i.dataUrl),
        at,
        seen,
        messageId: message.messageId,
      },
    ]);
    return at;
  }, []);
  // Queued messages are sent by the app-wide runner.
  useEffect(
    () =>
      onQueueSent((id, message) => {
        if (id !== agent.id) return;
        track(message);
        setReload((n) => n + 1);
      }),
    [agent.id, track],
  );
  const send = async (outgoing: Outgoing) => {
    // Sent with an ID, so the timeline's copy is recognised by it.
    const message = { ...outgoing, messageId: outgoing.messageId ?? newMessageId() };
    const at = track(message);
    const ok = await command("send", await sendBody(message), "");
    if (!ok) setPending((p) => p.filter((x) => x.at !== at));
    return ok;
  };
  const respond = async (p: Permission, decision: PermissionDecision) => {
    const label = decision.answers
      ? "Answer sent"
      : decision.behavior === "allow"
        ? "Approved"
        : "Denied";
    let ok = await command("respond", { requestId: p.id, ...decision }, label);
    // Plain decisions can still go through the CLI if the daemon socket is unavailable.
    if (!ok && !decision.answers && !decision.actionId)
      ok = await command(
        decision.behavior === "allow" ? "allow" : "deny",
        { requestId: p.id },
        label,
      );
    if (ok)
      setDetail((d) =>
        d
          ? {
              ...d,
              PendingPermissions: d.PendingPermissions.filter(
                (x) => x.id !== p.id,
              ),
            }
          : d,
      );
  };
  const promptHistory = useMemo(
    () => userTexts.filter((t) => t.trim()).slice(-50),
    [userTexts],
  );
  return {
    detail,
    source,
    entries,
    unavailable,
    earlier,
    loadOlder: () => void loadOlder.current?.(),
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
    lastMessage,
  };
}

/** An agent's session, as `useAgentSession` gives it. */
export type AgentSession = ReturnType<typeof useAgentSession>;
