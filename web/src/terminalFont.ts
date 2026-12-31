/**
 * The macOS app's terminal font (Settings → Terminal): its family, size, line height and letter spacing, for
 * your editor's terminal. The app keeps them in its preferences; the page asks
 * for them (`terminalFont`) and the installed monospaced families, and sets them (`terminalFont` with `set`);
 * the app answers each, and ⌘+ / ⌘− / ⌘0 in a terminal, with `paseo:terminal-font`. In a browser there is none.
 */
import { useEffect, useSyncExternalStore } from "react";
import { lineHeight, terminalFont } from "../.blood/engine";
import { askAppTerminalFont, macApp, postAppTerminalFont } from "./worldBridge";

export type TerminalFontValues = { family: string; size: number; lineHeight: number; letterSpacing: number };
export type TerminalFont = TerminalFontValues & {
  defaults: TerminalFontValues;
  ranges: Record<"size" | "lineHeight" | "letterSpacing", [number, number]>;
  /** The installed monospaced families ("" is the system's monospace, not listed). */
  families: string[];
};

let font: TerminalFont | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());
let revision = -1;
let listening = false;
function listen() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("paseo:terminal-font", (event) => {
    const detail = (event as CustomEvent).detail as (Partial<TerminalFont> & { revision?: number }) | null;
    if (!detail || typeof detail.size !== "number") return;
    if (typeof detail.revision === "number") {
      if (detail.revision <= revision) {
        // The inventory requested on mount may have arrived late. Take only
        // the inventory, never an older zoom or slider position.
        if (font && detail.families && !font.families.length) {
          font = { ...font, families: detail.families };
          emit();
        }
        return;
      }
      revision = detail.revision;
    }
    // A change's answer leaves the families out; the ones asked for stay.
    font = { ...(font ?? { families: [] }), ...detail } as TerminalFont;
    emit();
  });
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The terminal font, asked for as it's first shown (null in a browser, or until the app answers). */
export function useTerminalFont(): TerminalFont | null {
  useEffect(() => {
    if (!macApp()) return;
    listen();
    askAppTerminalFont();
  }, []);
  return useSyncExternalStore(subscribe, () => font);
}

/** Change some of the values; the app clamps them (refusing a line height that can't work), applies them to every terminal and answers. */
export function setTerminalFont(change: Partial<TerminalFontValues>) {
  if (font) {
    const { family, size, lineHeight, letterSpacing } = font;
    const next = terminalFont<TerminalFontValues>({
      font: { family, size, lineHeight, letterSpacing }, change,
      families: change.family === undefined ? [] : font.families,
    });
    font = { ...font, ...next };
    emit();
  }
  postAppTerminalFont(change);
}

/**
 * A typed line height, or why it can't be one: any positive number up to the app's largest (`ranges.lineHeight[1]`,
 * where SwiftTerm's cells stop growing), else the app keeps the last good one.
 */
export function parseLineHeight(text: string, max: number): { value: number } | { problem: string } {
  const typed = text.trim();
  if (!typed) return { problem: "Type a line height, such as 1.2." };
  const value = Number(typed);
  const problem = lineHeight(value, max);
  if (problem === 1) return { problem: `“${typed}” isn’t a number.` };
  if (problem === 2) return { problem: "A line height must be more than 0." };
  if (problem === 3) return { problem: `At most ${max}: the terminal’s lines can’t be any taller.` };
  return { value };
}

/** A family's name as shown: the system's monospace is "" in the app. */
export const familyLabel = (family: string) => family || "System monospace";
/** The CSS family a preview is drawn in. */
export const familyCss = (family: string) =>
  family ? `"${family.replace(/["\\]/g, "")}", ui-monospace, monospace` : "ui-monospace, SFMono-Regular, Menlo, monospace";
