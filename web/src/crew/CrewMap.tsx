/** The Crew map: the fleet as a chat app, drawn by the page itself (in a plain browser too), in the map's place on the
 * Command tab (it is the only map). With nothing open it is the map: each host, its projects and their workspaces
 * (oldest first), each workspace a panel of its agents' robots as large nodes with their state and progress. Picking one
 * opens it in the drawer on the map's right (`CrewDetail`, the same component the session panel shows beside the other
 * tabs); Back (or Esc) returns to the map. A workspace's head archives it. The robots, drones, marks, glows and medallions are `parts.tsx`'s. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type ReactNode } from "react";
import { Archive, ArrowLeft, ChevronDown, FolderTree, Globe, GripVertical, Terminal, X } from "lucide-react";
import { STATE_NAMES, STATE_PRIORITY, modelName, type State } from "../model/fleet";
import { selectionKey } from "../atlasData";
import { targetSelection } from "../worldBridge";
import { daemonAgentId } from "../agentIdentity";
import { readStore, writeStore } from "../api";
import { ResizeEdge } from "../ResizeEdge";
import { placeText } from "../names";
import { projectKey, workspaceKey } from "../workspaces";
import type { Agent, Selection, Workspace } from "../types";
import { buildRoster, hostAgents, hostSpans, projectAgents, stateTally, type RosterAgent, type RosterWorkspace } from "./roster";
import { CrewDetail } from "./CrewDetail";
import { orderHosts, placeHost, showHosts, stepHost, useHostOrder } from "./hostOrder";
import { Medals, Portrait, useCrewData, type CrewFleet } from "./parts";
import { CrewSide, type SideCard } from "./CrewSide";
import { hqThreadLabel } from "../ProjectHQ";
import { botIdOf, botTilingKey } from "../hqConfig";
import { setSideOrder } from "./sideOrder";
import { readCrewSideWidth, setCrewSideHidden, toggleCrewSide, useCrewSideHidden, writeCrewSideWidth } from "./sideStore";
import { onAppCommand } from "../appCommands";
import { modalOpen } from "../focus";
import "./crew.css";

type Props = CrewFleet & {
  selection: Selection;
  select: (value: Selection) => void;
  /** The open conversation, New agent, workspace or project (main.tsx's detail). */
  detail: ReactNode;
  /** Tiled workspace view (agents, forks, subagents, Files, Terminal, Browser) shown in focus mode. */
  tiledWorkspace?: ReactNode;
  /** Focus an agent's tab in the workspace layout when its card in CrewSide is clicked. */
  onFocusAgent?: (agentId: string) => void;
  /** Open a fork tab in the workspace layout when clicked in CrewSide's tree. */
  onOpenFork?: (agentId: string, forkId: string) => void;
  /** Currently focused fork tab in the workspace layout, if any. */
  focusedFork?: { agent: string; id: string } | null;
  /** Nothing is open: the overview shows in the detail's place. */
  empty: boolean;
  /** Which of Crew shows: the map (the macOS app's Crew map, full width: what is open waits for the Command tab), the
   *  open conversation (its Command tab: the map aside), or both (a browser: an agent opens over the map, ← Crew goes back). */
  place: "map" | "conversation" | "both";
  /** The Command tab with nothing open: back to the Crew map. */
  onShowMap?: () => void;
  /** Add a bot (the HQ dialog) from the crew list's Bots section, else why it can't be added now. */
  onAddBot?: () => void;
  addBotUnavailable?: string;
  /** The Crew map: show the Command tab, where what was picked opens. */
  onShowConversation?: () => void;
  loaded: boolean;
  blocked: boolean;
  /** The open agent's browser (the macOS app's): shown beside its conversation, its tabs, B's toggle. */
  browser?: { shown: boolean; tabs: number; toggle: () => void };
  /** The Files tab (src/code/FilesPane.tsx): the workspace's changes and files in the app's own editor; F's toggle. */
  code?: { shown: boolean; toggle: () => void };
  /** A terminal in its workspace beside the conversation (the workspace's shell, kept): shown or hidden, ⇧⌘T's toggle. */
  terminal?: { shown: boolean; toggle: () => void };
  /** Open the New agent canvas from the sidebar compose action. */
  onNewAgent?: () => void;
  /** Archive a workspace (its confirmation), and those being archived (by `workspaceKey`). */
  onArchive?: (w: Workspace) => void;
  archiving?: Set<string>;
};

const COLLAPSED = "crew:collapsed";
/** The conversation panel's width (CSS px), once resized; else its default (crew.css). */
const DRAWER_WIDTH = "crew:drawerWidth";
const DRAWER_MIN = 360;
/** In focus (an agent open: the map steps aside), the conversation's width beside its tools, once resized. */
const CHAT_WIDTH = "crew:focusChatWidth";
const CHAT_MIN = 380;
/** The tools (files, browser) keep at least this much beside the conversation. */
const TOOLS_KEEP = 360;
/** How much of the map stays beside the panel on a wide window (under 900 px the panel lies over the map). */
const MAP_KEEP = 320;
const CARD_GAP = 14;
/** The map's columns: as many one-robot cards (a tile, the 6 px after it, 10 px padding each side, the border; at least
 * 240 px) as fit across `width`. Every row uses them; a card spans as many as it has robots. */
export function columnsFor(width: number, tile: number): number {
  const card = Math.max(240, tile + 6 + 16);
  return Math.max(1, Math.floor((width + CARD_GAP) / (card + CARD_GAP)));
}
/** The map's robots, CSS px tall. */
const NODE = 72;

export function CrewMap(props: Props) {
  const { snapshot, data } = useCrewData(props);
  const roster = useMemoRoster(data);
  // The hosts in the user's order (dragging a head, ⌥↑ / ⌥↓ on it, ⌘K), the rest after as the fleet has them.
  const { order: hostOrder } = useHostOrder();
  const hosts = useMemo(() => orderHosts(roster.hosts, hostOrder), [roster.hosts, hostOrder]);
  const shownHosts = hosts.map((h) => h.key).join("\n");
  useEffect(() => showHosts(shownHosts ? shownHosts.split("\n") : []), [shownHosts]);
  const [drag, setDrag] = useState<{ key: string; over?: string; before?: boolean } | null>(null);
  /** Before or after `over`, by which half of it the pointer is in (reading order: left to right, then down). */
  const dragOver = (e: DragEvent<HTMLElement>, over: string) => {
    if (!drag || drag.key === over) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const r = e.currentTarget.getBoundingClientRect();
    const before = (e.clientX - r.left) / r.width + (e.clientY - r.top) / r.height < 1;
    if (drag.over !== over || drag.before !== before) setDrag({ ...drag, over, before });
  };
  const drop = (e: DragEvent<HTMLElement>) => {
    if (!drag?.over) return setDrag(null);
    e.preventDefault();
    const others = hosts.map((h) => h.key).filter((k) => k !== drag.key);
    placeHost(drag.key, others.indexOf(drag.over) + (drag.before ? 0 : 1));
    setDrag(null);
  };
  /** ⌥↑ / ⌥← earlier, ⌥↓ / ⌥→ later, on a host's head; it keeps the keyboard as it moves. */
  const hostKeys = (e: KeyboardEvent<HTMLElement>, key: string) => {
    if (!e.altKey || e.metaKey || e.ctrlKey) return;
    const by = e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : 0;
    if (!by) return;
    e.preventDefault();
    e.stopPropagation();
    stepHost(key, by);
    requestAnimationFrame(() => board.current?.querySelector<HTMLElement>(`.crew-host[data-host="${CSS.escape(key)}"] .crew-host-head .crew-fold`)?.focus({ preventScroll: true }));
  };
  const [collapsed, setCollapsed] = useState<string[]>(() => readStore<string[]>(COLLAPSED, []));
  const toggle = (key: string) =>
    setCollapsed((now) => {
      const next = now.includes(key) ? now.filter((k) => k !== key) : [...now, key];
      writeStore(COLLAPSED, next);
      return next;
    });
  const selected = selectionKey(props.selection, snapshot);
  const place = props.place;
  const focus = !props.empty && (place === "conversation" || (props.selection?.type === "agent" && place === "both"));
  const nothingOpen = place === "conversation" && props.empty;
  const mapShown = !focus && !nothingOpen;
  const board = useRef<HTMLDivElement>(null);
  const boardScroll = useRef(0);
  const root = useRef<HTMLDivElement>(null);
  // How many columns the map's grids have, measured as it resizes (the conversation opening or resized beside it).
  const [cols, setCols] = useState(1);
  useLayoutEffect(() => {
    const node = board.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const grid = node.querySelector<HTMLElement>(".crew-hosts");
      if (!grid) return;
      const tile = parseFloat(getComputedStyle(grid).getPropertyValue("--crew-tile")) || 198;
      setCols(columnsFor(grid.clientWidth, tile));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [mapShown, roster.hosts.length > 0]);
  const drawer = useRef<HTMLElement>(null);
  // The panel's width, dragged on its left edge (or ←/→ there; double-click for the default). Set on the map's frame,
  // where the robot's browser (a sibling, BoardBrowser.tsx) reads it too.
  const [drawerWidth, setDrawerWidth] = useState<number | null>(() => readStore<number | null>(DRAWER_WIDTH, null));
  const drawerMax = () => {
    const w = root.current?.clientWidth ?? window.innerWidth;
    return Math.max(DRAWER_MIN, w < 900 ? w : w - MAP_KEEP);
  };
  const resizeDrawer = (w: number | null) => {
    const next = w === null ? null : Math.round(Math.max(DRAWER_MIN, Math.min(drawerMax(), w)));
    setDrawerWidth(next);
    writeStore(DRAWER_WIDTH, next);
  };
  useLayoutEffect(() => {
    const frame = root.current?.parentElement;
    if (!frame) return;
    if (drawerWidth === null) frame.style.removeProperty("--crew-drawer");
    else frame.style.setProperty("--crew-drawer", `${drawerWidth}px`);
    return () => {
      frame.style.removeProperty("--crew-drawer");
    };
  }, [drawerWidth]);
  // Focus: an agent open (in the macOS app, the Command tab). The map unmounts and saves its scroll position, the
  // conversation stands on the left and its tools (Files, the terminal and the browser: main's FilesPane, WorkspaceEditor and BoardBrowser, beside
  // it) fill the right. On the Command tab whatever is open takes the window; the Crew map is the map alone (what is open
  // waits for the Command tab). In a browser a strip's ← Crew goes back to the map.
  const toolsShown = focus && !!(props.browser?.shown || props.terminal?.shown || props.code?.shown);
  // The crew list down the left of the macOS app's Command tab, unless hidden (⌘S, ⌘K); a browser keeps the map and ← Crew.
  const sideHidden = useCrewSideHidden();
  const sideHere = place === "conversation";
  const sideShown = sideHere && !sideHidden;
  const [sideWidth, setSideWidth] = useState(readCrewSideWidth);
  const sideW = sideShown ? sideWidth : 0;
  useLayoutEffect(() => {
    const frame = root.current?.parentElement;
    if (!frame) return;
    frame.style.setProperty("--crew-side", `${sideW}px`);
    return () => {
      frame.style.removeProperty("--crew-side");
    };
  }, [sideW]);
  // ⌘S hides or shows it wherever the keyboard is on the Command tab, but the Files tab (where ⌘S saves) and dialogs.
  useEffect(() => {
    if (!sideHere) return;
    const key = (e: globalThis.KeyboardEvent) => {
      if (!e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.key.toLowerCase() !== "s" || e.defaultPrevented) return;
      if ((e.target as HTMLElement | null)?.closest?.(".files-view") || modalOpen()) return;
      e.preventDefault();
      if (!e.repeat) toggleCrewSide();
    };
    window.addEventListener("keydown", key);
    const off = onAppCommand("crew-sidebar", () => toggleCrewSide());
    return () => {
      window.removeEventListener("keydown", key);
      off();
    };
  }, [sideHere]);
  const [chatWidth, setChatWidth] = useState<number | null>(() => readStore<number | null>(CHAT_WIDTH, null));
  const chatMax = () => Math.max(CHAT_MIN, (root.current?.clientWidth ?? window.innerWidth) - sideW - TOOLS_KEEP);
  const resizeChat = (w: number | null) => {
    const next = w === null ? null : Math.round(Math.max(CHAT_MIN, Math.min(chatMax(), w)));
    setChatWidth(next);
    writeStore(CHAT_WIDTH, next);
  };
  useLayoutEffect(() => {
    const frame = root.current?.parentElement;
    if (!frame) return;
    if (chatWidth === null) frame.style.removeProperty("--crew-chat");
    else frame.style.setProperty("--crew-chat", `${chatWidth}px`);
    return () => {
      frame.style.removeProperty("--crew-chat");
    };
  }, [chatWidth]);
  // What was last opened from the map: coming back, the map shows it and gives it the keyboard.
  const opened = useRef<string | null>(null);

  useLayoutEffect(() => {
    const element = board.current;
    if (!mapShown || !element) return;
    element.scrollTop = boardScroll.current;
    const key = opened.current;
    if (!key) return;
    const node = element.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`);
    node?.focus({ preventScroll: true });
    node?.scrollIntoView({ block: "center" });
  }, [mapShown]);
  // The strip (a browser's ← Crew) takes the top of focus; without it (the macOS app's tabs), nothing does.
  const strip = focus && place === "both";
  useLayoutEffect(() => {
    const frame = root.current?.parentElement;
    if (!frame) return;
    frame.style.setProperty("--crew-strip", strip ? "40px" : "0px");
    return () => {
      frame.style.removeProperty("--crew-strip");
    };
  }, [strip]);

  // What is open stays in view as the map narrows beside it (or is chosen elsewhere: J/K, ⌘K, a notification).
  useEffect(() => {
    if (selected) board.current?.querySelector(`[data-key="${CSS.escape(selected)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  // The crew list's order, as agent ids, for J/K and ↑/↓ (`sideOrder.ts`).
  const snapshotNow = useRef(snapshot);
  snapshotNow.current = snapshot;
  const onSideOrder = useCallback(
    (keys: string[] | null) =>
      setSideOrder(
        keys &&
          keys.flatMap((key) => {
            const s = targetSelection({ kind: "agent", key }, snapshotNow.current);
            return s?.type === "agent" ? [s.id] : [];
          }),
      ),
    [],
  );
  const pick = (kind: "agent" | "workspace" | "project", key: string) => {
    if (props.blocked) return;
    const s = targetSelection({ kind, key }, snapshot);
    if (!s) return;
    opened.current = key;
    props.select(s);
    // The macOS app's Crew map: what you pick opens on the Command tab, the one already open too (picking it again changes
    // nothing open, so nothing else would take you there).
    if (s.type === "agent") props.onFocusAgent?.(s.id);
    if (place === "map") props.onShowConversation?.();
  };
  // The crew list's cards: every agent with its project, workspace, host and times, in the map's order; the Bots (HQ
  // leads) apart, pinned above the rest by project, then age.
  const { sideItems, botItems } = useMemo(() => {
    if (!sideHere) return { sideItems: [], botItems: [] };
    const rows = new Map(props.agents.map((r) => [`${r.host || "local"}|${r.id}`, r]));
    const out: SideCard[] = [];
    const bots: { card: SideCard; row: Agent }[] = [];
    for (const h of hosts) {
      const host = { key: h.key, name: h.name, local: h.key === "local" };
      const add = (a: RosterAgent, project?: { key: string; name: string }, workspace?: RosterWorkspace) => {
        const snap = snapshot.agents.find((x) => x.key === a.key);
        const row = snap && rows.get(`${snap.hostId}|${snap.clientId ?? snap.id}`);
        const active = [row?.updatedAt, row?.lastUserMessageAt].filter((t): t is string => !!t).sort().at(-1);
        const card: SideCard = {
          key: a.key,
          state: a.state,
          ...(a.created ? { created: a.created } : {}),
          ...(row?.lastUserMessageAt ? { prompted: row.lastUserMessageAt } : {}),
          ...(active ? { active } : {}),
          ...(project ? { project } : {}),
          host,
          order: out.length,
          agent: a,
          ...(workspace ? { workspace } : {}),
          // Its forks are the fork record's (host, daemon id); its subagents the fleet's (SideTree.tsx).
          ...(row ? { ids: { client: row.id, ...(row.host ? { host: row.host } : {}), daemon: daemonAgentId(row) } } : {}),
          ...(row?.subagents?.length ? { subagents: row.subagents } : {}),
        };
        if (row?.hq) bots.push({ card, row });
        else out.push(card);
      };
      for (const p of h.projects) {
        const project = { key: p.key, name: p.name };
        for (const w of p.workspaces) for (const a of w.agents) add(a, project, w);
        for (const a of p.loose) add(a, project);
      }
      for (const a of h.loose) add(a);
    }
    // Each Bot titled as its conversation is (`hqThreadLabel`): its project for the first unnamed thread, else
    // "Project · Bot 2", or its thread's own name with the project in its meta.
    const projectOfRow = (r: Agent) => {
      const pid = r.projectId ?? props.workspaces.find((w) => w.workspaceId === r.workspaceId && (w.host || "") === (r.host || ""))?.projectId;
      return pid ? props.projects.find((p) => p.projectId === pid && (p.host || "") === (r.host || "")) : undefined;
    };
    // Several bots can share a folder: each bot's threads (`botTilingKey`) stay together, bots in the order they were made.
    const withProject = bots.map((b) => {
      const id = botIdOf(b.row);
      return { ...b, project: projectOfRow(b.row), bot: id ? botTilingKey(b.row.host, id) : b.row.id };
    });
    const born = new Map<string, string>();
    for (const b of withProject) {
      const at = b.row.createdAt || "";
      const was = born.get(b.bot);
      if (was === undefined || at < was) born.set(b.bot, at);
    }
    withProject.sort(
      (x, y) =>
        (x.project?.name ?? "").localeCompare(y.project?.name ?? "") ||
        (x.project ? projectKey(x.project) : "").localeCompare(y.project ? projectKey(y.project) : "") ||
        (born.get(x.bot) ?? "").localeCompare(born.get(y.bot) ?? "") ||
        x.bot.localeCompare(y.bot) ||
        (x.row.createdAt || "").localeCompare(y.row.createdAt || "") ||
        x.row.id.localeCompare(y.row.id),
    );
    const botItems = withProject.map(({ card, row, project, bot }) => {
      if (!project) return { ...card, bot: { title: card.agent.name, showProject: false } };
      const siblings = withProject.filter((o) => o.bot === bot).map((o) => o.row);
      const labels = hqThreadLabel(row, project, siblings);
      return {
        ...card,
        project: { key: card.project?.key ?? projectKey(project), name: placeText(project.name, "Project") },
        bot: { title: labels.isDefault ? labels.heading : labels.threadLabel, showProject: !labels.isDefault },
      };
    });
    return { sideItems: out, botItems };
  }, [sideHere, hosts, props.agents, props.projects, props.workspaces, snapshot]);
  const workspaceRow = (w: { key: string } | undefined) => {
    const s = w && snapshot.workspaces.find((x) => x.key === w.key);
    return s && props.workspaces.find((x) => x.workspaceId === s.id && (x.host || "local") === s.hostId);
  };

  /** Arrow keys (and Home/End) move through the map's robots and heads, in reading order. */
  const boardKeys = (e: KeyboardEvent<HTMLElement>) => {
    if (!["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key) || e.target instanceof HTMLInputElement) return;
    const items = [...(board.current?.querySelectorAll<HTMLButtonElement>(".crew-node, .crew-head") ?? [])];
    if (!items.length) return;
    e.preventDefault();
    e.stopPropagation();
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : -1;
    const next = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : Math.max(0, Math.min(items.length - 1, at < 0 ? 0 : at + step));
    items[next]?.focus();
  };

  const medals = (w: Parameters<typeof Medals>[0]["workspace"], size: number) => <Medals workspace={w} pr={workspaceRow(w)?.pr} size={size} />;

  const node = (a: RosterAgent) => {
    const running = a.state === "running";
    return (
      <button key={a.key} className="crew-node" data-key={a.key} data-state={a.state} aria-current={marked === a.key ? "true" : undefined} onClick={() => pick("agent", a.key)}>
        <Portrait agent={a} size={NODE} />
        <span className="crew-node-text">
          <span className="crew-node-name">
            {a.state === "done" && <span className="crew-unread" data-tip="Replied · unread" data-summary="" aria-label="Unread reply" role="img" />}
            {a.name}
          </span>
          <span className="crew-node-status">
            <i aria-hidden="true" />
            <b>{STATE_NAMES[a.state]}</b>
            {a.model && <span>{modelName(a.model)}</span>}
          </span>
          {/* What it is doing, and a bar sliding while it runs; kept (empty) otherwise, so tiles stay one height. */}
          <small className={running ? "crew-node-work crew-shimmer" : "crew-node-work"}>{running ? "Working…" : "\u00a0"}</small>
          <span className="crew-progress" data-on={running || undefined} aria-hidden="true">
            <i />
          </span>
        </span>
      </button>
    );
  };
  const camp = (agents: RosterAgent[]) =>
    agents.length > 0 && (
      <article className="crew-ws camp" aria-label="Without a workspace" style={{ "--crew-n": agents.length, gridColumn: `span ${Math.min(cols, agents.length)}` } as CSSProperties}>
        <div className="crew-ws-head">
          <span className="crew-ws-name">Without a workspace</span>
        </div>
        <div className="crew-nodes">{agents.map(node)}</div>
      </article>
    );

  const total = data.agents.length;
  const running = roster.counts.running ?? 0;
  const need = (["failed", "approval", "question", "asking"] as State[]).reduce((n, s) => n + (roster.counts[s] ?? 0), 0);

  // The macOS app's Crew map is the map alone, full width: what is open is the Command tab's.
  const open = !props.empty && place !== "map";
  // What is open is marked on the map only while it shows beside it (a browser): on the macOS app's Crew map it's the Command
  // tab's, so no card stays marked as you come back.
  const marked = place === "map" ? null : selected;
  return (
    <div
      ref={root}
      className="crew-map"
      data-world="crew"
      data-open={open || undefined}
      data-focus={focus || nothingOpen || undefined}
      data-place={place}
      data-tools={toolsShown || undefined}
      data-browser={(open && props.selection?.type === "agent" && (props.browser?.shown || props.terminal?.shown || props.code?.shown)) || undefined}
    >
      {strip && <FocusStrip back={() => props.select(null)} />}
      {sideShown && (
        <CrewSide
          items={sideItems}
          bots={botItems}
          onAddBot={props.onAddBot}
          addBotUnavailable={props.addBotUnavailable}
          onShowMap={props.onShowMap}
          selected={selected}
          open={(key) => pick("agent", key)}
          openSubagent={(key, subagent) => {
            if (props.blocked) return;
            const s = targetSelection({ kind: "agent", key }, snapshot);
            if (s?.type === "agent") {
              props.select({ ...s, subagent });
              // The same subagent may still be selected behind a tool tab.
              props.onFocusAgent?.(s.id);
            }
          }}
          openFork={
            props.onOpenFork
              ? (key, agentClientId, forkId) => {
                  if (props.blocked) return;
                  const s = targetSelection({ kind: "agent", key }, snapshot);
                  if (s?.type === "agent") props.select(s);
                  props.onOpenFork?.(agentClientId, forkId);
                }
              : undefined
          }
          focusedFork={props.focusedFork}
          {...(props.selection?.type === "agent" && props.selection.subagent ? { shownSubagent: props.selection.subagent } : {})}
          medals={medals}
          width={sideWidth}
          resize={(w) => setSideWidth(writeCrewSideWidth(w))}
          hide={() => setCrewSideHidden(true)}
          onNewAgent={props.onNewAgent}
          onOrder={onSideOrder}
        />
      )}
      {nothingOpen && (
        <div className="crew-command-empty">
          <p>No conversation is open.</p>
          <p>Open an agent from the crew list or map, or step through agents with J and K.</p>
          {props.onShowMap && (
            <button className="page-btn" onClick={props.onShowMap}>
              Show the crew map
            </button>
          )}
        </div>
      )}
      {toolsShown && (
        <div className="crew-tool-tabs" role="tablist" aria-label="Tools">
          {props.code && (
            <button role="tab" aria-selected={props.code.shown} aria-keyshortcuts="F Shift+Meta+F" onClick={() => !props.code!.shown && props.code!.toggle()}>
              <FolderTree size={13} aria-hidden="true" />
              Files
            </button>
          )}
          {props.terminal && (
            <button role="tab" aria-selected={props.terminal.shown} aria-keyshortcuts="Shift+Meta+T" onClick={() => !props.terminal!.shown && props.terminal!.toggle()}>
              <Terminal size={13} aria-hidden="true" />
              Terminal
            </button>
          )}
          {props.browser && (
            <button role="tab" aria-selected={props.browser.shown} aria-keyshortcuts="B Shift+Meta+B" onClick={() => !props.browser!.shown && props.browser!.toggle()}>
              <Globe size={13} aria-hidden="true" />
              Browser{props.browser.tabs ? ` · ${props.browser.tabs}` : ""}
            </button>
          )}
          <span className="crew-tool-tabs-spacer" />
          <button
            className="crew-tool-tabs-close"
            aria-label="Hide the tools"
            aria-keyshortcuts="Alt+Meta+B"
            data-tip="Hide the tools: the conversation takes the width (⌥⌘B shows them again; the terminal keeps running)"
            onClick={() => (props.code?.shown ? props.code.toggle() : props.terminal?.shown ? props.terminal.toggle() : props.browser?.toggle())}
          >
            <X size={13} aria-hidden="true" />
          </button>
        </div>
      )}
      {mapShown && (
        <div className="crew-board" ref={board} onScroll={(e) => { boardScroll.current = e.currentTarget.scrollTop; }} onKeyDown={boardKeys} role="region" aria-label="Crew" style={{ "--crew-cols": cols } as CSSProperties}>
          <header className="crew-board-head">
            <div className="crew-board-title">
              <h2>Your crew</h2>
              <p>
                {!props.loaded && !total
                  ? "Waiting for Paseo hosts…"
                  : !total
                    ? "No agents yet."
                    : [
                        `${total} agent${total === 1 ? "" : "s"}`,
                        running ? `${running} working` : "",
                        need ? `${need} need${need === 1 ? "s" : ""} you` : "nothing needs you",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
              </p>
            </div>
            {props.onShowConversation && place === "map" && (
              <button className="ghost-btn" onClick={props.onShowConversation}><ArrowLeft size={14} /> Back to Command</button>
            )}
          </header>
          <div className="crew-hosts">
          {hosts.map((h) => {
            const hostShut = collapsed.includes(h.key);
            const spans = hostSpans(h, cols, (k) => collapsed.includes(k));
            return (
              <section
                key={h.key}
                className="crew-host"
                data-host={h.key}
                data-offline={!h.online || undefined}
                data-dragging={drag?.key === h.key || undefined}
                data-drop={drag?.over === h.key ? (drag.before ? "before" : "after") : undefined}
                aria-label={h.name}
                style={{ gridColumn: `span ${spans.span}` }}
                onDragOver={(e) => dragOver(e, h.key)}
                onDragLeave={(e) => {
                  if (drag?.over === h.key && !e.currentTarget.contains(e.relatedTarget as Node | null)) setDrag({ key: drag.key });
                }}
                onDrop={drop}
              >
                <h3
                  className="crew-host-head"
                  draggable={hosts.length > 1}
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", h.name);
                    setDrag({ key: h.key });
                  }}
                  onDragEnd={() => setDrag(null)}
                >
                  {hosts.length > 1 && <GripVertical size={13} className="crew-host-grip" aria-hidden="true" />}
                  <button
                    className="crew-fold"
                    aria-expanded={!hostShut}
                    aria-keyshortcuts={hosts.length > 1 ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
                    onClick={() => toggle(h.key)}
                    onKeyDown={(e) => hostKeys(e, h.key)}
                  >
                    <ChevronDown size={14} aria-hidden="true" />
                    {h.name}
                  </button>
                  {!h.online && <span className="crew-offline">offline</span>}
                  {hostShut && <Tally agents={hostAgents(h)} />}
                </h3>
                {!hostShut && (
                  <>
                    {h.projects.map((p) => {
                      const shut = collapsed.includes(p.key);
                      return (
                        <section key={p.key} className="crew-project" aria-label={p.name} style={{ gridColumn: `span ${spans.projects[p.key] ?? 1}` }}>
                          <div className="crew-project-head">
                            <button className="crew-fold small" aria-expanded={!shut} aria-label={`${shut ? "Show" : "Hide"} ${p.name}`} onClick={() => toggle(p.key)}>
                              <ChevronDown size={14} aria-hidden="true" />
                            </button>
                            <button className="crew-head project" data-key={p.key} aria-current={marked === p.key ? "true" : undefined} onClick={() => pick("project", p.key)}>
                              {p.name}
                            </button>
                            {shut && <Tally agents={projectAgents(p)} />}
                          </div>
                          {!shut && (
                            <div className="crew-workspaces">
                              {p.workspaces.map((w) => (
                                <article key={w.key} className={`crew-ws${w.probe?.state === "reviewing" ? " probe-reviewing" : ""}`} aria-label={w.name} style={{ "--crew-n": Math.max(1, w.agents.length), gridColumn: `span ${Math.min(cols, Math.max(1, w.agents.length))}` } as CSSProperties}>
                                  <div className="crew-ws-top">
                                    <button className="crew-head workspace" data-key={w.key} aria-current={marked === w.key ? "true" : undefined} onClick={() => pick("workspace", w.key)}>
                                      <span className="crew-ws-name">{w.name}</span>
                                      {medals(w, 24)}
                                    </button>
                                    {(() => {
                                      const row = workspaceRow(w);
                                      if (!row || !props.onArchive || props.agents.some((a) => a.hq && a.workspaceId === row.workspaceId && a.host === row.host)) return null;
                                      const leaving = props.archiving?.has(workspaceKey(row));
                                      const name = placeText(row.name, "workspace");
                                      return (
                                        <button
                                          className="crew-ws-archive"
                                          disabled={leaving || props.blocked}
                                          data-tip={leaving ? `Archiving ${name}…` : `Archive workspace ${name}`}
                                          aria-label={`Archive workspace ${name}`}
                                          onClick={() => props.onArchive!(row)}
                                        >
                                          <Archive size={13} aria-hidden="true" />
                                        </button>
                                      );
                                    })()}
                                  </div>
                                  {w.agents.length ? <div className="crew-nodes">{w.agents.map(node)}</div> : <p className="crew-ws-empty">No agents</p>}
                                </article>
                              ))}
                              {camp(p.loose)}
                            </div>
                          )}
                        </section>
                      );
                    })}
                    {h.loose.length > 0 && (
                      <div className="crew-project loose" style={{ gridColumn: `span ${spans.loose}` }}>
                        <div className="crew-workspaces">{camp(h.loose)}</div>
                      </div>
                    )}
                  </>
                )}
              </section>
            );
          })}
          </div>
        </div>
      )}
      {open &&
        (focus && props.tiledWorkspace ? (
          props.tiledWorkspace
        ) : (
          <aside ref={drawer} className="crew-drawer" id="crew-drawer" aria-label="Conversation">
            {focus ? (
              toolsShown && (
                <ResizeEdge
                  label="Resize the conversation beside its tools"
                  controls="crew-drawer"
                  value={chatWidth ?? drawer.current?.getBoundingClientRect().width ?? 560}
                  min={CHAT_MIN}
                  max={chatMax()}
                  grows="right"
                  onResize={resizeChat}
                  onReset={() => resizeChat(null)}
                />
              )
            ) : (
              <ResizeEdge
                label="Resize the conversation"
                controls="crew-drawer"
                value={drawerWidth ?? drawer.current?.getBoundingClientRect().width ?? 560}
                min={DRAWER_MIN}
                max={drawerMax()}
                grows="left"
                onResize={resizeDrawer}
                onReset={() => resizeDrawer(null)}
              />
            )}
            <CrewDetail
              hosts={props.hosts}
              projects={props.projects}
              workspaces={props.workspaces}
              agents={props.agents}
              permissions={props.permissions}
              questions={props.questions}
              asking={props.asking}
              unread={props.unread}
              selection={props.selection}
              select={props.select}
              detail={props.detail}
            />
          </aside>
        ))}
    </div>
  );
}


function useMemoRoster(data: ReturnType<typeof useCrewData>["data"]) {
  const [memo] = useState(() => ({ data: null as unknown, roster: null as unknown as ReturnType<typeof buildRoster> }));
  if (memo.data !== data) Object.assign(memo, { data, roster: buildRoster(data) });
  return memo.roster;
}

/** A folded host's or project's agents counted by state, most urgent first: a dot in the state's colour and the count. */
function Tally({ agents }: { agents: readonly { state: State }[] }) {
  const tally = stateTally(agents);
  if (!tally.length) return null;
  const said = tally.map(({ state, count }) => `${count} ${STATE_NAMES[state].toLowerCase()}`).join(", ");
  return (
    <span className="crew-tally" role="img" aria-label={said}>
      {tally.map(({ state, count }) => (
        <span key={state} className="crew-tally-item" data-state={state} data-tip={`${count} · ${STATE_NAMES[state]}`} aria-hidden="true">
          <i />
          {count}
        </span>
      ))}
    </span>
  );
}

/** Focus's strip across the top in a browser (the macOS app has its Crew map instead): back to the crew. */
function FocusStrip({ back }: { back: () => void }) {
  return (
    <nav className="crew-focus-strip" aria-label="The crew">
      <button className="crew-focus-back" onClick={back} aria-keyshortcuts="Escape" data-tip="Back to the crew (Esc)">
        <ArrowLeft size={14} aria-hidden="true" />
        Crew
      </button>
    </nav>
  );
}
