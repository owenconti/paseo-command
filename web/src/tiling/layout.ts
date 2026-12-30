/**
 * Pure binary-split tiling layout model for a workspace's Command view.
 *
 * All available workspace tabs — every agent in the workspace, their reply
 * forks, and the workspace tools (Files, Terminal, Browser) —
 * live directly in the panes' unified tab bars (no duplicate top bar).
 * Users drag any tab onto any pane's edge to split, center/tab bar to stack
 * or reorder, or close tabs into `closed` (re-openable via any pane's + menu).
 *
 * Invariants preserved by every exported operation:
 *  - Every TabId appears at most once across `root` and `closed`.
 *  - Every leaf pane has at least one tab, and its `active` tab is in `tabs`.
 *  - `focusedPane` names an existing leaf pane in `root`.
 *  - Every split `ratio` stays within [MIN_RATIO, MAX_RATIO].
 */

export type TabId = string;
export type ToolKind = "files" | "terminal" | "browser";
export type DropZone = "center" | "left" | "right" | "top" | "bottom";
export type SplitDir = "row" | "col";

export type ParsedTab =
  | { kind: "agent"; agentId: string }
  | { kind: "fork"; agentId: string; forkId: string }
  | { kind: "tool"; tool: ToolKind }
  | { kind: "memory" }
  | { kind: "settings" }
  | { kind: "draft"; draftId: string };

export type TilePane = {
  type: "pane";
  id: string;
  tabs: TabId[];
  active: TabId;
};

export type TileSplit = {
  type: "split";
  id: string;
  /** "row" lays children side by side (left | right); "col" stacks them (top / bottom). */
  dir: SplitDir;
  /** Share of the split's primary axis allocated to `a`, clamped to [MIN_RATIO, MAX_RATIO]. */
  ratio: number;
  a: TileNode;
  b: TileNode;
};

export type TileNode = TilePane | TileSplit;

export type WorkspaceLayout = {
  root: TileNode;
  focusedPane: string;
  /** Tabs explicitly closed by the user (available to reopen via a pane's + menu). */
  closed?: TabId[];
};

export const MIN_RATIO = 0.15;
export const MAX_RATIO = 0.85;

// Tab IDs use `encodeURIComponent` on variable segments so IDs containing ":" (or "|") round-trip cleanly.
export const agentTabId = (agentId: string): TabId => `agent:${encodeURIComponent(agentId)}`;
export const forkTabId = (agentId: string, forkId: string): TabId =>
  `fork:${encodeURIComponent(agentId)}:${encodeURIComponent(forkId)}`;
export const toolTabId = (tool: ToolKind): TabId => `tool:${tool}`;
/** A Bot's Memory tab: its personality and memories (BotMemory.tsx). */
export const memoryTabId = (): TabId => "memory";
/** A Bot's Settings tab: its name, avatar, linked projects, reset and remove (BotSettings.tsx). */
export const botSettingsTabId = (): TabId => "bot-settings";
export const draftTabId = (draftId: string): TabId => `draft:${encodeURIComponent(draftId)}`;

const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return null;
  }
};

export function parseTabId(id: TabId): ParsedTab | null {
  if (id === "tool:files") return { kind: "tool", tool: "files" };
  if (id === "tool:terminal") return { kind: "tool", tool: "terminal" };
  if (id === "tool:browser") return { kind: "tool", tool: "browser" };
  if (id === "memory") return { kind: "memory" };
  if (id === "bot-settings") return { kind: "settings" };
  if (id.startsWith("agent:")) {
    const agentId = decode(id.slice("agent:".length));
    return agentId ? { kind: "agent", agentId } : null;
  }
  if (id.startsWith("fork:")) {
    const rest = id.slice("fork:".length);
    const sep = rest.indexOf(":");
    if (sep <= 0) return null;
    const agentId = decode(rest.slice(0, sep));
    const forkId = decode(rest.slice(sep + 1));
    return agentId && forkId ? { kind: "fork", agentId, forkId } : null;
  }
  if (id.startsWith("draft:")) {
    const draftId = decode(id.slice("draft:".length));
    return draftId ? { kind: "draft", draftId } : null;
  }
  return null;
}

export const isToolTab = (id: TabId): boolean => id.startsWith("tool:");
export const isDraftTab = (id: TabId): boolean => id.startsWith("draft:");

export function clampRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return 0.5;
  return Math.max(MIN_RATIO, Math.min(MAX_RATIO, Math.round(ratio * 1000) / 1000));
}

function collectIds(node: TileNode, out = new Set<string>()): Set<string> {
  out.add(node.id);
  if (node.type === "split") {
    collectIds(node.a, out);
    collectIds(node.b, out);
  }
  return out;
}

function freshId(node: TileNode | null, prefix: "p" | "s"): string {
  const used = node ? collectIds(node) : new Set<string>();
  let n = 1;
  while (used.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

function withClosed(root: TileNode, preferredFocus: string, closed?: TabId[]): WorkspaceLayout {
  const pane = findPane(root, preferredFocus) ?? allPanes(root)[0];
  const open = allOpenTabs(root);
  const cleaned = closed?.filter((t, i, arr) => !open.has(t) && arr.indexOf(t) === i);
  return cleaned && cleaned.length ? { root, focusedPane: pane.id, closed: cleaned } : { root, focusedPane: pane.id };
}

function withoutClosed(closed: TabId[] | undefined, tab: TabId): TabId[] | undefined {
  if (!closed?.length || !closed.includes(tab)) return closed;
  const next = closed.filter((t) => t !== tab);
  return next.length ? next : undefined;
}

/** Registered workspaces without a conversation start on Files. A saved layout takes precedence. */
export const workspacePrimaryTab = (agents: { id: string }[]): TabId =>
  agents.length ? agentTabId(agents[0].id) : toolTabId("files");

/** Single-pane default layout containing `primaryTab` (active) plus any additional `initialTabs`. */
export function defaultLayout(primaryTab: TabId, initialTabs?: TabId[]): WorkspaceLayout {
  const tabs: TabId[] = [];
  const seen = new Set<TabId>();
  if (initialTabs?.length) {
    for (const t of initialTabs) {
      if (!seen.has(t)) {
        seen.add(t);
        tabs.push(t);
      }
    }
  }
  if (!seen.has(primaryTab)) tabs.unshift(primaryTab);
  return {
    root: { type: "pane", id: "p1", tabs, active: primaryTab },
    focusedPane: "p1",
  };
}

export function allPanes(node: TileNode, out: TilePane[] = []): TilePane[] {
  if (node.type === "pane") out.push(node);
  else {
    allPanes(node.a, out);
    allPanes(node.b, out);
  }
  return out;
}

export function findPane(node: TileNode, paneId: string): TilePane | null {
  if (node.type === "pane") return node.id === paneId ? node : null;
  return findPane(node.a, paneId) ?? findPane(node.b, paneId);
}

export function findPaneWithTab(node: TileNode, tab: TabId): TilePane | null {
  if (node.type === "pane") return node.tabs.includes(tab) ? node : null;
  return findPaneWithTab(node.a, tab) ?? findPaneWithTab(node.b, tab);
}

export function allOpenTabs(node: TileNode): Set<TabId> {
  const out = new Set<TabId>();
  for (const p of allPanes(node)) for (const t of p.tabs) out.add(t);
  return out;
}

export function totalTabs(node: TileNode): number {
  return allPanes(node).reduce((n, p) => n + p.tabs.length, 0);
}

export function activeTabInFocusedPane(layout: WorkspaceLayout): TabId {
  const pane = findPane(layout.root, layout.focusedPane) ?? allPanes(layout.root)[0];
  return pane.active;
}

function mapNode(node: TileNode, fn: (pane: TilePane) => TileNode): TileNode {
  if (node.type === "pane") return fn(node);
  const a = mapNode(node.a, fn);
  const b = mapNode(node.b, fn);
  return a === node.a && b === node.b ? node : { ...node, a, b };
}

/** Removes `tab` from whichever pane holds it, collapsing any pane that becomes empty. Returns null if the whole tree empties. */
function removeTabFromNode(node: TileNode, tab: TabId): TileNode | null {
  if (node.type === "pane") {
    const idx = node.tabs.indexOf(tab);
    if (idx < 0) return node;
    const tabs = node.tabs.filter((t) => t !== tab);
    if (!tabs.length) return null;
    const active = node.active === tab ? tabs[Math.min(idx, tabs.length - 1)] : node.active;
    return { ...node, tabs, active };
  }
  const a = removeTabFromNode(node.a, tab);
  const b = removeTabFromNode(node.b, tab);
  if (!a && !b) return null;
  if (!a) return b;
  if (!b) return a;
  return a === node.a && b === node.b ? node : { ...node, a, b };
}

export function focusPane(layout: WorkspaceLayout, paneId: string): WorkspaceLayout {
  if (layout.focusedPane === paneId || !findPane(layout.root, paneId)) return layout;
  return { ...layout, focusedPane: paneId };
}

export function activateTab(layout: WorkspaceLayout, paneId: string, tab: TabId): WorkspaceLayout {
  const target = findPane(layout.root, paneId);
  if (!target || !target.tabs.includes(tab)) return layout;
  if (target.active === tab && layout.focusedPane === paneId) return layout;
  const root = mapNode(layout.root, (p) => (p.id === paneId ? { ...p, active: tab } : p));
  return withClosed(root, paneId, layout.closed);
}

export function focusTab(layout: WorkspaceLayout, tab: TabId): WorkspaceLayout {
  const pane = findPaneWithTab(layout.root, tab);
  if (!pane) return layout;
  return activateTab(layout, pane.id, tab);
}

/**
 * Rotates through tabs in the focused pane (`delta = 1` forward, `-1` backward), wrapping around.
 * When the focused pane holds only a single tab and other split panes exist, rotates focus to the
 * next/previous pane instead so ⌘E / ⇧⌘E stays useful in single-tab splits.
 */
export function cycleTab(
  layout: WorkspaceLayout,
  delta: 1 | -1 = 1,
  preferredPaneId?: string | null,
): WorkspaceLayout {
  const panes = allPanes(layout.root);
  if (!panes.length) return layout;
  const focused =
    (preferredPaneId ? findPane(layout.root, preferredPaneId) : null) ??
    findPane(layout.root, layout.focusedPane) ??
    panes[0];
  if (focused.tabs.length > 1) {
    const idx = focused.tabs.indexOf(focused.active);
    const nextIdx =
      idx < 0
        ? delta > 0
          ? 0
          : focused.tabs.length - 1
        : (idx + delta + focused.tabs.length) % focused.tabs.length;
    return activateTab(layout, focused.id, focused.tabs[nextIdx]);
  }
  if (panes.length > 1) {
    const paneIdx = panes.findIndex((p) => p.id === focused.id);
    const nextPane = panes[(paneIdx + delta + panes.length) % panes.length];
    return focusPane(layout, nextPane.id);
  }
  return layout;
}

/** Split `targetPaneId` along `zone` with a new pane holding `tab`. */
function splitPaneWithTab(
  root: TileNode,
  targetPaneId: string,
  tab: TabId,
  zone: Exclude<DropZone, "center">,
  ratio = 0.5,
): { root: TileNode; newPaneId: string } {
  const newPaneId = freshId(root, "p");
  const splitId = freshId(root, "s");
  const dir: SplitDir = zone === "left" || zone === "right" ? "row" : "col";
  const before = zone === "left" || zone === "top";
  const created: TilePane = { type: "pane", id: newPaneId, tabs: [tab], active: tab };
  const next = mapNode(root, (p) => {
    if (p.id !== targetPaneId) return p;
    return {
      type: "split",
      id: splitId,
      dir,
      ratio: clampRatio(ratio),
      a: before ? created : p,
      b: before ? p : created,
    };
  });
  return { root: next, newPaneId };
}

export type OpenMode = "active" | "side" | "tool" | "fork";

/**
 * Opens or focuses `tab` in the workspace layout, removing it from `closed` if dismissed.
 *  - "tool": shows `tab` beside the conversation — joins an existing tool pane if one is open,
 *    or pops `tab` out of a conversation pane into a right split (ratio 0.45).
 *  - "fork": shows `tab` beside its parent conversation — pops out of a lone/parent pane into
 *    a right split (ratio 0.54), or joins a non-parent pane if splits already exist.
 *  - "side": splits `tab` to the right of the focused pane (moving it if already stacked in a multi-tab pane).
 *  - "active": focuses `tab` where it lives, or adds it to the focused pane (preferring a non-tool pane).
 */
export function openTab(layout: WorkspaceLayout, tab: TabId, mode: OpenMode = "active"): WorkspaceLayout {
  const closed = withoutClosed(layout.closed, tab);
  const existing = findPaneWithTab(layout.root, tab);
  const panes = allPanes(layout.root);
  const focused = findPane(layout.root, layout.focusedPane) ?? panes[0];

  if (mode === "side") {
    if (existing) {
      if (existing.tabs.length === 1) return withClosed(layout.root, existing.id, closed);
      const pruned = removeTabFromNode(layout.root, tab);
      if (!pruned) return defaultLayout(tab);
      const anchor = findPane(pruned, focused.id) ?? allPanes(pruned)[0];
      const { root, newPaneId } = splitPaneWithTab(pruned, anchor.id, tab, "right", 0.5);
      return withClosed(root, newPaneId, closed);
    }
    const { root, newPaneId } = splitPaneWithTab(layout.root, focused.id, tab, "right", 0.5);
    return withClosed(root, newPaneId, closed);
  }

  if (mode === "tool") {
    if (existing && (isToolTab(existing.active) || (panes.length > 1 && existing.tabs.every(isToolTab)))) {
      return activateTab(withClosed(layout.root, layout.focusedPane, closed), existing.id, tab);
    }
    // Look for an existing dedicated tool pane to stack into.
    const toolPane =
      panes.find((p) => p.id !== existing?.id && isToolTab(p.active)) ??
      panes.find((p) => p.id !== existing?.id && p.tabs.every(isToolTab));
    if (toolPane) {
      const pruned = existing ? removeTabFromNode(layout.root, tab) : layout.root;
      if (!pruned) return defaultLayout(tab);
      const root = mapNode(pruned, (p) =>
        p.id === toolPane.id ? { ...p, tabs: [...p.tabs, tab], active: tab } : p,
      );
      return withClosed(root, toolPane.id, closed);
    }
    // Pop out into a side split if the tab lives inside a multi-tab pane (or wasn't open).
    if (!existing) {
      const { root, newPaneId } = splitPaneWithTab(layout.root, focused.id, tab, "right", 0.45);
      return withClosed(root, newPaneId, closed);
    }
    if (existing.tabs.length > 1) {
      const pruned = removeTabFromNode(layout.root, tab);
      if (!pruned) return defaultLayout(tab);
      const anchor = findPane(pruned, existing.id) ?? allPanes(pruned)[0];
      const { root, newPaneId } = splitPaneWithTab(pruned, anchor.id, tab, "right", 0.45);
      return withClosed(root, newPaneId, closed);
    }
    return activateTab(withClosed(layout.root, layout.focusedPane, closed), existing.id, tab);
  }

  if (mode === "fork") {
    const parsed = parseTabId(tab);
    const parentTab = parsed?.kind === "fork" ? agentTabId(parsed.agentId) : null;
    if (existing && panes.length > 1 && (!parentTab || existing.active !== parentTab)) {
      return activateTab(withClosed(layout.root, layout.focusedPane, closed), existing.id, tab);
    }
    // Remove from current pane first if it's stacked alongside its parent conversation.
    const base = existing && existing.tabs.length > 1 ? removeTabFromNode(layout.root, tab) : existing ? null : layout.root;
    if (existing && !base) {
      return activateTab(withClosed(layout.root, layout.focusedPane, closed), existing.id, tab);
    }
    const baseRoot = base ?? layout.root;
    const basePanes = allPanes(baseRoot);
    if (basePanes.length === 1) {
      const { root, newPaneId } = splitPaneWithTab(baseRoot, basePanes[0].id, tab, "right", 0.54);
      return withClosed(root, newPaneId, closed);
    }
    const other =
      basePanes.find((p) => (!parentTab || p.active !== parentTab) && p.tabs.some((t) => t.startsWith("fork:"))) ??
      basePanes.find((p) => !parentTab || p.active !== parentTab);
    if (other) {
      const root = mapNode(baseRoot, (p) =>
        p.id === other.id ? { ...p, tabs: [...p.tabs, tab], active: tab } : p,
      );
      return withClosed(root, other.id, closed);
    }
    const anchor = findPane(baseRoot, focused.id) ?? basePanes[0];
    const { root, newPaneId } = splitPaneWithTab(baseRoot, anchor.id, tab, "right", 0.54);
    return withClosed(root, newPaneId, closed);
  }

  // "active": focus where it lives, or open into the focused pane.
  if (existing) return activateTab(withClosed(layout.root, layout.focusedPane, closed), existing.id, tab);
  const root = mapNode(layout.root, (p) =>
    p.id === focused.id ? { ...p, tabs: [...p.tabs, tab], active: tab } : p,
  );
  return withClosed(root, focused.id, closed);
}

/**
 * Drops `tab` onto `targetPaneId` at `zone`.
 *  - `zone === "center"`: stacks into `targetPaneId` (or reorders within it at `insertIndex`).
 *  - `zone === "left" | "right" | "top" | "bottom"`: splits `targetPaneId` in that direction.
 */
export function dropTab(
  layout: WorkspaceLayout,
  tab: TabId,
  targetPaneId: string,
  zone: DropZone,
  insertIndex?: number,
): WorkspaceLayout {
  const target = findPane(layout.root, targetPaneId);
  if (!target) return layout;

  const closed = withoutClosed(layout.closed, tab);
  const source = findPaneWithTab(layout.root, tab);

  // Dropping the sole tab of a pane onto that same pane is always a no-op (just focus it).
  if (source && source.id === targetPaneId && source.tabs.length === 1) {
    return focusPane(layout, targetPaneId);
  }

  if (zone === "center") {
    if (source && source.id === targetPaneId) {
      const from = source.tabs.indexOf(tab);
      const without = source.tabs.filter((t) => t !== tab);
      const rawIdx = insertIndex === undefined ? without.length : insertIndex > from ? insertIndex - 1 : insertIndex;
      const at = Math.max(0, Math.min(without.length, rawIdx));
      const tabs = [...without.slice(0, at), tab, ...without.slice(at)];
      const root = mapNode(layout.root, (p) => (p.id === targetPaneId ? { ...p, tabs, active: tab } : p));
      return withClosed(root, targetPaneId, closed);
    }
    const pruned = source ? removeTabFromNode(layout.root, tab) : layout.root;
    if (!pruned) return withClosed(defaultLayout(tab).root, "p1", closed);
    const root = mapNode(pruned, (p) => {
      if (p.id !== targetPaneId) return p;
      const at = insertIndex === undefined ? p.tabs.length : Math.max(0, Math.min(p.tabs.length, insertIndex));
      const tabs = [...p.tabs.slice(0, at), tab, ...p.tabs.slice(at)];
      return { ...p, tabs, active: tab };
    });
    return withClosed(root, targetPaneId, closed);
  }

  const pruned = source ? removeTabFromNode(layout.root, tab) : layout.root;
  if (!pruned || !findPane(pruned, targetPaneId)) return withClosed(defaultLayout(tab).root, "p1", closed);
  const { root, newPaneId } = splitPaneWithTab(pruned, targetPaneId, tab, zone, 0.5);
  return withClosed(root, newPaneId, closed);
}

/** Closes `tab` from the tiling canvas and records it in `closed` so it stays reachable from the + menu (draft tabs discard cleanly). */
export function closeTab(layout: WorkspaceLayout, tab: TabId): WorkspaceLayout {
  if (totalTabs(layout.root) <= 1) return layout;
  const pruned = removeTabFromNode(layout.root, tab);
  if (!pruned) return layout;
  const closed = isDraftTab(tab)
    ? layout.closed
    : layout.closed?.includes(tab)
      ? layout.closed
      : [...(layout.closed ?? []), tab];
  return withClosed(pruned, layout.focusedPane, closed);
}

/**
 * Hides a currently visible tool tab (`F`, `B`) without removing it from the workspace's tab bar:
 * if it sits in a separate split pane, docks it back as an inactive tab in a conversation pane
 * (collapsing its split if emptied); if it's active in the sole pane, switches back to a non-tool tab.
 */
export function hideToolTab(layout: WorkspaceLayout, tab: TabId): WorkspaceLayout {
  const pane = findPaneWithTab(layout.root, tab);
  if (!pane || pane.active !== tab) return layout;
  const panes = allPanes(layout.root);
  if (panes.length === 1) {
    const other = pane.tabs.find((t) => !isToolTab(t));
    return other ? activateTab(layout, pane.id, other) : layout;
  }
  const dest =
    panes.find((p) => p.id !== pane.id && !isToolTab(p.active)) ??
    panes.find((p) => p.id !== pane.id);
  if (!dest) return layout;
  const pruned = removeTabFromNode(layout.root, tab);
  if (!pruned) return layout;
  const root = mapNode(pruned, (p) =>
    p.id === dest.id ? { ...p, tabs: [...p.tabs, tab] } : p,
  );
  return withClosed(root, dest.id, layout.closed);
}

/**
 * Hides every currently visible tool pane (`⌥⌘B`) while preserving the tool tabs as inactive tabs
 * inside the primary conversation pane, so the conversation reclaims full width without losing tabs.
 */
export function hideTools(layout: WorkspaceLayout): WorkspaceLayout {
  const panes = allPanes(layout.root);
  const nonToolPane = panes.find((p) => !isToolTab(p.active)) ?? panes.find((p) => p.tabs.some((t) => !isToolTab(t)));
  if (!nonToolPane) return layout;
  let root = layout.root;
  const docked: TabId[] = [];
  for (const p of panes) {
    if (p.id === nonToolPane.id) continue;
    if (!isToolTab(p.active) && !p.tabs.every(isToolTab)) continue;
    for (const t of p.tabs) {
      if (isToolTab(t)) {
        const next = removeTabFromNode(root, t);
        if (next) {
          root = next;
          docked.push(t);
        }
      }
    }
  }
  if (docked.length) {
    root = mapNode(root, (p) => (p.id === nonToolPane.id ? { ...p, tabs: [...p.tabs, ...docked] } : p));
  }
  // If the remaining primary pane itself has a tool tab active, switch back to its first non-tool tab.
  const primary = findPane(root, nonToolPane.id) ?? allPanes(root)[0];
  if (isToolTab(primary.active)) {
    const conv = primary.tabs.find((t) => !isToolTab(t));
    if (conv) {
      root = mapNode(root, (p) => (p.id === primary.id ? { ...p, active: conv } : p));
    }
  }
  if (root === layout.root && layout.focusedPane === primary.id) return layout;
  return withClosed(root, primary.id, layout.closed);
}

/** Closes every open tool tab (`tool:*`) into `closed`, keeping at least one tab open. */
export function closeTools(layout: WorkspaceLayout): WorkspaceLayout {
  let next = layout;
  for (const tab of allOpenTabs(layout.root)) {
    if (isToolTab(tab)) next = closeTab(next, tab);
  }
  return next;
}

/** Replaces `oldTab` with `newTab` in place (e.g., when a draft fork becomes a created fork). */
export function replaceTab(layout: WorkspaceLayout, oldTab: TabId, newTab: TabId): WorkspaceLayout {
  if (oldTab === newTab) return layout;
  const closed = withoutClosed(withoutClosed(layout.closed, oldTab), newTab);
  const oldPane = findPaneWithTab(layout.root, oldTab);
  if (!oldPane) return focusTab(withClosed(layout.root, layout.focusedPane, closed), newTab);
  const cleaned = findPaneWithTab(layout.root, newTab) ? removeTabFromNode(layout.root, newTab) : layout.root;
  if (!cleaned) return withClosed(defaultLayout(newTab).root, "p1", closed);
  const root = mapNode(cleaned, (p) => {
    if (!p.tabs.includes(oldTab)) return p;
    return {
      ...p,
      tabs: p.tabs.map((t) => (t === oldTab ? newTab : t)),
      active: p.active === oldTab ? newTab : p.active,
    };
  });
  return withClosed(root, oldPane.id, closed);
}

export function setSplitRatio(layout: WorkspaceLayout, splitId: string, ratio: number): WorkspaceLayout {
  const clamped = clampRatio(ratio);
  const walk = (node: TileNode): TileNode => {
    if (node.type === "pane") return node;
    if (node.id === splitId) return node.ratio === clamped ? node : { ...node, ratio: clamped };
    const a = walk(node.a);
    const b = walk(node.b);
    return a === node.a && b === node.b ? node : { ...node, a, b };
  };
  const root = walk(layout.root);
  return root === layout.root ? layout : { ...layout, root };
}

/**
 * Reconciles `layout` against the live ordered `availableTabs` for the workspace:
 *  - Drops tabs no longer in `availableTabs` (or `keepOpen`, e.g. still-loading forks).
 *  - Automatically surfaces newly-arrived workspace tabs (agents, forks, tools)
 *    that aren't open and weren't explicitly dismissed into `closed`, without stealing focus.
 *  - Returns the exact same `layout` reference when nothing changed (safe for React memo/effects).
 */
export function reconcileLayout(
  layout: WorkspaceLayout,
  availableTabs: TabId[],
  fallbackTab: TabId,
  keepOpen?: Set<TabId>,
): WorkspaceLayout {
  const valid = new Set(availableTabs);
  if (keepOpen) for (const t of keepOpen) valid.add(t);

  const prune = (node: TileNode): TileNode | null => {
    if (node.type === "pane") {
      const tabs = node.tabs.filter((t) => valid.has(t));
      if (!tabs.length) return null;
      const active = tabs.includes(node.active) ? node.active : tabs[0];
      if (tabs.length === node.tabs.length && active === node.active) return node;
      return { ...node, tabs, active };
    }
    const a = prune(node.a);
    const b = prune(node.b);
    if (!a && !b) return null;
    if (!a) return b;
    if (!b) return a;
    return a === node.a && b === node.b ? node : { ...node, a, b };
  };

  let root = prune(layout.root);
  if (!root) {
    const fresh = defaultLayout(fallbackTab, availableTabs);
    const freshPane = fresh.root as TilePane;
    if (
      layout.root.type === "pane" &&
      layout.root.id === "p1" &&
      layout.focusedPane === "p1" &&
      !layout.closed?.length &&
      layout.root.active === freshPane.active &&
      layout.root.tabs.length === freshPane.tabs.length &&
      layout.root.tabs.every((t, i) => t === freshPane.tabs[i])
    ) {
      return layout;
    }
    return fresh;
  }

  const open = allOpenTabs(root);
  const rawClosed = layout.closed ?? [];
  const nextClosed = rawClosed.filter((t, i, arr) => valid.has(t) && !open.has(t) && arr.indexOf(t) === i);
  const closedChanged = nextClosed.length !== rawClosed.length || nextClosed.some((t, i) => t !== rawClosed[i]);
  const closedSet = new Set(nextClosed);

  const missing = availableTabs.filter((t) => !open.has(t) && !closedSet.has(t));
  if (!missing.length && root === layout.root && !closedChanged && findPane(root, layout.focusedPane)) {
    return layout;
  }

  // Surface newly-available tabs as inactive tabs without disrupting existing splits, order, or active tabs.
  for (const tab of missing) {
    const panes = allPanes(root);
    const parsed = parseTabId(tab);
    const focused = findPane(root, layout.focusedPane) ?? panes[0];
    // The first layout can be saved before the fork list arrives. Insert new threads beside
    // their agent, after any existing siblings, without moving tabs the user already arranged.
    const parent = parsed?.kind === "fork" ? agentTabId(parsed.agentId) : undefined;
    const target = (parent && findPaneWithTab(root, parent)) || focused;
    const tabs = [...target.tabs];
    let at = tabs.length;
    if (parent && parsed?.kind === "fork" && tabs.includes(parent)) {
      at = tabs.indexOf(parent) + 1;
      while (at < tabs.length) {
        const sibling = parseTabId(tabs[at]);
        if (sibling?.kind !== "fork" || sibling.agentId !== parsed.agentId) break;
        at++;
      }
    }
    tabs.splice(at, 0, tab);
    root = mapNode(root, (p) => p.id === target.id ? { ...p, tabs } : p);
  }

  return withClosed(root, layout.focusedPane, nextClosed);
}

/** Validates untrusted JSON from localStorage into a clean, deduplicated WorkspaceLayout. */
export function parseStoredLayout(raw: unknown): WorkspaceLayout | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const seenTabs = new Set<TabId>();
  const seenIds = new Set<string>();
  let seq = 1;
  const uniqueId = (rawId: unknown, prefix: "p" | "s") => {
    if (typeof rawId === "string" && rawId && !seenIds.has(rawId)) {
      seenIds.add(rawId);
      return rawId;
    }
    while (seenIds.has(`${prefix}${seq}`)) seq++;
    const id = `${prefix}${seq++}`;
    seenIds.add(id);
    return id;
  };
  const walk = (node: unknown): TileNode | null => {
    if (!node || typeof node !== "object") return null;
    const n = node as Record<string, unknown>;
    if (n.type === "pane") {
      if (!Array.isArray(n.tabs)) return null;
      const tabs: TabId[] = [];
      for (const t of n.tabs) {
        if (typeof t === "string" && parseTabId(t) && !seenTabs.has(t)) {
          seenTabs.add(t);
          tabs.push(t);
        }
      }
      if (!tabs.length) return null;
      const active = typeof n.active === "string" && tabs.includes(n.active) ? n.active : tabs[0];
      return { type: "pane", id: uniqueId(n.id, "p"), tabs, active };
    }
    if (n.type === "split") {
      const dir: SplitDir = n.dir === "col" ? "col" : "row";
      const ratio = clampRatio(typeof n.ratio === "number" ? n.ratio : 0.5);
      const a = walk(n.a);
      const b = walk(n.b);
      if (!a && !b) return null;
      if (!a) return b;
      if (!b) return a;
      return { type: "split", id: uniqueId(n.id, "s"), dir, ratio, a, b };
    }
    return null;
  };
  const root = walk(obj.root);
  if (!root) return null;
  const closed: TabId[] = [];
  if (Array.isArray(obj.closed)) {
    for (const t of obj.closed) {
      if (typeof t === "string" && parseTabId(t) && !isDraftTab(t) && !seenTabs.has(t)) {
        seenTabs.add(t);
        closed.push(t);
      }
    }
  }
  const focused = typeof obj.focusedPane === "string" ? obj.focusedPane : "";
  return withClosed(root, focused, closed);
}

export type TileBox = { x: number; y: number; w: number; h: number };
export type PaneGeom = { pane: TilePane; box: TileBox };
export type SplitGeom = { split: TileSplit; box: TileBox; at: number };

/**
 * Computes exact normalized [0..1] canvas coordinates for every leaf pane and split divider.
 * Panes are returned sorted by `pane.id` so React renders them in a flat, stable sibling order —
 * splitting or collapsing a sibling pane NEVER unmounts or remounts surviving panes (preserving
 * conversation scroll positions, CodeMirror state, LSP sockets, and native overlays).
 */
export function computeGeometry(root: TileNode): { panes: PaneGeom[]; splits: SplitGeom[] } {
  const panes: PaneGeom[] = [];
  const splits: SplitGeom[] = [];
  const walk = (node: TileNode, box: TileBox) => {
    if (node.type === "pane") {
      panes.push({ pane: node, box });
      return;
    }
    if (node.dir === "row") {
      const aw = box.w * node.ratio;
      const bw = box.w - aw;
      splits.push({ split: node, box, at: box.x + aw });
      walk(node.a, { x: box.x, y: box.y, w: aw, h: box.h });
      walk(node.b, { x: box.x + aw, y: box.y, w: bw, h: box.h });
    } else {
      const ah = box.h * node.ratio;
      const bh = box.h - ah;
      splits.push({ split: node, box, at: box.y + ah });
      walk(node.a, { x: box.x, y: box.y, w: box.w, h: ah });
      walk(node.b, { x: box.x, y: box.y + ah, w: box.w, h: bh });
    }
  };
  walk(root, { x: 0, y: 0, w: 1, h: 1 });
  panes.sort((a, b) => a.pane.id.localeCompare(b.pane.id));
  return { panes, splits };
}

/**
 * Classifies a pointer position `(x, y)` inside a tile body's bounding box into one of the
 * 5 drop zones: the outer ~28% strip on each edge splits that direction; the middle stacks.
 * Corners pick whichever edge is proportionally closer.
 */
export function dropZoneForPoint(
  rect: { left: number; top: number; width: number; height: number },
  x: number,
  y: number,
): DropZone {
  if (rect.width <= 0 || rect.height <= 0) return "center";
  const edgeX = Math.min(rect.width * 0.28, 120);
  const edgeY = Math.min(rect.height * 0.28, 120);
  const dLeft = x - rect.left;
  const dRight = rect.left + rect.width - x;
  const dTop = y - rect.top;
  const dBottom = rect.top + rect.height - y;
  const candidates: { zone: Exclude<DropZone, "center">; score: number }[] = [];
  if (dLeft <= edgeX) candidates.push({ zone: "left", score: dLeft / edgeX });
  if (dRight <= edgeX) candidates.push({ zone: "right", score: dRight / edgeX });
  if (dTop <= edgeY) candidates.push({ zone: "top", score: dTop / edgeY });
  if (dBottom <= edgeY) candidates.push({ zone: "bottom", score: dBottom / edgeY });
  if (!candidates.length) return "center";
  candidates.sort((a, b) => a.score - b.score);
  return candidates[0].zone;
}
