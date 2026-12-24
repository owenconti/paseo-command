/** One shared clock for every robot's and drone's frames (`Robot`, `Drones` in parts.tsx).
 *
 * Why not CSS: in WebKit any `steps()` animation (the old stacked frames, each fading in and out on its own delay)
 * keeps the page's rendering running every display frame, restyling and repainting the robots 60 times a second
 * although they change 6 times. With a dozen agents working that was most of the page's CPU. Here each robot is one
 * element and a single timer moves its sheet's `background-position` only when a frame is due: about ten writes a
 * second for the whole page, and nothing at all with reduced motion, a hidden page, or no robot moving.
 * Keep it that way: don't bring back `steps()` keyframes or one animation per frame. */

/** How a set of frames is played: work frames in turn, drone frames in turn, or an idle robot's occasional blink. */
export type FrameKind = "work" | "drone" | "blink";

const WORK_MS = 170;
const DRONE_MS = 250;
/** An idle robot opens for most of its cycle and blinks (its second frame) near the end. */
const BLINK = { cycle: 3400, from: 3060, to: 3230 };

/** The frame `kind` shows at time `t` (ms), and when that changes next. Pure. */
export function frameAt(kind: FrameKind, t: number): { index: number; next: number } {
  if (kind === "work") return { index: Math.floor(t / WORK_MS) % 4, next: (Math.floor(t / WORK_MS) + 1) * WORK_MS };
  if (kind === "drone") return { index: Math.floor(t / DRONE_MS) % 2, next: (Math.floor(t / DRONE_MS) + 1) * DRONE_MS };
  const start = Math.floor(t / BLINK.cycle) * BLINK.cycle;
  const at = t - start;
  if (at < BLINK.from) return { index: 0, next: start + BLINK.from };
  if (at < BLINK.to) return { index: 1, next: start + BLINK.to };
  return { index: 0, next: start + BLINK.cycle + BLINK.from };
}

type Entry = { el: HTMLElement; kind: FrameKind; positions: string[]; shown: number };
const entries = new Set<Entry>();
let timer: ReturnType<typeof setTimeout> | undefined;
let reduced: MediaQueryList | undefined;
let listening = false;

const still = () => (reduced?.matches ?? false) || (typeof document !== "undefined" && document.hidden);

function show(e: Entry, index: number) {
  if (e.shown === index) return;
  e.shown = index;
  e.el.style.backgroundPosition = e.positions[index] ?? e.positions[0]!;
}

function tick() {
  timer = undefined;
  if (!entries.size) return;
  if (still()) {
    for (const e of entries) show(e, 0);
    return;
  }
  const now = performance.now();
  let next = Infinity;
  for (const e of entries) {
    const f = frameAt(e.kind, now);
    show(e, f.index);
    next = Math.min(next, f.next);
  }
  // A millisecond past the boundary, so the frame due is the one shown.
  timer = setTimeout(tick, Math.max(1, next - now + 1));
}

function restart() {
  if (timer !== undefined) clearTimeout(timer);
  tick();
}

function listen() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  reduced?.addEventListener?.("change", restart);
  document.addEventListener("visibilitychange", restart);
}

/** Plays `positions` (each a CSS `background-position`, the first the one the element already shows) on `el` until
 *  the returned function is called. */
export function playFrames(el: HTMLElement, kind: FrameKind, positions: string[]): () => void {
  if (positions.length < 2) return () => {};
  listen();
  const entry: Entry = { el, kind, positions, shown: 0 };
  entries.add(entry);
  // Again from now: this one's next frame may come before the timer set for the others.
  restart();
  return () => {
    entries.delete(entry);
    if (!entries.size && timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  };
}
