/**
 * Pure binary-split tiling layout model for a workspace's Command view.
 *
 * A workspace arranges its available tabs — every agent in the workspace, their
 * reply forks and subagents, and the workspace tools (Files, Terminal, Browser)
 * — into an arbitrary tree of resizable horizontal ("row") and vertical ("col")
 * splits, where every leaf pane holds one or more stacked tabs.
 *
 * Invariants preserved by every exported operation:
 *  - Every TabId appears at most once in the tree.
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
  | { kind: "subagent"; agentId: string; subagentId: string }
  | { kind: "tool"; tool: ToolKind };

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
};

export const MIN_RATIO = 0.15;
export const MAX_RATIO = 0.85;

// Tab IDs use `encodeURIComponent` on variable segments so IDs containing ":" (or "|") round-trip cleanly.
export const agentTabId = (agentId: string): TabId => `agent:${encodeURIComponent(agentId)}`;
export const forkTabId = (agentId: string, forkId: string): TabId =>
  `fork:${encodeURIComponent(agentId)}:${encodeURIComponent(forkId)}`;
export const subagentTabId = (agentId: string, subagentId: string): TabId =>
  `subagent:${encodeURIComponent(agentId)}:${encodeURIComponent(subagentId)}`;
export const toolTabId = (tool: ToolKind): TabId => `tool:${tool}`;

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
  if (id.startsWith("subagent:")) {
    const rest = id.slice("subagent:".length);
    const sep = rest.indexOf(":");
    if (sep <= 0) return null;
    const agentId = decode(rest.slice(0, sep));
    const subagentId = decode(rest.slice(sep + 1));
    return agentId && subagentId ? { kind: "subagent", agentId, subagentId } : null;
  }
  return null;
}

export const isToolTab = (id: TabId): boolean => id.startsWith("tool:");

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

export function defaultLayout(primaryTab: TabId): WorkspaceLayout {
  return {
    root: { type: "pane", id: "p1", tabs: [primaryTab], active: primaryTab },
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

function ensureFocus(root: TileNode, preferred: string): WorkspaceLayout {
  const pane = findPane(root, preferred) ?? allPanes(root)[0];
  return { root, focusedPane: pane.id };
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
  return { root, focusedPane: paneId };
}

export function focusTab(layout: WorkspaceLayout, tab: TabId): WorkspaceLayout {
  const pane = findPaneWithTab(layout.root, tab);
  if (!pane) return layout;
  return activateTab(layout, pane.id, tab);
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
 * Opens `tab` in the workspace layout (or focuses it if already open).
 *  - "tool": joins an existing tool pane if one is open, else splits right beside the active pane.
 *  - "fork": splits right beside a lone pane, or joins an adjacent pane not holding the fork's parent agent.
 *  - "side": always splits right beside the focused pane.
 *  - "active": opens as a tab in the focused pane (preferring a non-tool pane for non-tool tabs).
 */
export function openTab(layout: WorkspaceLayout, tab: TabId, mode: OpenMode = "active"): WorkspaceLayout {
  const existing = findPaneWithTab(layout.root, tab);
  if (existing) return activateTab(layout, existing.id, tab);

  const panes = allPanes(layout.root);
  const focused = findPane(layout.root, layout.focusedPane) ?? panes[0];

  if (mode === "side") {
    const { root, newPaneId } = splitPaneWithTab(layout.root, focused.id, tab, "right", 0.5);
    return { root, focusedPane: newPaneId };
  }

  if (mode === "tool") {
    const toolPane = panes.find((p) => isToolTab(p.active)) ?? panes.find((p) => p.tabs.some(isToolTab));
    if (toolPane) {
      const root = mapNode(layout.root, (p) =>
        p.id === toolPane.id ? { ...p, tabs: [...p.tabs, tab], active: tab } : p,
      );
      return { root, focusedPane: toolPane.id };
    }
    const { root, newPaneId } = splitPaneWithTab(layout.root, focused.id, tab, "right", 0.45);
    return { root, focusedPane: newPaneId };
  }

  if (mode === "fork") {
    const parsed = parseTabId(tab);
    const parentTab = parsed?.kind === "fork" ? agentTabId(parsed.agentId) : null;
    if (panes.length === 1) {
      const { root, newPaneId } = splitPaneWithTab(layout.root, panes[0].id, tab, "right", 0.54);
      return { root, focusedPane: newPaneId };
    }
    // Prefer an existing pane that isn't showing the parent agent so the user can see both at once.
    const other =
      panes.find((p) => (!parentTab || p.active !== parentTab) && p.tabs.some((t) => t.startsWith("fork:"))) ??
      panes.find((p) => !parentTab || p.active !== parentTab);
    if (other) {
      const root = mapNode(layout.root, (p) =>
        p.id === other.id ? { ...p, tabs: [...p.tabs, tab], active: tab } : p,
      );
      return { root, focusedPane: other.id };
    }
    const { root, newPaneId } = splitPaneWithTab(layout.root, focused.id, tab, "right", 0.54);
    return { root, focusedPane: newPaneId };
  }

  // "active": add into the focused pane (for non-tool tabs, prefer a non-tool pane if focused is tool-only).
  const target =
    !isToolTab(tab) && focused.tabs.every(isToolTab)
      ? panes.find((p) => !p.tabs.every(isToolTab)) ?? focused
      : focused;
  const root = mapNode(layout.root, (p) =>
    p.id === target.id ? { ...p, tabs: [...p.tabs, tab], active: tab } : p,
  );
  return { root, focusedPane: target.id };
}

/**
 * Drops `tab` (either closed from the workspace bar, or dragged from an open pane)
 * onto `targetPaneId` at `zone`.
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

  const source = findPaneWithTab(layout.root, tab);

  // Dropping the sole tab of a pane onto that same pane is always a no-op (just focus it).
  if (source && source.id === targetPaneId && source.tabs.length === 1) {
    return focusPane(layout, targetPaneId);
  }

  if (zone === "center") {
    // Same-pane reorder / activate
    if (source && source.id === targetPaneId) {
      const from = source.tabs.indexOf(tab);
      const without = source.tabs.filter((t) => t !== tab);
      const rawIdx = insertIndex === undefined ? without.length : insertIndex > from ? insertIndex - 1 : insertIndex;
      const at = Math.max(0, Math.min(without.length, rawIdx));
      const tabs = [...without.slice(0, at), tab, ...without.slice(at)];
      const root = mapNode(layout.root, (p) => (p.id === targetPaneId ? { ...p, tabs, active: tab } : p));
      return { root, focusedPane: targetPaneId };
    }
    // Move from another pane or open from closed
    const pruned = source ? removeTabFromNode(layout.root, tab) : layout.root;
    if (!pruned) return defaultLayout(tab);
    const root = mapNode(pruned, (p) => {
      if (p.id !== targetPaneId) return p;
      const at = insertIndex === undefined ? p.tabs.length : Math.max(0, Math.min(p.tabs.length, insertIndex));
      const tabs = [...p.tabs.slice(0, at), tab, ...p.tabs.slice(at)];
      return { ...p, tabs, active: tab };
    });
    return ensureFocus(root, targetPaneId);
  }

  // Edge split: remove from old pane first (if open), then split targetPaneId.
  const pruned = source ? removeTabFromNode(layout.root, tab) : layout.root;
  if (!pruned) return defaultLayout(tab);
  if (!findPane(pruned, targetPaneId)) return defaultLayout(tab);
  const { root, newPaneId } = splitPaneWithTab(pruned, targetPaneId, tab, zone, 0.5);
  return { root, focusedPane: newPaneId };
}

/** Closes `tab`, collapsing its pane if empty. Never closes the sole remaining tab in the workspace. */
export function closeTab(layout: WorkspaceLayout, tab: TabId): WorkspaceLayout {
  if (totalTabs(layout.root) <= 1) return layout;
  const pruned = removeTabFromNode(layout.root, tab);
  if (!pruned) return layout;
  return ensureFocus(pruned, layout.focusedPane);
}

/** Closes every open tool tab (`tool:*`), keeping at least one tab open. */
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
  const oldPane = findPaneWithTab(layout.root, oldTab);
  if (!oldPane) return focusTab(layout, newTab);
  // If newTab somehow already exists elsewhere, remove it first to keep uniqueness.
  const cleaned = findPaneWithTab(layout.root, newTab) ? removeTabFromNode(layout.root, newTab) : layout.root;
  if (!cleaned) return defaultLayout(newTab);
  const root = mapNode(cleaned, (p) => {
    if (!p.tabs.includes(oldTab)) return p;
    return {
      ...p,
      tabs: p.tabs.map((t) => (t === oldTab ? newTab : t)),
      active: p.active === oldTab ? newTab : p.active,
    };
  });
  return ensureFocus(root, oldPane.id);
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
 * Drops tabs that no longer exist in `validTabs`, collapsing empty panes.
 * Falls back to `defaultLayout(fallbackTab)` if nothing valid remains.
 */
export function reconcileLayout(
  layout: WorkspaceLayout,
  validTabs: Set<TabId>,
  fallbackTab: TabId,
): WorkspaceLayout {
  const walk = (node: TileNode): TileNode | null => {
    if (node.type === "pane") {
      const tabs = node.tabs.filter((t) => validTabs.has(t));
      if (!tabs.length) return null;
      const active = tabs.includes(node.active) ? node.active : tabs[0];
      if (tabs.length === node.tabs.length && active === node.active) return node;
      return { ...node, tabs, active };
    }
    const a = walk(node.a);
    const b = walk(node.b);
    if (!a && !b) return null;
    if (!a) return b;
    if (!b) return a;
    return a === node.a && b === node.b ? node : { ...node, a, b };
  };
  const root = walk(layout.root);
  if (!root) {
    if (
      layout.root.type === "pane" &&
      layout.root.id === "p1" &&
      layout.root.tabs.length === 1 &&
      layout.root.tabs[0] === fallbackTab &&
      layout.focusedPane === "p1"
    ) {
      return layout;
    }
    return defaultLayout(fallbackTab);
  }
  if (root === layout.root && findPane(root, layout.focusedPane)) return layout;
  return ensureFocus(root, layout.focusedPane);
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
  const focused = typeof obj.focusedPane === "string" ? obj.focusedPane : "";
  return ensureFocus(root, focused);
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
 * 5 drop zones: the outer ~25% strip on each edge splits that direction; the middle stacks.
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
