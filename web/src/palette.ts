import { rank } from "../.blood/engine";

/** The part of Kiteford an entry belongs to, shown on its right. */
export const PAGES = [
  "Command",
  "Activity",
  "GitHub",
  "Settings",
  "App",
] as const;
export type Page = (typeof PAGES)[number];

/** One row of the command palette. */
export type Command = {
  id: string;
  label: string;
  /** The section it is listed under ("Actions", "Agents", …). */
  group: string;
  /** Its page: Command for the map and what's on it (the Bots, an agent's editor and browser too), Activity,
   * GitHub, Settings, else App (the window,
   * updates, text size, what's new). */
  page: Page;
  /** What a found thing is ("Agent", "Workspace", …), after its page. */
  kind?: string;
  /** Muted text after the label (where an agent or workspace is). */
  detail?: string;
  /** The keys that do the same, as the shortcuts dialog shows them. */
  keys?: string[][];
  /** Other words it answers to. */
  keywords?: string;
  /** Listed only for a search (agents, workspaces, projects, hosts). */
  searchOnly?: boolean;
  run: () => void;
};

/** Results shown at most: past this, the user narrows the search. */
export const MAX_RESULTS = 60;

/** The commands for `query`: with none, every command not kept for search,
 * in their own order; otherwise those matching every word, best first (a
 * match at the label's start, then at a word's start, then anywhere in the
 * label, then in its detail or keywords; scattered letters last). Among
 * equally good matches, those for `shown` (the page on screen) come first:
 * never ahead of a better match. */
export function rankCommands(
  commands: Command[],
  query: string,
  shown?: Page,
): Command[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  // Leave closures, keyboard handling and original object identities here.
  const indices = rank<number[]>({
    words,
    limit: MAX_RESULTS,
    entries: commands.map(c => ({
      label: c.label.toLowerCase(),
      terms: [c.detail, c.keywords, c.group].filter(Boolean).join(" ").toLowerCase(),
      current: c.page === shown,
      searchable: !!c.searchOnly,
    })),
  });
  return indices.map(i => commands[i]);
}
