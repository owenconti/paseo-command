/**
 * One agent's reply forks in its session: the forks listed for it, the
 * pieces collected for the next question, which fork the pane shows, and
 * the highlights drawn over its replies.
 */
import { useCallback, useEffect, useState, type RefObject } from "react";
import { daemonAgentId } from "../agentIdentity";
import { errorMessage } from "../api";
import { enqueue } from "../queue";
import { soundEvent } from "../soundCues";
import {
  closeFork,
  concludeFork,
  createFork,
  listForks,
  markSent,
  renameFork,
  reopenFork,
  type ForkRow,
} from "./api";
import { paintMarks, replyFor } from "./marks";
import { nextColour, type Boundary, type Fork, type Quote } from "./types";
import {
  addForkDraftQuote,
  clearForkDraft,
  patchFork,
  removeForkDraftQuote,
  setAgentForks,
  showFork,
  shownForkAgent,
  useForkDraft,
  useForksForAgent,
  useShownFork,
  type Shown,
} from "./store";

export const UNSUPPORTED = "Forks aren't supported on this host.";
export type { Shown } from "./store";

export function useReplyForks(
  agent: { id: string; daemonId?: string; host?: string },
  {
    root,
    onNotice,
    repaint,
    onOpenFork,
  }: {
    root: RefObject<HTMLElement | null>;
    onNotice: (message: string) => void;
    /** Changes whenever the replies may have re-rendered. */
    repaint: unknown;
    /** When tiling owns forks, opening or drafting a fork routes to a workspace tile instead of an inline overlay. */
    onOpenFork?: (id: Exclude<Shown, null>) => void;
  },
) {
  const daemonId = daemonAgentId(agent);
  const [supported, setSupported] = useState(true);
  const forks = useForksForAgent(agent.host, daemonId);
  const draft = useForkDraft(agent.id);
  const collected = draft.quotes;
  // Shared (`store.ts`): the crew list's tree opens a fork as well as its markers here.
  const shown = useShownFork(agent.id);
  const setShown = useCallback(
    (id: Shown) => {
      if (onOpenFork && id !== null) {
        onOpenFork(id);
        return;
      }
      showFork(agent.id, id);
    },
    [agent.id, onOpenFork],
  );
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    // Another agent's inline fork goes; one asked for with this agent stays.
    if (!onOpenFork && shownForkAgent() !== agent.id) showFork(agent.id, null);
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = () =>
      listForks(agent.id, agent.host)
        .then((r) => {
          if (stop) return;
          // An answer without forks (a server that doesn't know them) is none.
          setSupported(r?.supported !== false);
          if (Array.isArray(r?.forks)) setAgentForks(agent.host, daemonId, r.forks);
        })
        .catch(() => {
          // The list is a convenience; its forks come back with the next read.
        })
        .finally(() => {
          if (!stop) timer = setTimeout(load, document.hidden ? 30000 : 5000);
        });
    void load();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [agent.id, agent.host, daemonId, onOpenFork]);

  const update = (fork: Fork) => {
    patchFork(fork);
  };

  const draftColour = nextColour(
    forks.filter((f) => !f.closedAt).map((f) => f.colour),
  );
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    paintMarks(el, [
      ...forks.map((f) => ({ name: `fork-${f.colour}`, quotes: f.quotes })),
      { name: "fork-draft", quotes: collected },
    ]);
  }, [forks, collected, repaint, root]);
  // Gone, its own marks go; another copy of the conversation keeps its.
  useEffect(() => {
    const el = root.current;
    return () => {
      if (el) paintMarks(el, []);
    };
  }, [root]);

  /** Where to cut the conversation: after the newest reply quoted. */
  const boundaryOf = useCallback(
    (quotes: Quote[]): Boundary | null => {
      const el = root.current;
      if (!el) return null;
      const replies = quotes
        .map((q) => replyFor(el, q))
        .filter((r): r is HTMLElement => !!r);
      const newest = replies.reduce<HTMLElement | null>(
        (last, r) =>
          !last || last.compareDocumentPosition(r) & Node.DOCUMENT_POSITION_FOLLOWING
            ? r
            : last,
        null,
      );
      if (newest?.dataset.messageId) return { messageId: newest.dataset.messageId };
      if (newest?.dataset.seq) return { seq: Number(newest.dataset.seq) };
      return null;
    },
    [root],
  );

  const add = useCallback(
    (q: Quote) => {
      const nextQuotes = collected.some(
        (x) => x.replyKey === q.replyKey && x.start === q.start && x.end === q.end,
      )
        ? collected
        : [...collected, q];
      addForkDraftQuote(agent.id, q, boundaryOf(nextQuotes));
    },
    [agent.id, boundaryOf, collected],
  );
  const askAbout = useCallback(
    (q: Quote) => {
      add(q);
      setShown("draft");
    },
    [add, setShown],
  );

  const ask = async (question: string) => {
    const boundary = boundaryOf(collected) ?? draft.boundary;
    if (!boundary) {
      onNotice("This reply can't be forked.");
      return false;
    }
    setBusy("ask");
    try {
      const fork = await createFork(agent.id, agent.host, {
        question,
        quotes: collected,
        boundary,
      });
      update(fork);
      clearForkDraft(agent.id);
      setShown(fork.id);
      return true;
    } catch (e) {
      soundEvent("actionFailed");
      onNotice(errorMessage(e));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const open = async (id: string) => {
    const fork = forks.find((f) => f.id === id);
    if (fork?.closedAt)
      try {
        update(await reopenFork(id));
      } catch (e) {
        onNotice(errorMessage(e));
        return;
      }
    setShown(id);
  };

  const close = async (id: string) => {
    try {
      update(await closeFork(id));
      const next = forks.find((f) => f.id !== id && !f.closedAt);
      setShown(next ? next.id : null);
    } catch (e) {
      onNotice(errorMessage(e));
    }
  };

  const rename = async (id: string, title: string) => {
    try {
      update(await renameFork(id, title));
    } catch (e) {
      soundEvent("actionFailed");
      onNotice(errorMessage(e));
    }
  };

  /** Ask the fork for its conclusion and send it to the main agent through
   *  its queue: delivered once it isn't working (it may start a turn while
   *  the conclusion is written), after anything queued before, never
   *  interrupting. */
  const sendBack = async (id: string, main: { running: boolean }) => {
    setBusy(`send:${id}`);
    try {
      const { text } = await concludeFork(id);
      await enqueue(agent.id, text, []);
      onNotice(
        main.running ? "Queued for the main agent" : "Sent back to the main agent",
      );
      update(await markSent(id));
    } catch (e) {
      soundEvent("actionFailed");
      onNotice(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return {
    supported,
    forks,
    collected,
    draftColour,
    shown: onOpenFork ? null : shown,
    busy,
    add,
    askAbout,
    removeCollected: (i: number) => removeForkDraftQuote(agent.id, i),
    ask,
    open,
    close,
    rename,
    back: () => setShown(null),
    show: setShown,
    sendBack,
  };
}
