/**
 * Drag-and-drop binary-split tiling workspace for Paseo Command.
 *
 * Renders the top `WorkspaceBar` (all available agents, forks, subagents and
 * tools for the workspace) above a flat-positioned canvas of leaf panes and
 * resizable split dividers computed from the binary-split tree (`computeGeometry`).
 *
 * Rendering panes in a flat list sorted by stable `pane.id` guarantees that
 * splitting or collapsing a sibling pane NEVER unmounts or remounts surviving
 * panes — keeping conversation scroll positions, CodeMirror editors, LSP
 * sockets, and native overlays completely intact across every layout edit.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { Maximize2, Minimize2, X } from "lucide-react";
import {
  activateTab,
  activeTabInFocusedPane,
  allOpenTabs,
  allPanes,
  closeTab,
  computeGeometry,
  dropTab,
  dropZoneForPoint,
  findPane,
  findPaneWithTab,
  focusPane,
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
import { TabGlyph, WorkspaceBar, type WorkspaceTabItem } from "./WorkspaceBar";
import "./tiling.css";

const DRAG_THRESHOLD = 5;

const ZONE_LABEL: Record<DropZone, string> = {
  center: "Stack here",
  left: "Split left",
  right: "Split right",
  top: "Split top",
  bottom: "Split bottom",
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
  workspaceLabel,
  items,
  layout,
  maximizedPaneId,
  onLayoutChange,
  onClickBarTab,
  onToggleMaximize,
  onResetLayout,
  onNewAgent,
  renderTab,
}: {
  workspaceLabel?: string;
  items: WorkspaceTabItem[];
  layout: WorkspaceLayout;
  maximizedPaneId: string | null;
  onLayoutChange: (next: WorkspaceLayout) => void;
  onClickBarTab: (id: TabId, splitSide: boolean) => void;
  onToggleMaximize: (paneId: string | null) => void;
  onResetLayout: () => void;
  onNewAgent?: () => void;
  renderTab: (id: TabId, ctx: { paneId: string; focused: boolean; visible: boolean }) => ReactNode;
}) {
  const itemMap = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const openTabs = useMemo(() => allOpenTabs(layout.root), [layout.root]);
  const panes = useMemo(() => allPanes(layout.root), [layout.root]);
  const geometry = useMemo(() => computeGeometry(layout.root), [layout.root]);
  const tabCount = useMemo(() => totalTabs(layout.root), [layout.root]);
  const focusedTab = activeTabInFocusedPane(layout);
  const maximizedPane = maximizedPaneId ? findPane(layout.root, maximizedPaneId) : null;

  const canvasRef = useRef<HTMLDivElement>(null);
  const pendingRef = useRef<PendingDrag | null>(null);
  const suppressClickRef = useRef(false);
  const [drag, setDrag] = useState<ActiveDrag | null>(null);
  const dragRef = useRef<ActiveDrag | null>(null);
  dragRef.current = drag;

  const latestRef = useRef({ layout, onLayoutChange, maximizedPaneId, onToggleMaximize });
  latestRef.current = { layout, onLayoutChange, maximizedPaneId, onToggleMaximize };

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
    if (e.button !== 0) return;
    // Do not start dragging when pressing the tab's close button.
    if ((e.target as HTMLElement | null)?.closest?.(".wt-tab-close")) return;
    pendingRef.current = {
      tabId,
      sourcePaneId,
      startX: e.clientX,
      startY: e.clientY,
      pointerId: e.pointerId,
    };
  }, []);

  const handleBarClick = useCallback(
    (id: TabId, splitSide: boolean) => {
      if (suppressClickRef.current) return;
      onClickBarTab(id, splitSide);
    },
    [onClickBarTab],
  );

  const renderPane = (pane: TilePane, box: TileBox) => {
    const isFocused = layout.focusedPane === pane.id;
    const isMax = maximizedPane?.id === pane.id;
    const isHidden = !!maximizedPane && !isMax;
    const canClose = tabCount > 1;
    const canMaximize = panes.length > 1 || isMax;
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
        onPointerDownCapture={() => {
          if (layout.focusedPane !== pane.id) {
            onLayoutChange(focusPane(layout, pane.id));
          }
        }}
      >
        <div className="wt-pane-head">
          <div className="wt-pane-tabs" role="tablist" aria-label="Pane tabs">
            {pane.tabs.map((tabId) => {
              const meta: WorkspaceTabItem = itemMap.get(tabId) ?? { id: tabId, kind: "agent", label: tabId };
              const selected = pane.active === tabId;
              const draggingThis = drag?.tabId === tabId;
              return (
                <div
                  key={tabId}
                  className="wt-tab"
                  data-tab-id={tabId}
                  data-kind={meta.kind}
                  data-selected={selected || undefined}
                  data-dragging={draggingThis || undefined}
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
                    title={`${meta.tooltip ?? meta.label} (drag to move or split)`}
                    onClick={() => {
                      if (suppressClickRef.current) return;
                      onLayoutChange(activateTab(layout, pane.id, tabId));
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
              );
            })}
          </div>
          {tabbarTarget && (
            <div className="wt-tab-insert" style={{ left: `${Math.max(2, tabbarTarget.indicatorX)}px` }} aria-hidden="true" />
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
  const ghostX = drag ? Math.max(8, Math.min(drag.x + 14, (typeof window !== "undefined" ? window.innerWidth : 1200) - 220)) : 0;
  const ghostY = drag ? Math.max(8, Math.min(drag.y + 14, (typeof window !== "undefined" ? window.innerHeight : 800) - 36)) : 0;

  return (
    <div className="wt-workspace" data-dragging={drag ? "true" : undefined}>
      <WorkspaceBar
        workspaceLabel={workspaceLabel}
        items={items}
        openTabs={openTabs}
        focusedTab={focusedTab}
        canReset={panes.length > 1}
        onClickTab={handleBarClick}
        onStartDrag={startDrag}
        onNewAgent={onNewAgent}
        onResetLayout={onResetLayout}
      />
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
