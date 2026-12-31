import { compact } from "../crew/drawer";
/**
 * Per-workspace tiling layout store (localStorage-persisted, LRU-capped) plus
 * lightweight drag/layout events so native overlays (WorkspaceTerminal and
 * BoardBrowser) hide cleanly while dragging a tab and follow split resizes live.
 */
import { useSyncExternalStore } from "react";
import { readStore, writeStore } from "../api";
import {
  activeTabInFocusedPane,
  allPanes,
  closeTab,
  cycleTab,
  cycleCompactTab,
  leaveTool,
  defaultLayout,
  dropTab,
  findPane,
  findPaneWithTab,
  hideTools,
  hideToolTab,
  isToolTab,
  openTab,
  parseStoredLayout,
  replaceTab,
  toolTabId,
  type DropZone,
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
  browserOwner?: string;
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
      ...(typeof e.browserOwner === "string" ? { browserOwner: e.browserOwner } : {}),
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

const defaultCache = new Map<string, WorkspaceLayout>();
function cachedDefaultLayout(primaryTab: TabId, initialTabs?: TabId[]): WorkspaceLayout {
  const key = initialTabs?.length ? `${primaryTab}\0${initialTabs.join("\0")}` : primaryTab;
  let layout = defaultCache.get(key);
  if (!layout) {
    layout = defaultLayout(primaryTab, initialTabs);
    if (defaultCache.size > 100) defaultCache.clear();
    defaultCache.set(key, layout);
  }
  return layout;
}

/** Current layout for `wsKey` (falls back to a single pane with `initialTabs` / `fallbackTab` if none saved yet). */
export function getWorkspaceLayout(wsKey: string, fallbackTab: TabId, initialTabs?: TabId[]): WorkspaceLayout {
  return entries[wsKey]?.layout ?? cachedDefaultLayout(fallbackTab, initialTabs);
}

export function hasStoredWorkspaceLayout(wsKey: string): boolean {
  return !!entries[wsKey];
}

// Browser sessions belong to individual agents. Resume the same one from a workspace header.
export const workspaceBrowserOwner = (key?: string) => key ? entries[key]?.browserOwner : undefined;
export function rememberWorkspaceBrowser(key: string, id: string) {
  const entry = entries[key];
  if (!entry || entry.browserOwner === id) return;
  entries[key] = { ...entry, browserOwner: id };
  persist();
  notify();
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
      browserOwner: prev?.browserOwner,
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
  opts?: { lastTool?: ToolKind; initialTabs?: TabId[] },
) {
  const current = getWorkspaceLayout(wsKey, fallbackTab, opts?.initialTabs);
  const next = fn(current);
  setWorkspaceLayout(wsKey, next, opts);
}

export function openWorkspaceTab(
  wsKey: string,
  fallbackTab: TabId,
  tab: TabId,
  mode: OpenMode = "active",
  initialTabs?: TabId[],
) {
  const tool = tab === "tool:files" ? "files" : tab === "tool:terminal" ? "terminal" : tab === "tool:browser" ? "browser" : undefined;
  updateWorkspaceLayout(wsKey, fallbackTab, (l) => openTab(l, tab, compact() ? "active" : mode), { ...(tool ? { lastTool: tool } : {}), initialTabs });
  // Opening/focusing a tab in a non-maximized pane restores splits so the user sees it immediately.
  const maxId = maximized[wsKey];
  if (maxId) {
    const pane = findPaneWithTab(getWorkspaceLayout(wsKey, fallbackTab, initialTabs).root, tab);
    if (pane && pane.id !== maxId) setMaximizedPane(wsKey, null);
  }
}

export function openWorkspaceTabInPane(
  wsKey: string,
  fallbackTab: TabId,
  paneId: string,
  tab: TabId,
  zone: DropZone = "center",
  initialTabs?: TabId[],
) {
  updateWorkspaceLayout(wsKey, fallbackTab, (l) => dropTab(l, tab, paneId, zone), { initialTabs });
  const maxId = maximized[wsKey];
  if (maxId) {
    const pane = findPaneWithTab(getWorkspaceLayout(wsKey, fallbackTab, initialTabs).root, tab);
    if (pane && pane.id !== maxId) setMaximizedPane(wsKey, null);
  }
}

export function closeWorkspaceTab(wsKey: string, fallbackTab: TabId, tab: TabId, initialTabs?: TabId[]) {
  updateWorkspaceLayout(wsKey, fallbackTab, (l) => closeTab(l, tab), { initialTabs });
}

export function replaceWorkspaceTab(wsKey: string, fallbackTab: TabId, oldTab: TabId, newTab: TabId, initialTabs?: TabId[]) {
  updateWorkspaceLayout(wsKey, fallbackTab, (l) => replaceTab(l, oldTab, newTab), { initialTabs });
}

export function cycleWorkspaceTab(
  wsKey: string,
  fallbackTab: TabId,
  delta: 1 | -1 = 1,
  initialTabs?: TabId[],
): WorkspaceLayout {
  const current = getWorkspaceLayout(wsKey, fallbackTab, initialTabs);
  const maxId = maximized[wsKey];
  const next = compact() ? cycleCompactTab(current, delta) : cycleTab(current, delta, maxId);
  if (next !== current) {
    const active = activeTabInFocusedPane(next);
    const tool =
      active === "tool:files"
        ? "files"
        : active === "tool:terminal"
          ? "terminal"
          : active === "tool:browser"
            ? "browser"
            : undefined;
    setWorkspaceLayout(wsKey, next, tool ? { lastTool: tool } : undefined);
    if (maxId && next.focusedPane !== maxId) {
      setMaximizedPane(wsKey, null);
    }
  }
  return next;
}

export function toggleWorkspaceTool(wsKey: string, fallbackTab: TabId, tool: ToolKind, initialTabs?: TabId[]) {
  const tab = toolTabId(tool);
  const current = getWorkspaceLayout(wsKey, fallbackTab, initialTabs);
  const pane = findPaneWithTab(current.root, tab);
  if (pane && pane.active === tab && (!compact() || pane.id === current.focusedPane)) {
    updateWorkspaceLayout(wsKey, fallbackTab, (l) => compact() ? leaveTool(l, fallbackTab) : hideToolTab(l, tab), { lastTool: tool, initialTabs });
  } else {
    openWorkspaceTab(wsKey, fallbackTab, tab, "tool", initialTabs);
  }
}

/** ⌥⌘B: hides every visible tool pane (docking tool tabs back into the conversation pane), else reopens the last-used tool. */
export function toggleWorkspaceTools(wsKey: string, fallbackTab: TabId, initialTabs?: TabId[]): ToolKind | null {
  const current = getWorkspaceLayout(wsKey, fallbackTab, initialTabs);
  const visibleToolPanes = allPanes(current.root).filter(p =>
    isToolTab(p.active) && (!compact() || p.id === current.focusedPane));
  if (visibleToolPanes.length > 0) {
    const focused = findPane(current.root, current.focusedPane);
    const activeTool =
      focused && isToolTab(focused.active) ? focused.active : visibleToolPanes[0].active;
    const kind = (activeTool.slice("tool:".length) || "files") as ToolKind;
    updateWorkspaceLayout(wsKey, fallbackTab, (l) => compact() ? leaveTool(l, fallbackTab) : hideTools(l), { lastTool: kind, initialTabs });
    return null;
  }
  const kind = lastWorkspaceTool(wsKey);
  openWorkspaceTab(wsKey, fallbackTab, toolTabId(kind), "tool", initialTabs);
  return kind;
}

export function resetWorkspaceLayout(wsKey: string, primaryTab: TabId, initialTabs?: TabId[]) {
  maximized = { ...maximized, [wsKey]: null };
  setWorkspaceLayout(wsKey, defaultLayout(primaryTab, initialTabs));
}

export function setMaximizedPane(wsKey: string, paneId: string | null) {
  if ((maximized[wsKey] ?? null) === paneId) return;
  maximized = { ...maximized, [wsKey]: paneId };
  notify();
  notifyTileLayout();
}

export function useWorkspaceLayout(
  wsKey: string | undefined,
  fallbackTab: TabId | undefined,
  initialTabs?: TabId[],
): WorkspaceLayout | null {
  const entry = useSyncExternalStore(subscribe, () => (wsKey ? entries[wsKey] : undefined));
  if (!wsKey || !fallbackTab) return null;
  return entry?.layout ?? cachedDefaultLayout(fallbackTab, initialTabs);
}

export function useMaximizedPane(wsKey: string | undefined): string | null {
  return useSyncExternalStore(subscribe, () => (wsKey ? maximized[wsKey] ?? null : null));
}
