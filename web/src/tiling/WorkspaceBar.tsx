/**
 * The workspace tab bar across the top of a Command workspace: lists every tab
 * available for the workspace — all workspace agents, their forks and subagents,
 * plus the workspace tools (Files, Terminal, Browser) — showing which are open
 * vs available. Clicking focuses or opens a tab (⌥-click splits right); dragging
 * any chip drops it anywhere on the tiling canvas to stack or split.
 */
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import { Bot, FolderTree, GitBranch, GitFork, Globe, Plus, RotateCcw, Terminal } from "lucide-react";
import type { State } from "../model/fleet";
import type { TabId, ToolKind } from "./layout";

export type WorkspaceTabItem = {
  id: TabId;
  kind: "agent" | "fork" | "subagent" | "tool";
  label: string;
  tooltip?: string;
  /** Agent/subagent live state (drives the status dot colour and pulse). */
  state?: State;
  /** Fork colour slot (0..5) for fork dots. */
  forkColour?: number;
  forkTone?: "working" | "waiting" | "sent" | "closed" | "open";
  /** Tool kind for tool tabs. */
  tool?: ToolKind;
  /** Optional counter (e.g., Browser tab count). */
  badge?: number;
};

export function TabGlyph({ item }: { item: WorkspaceTabItem }) {
  if (item.kind === "tool") {
    if (item.tool === "files") return <FolderTree size={13} aria-hidden="true" className="wt-glyph-icon" />;
    if (item.tool === "terminal") return <Terminal size={13} aria-hidden="true" className="wt-glyph-icon" />;
    return <Globe size={13} aria-hidden="true" className="wt-glyph-icon" />;
  }
  if (item.kind === "fork") {
    const style = item.forkColour !== undefined ? ({ "--fork": `var(--fork-${item.forkColour})` } as CSSProperties) : undefined;
    return (
      <span className="wt-glyph-fork" style={style} data-tone={item.forkTone} aria-hidden="true">
        <i className="wt-dot wt-dot-fork" />
        <GitFork size={11} />
      </span>
    );
  }
  if (item.kind === "subagent") {
    return (
      <span className="wt-glyph-sub" data-state={item.state ?? "idle"} aria-hidden="true">
        <Bot size={13} />
      </span>
    );
  }
  return <i className="wt-dot wt-dot-agent" data-state={item.state ?? "idle"} aria-hidden="true" />;
}

export function WorkspaceBar({
  workspaceLabel,
  items,
  openTabs,
  focusedTab,
  canReset,
  onClickTab,
  onStartDrag,
  onNewAgent,
  onResetLayout,
}: {
  workspaceLabel?: string;
  items: WorkspaceTabItem[];
  openTabs: Set<TabId>;
  focusedTab: TabId | null;
  canReset: boolean;
  onClickTab: (id: TabId, splitSide: boolean) => void;
  onStartDrag: (e: ReactPointerEvent<HTMLElement>, id: TabId, sourcePaneId: null) => void;
  onNewAgent?: () => void;
  onResetLayout: () => void;
}) {
  const convoTabs = items.filter((i) => i.kind !== "tool");
  const toolTabs = items.filter((i) => i.kind === "tool");

  const renderChip = (item: WorkspaceTabItem) => {
    const isOpen = openTabs.has(item.id);
    const isFocused = focusedTab === item.id;
    const tip = item.tooltip
      ? `${item.tooltip} — click to ${isOpen ? "focus" : "open"}, drag to tile`
      : `${item.label} — click to ${isOpen ? "focus" : "open"}, drag to tile`;
    return (
      <button
        key={item.id}
        type="button"
        className="wt-chip"
        data-tab-id={item.id}
        data-kind={item.kind}
        data-state={item.state}
        data-tone={item.forkTone}
        data-open={isOpen || undefined}
        data-focused={isFocused || undefined}
        aria-pressed={isOpen}
        data-tip={tip}
        onPointerDown={(e) => onStartDrag(e, item.id, null)}
        onClick={(e) => {
          if (e.defaultPrevented) return;
          onClickTab(item.id, e.altKey);
        }}
      >
        <TabGlyph item={item} />
        <span className="wt-chip-label">{item.label}</span>
        {item.badge ? <span className="wt-chip-badge">{item.badge}</span> : null}
      </button>
    );
  };

  return (
    <div className="wt-bar" role="toolbar" aria-label="Workspace tabs">
      <div className="wt-bar-main">
        {workspaceLabel && (
          <span className="wt-ws-tag" title={workspaceLabel}>
            <GitBranch size={12} aria-hidden="true" />
            <span>{workspaceLabel}</span>
          </span>
        )}
        <div className="wt-bar-group" role="group" aria-label="Workspace agents and forks">
          {convoTabs.map(renderChip)}
          {onNewAgent && (
            <button
              type="button"
              className="wt-bar-icon"
              aria-label="New agent in this workspace"
              data-tip="New agent in this workspace (⌘N)"
              onClick={onNewAgent}
            >
              <Plus size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
      {(toolTabs.length > 0 || canReset) && (
        <div className="wt-bar-tools" role="group" aria-label="Workspace tools">
          {toolTabs.map(renderChip)}
          {canReset && (
            <button
              type="button"
              className="wt-bar-icon wt-bar-reset"
              aria-label="Reset workspace layout"
              data-tip="Reset layout to a single pane"
              onClick={onResetLayout}
            >
              <RotateCcw size={13} aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
