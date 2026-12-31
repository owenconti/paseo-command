import { dropZone, layout, ratio } from "../../.blood/engine";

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

export const clampRatio = ratio;

export type OpenMode = "active" | "side" | "tool" | "fork";
type Action =
  | { op: "initial"; tab: string; tabs?: string[] }
  | { op: "focus"; target: string }
  | { op: "activate" | "replace"; target: string; tab: string }
  | { op: "focusTab" | "close" | "hide"; tab: string }
  | { op: "cycle"; delta: number; target?: string }
  | { op: "open"; mode: OpenMode; tab: string }
  | { op: "drop"; mode: DropZone; target: string; tab: string; index?: number }
  | { op: "resize"; target: string; ratio: number }
  | { op: "dock" | "closeTools" }
  | { op: "reconcile"; tabs: string[]; keep?: string[]; tab: string };

type Edges = {
  root: string;
  focus: string;
  closed: TabId[];
  panes: Omit<TilePane, "type">[];
  splits: { id: string; dir: SplitDir; ratio: number; a: string; b: string }[];
};
const sameTabs = (a: string[], b: string[]) =>
  a.length === b.length && a.every((t, i) => t === b[i]);

// The platform owns views and stored JSON. Blood owns every layout transition.
// Pass pane IDs rather than a recursive graph across the boundary. Reuse
// unchanged subtrees so React effects, editors and terminal overlays stay put.
function change(previous: WorkspaceLayout | null, action: Action): WorkspaceLayout {
  const tree: Edges = {
    root: previous?.root.id ?? "", focus: previous?.focusedPane ?? "",
    closed: previous?.closed ?? [], panes: [], splits: [],
  };
  const earlier = new Map<string, TileNode>();
  function visit(node: TileNode) {
    earlier.set(node.id, node);
    if (node.type === "pane") {
      tree.panes.push({ id: node.id, active: node.active, tabs: node.tabs });
    } else {
      const { id, dir, ratio, a, b } = node;
      tree.splits.push({ id, dir, ratio, a: a.id, b: b.id });
      visit(a);
      visit(b);
    }
  }
  if (previous) visit(previous.root);
  const next = layout<Edges>({ tree, action });
  const panes = new Map(next.panes.map(p => [p.id, p]));
  const splits = new Map(next.splits.map(s => [s.id, s]));
  function restore(id: string): TileNode {
    const old = earlier.get(id);
    const pane = panes.get(id);
    if (pane) {
      if (old?.type === "pane" && old.active === pane.active && sameTabs(old.tabs, pane.tabs)) return old;
      return { type: "pane", ...pane };
    }
    const split = splits.get(id)!;
    const a = restore(split.a), b = restore(split.b);
    if (old?.type === "split" && old.dir === split.dir && old.ratio === split.ratio && old.a === a && old.b === b) return old;
    return { type: "split", ...split, a, b };
  }
  const root = restore(next.root);
  if (previous && root === previous.root && next.focus === previous.focusedPane && sameTabs(next.closed, tree.closed))
    return previous;
  return { root, focusedPane: next.focus, ...(next.closed.length ? { closed: next.closed } : {}) };
}

/** Registered workspaces without a conversation start on Files. A saved layout takes precedence. */
export const workspacePrimaryTab = (agents: { id: string }[]): TabId =>
  agents.length ? agentTabId(agents[0].id) : toolTabId("files");

/** Single-pane default layout containing `primaryTab` (active) plus any additional `initialTabs`. */
export function defaultLayout(primaryTab: TabId, initialTabs?: TabId[]): WorkspaceLayout {
  return change(null, { op: "initial", tab: primaryTab, tabs: initialTabs });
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

export const focusPane = (tree: WorkspaceLayout, target: string) =>
  change(tree, { op: "focus", target });
export const activateTab = (tree: WorkspaceLayout, target: string, tab: TabId) =>
  change(tree, { op: "activate", target, tab });
export const focusTab = (tree: WorkspaceLayout, tab: TabId) =>
  change(tree, { op: "focusTab", tab });
export const cycleTab = (tree: WorkspaceLayout, delta: 1 | -1 = 1, preferredPaneId?: string | null) =>
  change(tree, { op: "cycle", delta, target: preferredPaneId ?? undefined });
export const openTab = (tree: WorkspaceLayout, tab: TabId, mode: OpenMode = "active") =>
  change(tree, { op: "open", tab, mode });
export const dropTab = (tree: WorkspaceLayout, tab: TabId, target: string, mode: DropZone, index?: number) =>
  change(tree, { op: "drop", tab, target, mode, index });
export const closeTab = (tree: WorkspaceLayout, tab: TabId) => change(tree, { op: "close", tab });
export const hideToolTab = (tree: WorkspaceLayout, tab: TabId) => change(tree, { op: "hide", tab });
export const hideTools = (tree: WorkspaceLayout) => change(tree, { op: "dock" });
export const closeTools = (tree: WorkspaceLayout) => change(tree, { op: "closeTools" });
export const replaceTab = (tree: WorkspaceLayout, tab: TabId, target: TabId) =>
  change(tree, { op: "replace", tab, target });
export const setSplitRatio = (tree: WorkspaceLayout, target: string, value: number) =>
  change(tree, { op: "resize", target, ratio: Number.isFinite(value) ? value : 0.5 });
export const reconcileLayout = (tree: WorkspaceLayout, tabs: TabId[], fallback: TabId, keepOpen?: Set<TabId>) =>
  change(tree, { op: "reconcile", tabs, tab: fallback, keep: keepOpen && [...keepOpen] });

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
  const focusedPane = (findPane(root, focused) ?? allPanes(root)[0]).id;
  return { root, focusedPane, ...(closed.length ? { closed } : {}) };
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
  const zones = ["center", "left", "right", "top", "bottom"] as const;
  return zones[dropZone(rect.width, rect.height, x - rect.left, y - rect.top)];
}
