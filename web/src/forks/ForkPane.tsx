/**
 * A reply fork's pane, in its conversation's place (header and composer too),
 * as another agent's conversation would be, or beside it, resizable (its
 * header's button and ⌘K choose, `layoutSetting.ts`). It asks about the collected
 * pieces, then holds the fork's conversation with its helper, in the standard
 * chat input, with a way back, Send back and Close in its header. Moving
 * between forks is the markers' under the replies, and the crew list's tree.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowLeft, Check, CornerUpLeft, LoaderCircle, Maximize2, PanelRight, TextQuote, X } from "lucide-react";
import { errorMessage, readStore, writeStore } from "../api";
import { ResizeEdge } from "../ResizeEdge";
import { setForkLayout, useForkLayout } from "./layoutSetting";
import { agentClientId, daemonAgentId } from "../agentIdentity";
import { Composer, type Outgoing } from "../Composer";
import { PermissionCard } from "../PermissionCard";
import { Timeline } from "../Session";
import { LastMessage } from "../composer/LastMessage";
import { useAgentSession } from "../useAgentSession";
import { enqueue } from "../queue";
import { soundEvent } from "../soundCues";
import type { Agent } from "../types";
import { closeFork, concludeFork, createFork, listForks, markSent, renameFork, type ForkRow } from "./api";
import { clearForkDraft, forkState, patchFork, removeForkDraftQuote, setAgentForks, useForkDraft, useForksForAgent } from "./store";
import { FIRST_PROMPT_LEAD, forkName, nextColour, type Quote } from "./types";
import { InlineName } from "../InlineName";

/** Beside the conversation: its width, dragged on its left edge; null is the default (`--fork-pane-w` in forks.css). */
const PANE_WIDTH = "forks:paneWidth";
const PANE_MIN = 320;
/** The conversation beside it keeps at least this much. */
const CHAT_KEEP = 320;

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const forkColour = (colour: number) =>
  ({ "--fork": `var(--fork-${colour})` }) as CSSProperties;

/** Highlighted pieces, drawn as queued messages are above the chat input. */
export function ForkPieces({
  quotes,
  label,
  colour,
  onRemove,
  action,
}: {
  quotes: Quote[];
  label: string;
  colour?: number;
  onRemove?: (i: number) => void;
  action?: ReactNode;
}) {
  return (
    <section
      className="fork-pieces"
      role="region"
      aria-label={label}
      style={colour === undefined ? undefined : forkColour(colour)}
    >
      <ul className="queue">
        {quotes.map((q, i) => (
          <li key={`${q.replyKey}:${q.start}:${i}`}>
            <TextQuote size={13} aria-hidden="true" />
            <span className="queue-text" title={q.text}>
              {q.text}
            </span>
            {onRemove && (
              <button
                type="button"
                aria-label={`Remove “${q.text.slice(0, 30)}”`}
                data-tip="Remove this piece"
                onClick={() => onRemove(i)}
              >
                <X size={13} />
              </button>
            )}
          </li>
        ))}
      </ul>
      {action}
    </section>
  );
}

/** The chat input's settings for a fork: no archive or fresh draft. */
const forkComposer = (onNotice: (m: string) => void, inputId = "fork-composer", active = true) => ({
  dropFiles: null,
  onArchive: () => onNotice("Close the fork instead."),
  onFreshDraft: () => onNotice("Close the fork instead."),
  inputId,
  active,
});

/** The question about the collected pieces: its first message starts it. */
function Question({
  agentId,
  collected,
  onRemove,
  onAsk,
  onNotice,
  inputId,
  active,
}: {
  agentId: string;
  collected: Quote[];
  onRemove: (i: number) => void;
  onAsk: (question: string) => Promise<boolean>;
  onNotice: (message: string) => void;
  inputId?: string;
  active?: boolean;
}) {
  const send = async (message: Outgoing) => {
    if (message.images.length || message.attachments.length) {
      onNotice("Attach files in a reply, once the fork has started.");
      return false;
    }
    return onAsk(message.text);
  };
  return (
    <>
      <div className="fork-start">
        <p className="timeline-note">
          {collected.length
            ? `Send a message to start a thread about ${collected.length === 1 ? "this piece" : "these pieces"}. The thread includes the conversation up to here.`
            : "Hover over a reply or highlight text, then choose Thread or Add."}
        </p>
      </div>
      <footer className="fork-footer">
        <Composer
          {...forkComposer(onNotice, inputId, active)}
          activity={
            collected.length ? (
              <ForkPieces
                quotes={collected}
                label="Pieces for this thread"
                onRemove={onRemove}
              />
            ) : undefined
          }
          draft={{ controls: null }}
          draftOwner={`fork:${agentId}`}
          label="First message in thread"
          placeholder="Start the thread…"
          running={false}
          disabled={!collected.length}
          disabledReason="Choose a piece of a reply first."
          started={false}
          modes={[]}
          onSetMode={() => {}}
          onSend={send}
          onCancel={async () => {}}
          onNotice={onNotice}
          promptHistory={[]}
        />
      </footer>
    </>
  );
}

/** The fork's conversation with its helper agent. */
function Conversation({
  fork,
  host,
  onNotice,
  inputId,
  active,
}: {
  fork: ForkRow;
  host?: string;
  onNotice: (message: string) => void;
  inputId?: string;
  active?: boolean;
}) {
  const id = agentClientId(fork.helperId, host);
  const s = useAgentSession({ id, host }, { onNotice });
  const helper = useMemo<Agent>(
    () => ({
      id,
      daemonId: fork.helperId,
      shortId: fork.helperId.slice(0, 7),
      name: forkName(fork),
      provider: s.detail?.Provider || "claude",
      status: s.running ? "running" : s.detail?.Status || "idle",
      cwd: s.detail?.Cwd || "",
      created: fork.createdAt,
      host,
    }),
    [id, fork, host, s.detail?.Provider, s.detail?.Status, s.detail?.Cwd, s.running],
  );
  // The prompt that started it: its question and pieces head the pane.
  const entries = useMemo(
    () =>
      s.entries.filter(
        (e, i) =>
          !(i === s.entries.findIndex((x) => x.kind === "user") &&
            e.kind === "user" &&
            e.text.startsWith(FIRST_PROMPT_LEAD)),
      ),
    [s.entries],
  );
  return (
    <>
      <Timeline
        entries={entries}
        loading={s.source === null && !s.error}
        imageHost={host}
        running={s.running}
        pending={s.pending}
        unavailable={s.unavailable}
        error={s.error}
        earlier={s.earlier}
        onEarlier={s.loadOlder}
      />
      <footer className="fork-footer">
        {s.detail?.PendingPermissions.map((p, i) => (
          <PermissionCard
            imageHost={host}
            key={p.id || i}
            permission={p}
            busy={!!s.busy}
            onRespond={(decision) => void s.respond(p, decision)}
          />
        ))}
        <Composer
          {...forkComposer(onNotice, inputId, active)}
          agent={helper}
          activity={
            <LastMessage
              message={s.lastMessage && !s.lastMessage.text.startsWith(FIRST_PROMPT_LEAD)
                ? s.lastMessage
                : { text: fork.question }}
              imageHost={host}
              active={active}
            />
          }
          label="Reply in fork"
          placeholder="Reply in fork…"
          running={s.running}
          disabled={s.archived}
          disabledReason="This fork's agent is archived."
          started
          modes={s.detail?.AvailableModes ?? []}
          mode={s.detail?.Mode}
          onSetMode={(mode) => void s.command("mode", { mode }, "")}
          onSend={s.send}
          onCancel={async () => {
            await s.command("cancel", {}, "Fork interrupted");
          }}
          onNotice={onNotice}
          promptHistory={s.promptHistory}
        />
      </footer>
    </>
  );
}

export function ForkPane({
  layout,
  agentId,
  host,
  forks,
  shown,
  collected,
  draftColour,
  busy,
  active = true,
  onBack,
  onAsk,
  onRemove,
  onClose,
  onRename,
  onSendBack,
  onNotice,
}: {
  /** In the conversation's place ("over"), beside it ("side"), or as a standalone workspace tile ("tile"). */
  layout: "side" | "over" | "tile";
  /** The main agent's id. */
  agentId: string;
  host?: string;
  forks: ForkRow[];
  shown: string;
  collected: Quote[];
  draftColour: number;
  busy: string | null;
  active?: boolean;
  onBack: () => void;
  onAsk: (question: string) => Promise<boolean>;
  onRemove: (i: number) => void;
  onClose: (id: string) => void;
  /** Names the fork ("" or its question: back to the question). */
  onRename: (id: string, title: string) => void;
  onSendBack: (id: string) => void;
  onNotice: (message: string) => void;
}) {
  const fork = shown === "draft" ? null : forks.find((f) => f.id === shown);
  const sending = !!fork && busy === `send:${fork.id}`;
  const state = fork ? forkState(fork) : null;
  const setting = useForkLayout();
  const pane = useRef<HTMLElement>(null);
  const [width, setWidth] = useState<number | null>(() => readStore<number | null>(PANE_WIDTH, null));
  const session = () => pane.current?.closest<HTMLElement>(".session") ?? null;
  const widthMax = () => Math.max(PANE_MIN, (session()?.clientWidth ?? window.innerWidth) - CHAT_KEEP);
  const resize = (w: number | null) => {
    const next = w === null ? null : Math.round(Math.max(PANE_MIN, Math.min(widthMax(), w)));
    setWidth(next);
    writeStore(PANE_WIDTH, next);
  };
  // Set on the session, whose padding keeps the conversation beside the pane.
  useLayoutEffect(() => {
    const el = session();
    if (!el || layout !== "side" || width === null) return;
    el.style.setProperty("--fork-pane-w", `min(${width}px, calc(100% - ${CHAT_KEEP}px))`);
    return () => {
      el.style.removeProperty("--fork-pane-w");
    };
  }, [width, layout]);
  // Its width as drawn, for the edge to start a drag from (measured, as a render may come before the layout changes it).
  const [drawn, setDrawn] = useState(440);
  useLayoutEffect(() => {
    const el = pane.current;
    if (!el || layout !== "side") return;
    const measure = () => setDrawn(el.getBoundingClientRect().width);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [layout]);
  const beside = setting === "beside";
  const layoutTip = beside
    ? "Open forks in the conversation's place"
    : `Open forks beside the conversation${layout === "over" ? " (where it's wide enough)" : ""}`;
  const tiled = layout === "tile";
  const inputId = active ? "fork-composer" : `fork-composer-${shown}`;
  return (
    <section
      ref={pane}
      id={tiled ? undefined : "fork-pane"}
      className={`fork-pane${tiled ? " session" : ""}`}
      role="region"
      aria-label="Fork"
      data-layout={layout}
      style={forkColour(fork ? fork.colour : draftColour)}
    >
      {layout === "side" && (
        <ResizeEdge
          label="Resize the fork"
          controls="fork-pane"
          value={width ?? drawn}
          min={PANE_MIN}
          max={widthMax()}
          grows="left"
          onResize={resize}
          onReset={() => resize(null)}
        />
      )}
      {/* A breadcrumb back to the main conversation: other forks are its markers', and the crew list's. */}
      <header className="fork-head">
        {!tiled && (
          <>
            <button type="button" className="ghost-btn fork-back" onClick={onBack}>
              <ArrowLeft size={14} aria-hidden="true" />
              Main conversation
            </button>
            <span className="fork-crumb-sep" aria-hidden="true">
              /
            </span>
          </>
        )}
        <span className="fork-crumb">
          <i className="fork-dot" aria-hidden="true" />
          {fork || shown !== "draft" ? "Fork" : "New thread"}
          {state && (
            <span className="fork-state" data-tone={state.tone}>
              {state.tone === "sent" && <Check size={11} aria-hidden="true" />}
              <span className={state.tone === "working" ? "crew-shimmer" : undefined}>
                {state.tone === "sent" && fork?.sentBackAt ? `Sent back ${clock(fork.sentBackAt)}` : state.label}
              </span>
            </span>
          )}
        </span>
        <span className="fork-tools">
          {!tiled && (
            <button
              type="button"
              className="icon-btn fork-layout"
              aria-label={layoutTip}
              data-tip={layoutTip}
              onClick={() => setForkLayout(beside ? "replace" : "beside")}
            >
              {beside ? <Maximize2 size={14} /> : <PanelRight size={15} />}
            </button>
          )}
        {fork && (
          <>
            <button
              type="button"
              className="ghost-btn"
              aria-label="Send back"
              data-tip="Send this fork's conclusion to the main agent"
              disabled={sending}
              onClick={() => onSendBack(fork.id)}
            >
              {sending ? (
                <LoaderCircle size={14} className="spinning" />
              ) : (
                <CornerUpLeft size={14} />
              )}
              Send back
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label="Close fork"
              data-tip="Close this fork (it stays under its reply and in the crew list)"
              onClick={() => onClose(fork.id)}
            >
              <X size={15} />
            </button>
          </>
        )}
        </span>
      </header>
      {fork ? (
        <>
          <div className="fork-context">
            {/* Its name, renamed in place (the pencil, a double-click or ⌘K); a named fork keeps its question beneath. */}
            <InlineName
              kind="fork"
              renameKey={fork.id}
              shown={forkName(fork)}
              value={forkName(fork)}
              onSave={(name) => onRename(fork.id, name)}
            />
            {fork.title && <p className="fork-asked">{fork.question}</p>}
            <ForkPieces quotes={fork.quotes} label="Asked about" colour={fork.colour} />
          </div>
          <Conversation key={fork.id} fork={fork} host={host} onNotice={onNotice} inputId={inputId} active={active} />
        </>
      ) : shown !== "draft" ? (
        // Asked for before this conversation's own list of forks has come in (the crew list's tree).
        <p className="timeline-note fork-loading">Opening the fork…</p>
      ) : (
        <Question
          agentId={agentId}
          collected={collected}
          onRemove={onRemove}
          onAsk={onAsk}
          onNotice={onNotice}
          inputId={inputId}
          active={active}
        />
      )}
    </section>
  );
}

/**
 * A fork rendered directly inside a workspace tile, independent of whether its
 * parent agent's Session is currently mounted in another pane.
 */
export function TiledForkPane({
  agent,
  forkId,
  active,
  onCreated,
  onClosed,
  onNotice,
}: {
  agent: Agent;
  forkId: string;
  active: boolean;
  onCreated: (fork: ForkRow) => void;
  onClosed: (forkId: string) => void;
  onNotice: (message: string) => void;
}) {
  const daemonId = daemonAgentId(agent);
  const forks = useForksForAgent(agent.host, daemonId);
  const draft = useForkDraft(agent.id);
  const [busy, setBusy] = useState<string | null>(null);
  const draftColour = nextColour(forks.filter((f) => !f.closedAt).map((f) => f.colour));

  // Ensure the parent agent's fork list is loaded even if its Session isn't mounted.
  useEffect(() => {
    if (forkId === "draft" || forks.some((f) => f.id === forkId)) return;
    let stop = false;
    void listForks(agent.id, agent.host)
      .then((r) => {
        if (!stop && Array.isArray(r?.forks)) setAgentForks(agent.host, daemonId, r.forks);
      })
      .catch(() => {});
    return () => {
      stop = true;
    };
  }, [agent.id, agent.host, daemonId, forkId, forks]);

  const ask = async (question: string) => {
    if (!draft.boundary) {
      onNotice("This reply can't be forked.");
      return false;
    }
    setBusy("ask");
    try {
      const created = await createFork(agent.id, agent.host, {
        question,
        quotes: draft.quotes,
        boundary: draft.boundary,
      });
      patchFork(created);
      clearForkDraft(agent.id);
      onCreated(created);
      return true;
    } catch (e) {
      soundEvent("actionFailed");
      onNotice(errorMessage(e));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const close = async (id: string) => {
    try {
      patchFork(await closeFork(id));
      onClosed(id);
    } catch (e) {
      onNotice(errorMessage(e));
    }
  };

  const rename = async (id: string, title: string) => {
    try {
      patchFork(await renameFork(id, title));
    } catch (e) {
      soundEvent("actionFailed");
      onNotice(errorMessage(e));
    }
  };

  const sendBack = async (id: string) => {
    setBusy(`send:${id}`);
    try {
      const { text } = await concludeFork(id);
      await enqueue(agent.id, text, []);
      const running = agent.status === "running" || agent.status === "starting";
      onNotice(running ? "Queued for the main agent" : "Sent back to the main agent");
      patchFork(await markSent(id));
    } catch (e) {
      soundEvent("actionFailed");
      onNotice(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <ForkPane
      layout="tile"
      agentId={agent.id}
      host={agent.host}
      forks={forks}
      shown={forkId}
      collected={draft.quotes}
      draftColour={draftColour}
      busy={busy}
      active={active}
      onBack={() => onClosed(forkId)}
      onAsk={ask}
      onRemove={(i) => removeForkDraftQuote(agent.id, i)}
      onClose={(id) => void close(id)}
      onRename={(id, title) => void rename(id, title)}
      onSendBack={(id) => void sendBack(id)}
      onNotice={onNotice}
    />
  );
}
