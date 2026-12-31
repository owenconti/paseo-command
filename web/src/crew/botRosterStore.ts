import { compact, currentDrawer, setDrawer, useDrawer } from "./drawer";
/** A Bot's roster sidebar (HQRoster.tsx), attached between the crew list and the working panel while a Bot is selected:
 *  shown or tucked away (its header's ×, the Bot header's sessions pill, ⌘K) and its width, kept in localStorage. */
import { useSyncExternalStore } from "react";
import { readStore, writeStore } from "../api";

const HIDDEN = "crew:botRosterHidden";
const WIDTH = "crew:botRosterWidth";
export const BOT_ROSTER = { width: 280, min: 220, max: 440 };

let hidden = readStore<boolean>(HIDDEN, false) === true;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export const botRosterHidden = () => compact() ? currentDrawer() !== "roster" : hidden;
export function setBotRosterHidden(next: boolean): void {
  if (compact()) { setDrawer(next ? "closed" : "roster"); return; }
  if (next === hidden) return;
  hidden = next;
  writeStore(HIDDEN, hidden);
  listeners.forEach((l) => l());
}
export const toggleBotRoster = () => setBotRosterHidden(!botRosterHidden());
export function useBotRosterHidden() {
  const saved = useSyncExternalStore(subscribe, () => hidden);
  const drawer = useDrawer();
  return drawer === "wide" ? saved : drawer !== "roster";
}

/** Its width once resized (clamped), else the default. */
export function readBotRosterWidth(): number {
  const w = readStore<number | null>(WIDTH, null);
  return typeof w === "number" && Number.isFinite(w) ? clampBotRosterWidth(w) : BOT_ROSTER.width;
}
export const clampBotRosterWidth = (w: number) => Math.round(Math.max(BOT_ROSTER.min, Math.min(BOT_ROSTER.max, w)));
export function writeBotRosterWidth(w: number | null): number {
  const next = w === null ? BOT_ROSTER.width : clampBotRosterWidth(w);
  writeStore(WIDTH, w === null ? null : next);
  return next;
}
