import { toggleCrewSide, useCrewSideHidden } from "./crew/sideStore";
import { closeDrawer, useDrawer } from "./crew/drawer";
import { showMode, type AppMode } from "./appMode";
import kite from "./brand/kite.svg";
import { GlanceBar } from "./crew/Glance";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type PointerEvent,
  type KeyboardEvent,
} from "react";
import {
  ChevronDown,
  Minus,
  Search,
  PanelLeft,
  PanelRight,
  Settings,
} from "lucide-react";
import { readStore, writeStore } from "./api";
import { ReleasesButton } from "./ReleasesButton";
import { ShortcutsButton } from "./ShortcutsButton";
import { onAppCommand, runAppCommand } from "./appCommands";
import { macApp, nativeEvents, onAppBar, postAppBarState, postNative } from "./worldBridge";
import { UsageCard } from "./UsageCard";
import type { UsageReport } from "./types";
import { closeSettings, openSettings, useSettingsShown } from "./settingsStore";
import { useMusic } from "./music";
import { worldFrame } from "./viewControls";
import {
  arrowWidth,
  dragWidth,
  fitSidebar,
  restorePanel,
  sidebarExtent,
  sidebarLimit,
  splitFits,
  SIDEBAR_DEFAULT,
  SIDEBAR_MAX,
  SIDEBAR_MIN,
  SPLIT_MIN,
  type PanelSide,
  type PanelState,
} from "./panelGeometry";

type Props = {
  enabled: boolean;
  mode: AppMode;
  modes: readonly (readonly [AppMode, string])[];
  children: ReactNode;
  activeKey: string | null;
  activeLabel: string;
  hasActive: boolean;
  openRevision: number;
  /** Whether choosing something opens a hidden panel (not while the Dungeon Board's dialogue box speaks for it). */
  openOnSelect?: boolean;
  /** Crew shows (its drawer holds what is open), or nothing is open: the panel takes no width and no key or button
   * shows it; its side, width and shown state are kept for when it shows again beside the other tabs. */
  suppressed?: boolean;
  /** Bumped to expand the panel with nothing selected (Settings…). */
  revealRevision?: number;
  onVisibility: (state: { compact: boolean; collapsed: boolean }) => void;
  attention: number;
  onAttention: () => void;
  /** The providers' usage, behind the top bar's meters. */
  usage: UsageReport[];
};
const viewportWidth = () =>
  parseFloat(document.documentElement.style.getPropertyValue("--workspace-width")) ||
  window.visualViewport?.width || innerWidth;
const STORAGE = "unity-sidebar";
/** Before the sidebar docked, the panel floated and saved its own geometry. */
const LEGACY_STORAGE = "unity-panel";
/** The docked session sidebar: flush with the window's top and bottom edges
 * and with its left or right edge (the user's choice), with Unity's world in
 * the area beside it. Its inner edge resizes it; the side, width, layout and
 * collapsed state persist. */
export function FloatingPanel(props: Props) {
  const drawer = useDrawer();
  const hidden = useCrewSideHidden();
  const switcher = drawer !== "wide" && props.modes.length > 1;
  const [state, setState] = useState(() =>
    restorePanel(readStore(STORAGE, null), readStore(LEGACY_STORAGE, null)),
  );
  const [windowWidth, setWindowWidth] = useState(viewportWidth);
  const current = useRef(state);
  current.current = state;
  const drag = useRef<{ x: number; width: number } | null>(null);
  const restoreButton = useRef<HTMLButtonElement>(null);
  const width = fitSidebar(state.width, windowWidth);
  const extent = sidebarExtent({ ...state, collapsed: state.collapsed || !!props.suppressed }, windowWidth);
  // One column: what is open (there is no list beside it any more).
  const compact = true;
  const { enabled, onVisibility } = props;
  const suppressed = !!props.suppressed;
  const absent = useRef(suppressed);
  absent.current = suppressed;
  /** Hidden: by the user, or because the Dungeon Board has none. */
  const collapsed = state.collapsed || suppressed;
  useLayoutEffect(() => {
    if (enabled) onVisibility({ compact, collapsed });
  }, [compact, collapsed, enabled, onVisibility]);
  const side = state.side;
  // The world frame, its controls, toasts and notices are laid out beside the
  // sidebar, on whichever side it is. Applied before paint, with the sidebar
  // itself, so a switch never shows a frame of the old layout; the world
  // re-sends its viewport at once (a move alone is no resize).
  useLayoutEffect(() => {
    if (!enabled) return;
    const root = document.documentElement;
    root.style.setProperty("--unity-sidebar", `${extent}px`);
    root.dataset.panelSide = side;
    worldFrame.moved();
    return () => {
      root.style.removeProperty("--unity-sidebar");
      delete root.dataset.panelSide;
    };
  }, [enabled, extent, side]);
  // In the macOS app its top bar is native: it shows the panel's side, layout and
  // visibility and the need-you count from here, and its panel buttons act here.
  const layoutEnabled = false;
  const music = useMusic();
  const musicConnecting = music.enabled && music.state === "connecting";
  useEffect(() => {
    if (!enabled || !macApp()) return;
    postAppBarState({
      attention: props.attention,
      panelSide: side,
      panelCompact: compact,
      panelCollapsed: collapsed,
      panelAbsent: suppressed,
      layoutEnabled,
      musicConnecting,
    });
  }, [enabled, props.attention, side, compact, collapsed, suppressed, layoutEnabled, musicConnecting]);
  const barActions = useRef({ attention: () => {}, layout: () => {} });
  useEffect(() => {
    if (!enabled || !macApp()) return;
    const offs = [
      onAppBar("attention", () => barActions.current.attention()),
      onAppBar("panel-side", () => !absent.current && setState((s) => ({ ...s, side: s.side === "left" ? "right" : "left" }))),
      onAppBar("panel-layout", () => barActions.current.layout()),
      onAppBar("panel-toggle", () => !absent.current && setState((s) => ({ ...s, collapsed: !s.collapsed }))),
    ];
    return () => offs.forEach((off) => off());
  }, [enabled]);
  // The app's View menu names the other side; it learns this one from here
  // and asks for a side through a menu event.
  useEffect(() => {
    if (enabled) postNative({ type: "panelSide", side });
  }, [enabled, side]);
  useEffect(() => {
    if (!enabled) return;
    return nativeEvents((event) => {
      if (event.type !== "menu" || event.action !== "panelSide") return;
      const next = event.side;
      setState((s) => ({
        ...s,
        side:
          next === "left" || next === "right"
            ? next
            : s.side === "left"
              ? "right"
              : "left",
      }));
    });
  }, [enabled]);
  useEffect(() => {
    if (!props.enabled) return;
    const resize = () => setWindowWidth(viewportWidth());
    addEventListener("resize", resize);
    window.visualViewport?.addEventListener("resize", resize);
    return () => {
      removeEventListener("resize", resize);
      window.visualViewport?.removeEventListener("resize", resize);
    };
  }, [props.enabled]);
  useEffect(() => {
    if (props.enabled && props.activeKey && props.openOnSelect !== false && !props.suppressed)
      setState((s) => (s.collapsed ? { ...s, collapsed: false } : s));
    // Only a new choice opens it: the box closing later doesn't.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.activeKey, props.openRevision, props.enabled]);
  // ⌘B (Ctrl+B elsewhere) hides or shows the panel, even while typing.
  useEffect(() => {
    if (!props.enabled) return;
    const toggle = (event: globalThis.KeyboardEvent) => {
      if (event.key.toLowerCase() !== "b" || event.shiftKey || event.altKey) return;
      if (!(event.metaKey || event.ctrlKey) || event.repeat) return;
      event.preventDefault();
      // The Dungeon Board has no panel to show.
      if (absent.current) return;
      setState((s) => ({ ...s, collapsed: !s.collapsed }));
    };
    addEventListener("keydown", toggle);
    // The command palette's Show or hide the panel.
    const offCommand = onAppCommand("toggle-panel", () => {
      if (!absent.current) setState((s) => ({ ...s, collapsed: !s.collapsed }));
    });
    return () => {
      removeEventListener("keydown", toggle);
      offCommand();
    };
  }, [props.enabled]);
  useEffect(() => {
    if (props.enabled && props.revealRevision && !props.suppressed)
      setState((s) => (s.collapsed ? { ...s, collapsed: false } : s));
  }, [props.revealRevision, props.enabled]);
  useEffect(() => {
    if (!props.enabled || drag.current) return;
    const timer = setTimeout(() => writeStore(STORAGE, state), 180);
    return () => clearTimeout(timer);
  }, [state, props.enabled]);
  if (!props.enabled) return <>{props.children}</>;
  const resizeTo = (next: number) =>
    setState((s) => ({ ...s, width: fitSidebar(next, viewportWidth()) }));
  const moveTo = (next: PanelSide) => setState((s) => ({ ...s, side: next }));
  const begin = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, width };
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (d) resizeTo(dragWidth(d.width, event.clientX - d.x, side));
  };
  const end = () => {
    if (drag.current) {
      drag.current = null;
      writeStore(STORAGE, current.current);
    }
  };
  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 40 : 12;
    const next =
      event.key === "Home"
        ? SIDEBAR_MIN
        : event.key === "End"
          ? SIDEBAR_MAX
          : arrowWidth(width, event.key, step, side);
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    resizeTo(next);
  };
  const expand = () => {
    if (!suppressed) setState((s) => ({ ...s, collapsed: false }));
  };
  const update = (next: PanelState) =>
    setState({ ...next, width: fitSidebar(next.width, viewportWidth()) });
  barActions.current = {
    attention: () => {
      expand();
      props.onAttention();
    },
    layout: () => {},
  };
  return (
    <>
      {macApp() ? (
        // The app's native top bar has the buttons; what they open lives here.
        <div className="app-bar-hosted">
          <UsageCard reports={props.usage} hosted />
          <GlanceBar hosted />
          <ReleasesButton hosted />
          <ShortcutsButton hidden />
        </div>
      ) : (
        <header className="app-bar" aria-label="Toolbar">
          {props.mode === "command" && (drawer !== "wide" || hidden) && (
            <button type="button" className="panel-tool app-show-crew"
              aria-label={hidden ? "Show the crew list" : "Close the crew list"}
              aria-controls="crew-side" aria-expanded={!hidden} onClick={toggleCrewSide}>
              <PanelLeft size={17} />
            </button>
          )}
          {switcher ? (
            <label className="app-page-switch">
              <img alt="" src={kite} width="19" height="19" />
              {props.modes.find(([id]) => id === props.mode)?.[1] ?? "Settings"}
              <ChevronDown aria-hidden="true" size={14} />
              <select aria-label="Switch page" value={props.mode} onChange={e => {
                const next = props.modes.find(([id]) => id === e.target.value)?.[0];
                if (next && next !== "settings") { closeDrawer(); showMode(next); }
              }}>
                {props.mode === "settings" && <option value="settings" disabled>Settings</option>}
                {props.modes.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
            </label>
          ) : <span className="app-bar-title"><img alt="" src={kite} width="20" height="20" />Kiteford</span>}
          {!switcher && props.modes.length > 1 && (
            <nav className="app-pages" aria-label="Pages">
              {props.modes.map(([mode, title]) => mode !== "settings" && (
                <button type="button" key={mode} aria-current={props.mode === mode ? "page" : undefined}
                  onClick={() => showMode(mode)}>{title}</button>
              ))}
            </nav>
          )}
          <div className="app-bar-tools">
            {drawer === "closed" && <button className="panel-tool" aria-label="Open command palette" aria-keyshortcuts="Meta+K"
              onClick={() => runAppCommand("command-palette")}><Search size={16} aria-hidden="true" /></button>}
            {props.attention > 0 && (
              <button
                className="panel-attention"
                aria-label="Open the next approval or question"
                onClick={() => {
                  expand();
                  props.onAttention();
                }}
              >
                {props.attention} {props.attention === 1 ? "request" : "requests"}
              </button>
            )}
            {props.usage.length > 0 && <UsageCard reports={props.usage} />}
            <GlanceBar hosted={false} />
            <SettingsButton />
            <ReleasesButton />
            <ShortcutsButton />
            {/* Where the panel is absent (Crew in a browser) its side, layout and show/hide buttons go too. */}
            {!suppressed && (<>
            <button
              className="panel-tool"
              aria-label={
                side === "left"
                  ? "Move session panel to the right"
                  : "Move session panel to the left"
              }
              data-tip={
                side === "left" ? "Move panel to the right" : "Move panel to the left"
              }
              onClick={() => moveTo(side === "left" ? "right" : "left")}
            >
              {side === "left" ? <PanelRight size={16} /> : <PanelLeft size={16} />}
            </button>
            <button
              ref={restoreButton}
              className="panel-tool"
              aria-label={
                state.collapsed ? "Show session panel" : "Hide session panel"
              }
              data-tip={
                state.collapsed ? "Show session panel (⌘B)" : "Hide session panel (⌘B)"
              }
              aria-expanded={!state.collapsed}
              aria-controls="floating-command-content"
              onClick={() => {
                setState((s) => ({ ...s, collapsed: !s.collapsed }));
                restoreButton.current?.focus();
              }}
            >
              {state.collapsed ? (
                side === "left" ? (
                  <PanelLeft size={16} />
                ) : (
                  <PanelRight size={16} />
                )
              ) : (
                <Minus size={16} />
              )}
            </button>
            </>)}
          </div>
        </header>
      )}
      <section
        className="floating-command"
        data-compact={compact}
        data-collapsed={collapsed}
        data-absent={suppressed || undefined}
        data-docked="true"
        data-side={side}
        aria-label="Session panel"
        style={{ width: extent }}
      >
      <div
        id="floating-command-content"
        className="floating-command-content"
        hidden={collapsed}
      >
        {props.children}
      </div>
      {!collapsed && (
        <div
          className="panel-resize"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize session panel"
          aria-controls="floating-command-content"
          aria-valuemin={SIDEBAR_MIN}
          aria-valuemax={sidebarLimit(windowWidth)}
          aria-valuenow={width}
          aria-description="Drag, or use the arrow keys, to change the sidebar width. Shift resizes faster; double-click restores the default."
          tabIndex={0}
          onPointerDown={begin}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          onLostPointerCapture={end}
          onDoubleClick={() => resizeTo(SIDEBAR_DEFAULT)}
          onKeyDown={key}
        />
      )}
      </section>
    </>
  );
}

/** The browser's top bar gear: Settings, a page in the map's place (`settingsStore.ts`). */
function SettingsButton() {
  const shown = useSettingsShown("command");
  const music = useMusic();
  return (
    <span className="settings-anchor">
      <button
        className="icon-btn"
        aria-pressed={shown}
        aria-label={shown ? "Close settings" : "Settings"}
        data-tip="Settings — integrations, sounds, music, notifications"
        data-music={music.enabled ? music.state : "off"}
        onClick={() => (shown ? closeSettings() : openSettings())}
      >
        <Settings size={14} />
      </button>
    </span>
  );
}
