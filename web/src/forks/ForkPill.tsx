/** Actions on a settled reply: icons beside a hovered block, or a labelled
 *  pill for a text selection or a block explicitly picked with a click. */
import { useEffect, useRef, useState, type RefObject } from "react";
import { MessagesSquare, Plus, Reply } from "lucide-react";
import { quoteFromSelection } from "./anchor";
import { BLOCK, markPick, offsetsIn, rangeIn, replyFor, replyOf } from "./marks";
import type { Quote } from "./types";
import { UNSUPPORTED } from "./useReplyForks";

type Chosen = { quote: Quote; top: number; left: number };

const settled = (root: HTMLElement, reply: HTMLElement | null): reply is HTMLElement =>
  !!reply && root.contains(reply) && !reply.closest(".fork-pane") && !reply.hasAttribute("data-live");

/** The selection, if it lies within one settled reply of `root`. */
function chosen(root: HTMLElement): Chosen | null {
  const sel = getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
  const range = sel.getRangeAt(0);
  const reply = replyOf(range.startContainer);
  if (!settled(root, reply) || reply !== replyOf(range.endContainer)) return null;
  return place(root, reply, range);
}

function blockOf(root: HTMLElement, target: EventTarget | null) {
  if (!(target instanceof Element)) return null;
  const block = target.closest<HTMLElement>(BLOCK);
  const reply = replyOf(block);
  return block && settled(root, reply) ? block : null;
}

function picked(root: HTMLElement, block: HTMLElement) {
  const reply = replyOf(block);
  if (!settled(root, reply)) return null;
  const range = document.createRange();
  range.selectNodeContents(block);
  return place(root, reply, range);
}

// Use the scrolling column, not the session (which can include a side pane).
// clientWidth excludes a classic scrollbar. Leave room for an overlay one too.
function column(root: HTMLElement, reply: HTMLElement) {
  const view = reply.closest<HTMLElement>(".timeline") ?? root;
  const box = view.getBoundingClientRect();
  const origin = root.getBoundingClientRect();
  return {
    x: origin.left + root.clientLeft,
    y: origin.top + root.clientTop - root.scrollTop,
    top: box.top + 2,
    bottom: box.bottom - 2,
    right: Math.min(window.innerWidth, box.left + view.clientWidth) - 14,
  };
}

function beside(root: HTMLElement, block: HTMLElement) {
  const view = column(root, block);
  const rect = block.getBoundingClientRect();
  const width = 84,
    height = 30;
  const gutter = rect.right + 6 + width <= view.right;
  const right = gutter ? rect.right + 6 + width : Math.min(rect.right, view.right);
  const top = Math.max(rect.top, view.top);
  const bottom = Math.min(rect.bottom, view.bottom);
  // Tuck against the top edge in a split, clear of the words. At the
  // very top of the timeline the bottom edge can have more room.
  const y = gutter
    ? (top + bottom - height) / 2
    : top - height >= view.top
      ? top - height
      : bottom + height <= view.bottom
        ? bottom
        : view.top;
  return {
    block,
    gutter,
    y,
    style: {
      left: Math.round(Math.max(0, right - width - view.x)),
      top: Math.round(Math.max(view.top, Math.min(y, view.bottom - height)) - view.y),
      width,
      height,
    },
  };
}

/** The quote `range` holds in `reply`, and where its pill stands. */
function place(root: HTMLElement, reply: HTMLElement, range: Range): Chosen | null {
  const { start, end } = offsetsIn(reply, range);
  const quote = quoteFromSelection(reply, start, end, {
    key: reply.dataset.replyKey!,
    messageId: reply.dataset.messageId,
  });
  if (!quote) return null;
  const at = range.getBoundingClientRect();
  const view = column(root, reply);
  return {
    quote,
    top: Math.max(view.top, Math.min(at.bottom + 6, view.bottom - 36)) - view.y,
    left: Math.max(4, Math.min(at.left, view.right - 256) - view.x),
  };
}

export function ForkPill({
  root,
  supported,
  onAsk,
  onAdd,
  onAnswer,
}: {
  root: RefObject<HTMLElement | null>;
  supported: boolean;
  onAsk: (q: Quote) => void;
  onAdd: (q: Quote) => void;
  onAnswer: (q: Quote) => void;
}) {
  const [selected, setSelected] = useState<Chosen | null>(null);
  const [pick, setPick] = useState<Chosen | null>(null);
  type Hover = ReturnType<typeof beside>;
  const [hover, setHover] = useState<Hover | null>(null);
  const hovered = useRef<Hover | null>(null);
  const at = selected ?? pick;
  useEffect(() => {
    const el = root.current;
    if (!el || at) return;
    let timer: ReturnType<typeof setTimeout>;
    const show = (block: HTMLElement | null) => {
      clearTimeout(timer);
      if (block === (hovered.current?.block ?? null)) return;
      hovered.current = block && beside(el, block);
      setHover(hovered.current);
    };
    const hide = () => show(null);
    const move = (e: PointerEvent) => {
      clearTimeout(timer);
      if (e.target instanceof Element && e.target.closest(".fork-hover")) return;
      if (e.pointerType === "touch" || e.buttons || !getSelection()?.isCollapsed) return hide();
      const block = blockOf(el, e.target);
      const prev = hovered.current;
      if (prev?.block === block) return;
      // A diagonal approach to the tucked toolbar can cross a neighbouring
      // line. Let the pointer finish crossing before switching the quote.
      if (
        prev &&
        !prev.gutter &&
        e.movementX >= 0 &&
        e.clientY >= prev.y &&
        e.clientY <= prev.y + prev.style.height
      ) {
        timer = setTimeout(() => show(block), 150);
      } else {
        show(block);
      }
    };
    // A real move reopens the toolbar after scrolling. Pointerover also
    // fires when the content moves underneath a stationary pointer.
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", hide);
    el.addEventListener("scroll", hide, true);
    document.addEventListener("selectionchange", hide);
    const observer = new ResizeObserver(hide);
    observer.observe(el.querySelector(":scope > .timeline") ?? el);
    return () => {
      observer.disconnect();
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", hide);
      el.removeEventListener("scroll", hide, true);
      document.removeEventListener("selectionchange", hide);
      hide();
    };
  }, [root, at]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const read = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const el = root.current;
        const now = el ? chosen(el) : null;
        setSelected(now);
        if (now) setPick(null);
      }, 60);
    };
    // A plain click (no text dragged over) picks the block under it.
    const click = (e: MouseEvent) => {
      const el = root.current;
      if (!el || (e.target instanceof Element && e.target.closest(".fork-actions"))) return;
      const sel = getSelection();
      if (sel && !sel.isCollapsed) return;
      const block = blockOf(el, e.target);
      const interactive =
        e.target instanceof Element &&
        e.target.closest("a, button, input, textarea, select, summary, label");
      setPick(
        block && !interactive && e.button === 0 && !e.metaKey && !e.shiftKey ? picked(el, block) : null,
      );
    };
    document.addEventListener("selectionchange", read);
    document.addEventListener("mouseup", read);
    document.addEventListener("keyup", read);
    // The conversation scrolls under it: follow the selection.
    const el = root.current;
    el?.addEventListener("scroll", read, true);
    document.addEventListener("click", click);
    return () => {
      el?.removeEventListener("scroll", read, true);
      document.removeEventListener("click", click);
      clearTimeout(timer);
      document.removeEventListener("selectionchange", read);
      document.removeEventListener("mouseup", read);
      document.removeEventListener("keyup", read);
    };
  }, [root]);
  // The picked block stays marked while its pill shows; Escape lets it go
  // (ahead of the page's Escape, which would go back a selection).
  useEffect(() => {
    const el = root.current;
    if (!pick || !el) return;
    const reply = replyFor(el, pick.quote);
    const range = reply && rangeIn(reply, pick.quote.start, pick.quote.end);
    if (range) markPick(range);
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      e.preventDefault();
      setPick(null);
    };
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("keydown", key, true);
      markPick(null);
    };
  }, [pick, root]);
  if (!at && !hover) return null;
  const take = (fn: (q: Quote) => void) => () => {
    const quote = at?.quote ?? (hover && root.current && picked(root.current, hover.block)?.quote);
    if (quote) fn(quote);
    getSelection()?.removeAllRanges();
    hovered.current = null;
    setHover(null);
    setSelected(null);
    setPick(null);
  };
  const actions = [
    {
      label: "Thread",
      Icon: MessagesSquare,
      run: onAsk,
      tip: "Start a side thread",
      disabled: !supported,
    },
    { label: "Add", Icon: Plus, run: onAdd, tip: "Add to collected pieces", disabled: !supported },
    {
      label: "Answer",
      Icon: Reply,
      run: onAnswer,
      tip: "Quote and answer in your message",
      disabled: false,
    },
  ];
  return (
    <div
      className={`fork-actions ${at ? "fork-pill" : "fork-hover"}`}
      role="toolbar"
      aria-label={at ? "Selection actions" : "Reply block actions"}
      style={at ? { top: at.top, left: at.left } : hover?.style}
      data-gutter={(!at && hover?.gutter) || undefined}
      onMouseDown={(e) => e.preventDefault()}
    >
      {actions.map(({ label, Icon, run, tip, disabled }) => (
        <button
          key={label}
          type="button"
          aria-label={label}
          data-tip={disabled ? UNSUPPORTED : tip}
          disabled={disabled}
          title={disabled ? UNSUPPORTED : undefined}
          onClick={take(run)}
        >
          <Icon size={at ? 13 : 15} aria-hidden="true" />
          {at && label}
        </button>
      ))}
    </div>
  );
}
