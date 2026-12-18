/**
 * Per-workspace tiling layout store (localStorage-persisted, LRU-capped) plus
 * lightweight drag/layout events so native overlays (WorkspaceTerminal and
 * BoardBrowser) hide cleanly while dragging a tab and follow split resizes live.
 */
import { useSyncExternalStore } from "react";
import { readStore, writeStore } from "../api";
import {
  allOpenTabs,
  allPanes,
  closeTab,
  closeTools,
  defaultLayout,
  findPane,
  findPaneWithTab,
  isToolTab,
  openTab,
  parseStoredLayout,
  replaceTab,
  toolTabId,
  type OpenMode,
  type TabId,
  type ToolKind,
  type WorkspaceLayout,
} from "./layout";

const STORE = "tiling:workspaces";
const LAST_TOOL_KEY = "world:lastTool";
const KEEP = 200;
const TOOLS: readonly ToolKind[] = ["files", "terminal", "browser"];
const isToolKind = (v: unknown): v is ToolKind => TOOLS.includes(v as ToolKind);

type StoredEntry = {
  layout: WorkspaceLayout;
  lastTool?: ToolKind;
  at: number;
};

function load(): Record<string, StoredEntry> {
  const raw = readStore<unknown>(STORE, {});
  const out: Record<string, StoredEntry> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== "object") continue;
    const e = value as Record<string, unknown>;
    const layout = parseStoredLayout(e.layout);
    if (!layout) continue;
    out[key] = {
      layout,
      ...(isToolKind(e.lastTool) ? { lastTool: e.lastTool } : {}),
      at: typeof e.at === "number" ? e.at : 0,
    };
  }
  return out;
}

let entries = load();
let maximized: Record<string, string | null> = {};
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

function persist() {
  const keys = Object.keys(entries);
  if (keys.length > KEEP) {
    const kept = keys.sort((a, b) => entries[b].at - entries[a].at).slice(0, KEEP);
    entries = Object.fromEntries(kept.map((k) => [k, entries[k]]));
  }
  writeStore(STORE, entries);
}

/** Fired when a tab drag begins or ends so native Terminal/Browser overlays step aside cleanly. */
export const TILING_DRAG_EVENT = "paseo:tiling-drag";
/** Fired whenever tile sizes or arrangement change so native overlays re-measure at once. */
export const TILE_LAYOUT_EVENT = "paseo:tile-layout";

let dragging = false;
export const isTilingDragging = () => dragging;
export function setTilingDragging(active: boolean) {
  if (dragging === active) return;
  dragging = active;
  if (typeof document !== "undefined") {
    if (active) document.body.dataset.tilingDrag = "true";
    else delete document.body.dataset.tilingDrag;
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(TILING_DRAG_EVENT, { detail: active }));
  }
}

export function notifyTileLayout() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(TILE_LAYOUT_EVENT));
  }
}

const defaultCache = new Map<TabId, WorkspaceLayout>();
function cachedDefaultLayout(tab: TabId): WorkspaceLayout {
  let layout = defaultCache.get(tab);
  if (!layout) {
    layout = defaultLayout(tab);
    defaultCache.set(tab, layout);
  }
  return layout;
}

/** Current layout for `wsKey` (falls back to a single pane with `fallbackTab` if none saved yet). */
export function getWorkspaceLayout(wsKey: string, fallbackTab: TabId): WorkspaceLayout {
  return entries[wsKey]?.layout ?? cachedDefaultLayout(fallbackTab);
}

export function hasStoredWorkspaceLayout(wsKey: string): boolean {
  return !!entries[wsKey];
}

export function lastWorkspaceTool(wsKey: string | undefined): ToolKind {
  const own = wsKey ? entries[wsKey]?.lastTool : undefined;
  if (own) return own;
  const global = readStore<string>(LAST_TOOL_KEY, "files");
  return isToolKind(global) ? global : "files";
}

export function setWorkspaceLayout(wsKey: string, layout: WorkspaceLayout, opts?: { lastTool?: ToolKind }) {
  const prev = entries[wsKey];
  const lastTool = opts?.lastTool ?? prev?.lastTool;
  if (prev && prev.layout === layout && prev.lastTool === lastTool) return;
  entries = {
    ...entries,
    [wsKey]: {
      layout,
      ...(lastTool ? { lastTool } : {}),
      at: Date.now(),
    },
  };
  if (opts?.lastTool) writeStore(LAST_TOOL_KEY, opts.lastTool);
  // Clear maximize if that pane no longer exists or layout is back to 1 pane.
  const maxId = maximized[wsKey];
  if (maxId && (allPanes(layout.root).length <= 1 || !findPane(layout.root, maxId))) {
    maximized = { ...maximized, [wsKey]: null };
  }
  persist();
  notify();
  notifyTileLayout();
}

export function updateWorkspaceLayout(
  wsKey: string,
  fallbackTab: TabId,
  fn: (layout: WorkspaceLayout) => WorkspaceLayout,
  opts?: { lastTool?: ToolKind },
) {
  const current = getWorkspaceLayout(wsKey, fallbackTab);
  const next = fn(current);
  setWorkspaceLayout(wsKey, next, opts);
}

export function openWorkspaceTab(wsKey: string, fallbackTab: TabId, tab: TabId, mode: OpenMode = "active") {
  const tool = tab === "tool:files" ? "files" : tab === "tool:terminal" ? "terminal" : tab === "tool:browser" ? "browser" : undefined;
  updateWorkspaceLayout(wsKey, fallbackTab, (l) => openTab(l, tab, mode), tool ? { lastTool: tool } : undefined);
  // Opening/focusing a tab in a non-maximized pane restores splits so the user sees it immediately.
  const maxId = maximized[wsKey];
  if (maxId) {
    const pane = findPaneWithTab(getWorkspaceLayout(wsKey, fallbackTab).root, tab);
    if (pane && pane.id !== maxId) setMaximizedPane(wsKey, null);
  }
}

export function closeWorkspaceTab(wsKey: string, fallbackTab: TabId, tab: TabId) {
  updateWorkspaceLayout(wsKey, fallbackTab, (l) => closeTab(l, tab));
}

export function replaceWorkspaceTab(wsKey: string, fallbackTab: TabId, oldTab: TabId, newTab: TabId) {
  updateWorkspaceLayout(wsKey, fallbackTab, (l) => replaceTab(l, oldTab, newTab));
}

export function toggleWorkspaceTool(wsKey: string, fallbackTab: TabId, tool: ToolKind) {
  const tab = toolTabId(tool);
  const current = getWorkspaceLayout(wsKey, fallbackTab);
  const pane = findPaneWithTab(current.root, tab);
  if (pane && pane.active === tab) {
    closeWorkspaceTab(wsKey, fallbackTab, tab);
  } else {
    openWorkspaceTab(wsKey, fallbackTab, tab, "tool");
  }
}

/** ⌥⌘B: hides every open tool tab if any are open, else reopens the last-used tool. */
export function toggleWorkspaceTools(wsKey: string, fallbackTab: TabId): ToolKind | null {
  const current = getWorkspaceLayout(wsKey, fallbackTab);
  const openTools = [...allOpenTabs(current.root)].filter(isToolTab);
  if (openTools.length > 0) {
    // Remember the active tool (or first open tool) before closing.
    const focused = findPane(current.root, current.focusedPane);
    const activeTool =
      focused && isToolTab(focused.active)
        ? focused.active
        : allPanes(current.root).find((p) => isToolTab(p.active))?.active ?? openTools[0];
    const kind = (activeTool?.slice("tool:".length) || "files") as ToolKind;
    updateWorkspaceLayout(wsKey, fallbackTab, (l) => closeTools(l), { lastTool: kind });
    return null;
  }
  const kind = lastWorkspaceTool(wsKey);
  openWorkspaceTab(wsKey, fallbackTab, toolTabId(kind), "tool");
  return kind;
}

export function resetWorkspaceLayout(wsKey: string, primaryTab: TabId) {
  maximized = { ...maximized, [wsKey]: null };
  setWorkspaceLayout(wsKey, defaultLayout(primaryTab));
}

export function setMaximizedPane(wsKey: string, paneId: string | null) {
  if ((maximized[wsKey] ?? null) === paneId) return;
  maximized = { ...maximized, [wsKey]: paneId };
  notify();
  notifyTileLayout();
}

export function useWorkspaceLayout(wsKey: string | undefined, fallbackTab: TabId | undefined): WorkspaceLayout | null {
  const entry = useSyncExternalStore(subscribe, () => (wsKey ? entries[wsKey] : undefined));
  if (!wsKey || !fallbackTab) return null;
  return entry?.layout ?? cachedDefaultLayout(fallbackTab);
}

export function useMaximizedPane(wsKey: string | undefined): string | null {
  return useSyncExternalStore(subscribe, () => (wsKey ? maximized[wsKey] ?? null : null));
}
