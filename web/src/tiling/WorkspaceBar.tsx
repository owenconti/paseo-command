/**
 * Shared metadata types and icon glyphs for workspace tiling tabs
 * (agents, reply forks, a Bot's Memory and Settings, Files, Terminal, and Browser).
 */
import type { CSSProperties } from "react";
import { Brain, FolderTree, Globe, MessagesSquare, Settings, SquarePen, Terminal } from "lucide-react";
import type { State } from "../model/fleet";
import { ProviderIcon } from "../ui";
import type { TabId, ToolKind } from "./layout";

export type WorkspaceTabItem = {
  id: TabId;
  kind: "agent" | "fork" | "tool" | "memory" | "settings" | "draft";
  label: string;
  tooltip?: string;
  /** Agent live state (drives the status dot colour and pulse). */
  state?: State;
  /** Agent provider string (e.g. "claude/...", "codex/...") for provider logo glyph. */
  provider?: string;
  /** Fork colour slot (0..5) for fork dots. */
  forkColour?: number;
  forkTone?: "working" | "waiting" | "sent" | "closed" | "open";
  /** Tool kind for tool tabs. */
  tool?: ToolKind;
  /** Optional counter (e.g., Browser tab count). */
  badge?: number;
};

export function TabGlyph({ item }: { item: WorkspaceTabItem }) {
  if (item.kind === "draft") {
    return <SquarePen size={13} aria-hidden="true" className="wt-glyph-icon" />;
  }
  if (item.kind === "memory") {
    return <Brain size={13} aria-hidden="true" className="wt-glyph-icon" />;
  }
  if (item.kind === "settings") {
    return <Settings size={13} aria-hidden="true" className="wt-glyph-icon" />;
  }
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
        <MessagesSquare size={11} />
      </span>
    );
  }
  const activeState = item.state && item.state !== "idle" && item.state !== "offline";
  if (item.provider) {
    return (
      <span className="wt-glyph-agent" data-state={item.state ?? "idle"} aria-hidden="true">
        <ProviderIcon provider={item.provider} />
        {activeState && <i className="wt-dot wt-dot-agent wt-dot-badge" data-state={item.state} />}
      </span>
    );
  }
  return <i className="wt-dot wt-dot-agent" data-state={item.state ?? "idle"} aria-hidden="true" />;
}
