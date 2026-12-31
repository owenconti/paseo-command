/**
 * Drag-and-drop binary-split tiling workspace for Paseo Command.
 *
 * Every available workspace tab — all workspace agents, their reply forks,
 * plus Files, Terminal and Browser — lives directly inside the tiles'
 * single unified tab bars (no duplicate top workspace bar). Drag any tab onto
 * any tile's edge to split left/right/top/bottom, onto a tile's center or tab
 * bar to stack/reorder, or ⌥-click a tab to split it to the right. Closed tabs
 * remain available from any tile's + menu alongside New agent and Reset layout.
 * Right-click a tab to manage the tabs in that pane or split it off.
 *
 * Panes render in a flat list sorted by stable `pane.id` (`computeGeometry`) so
 * splitting or collapsing a sibling pane NEVER unmounts surviving panes —
 * keeping scroll positions, CodeMirror/LSP state, and native overlays intact.
 */
import { layoutPixels, layoutRect } from "../appZoom";
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { Maximize2, MessageSquarePlus, Minimize2, Plus, RotateCcw, X } from "lucide-react";
import { menuKeys } from "../menuKeys";
import { tabActions } from "./tabActions";
import {
  activateTab,
  allOpenTabs,
  allPanes,
  closeTab,
  computeGeometry,
  dropTab,
  dropZoneForPoint,
  findPane,
  findPaneWithTab,
  focusPane,
  focusTab,
  MAX_RATIO,
  MIN_RATIO,
  setSplitRatio,
  totalTabs,
  type DropZone,
  type SplitGeom,
  type TabId,
  type TileBox,
  type TilePane,
  type WorkspaceLayout,
} from "./layout";
import { notifyTileLayout, setTilingDragging } from "./store";
import { TabGlyph, type WorkspaceTabItem } from "./WorkspaceBar";
import "./tiling.css";

const DRAG_THRESHOLD = 5;

const ZONE_LABEL: Record<DropZone, string> = {
  center: "Stack here",
  left: "Split left",
  right: "Split right",
  top: "Split top",
  bottom: "Split bottom",
};

type MenuState = {
  paneId: string;
  left: number;
  top: number;
  trigger: HTMLElement;
  tabId?: TabId;
};

type DragTarget =
  | { kind: "body"; paneId: string; zone: DropZone }
  | { kind: "tabbar"; paneId: string; insertIndex: number; indicatorX: number };

type ActiveDrag = {
  tabId: TabId;
  sourcePaneId: string | null;
  x: number;
  y: number;
  target: DragTarget | null;
};

type PendingDrag = {
  tabId: TabId;
  sourcePaneId: string | null;
  startX: number;
  startY: number;
  pointerId: number;
};

export function TilingWorkspace({
  items,
  layout,
  maximizedPaneId,
  compact = false,
  onLayoutChange,
  onToggleMaximize,
  onResetLayout,
  onNewAgent,
  onNewHQThread,
  newAgentLabel,
  renderTab,
}: {
  items: WorkspaceTabItem[];
  layout: WorkspaceLayout;
  maximizedPaneId: string | null;
  compact?: boolean;
  onLayoutChange: (next: WorkspaceLayout, activated?: boolean) => void;
  onToggleMaximize: (paneId: string | null) => void;
  onResetLayout: () => void;
  onNewAgent?: (paneId: string, splitRight?: boolean) => void;
  onNewHQThread?: (paneId: string, splitRight?: boolean) => void;
  newAgentLabel?: string;
  renderTab: (id: TabId, ctx: { paneId: string; focused: boolean; visible: boolean }) => ReactNode;
}) {
  const empty = items.every((item) => item.kind === "tool");
  const itemMap = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const openTabs = useMemo(() => allOpenTabs(layout.root), [layout.root]);
  const closedItems = useMemo(
    () => items.filter((item) => !openTabs.has(item.id)),
    [items, openTabs],
  );
  const panes = useMemo(() => allPanes(layout.root), [layout.root]);
  const geometry = useMemo(() => computeGeometry(layout.root), [layout.root]);
  const tabCount = useMemo(() => totalTabs(layout.root), [layout.root]);
  const expanded = compact ? layout.focusedPane : maximizedPaneId;
  const maximizedPane = expanded ? findPane(layout.root, expanded) : null;
  const canReset = !compact && (panes.length > 1 || closedItems.length > 0);

  const canvasRef = useRef<HTMLDivElement>(null);
  const pendingRef = useRef<PendingDrag | null>(null);
  const suppressClickRef = useRef(false);
  const [drag, setDrag] = useState<ActiveDrag | null>(null);
  const [menuState, setMenuState] = useState<MenuState | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<ActiveDrag | null>(null);
  dragRef.current = drag;

  const latestRef = useRef({ layout, onLayoutChange, maximizedPaneId, onToggleMaximize });
  latestRef.current = { layout, onLayoutChange, maximizedPaneId, onToggleMaximize };

  // Keep the focused pane's active tab scrolled into view when its active tab changes (e.g. via ⌘E / ⇧⌘E),
  // without yanking scroll when merely focusing a different pane to click or drag one of its scrolled tabs.
  const focusedPaneNode = findPane(layout.root, layout.focusedPane);
  const focusedPaneId = focusedPaneNode?.id ?? "";
  const focusedPaneActive = focusedPaneNode?.active ?? "";
  const prevFocusedRef = useRef({ paneId: focusedPaneId, active: focusedPaneActive });
  useEffect(() => {
    const prev = prevFocusedRef.current;
    prevFocusedRef.current = { paneId: focusedPaneId, active: focusedPaneActive };
    if (!compact && (prev.paneId !== focusedPaneId || prev.active === focusedPaneActive)) return;
    const activeEl = canvasRef.current?.querySelector<HTMLElement>(".wt-pane[data-focused] .wt-tab[data-selected]");
    activeEl?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [focusedPaneId, focusedPaneActive, compact]);

  // Both menus float above scrolling tab strips and native browser/terminal overlays.
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menuState || !menu) return;
    const place = () => {
      const box = layoutRect(menu);
      menu.style.left = `${Math.max(8, Math.min(layoutPixels(menuState.left), layoutPixels(window.innerWidth) - box.width - 8))}px`;
      menu.style.top = `${Math.max(8, Math.min(layoutPixels(menuState.top), layoutPixels(window.innerHeight) - box.height - 8))}px`;
      notifyTileLayout();
    };
    place();
    if (menuState.tabId) {
      const first = menu.querySelector<HTMLElement>("button:not(:disabled)");
      (first ?? menu).focus({ preventScroll: true });
    }
    const observer = new ResizeObserver(place);
    observer.observe(menu);
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [menuState]);

  useEffect(() => {
    if (!menuState) return;
    const close = () => setMenuState(null);
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target)) return;
      if (!menuState.tabId && menuState.trigger.contains(target)) return;
      close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close();
        menuState.trigger.focus({ preventScroll: true });
      }
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", close);
      notifyTileLayout();
    };
  }, [menuState]);

  useEffect(() => {
    if (!menuState) return;
    const pane = findPane(layout.root, menuState.paneId);
    if (!menuState.trigger.isConnected || !pane || (menuState.tabId && !pane.tabs.includes(menuState.tabId))) {
      setMenuState(null);
    }
  }, [menuState, layout.root]);

  /** Hit-tests all visible tile headers and bodies under viewport point `(x, y)`. */
  const hitTest = useCallback((x: number, y: number, tabId: TabId, sourcePaneId: string | null): DragTarget | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const { layout: current } = latestRef.current;
    const paneEls = canvas.querySelectorAll<HTMLElement>(".wt-pane[data-pane-id]:not([data-hidden])");
    for (const paneEl of paneEls) {
      const paneRect = paneEl.getBoundingClientRect();
      if (x < paneRect.left || x > paneRect.right || y < paneRect.top || y > paneRect.bottom) continue;
      const paneId = paneEl.dataset.paneId!;
      const pane = findPane(current.root, paneId);
      if (!pane) continue;
      // Dragging the sole tab of a pane over that same pane cannot split or reorder it.
      const sourcePane = sourcePaneId ? findPane(current.root, sourcePaneId) : findPaneWithTab(current.root, tabId);
      const soleSame = sourcePane?.id === paneId && sourcePane.tabs.length === 1;
      if (soleSame) return null;

      const head = paneEl.querySelector<HTMLElement>(".wt-pane-head");
      if (head) {
        const hr = head.getBoundingClientRect();
        if (y >= hr.top && y <= hr.bottom) {
          const tabEls = [...head.querySelectorAll<HTMLElement>(".wt-tab[data-tab-id]")];
          let insertIndex = tabEls.length;
          let indicatorX = tabEls.length ? tabEls[tabEls.length - 1].getBoundingClientRect().right - hr.left : 8;
          for (let i = 0; i < tabEls.length; i++) {
            const tr = tabEls[i].getBoundingClientRect();
            if (x < tr.left + tr.width / 2) {
              insertIndex = i;
              indicatorX = tr.left - hr.left;
              break;
            }
          }
          return { kind: "tabbar", paneId, insertIndex, indicatorX };
        }
      }

      const body = paneEl.querySelector<HTMLElement>(".wt-pane-body");
      const rect = (body ?? paneEl).getBoundingClientRect();
      const zone = dropZoneForPoint(rect, x, y);
      return { kind: "body", paneId, zone };
    }
    return null;
  }, []);

  const endDrag = useCallback((commit: boolean) => {
    const active = dragRef.current;
    pendingRef.current = null;
    if (!active) return;
    setDrag(null);
    setTilingDragging(false);
    // Swallow the trailing click on the source button after a drag finishes.
    suppressClickRef.current = true;
    requestAnimationFrame(() => {
      suppressClickRef.current = false;
    });
    if (!commit || !active.target) return;
    const { layout: current, onLayoutChange: apply, maximizedPaneId: maxId, onToggleMaximize: setMax } = latestRef.current;
    if (maxId) setMax(null);
    if (active.target.kind === "tabbar") {
      apply(dropTab(current, active.tabId, active.target.paneId, "center", active.target.insertIndex));
    } else {
      apply(dropTab(current, active.tabId, active.target.paneId, active.target.zone));
    }
  }, []);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const pending = pendingRef.current;
      if (pending) {
        const dx = e.clientX - pending.startX;
        const dy = e.clientY - pending.startY;
        if (dx * dx + dy * dy < DRAG_THRESHOLD * DRAG_THRESHOLD) return;
        pendingRef.current = null;
        setMenuState(null);
        setTilingDragging(true);
        const target = hitTest(e.clientX, e.clientY, pending.tabId, pending.sourcePaneId);
        setDrag({
          tabId: pending.tabId,
          sourcePaneId: pending.sourcePaneId,
          x: e.clientX,
          y: e.clientY,
          target,
        });
        return;
      }
      const active = dragRef.current;
      if (!active) return;
      const target = hitTest(e.clientX, e.clientY, active.tabId, active.sourcePaneId);
      setDrag({ ...active, x: e.clientX, y: e.clientY, target });
    };
    const onUp = () => {
      if (pendingRef.current) {
        pendingRef.current = null;
        return;
      }
      endDrag(true);
    };
    const onCancel = () => {
      pendingRef.current = null;
      endDrag(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && (dragRef.current || pendingRef.current)) {
        e.preventDefault();
        e.stopPropagation();
        pendingRef.current = null;
        endDrag(false);
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey, true);
      setTilingDragging(false);
    };
  }, [endDrag, hitTest]);

  const startDrag = useCallback((e: ReactPointerEvent<HTMLElement>, tabId: TabId, sourcePaneId: string | null) => {
    if (compact || e.button !== 0 || e.ctrlKey) return;
    // Do not start dragging when pressing the tab's close button.
    if ((e.target as HTMLElement | null)?.closest?.(".wt-tab-close")) return;
    pendingRef.current = {
      tabId,
      sourcePaneId,
      startX: e.clientX,
      startY: e.clientY,
      pointerId: e.pointerId,
    };
  }, [compact]);

  const renderPane = (pane: TilePane, box: TileBox) => {
    const isFocused = layout.focusedPane === pane.id;
    const isMax = maximizedPane?.id === pane.id;
    const isHidden = !!maximizedPane && !isMax;
    const canClose = tabCount > 1;
    const canMaximize = !compact && (panes.length > 1 || isMax);
    const menuOpen = menuState?.paneId === pane.id && !menuState.tabId;
    const bodyTarget = !isHidden && drag?.target?.kind === "body" && drag.target.paneId === pane.id ? drag.target : null;
    const tabbarTarget = !isHidden && drag?.target?.kind === "tabbar" && drag.target.paneId === pane.id ? drag.target : null;

    const style: CSSProperties = isMax
      ? { left: "0%", top: "0%", width: "100%", height: "100%", zIndex: 5 }
      : isHidden
        ? { display: "none" }
        : {
            left: `${box.x * 100}%`,
            top: `${box.y * 100}%`,
            width: `${box.w * 100}%`,
            height: `${box.h * 100}%`,
          };

    return (
      <div
        key={pane.id}
        className="wt-pane"
        data-pane-id={pane.id}
        data-focused={isFocused || undefined}
        data-active-tab={pane.active}
        data-hidden={isHidden ? "true" : undefined}
        style={style}
        onPointerDownCapture={(e) => {
          if ((e.button === 2 || e.ctrlKey) && (e.target as Element).closest(".wt-tab")) return;
          if (layout.focusedPane !== pane.id) {
            onLayoutChange(focusPane(layout, pane.id));
          }
        }}
      >
        <div className="wt-pane-head">
          <div className="wt-pane-tabs" role="tablist" aria-label="Workspace tabs">
            {(compact && !isHidden ? [...openTabs] : pane.tabs).map((tabId) => {
              const meta: WorkspaceTabItem = itemMap.get(tabId) ?? { id: tabId, kind: "agent", label: tabId };
              const selected = pane.active === tabId;
              const draggingThis = drag?.tabId === tabId;
              return (
                <div
                  key={tabId}
                  className="wt-tab-slot"
                >
                  <div
                    className="wt-tab"
                    data-tab-id={tabId}
                    data-kind={meta.kind}
                    data-state={meta.state}
                    data-tone={meta.forkTone}
                    data-selected={selected || undefined}
                    data-dragging={draggingThis || undefined}
                    data-menu={menuState?.tabId === tabId || undefined}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      pendingRef.current = null;
                      const trigger = e.currentTarget.querySelector<HTMLButtonElement>(".wt-tab-btn")!;
                      const rect = trigger.getBoundingClientRect();
                      const atPointer = e.clientX !== 0 || e.clientY !== 0;
                      setMenuState({
                        paneId: pane.id,
                        tabId,
                        trigger,
                        left: atPointer ? e.clientX : rect.left,
                        top: atPointer ? e.clientY : rect.bottom,
                      });
                    }}
                    onPointerDown={(e) => {
                      if (e.button === 1 && canClose) {
                        e.preventDefault();
                        onLayoutChange(closeTab(layout, tabId));
                        return;
                      }
                      startDrag(e, tabId, pane.id);
                    }}
                  >
                    <button
                      type="button"
                      role="tab"
                      className="wt-tab-btn"
                      aria-selected={selected}
                      aria-haspopup="menu"
                      aria-expanded={menuState?.tabId === tabId}
                      title={compact ? meta.tooltip ?? meta.label : `${meta.tooltip ?? meta.label} — drag to tile, ⌥-click to split right`}
                      onClick={(e) => {
                        if (suppressClickRef.current) return;
                        if (compact) {
                          onLayoutChange(focusTab(layout, tabId), true);
                          return;
                        }
                        if (e.altKey && pane.tabs.length > 1) {
                          onLayoutChange(dropTab(layout, tabId, pane.id, "right"));
                          return;
                        }
                        onLayoutChange(activateTab(layout, pane.id, tabId), true);
                      }}
                    >
                      <TabGlyph item={meta} />
                      <span className="wt-tab-label">{meta.label}</span>
                      {meta.badge ? <span className="wt-tab-badge">{meta.badge}</span> : null}
                    </button>
                    {canClose && (
                      <button
                        type="button"
                        className="wt-tab-close"
                        aria-label={`Close ${meta.label}`}
                        data-tip={`Close ${meta.label}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onLayoutChange(closeTab(layout, tabId));
                        }}
                      >
                        <X size={12} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            {empty && onNewAgent && !canReset && !closedItems.length ? (
              <button type="button" className="wt-pane-action wt-empty-draft" onClick={(e) => onNewAgent(pane.id, e.altKey)}>
                <Plus size={14} aria-hidden="true" /> New agent
              </button>
            ) : (
              <div className="wt-add-wrap">
                <button
                  type="button"
                  className="wt-pane-action wt-pane-add"
                  aria-label="Open tab or workspace action"
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  data-has-closed={closedItems.length > 0 || undefined}
                  data-tip={closedItems.length > 0 ? `Reopen closed tabs (${closedItems.length}) or start a new agent` : "New agent or workspace layout"}
                  onClick={(e) => {
                    if (menuOpen) {
                      setMenuState(null);
                      return;
                    }
                    const rect = e.currentTarget.getBoundingClientRect();
                    setMenuState({ paneId: pane.id, trigger: e.currentTarget, left: rect.left, top: rect.bottom + 4 });
                  }}
                >
                  <Plus size={14} aria-hidden="true" />
                  {closedItems.length > 0 && <span className="wt-add-count">{closedItems.length}</span>}
                </button>
              </div>
            )}
          </div>
          {tabbarTarget && (
            <div className="wt-tab-insert" style={{ left: `${Math.max(2, layoutPixels(tabbarTarget.indicatorX))}px` }} aria-hidden="true" />
          )}
          {canMaximize && (
            <div className="wt-pane-actions">
              <button
                type="button"
                className="wt-pane-action"
                aria-label={isMax ? "Restore split layout" : "Maximize this tile"}
                aria-pressed={isMax}
                data-tip={isMax ? "Restore split layout (Esc)" : "Maximize tile"}
                onClick={() => onToggleMaximize(isMax ? null : pane.id)}
              >
                {isMax ? <Minimize2 size={13} aria-hidden="true" /> : <Maximize2 size={13} aria-hidden="true" />}
              </button>
            </div>
          )}
        </div>
        <div className="wt-pane-body">
          {renderTab(pane.active, { paneId: pane.id, focused: isFocused && !isHidden, visible: !isHidden })}
          {bodyTarget && (
            <div className="wt-drop-overlay" aria-hidden="true">
              <div className="wt-drop-preview" data-zone={bodyTarget.zone}>
                <span>{ZONE_LABEL[bodyTarget.zone]}</span>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  const ghostItem = drag ? itemMap.get(drag.tabId) ?? { id: drag.tabId, kind: "agent" as const, label: drag.tabId } : null;
  const ghostX = drag ? Math.max(8, Math.min(layoutPixels(drag.x + 14), (typeof window !== "undefined" ? layoutPixels(window.innerWidth) : 1200) - 220)) : 0;
  const ghostY = drag ? Math.max(8, Math.min(layoutPixels(drag.y + 14), (typeof window !== "undefined" ? layoutPixels(window.innerHeight) : 800) - 36)) : 0;

  return (
    <div className="wt-workspace" data-compact={compact || undefined} data-dragging={drag ? "true" : undefined}>
      <div className="wt-canvas" ref={canvasRef}>
        {geometry.panes.map(({ pane, box }) => renderPane(pane, box))}
        {!maximizedPane &&
          geometry.splits.map((geom) => (
            <SplitDivider
              key={geom.split.id}
              geom={geom}
              canvasRef={canvasRef}
              onRatio={(ratio) => {
                onLayoutChange(setSplitRatio(layout, geom.split.id, ratio));
                notifyTileLayout();
              }}
            />
          ))}
      </div>
      {menuState?.tabId && createPortal(
        <div
          ref={menuRef}
          className="wt-tab-menu popover-menu"
          role="menu"
          aria-label="Tab actions"
          tabIndex={-1}
          onKeyDown={(e) => menuKeys(e, () => setMenuState(null))}
          onMouseDown={(e) => e.preventDefault()}
          onBlur={(e) => {
            if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setMenuState(null);
          }}
        >
          {tabActions(layout, menuState.tabId, compact).map((action) => (
            <Fragment key={action.id}>
              {(action.id === "reopen" || action.id === "split-right") && <div className="wt-add-sep" role="separator" />}
              <button
                type="button"
                role="menuitem"
                className="wt-add-item"
                tabIndex={-1}
                disabled={!action.enabled}
                onClick={() => {
                  setMenuState(null);
                  onLayoutChange(action.apply());
                }}
              >
                {action.label}
              </button>
            </Fragment>
          ))}
        </div>,
        menuState.trigger.closest("main.command-app") ?? document.body,
      )}
      {menuState && !menuState.tabId && createPortal(
        <div
          ref={menuRef}
          className="wt-add-menu popover-menu"
          role="menu"
          aria-label="Workspace tabs and actions"
        >
          {closedItems.length > 0 && (
            <>
              <div className="wt-add-heading">Closed tabs</div>
              {closedItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  className="wt-add-item"
                  data-tab-id={item.id}
                  onPointerDown={(e) => startDrag(e, item.id, null)}
                  onClick={(e) => {
                    if (suppressClickRef.current) return;
                    const paneId = menuState.paneId;
                    setMenuState(null);
                    onLayoutChange(dropTab(layout, item.id, paneId, e.altKey ? "right" : "center"));
                  }}
                >
                  <TabGlyph item={item} />
                  <span className="wt-add-label">{item.label}</span>
                </button>
              ))}
              <div className="wt-add-sep" role="separator" />
            </>
          )}
          {onNewHQThread && (
            <button
              type="button"
              role="menuitem"
              className="wt-add-item"
              onClick={(e) => {
                const paneId = menuState.paneId;
                setMenuState(null);
                onNewHQThread(paneId, e.altKey);
              }}
            >
              <MessageSquarePlus size={13} aria-hidden="true" className="wt-glyph-icon" />
              <span className="wt-add-label">New bot thread</span>
            </button>
          )}
          {onNewAgent && (
            <button
              type="button"
              role="menuitem"
              className="wt-add-item"
              onClick={(e) => {
                const paneId = menuState.paneId;
                setMenuState(null);
                onNewAgent(paneId, e.altKey);
              }}
            >
              <Plus size={13} aria-hidden="true" className="wt-glyph-icon" />
              <span className="wt-add-label">{newAgentLabel || "New agent in workspace"}</span>
            </button>
          )}
          {canReset && (
            <button
              type="button"
              role="menuitem"
              className="wt-add-item"
              onClick={() => {
                setMenuState(null);
                onResetLayout();
              }}
            >
              <RotateCcw size={13} aria-hidden="true" className="wt-glyph-icon" />
              <span className="wt-add-label">Reset workspace layout</span>
            </button>
          )}
        </div>,
        menuState.trigger.closest("main.command-app") ?? document.body,
      )}
      {drag && ghostItem && (
        <div
          className="wt-drag-ghost"
          style={{ transform: `translate3d(${Math.round(ghostX)}px, ${Math.round(ghostY)}px, 0)` } as CSSProperties}
          aria-hidden="true"
        >
          <TabGlyph item={ghostItem} />
          <span>{ghostItem.label}</span>
        </div>
      )}
    </div>
  );
}

/** A draggable & keyboard-accessible hairline divider positioned along a split seam. */
function SplitDivider({
  geom,
  canvasRef,
  onRatio,
}: {
  geom: SplitGeom;
  canvasRef: RefObject<HTMLDivElement | null>;
  onRatio: (ratio: number) => void;
}) {
  const dragging = useRef(false);
  const { split, box, at } = geom;
  const isRow = split.dir === "row";

  const updateFromPointer = (clientX: number, clientY: number) => {
    const el = canvasRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const start = isRow ? rect.left + box.x * rect.width : rect.top + box.y * rect.height;
    const span = isRow ? box.w * rect.width : box.h * rect.height;
    if (span <= 0) return;
    const pos = (isRow ? clientX : clientY) - start;
    onRatio(Math.max(MIN_RATIO, Math.min(MAX_RATIO, pos / span)));
  };

  const style: CSSProperties = isRow
    ? {
        left: `${at * 100}%`,
        top: `${box.y * 100}%`,
        height: `${box.h * 100}%`,
      }
    : {
        top: `${at * 100}%`,
        left: `${box.x * 100}%`,
        width: `${box.w * 100}%`,
      };

  return (
    <div
      className="wt-divider"
      data-dir={split.dir}
      data-split-id={split.id}
      style={style}
      role="separator"
      aria-orientation={isRow ? "vertical" : "horizontal"}
      aria-label={isRow ? "Resize split columns" : "Resize split rows"}
      aria-valuemin={Math.round(MIN_RATIO * 100)}
      aria-valuemax={Math.round(MAX_RATIO * 100)}
      aria-valuenow={Math.round(split.ratio * 100)}
      tabIndex={0}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        dragging.current = true;
        setTilingDragging(true);
      }}
      onPointerMove={(e) => {
        if (dragging.current) updateFromPointer(e.clientX, e.clientY);
      }}
      onPointerUp={() => {
        if (!dragging.current) return;
        dragging.current = false;
        setTilingDragging(false);
        notifyTileLayout();
      }}
      onPointerCancel={() => {
        if (!dragging.current) return;
        dragging.current = false;
        setTilingDragging(false);
      }}
      onLostPointerCapture={() => {
        if (!dragging.current) return;
        dragging.current = false;
        setTilingDragging(false);
        notifyTileLayout();
      }}
      onDoubleClick={() => onRatio(0.5)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 0.1 : 0.03;
        if (isRow && e.key === "ArrowLeft") (e.preventDefault(), onRatio(split.ratio - step));
        else if (isRow && e.key === "ArrowRight") (e.preventDefault(), onRatio(split.ratio + step));
        else if (!isRow && e.key === "ArrowUp") (e.preventDefault(), onRatio(split.ratio - step));
        else if (!isRow && e.key === "ArrowDown") (e.preventDefault(), onRatio(split.ratio + step));
        else if (e.key === "Home") (e.preventDefault(), onRatio(MIN_RATIO));
        else if (e.key === "End") (e.preventDefault(), onRatio(MAX_RATIO));
      }}
    />
  );
}
