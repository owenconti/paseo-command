import { states } from "../engine/fleet";
import { botVisibility } from "../../.blood/engine";
/** Bots tucked out of the crew list's Bots grid (the user's ask: hide rarely used bots without archiving them). Kept by
 *  the bot's page id (`Agent.id`, host-qualified: `SideCard.ids.client`, `HQSession.botId`) in localStorage as
 *  `crew:hiddenBots`, shared across the page (the grid's right-click menu, Bot options and ⌘K).
 *  A hidden bot still shows while it's active or needs you (`SURFACES`) or is open; a search finds every bot. */
import { useSyncExternalStore } from "react";
import { readStore, writeStore } from "../api";
import type { State as AgentState } from "../model/fleet";

const KEY = "crew:hiddenBots";
const read = (): string[] => {
  const v = readStore<unknown>(KEY, []);
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
};
let hidden: readonly string[] = read();
const listeners = new Set<() => void>();

export const hiddenBots = () => hidden;
export const isBotHidden = (id: string) => hidden.includes(id);
export function setBotHidden(id: string, hide: boolean): void {
  if (!id || hide === hidden.includes(id)) return;
  hidden = hide ? [...hidden, id] : hidden.filter((x) => x !== id);
  writeStore(KEY, hidden);
  listeners.forEach((l) => l());
}
export const toggleBotHidden = (id: string) => setBotHidden(id, !hidden.includes(id));

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useHiddenBots = () => useSyncExternalStore(subscribe, hiddenBots, hiddenBots);

/** States that bring a hidden bot back into the grid: it's working, has an unread reply, or needs you. */
export const SURFACES: readonly AgentState[] = states.filter((_, i) => botVisibility({ state: i, hidden: true, selected: false, searching: false, reveal: false }) === 0);

export type BotShown<T> = { bot: T; hidden: boolean };
/** Which bots the grid shows, in order, each marked hidden or not, and how many are tucked away (hidden, not shown).
 *  `searching`: every bot the caller's search matched shows. `reveal`: the header's toggle shows the tucked ones too. */
export function shownBots<T extends { key: string; state: AgentState }>(
  bots: readonly T[],
  idOf: (bot: T) => string | undefined,
  hiddenIds: readonly string[],
  opts: { selected?: string | null; reveal?: boolean; searching?: boolean },
): { shown: BotShown<T>[]; tucked: number } {
  const shown: BotShown<T>[] = [];
  let tucked = 0;
  for (const bot of bots) {
    const id = idOf(bot);
    const hid = !!id && hiddenIds.includes(id);
    const mode = botVisibility({
      state: states.indexOf(bot.state), hidden: hid, selected: bot.key === opts.selected,
      searching: !!opts.searching, reveal: !!opts.reveal,
    });
    if (mode === 1 || mode === 3) tucked++;
    if (mode !== 1) shown.push({ bot, hidden: mode !== 0 });
  }
  return { shown, tucked };
}
