/** The crew as a list down Command's left (the user's ask: a persistent sidebar beside the conversation). After Paseo's app and T3 Code: no host level; its agents grouped by project (across hosts, by
 *  name), status, host or not at all, optionally then by a second of those (Host then Project…), most recently active
 *  first or as created (its Display menu, ⌘K; `sideStore.ts`).
 *  Each agent is a card in the look of the strip above the message box: its robot with its glow, mark and drones, its
 *  name, its state in its colour and its model, what it is doing with a bar while it runs, its workspace (when not its
 *  own name), host (when not this Mac) and how long ago it was active, on a wash of its state's colour, its workspace's
 *  medallions in its corner. What is open is marked and kept in view; a click opens it. ⌘S (and ⌘K)
 *  hides or shows the list; its right edge resizes it.
 *  Above the sessions, pinned whatever the Display menu says, the Bots (HQ leads, blended into Command from the old HQ
 *  tab): a grid of compact tiles, one per active thread (its robot and name; the rest on hover), filling the list's width
 *  up to two across (one bot shown takes the whole row, two half each), its + adding a bot (the HQ dialog). A bot can be hidden (right-click, Bot options, ⌘K; `hiddenBots.ts`): it comes back while active or open,
 *  and the head's "N hidden" shows the rest, dimmed. The search filters both, hidden bots too. */
import { layoutPixels } from "../appZoom";
import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Eye, EyeOff, Palette, PanelLeftClose, Plus, Search, SlidersHorizontal, SquarePen, X } from "lucide-react";
import { STATE_NAMES, modelName } from "../model/fleet";
import { readStore, writeStore } from "../api";
import { ResizeEdge } from "../ResizeEdge";
import { shortAgo } from "../activity/rows";
import { InboxButton } from "../BotMail";
import { Portrait } from "./parts";
import type { RosterAgent, RosterWorkspace } from "./roster";
import { groupItems, type SideGroupOf, type SideItem } from "./sideList";
import { SideTree } from "./SideTree";
import { setBotHidden, shownBots, useHiddenBots } from "./hiddenBots";
import { botColumns } from "./botGrid";
import { clearShownFork, forkAgentKey, showFork, useAllForks, useShownForkAnywhere } from "../forks/store";
import type { Recipe } from "@diagonal-hq/bot-studio";
import type { Subagent } from "../types";
import { SIDE, SIDE_GROUPS, SIDE_SORTS, setCrewSideGroup, setCrewSideSort, setCrewSideThen, thenChoices, useCrewSide, type SideGroup } from "./sideStore";

const COLLAPSED = "crew:sideCollapsed";
/** The Bots section's key among the folded groups. */
const BOTS = "bots";

export type SideCard = SideItem & {
  agent: RosterAgent;
  workspace?: RosterWorkspace;
  /** The agent's page id (`Agent.id`), host and daemon id, for its forks; its subagents. */
  ids?: { client: string; host?: string; daemon: string };
  subagents?: Subagent[];
  /** A Bot's (an HQ lead's) card: its title (the project, else its thread's name, `hqThreadLabel`), whether its
   *  meta names the project (a thread with a name of its own) and its avatar (null while the settings are read). */
  bot?: { title: string; showProject: boolean; avatar: Recipe | null };
};

type Props = {
  items: SideCard[];
  /** The Bots' cards, pinned above the sessions in this order (not grouped or sorted by the Display menu). */
  bots?: SideCard[];
  /** Add a bot (the HQ dialog), else why it can't be added now (its tooltip). */
  onAddBot?: () => void;
  addBotUnavailable?: string;
  /** Opens a bot's avatar editor (by its `Agent.id`), or nothing while it can't be changed. */
  editBotAvatar?: (id: string) => (() => void) | undefined;
  /** The open agent's key, marked. */
  selected: string | null;
  open: (key: string) => void;
  /** Open one of an agent's subagents' conversations. */
  openSubagent: (key: string, subagentId: string) => void;
  /** Open one of an agent's reply forks (routes into workspace tiling when active). */
  openFork?: (key: string, agentClientId: string, forkId: string) => void;
  /** Currently focused fork in workspace tiling, if any. */
  focusedFork?: { agent: string; id: string } | null;
  /** The open agent's subagent whose conversation shows, if any. */
  shownSubagent?: string;
  medals: (w: RosterWorkspace, size: number) => ReactNode;
  width: number;
  resize: (w: number | null) => void;
  hide: () => void;
  /** Open the New agent canvas from the sidebar's compose button. */
  onNewAgent?: () => void;
  /** Its cards' keys in the order shown (folded groups left out), or null as it goes. */
  onOrder?: (keys: string[] | null) => void;
};

export { BOT_COLS } from "./botGrid";

/** What ↑/↓ walk: the Bot tiles, cards, group heads and tree rows, in the order shown. */
const ROWS = ".crew-side-bot, .crew-side-card, .crew-side-group-head, .crew-tree-row";
const words = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

export function CrewSide(props: Props) {
  const { group, then, sort } = useCrewSide();
  const [collapsed, setCollapsed] = useState<string[]>(() => readStore<string[]>(COLLAPSED, []));
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const toggle = (key: string) =>
    setCollapsed((now) => {
      const next = now.includes(key) ? now.filter((k) => k !== key) : [...now, key];
      writeStore(COLLAPSED, next);
      return next;
    });
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const away = (e: MouseEvent) => !menuRef.current?.contains(e.target as Node) && setMenu(false);
    const esc = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setMenu(false);
    };
    window.addEventListener("mousedown", away);
    window.addEventListener("keydown", esc, true);
    return () => {
      window.removeEventListener("mousedown", away);
      window.removeEventListener("keydown", esc, true);
    };
  }, [menu]);
  // A Bot tile's right-click menu (Customize avatar…, Hide from Bots / Show in Bots), at the pointer.
  const [botMenu, setBotMenu] = useState<{ id: string; x: number; y: number; hidden: boolean } | null>(null);
  const botMenuRef = useRef<HTMLDivElement>(null);
  const menuAvatar = botMenu ? props.editBotAvatar?.(botMenu.id) : undefined;
  useEffect(() => {
    if (!botMenu) return;
    botMenuRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const away = (e: MouseEvent) => !botMenuRef.current?.contains(e.target as Node) && setBotMenu(null);
    const esc = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setBotMenu(null);
    };
    const shut = () => setBotMenu(null);
    // It stands at the pointer, so it goes once the tile moves away from it (the list scrolling).
    const scroller = list.current;
    window.addEventListener("mousedown", away);
    window.addEventListener("keydown", esc, true);
    window.addEventListener("resize", shut);
    scroller?.addEventListener("scroll", shut, { passive: true });
    return () => {
      window.removeEventListener("mousedown", away);
      window.removeEventListener("keydown", esc, true);
      window.removeEventListener("resize", shut);
      scroller?.removeEventListener("scroll", shut);
    };
  }, [botMenu]);
  const hiddenIds = useHiddenBots();
  const [reveal, setReveal] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  // The list's content width (less its padding and any scrollbar), for the Bots grid's columns (botColumns).
  const [listInner, setListInner] = useState(0);
  useEffect(() => {
    const el = list.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => setListInner(Math.round(entry?.contentRect.width ?? 0)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // What is open stays in view (chosen here, with J/K, ⌘K or a notification).
  useEffect(() => {
    if (props.selected) list.current?.querySelector(`[data-key="${CSS.escape(props.selected)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [props.selected, group, then]);
  /** ↑/↓ (Home/End) move through its cards, Bot tiles and group heads; in the Bots grid ↑/↓ move a row and ←/→ a tile. */
  const keys = (e: KeyboardEvent<HTMLElement>) => {
    if (e.target instanceof HTMLInputElement) return;
    if (!["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key) || e.metaKey || e.altKey || menu || botMenu) return;
    const rows = [...(list.current?.querySelectorAll<HTMLButtonElement>(ROWS) ?? [])];
    if (!rows.length) return;
    const current = document.activeElement as HTMLButtonElement;
    const at = rows.indexOf(current);
    const inGrid = at >= 0 && current.classList.contains("crew-side-bot");
    if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && !inGrid) return;
    e.preventDefault();
    // In the grid the arrows only move the keyboard (by the tiles' places, however many columns show): J/K's stepping
    // (main.tsx, which takes ↓/↑/→/← too) walks the list's order, not the grid's rows, so it doesn't follow.
    if (inGrid) e.stopPropagation();
    let next = e.key === "Home" ? 0 : e.key === "End" ? rows.length - 1 : at < 0 ? 0 : at + (e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : -1);
    // ←/→ step through the tiles in reading order (on to the next row's first), never off the grid.
    if (inGrid && (e.key === "ArrowLeft" || e.key === "ArrowRight") && !rows[next]?.classList.contains("crew-side-bot")) next = at;
    if (inGrid && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      // The nearest row above or below, then the tile in it nearest across (the rows below the grid are full width).
      const from = current.getBoundingClientRect();
      const down = e.key === "ArrowDown";
      let best = -1;
      let score = Infinity;
      rows.forEach((r, i) => {
        const b = r.getBoundingClientRect();
        const dy = down ? b.top - from.bottom + 1 : from.top - b.bottom + 1;
        if (dy <= 0 || (down ? i <= at : i >= at)) return;
        const s = dy * 10_000 + Math.abs(b.left + b.width / 2 - (from.left + from.width / 2));
        if (s < score) [best, score] = [i, s];
      });
      if (best >= 0) next = best;
      else next = at;
    }
    rows[Math.max(0, Math.min(rows.length - 1, next))]?.focus();
  };
  const q = query.trim().toLowerCase();
  const matches = useMemo(() => {
    if (!q) return () => true;
    return (item: SideCard) => {
      const a = item.agent;
      const hay = [
        item.bot ? `bot ${item.bot.title}` : "",
        a.name,
        item.project?.name,
        item.workspace?.name,
        item.host.name,
        a.model ? modelName(a.model) : "",
        STATE_NAMES[a.state],
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    };
  }, [q]);
  const visibleItems = useMemo(() => props.items.filter(matches), [props.items, matches]);
  const allBots = props.bots ?? [];
  const matchedBots = useMemo(() => allBots.filter(matches), [allBots, matches]);
  // Hidden bots tuck away unless active, open, searched for, or revealed by the head's toggle.
  const { shown: botTiles, tucked } = shownBots(matchedBots, (b) => b.ids?.client, hiddenIds, {
    selected: props.selected,
    reveal,
    searching: !!q,
  });
  const botCols = botColumns(props.width, botTiles.length, listInner || undefined);
  // Nothing left tucked away: the toggle goes, and the next bot hidden tucks away at once.
  useEffect(() => {
    if (!tucked && !q) setReveal(false);
  }, [tucked, q]);
  const visibleBots = botTiles.map((t) => t.bot);
  const botsShut = !q && collapsed.includes(BOTS);
  const groups = groupItems(visibleItems, group, sort, then);
  // A group folded (at either level), unless a search shows what's inside.
  const shut = (g: SideGroupOf<SideCard>) => !q && !!g.label && collapsed.includes(g.key);
  // Its order as shown (folded groups left out), for J/K and ↑/↓ in main (`sideOrder.ts`).
  const shownOf = (g: SideGroupOf<SideCard>): string[] => (shut(g) ? [] : g.groups ? g.groups.flatMap(shownOf) : g.items.map((i) => i.key));
  const shownKeys = [...(botsShut ? [] : visibleBots.map((b) => b.key)), ...groups.flatMap(shownOf)].join("\n");
  const onOrder = props.onOrder;
  useEffect(() => onOrder?.(shownKeys ? shownKeys.split("\n") : []), [shownKeys, onOrder]);
  useEffect(() => () => onOrder?.(null), [onOrder]);
  const now = Date.now();
  // Each card's forks and subagents (SideTree.tsx), and which of them is open.
  const { byAgent: allForks } = useAllForks();
  const shownFork = useShownForkAnywhere();

  /** A Bot's compact tile: its robot (glow, mark, drones, an unread dot) over its name; the rest in its tooltip. */
  const botTile = ({ bot: item, hidden: dim }: { bot: SideCard; hidden: boolean }) => {
    const a = item.agent;
    const title = item.bot?.title ?? a.name;
    // A Bot sleeping between turns is ready, never "Idle" or "Closed" (as its conversation's strip says).
    const stateName = a.state === "idle" ? "Ready" : STATE_NAMES[a.state];
    const at = item.active ?? item.created;
    const id = item.ids?.client;
    const hidden = !!id && hiddenIds.includes(id);
    const tip = [
      title,
      [stateName, a.state === "done" ? "unread reply" : "", a.model ? modelName(a.model) : ""].filter(Boolean).join(" · "),
      [item.bot?.showProject && item.project ? item.project.name : "", item.host.name, at ? `active ${shortAgo(at, now)}` : ""]
        .filter(Boolean)
        .join(" · "),
      hidden ? "Hidden from Bots" : "",
    ]
      .filter(Boolean)
      .join("\n");
    return (
      <button
        key={a.key}
        className="crew-side-bot"
        data-key={a.key}
        data-state={a.state}
        data-hidden={dim || undefined}
        aria-current={props.selected === a.key ? "true" : undefined}
        aria-label={`${title}, ${stateName}${a.state === "done" ? ", unread reply" : ""}`}
        data-tip={tip}
        onClick={() => {
          clearShownFork();
          props.open(a.key);
        }}
        onContextMenu={(e) => {
          if (!id) return;
          e.preventDefault();
          const r = e.currentTarget.getBoundingClientRect();
          // From the keyboard (Shift+F10, the menu key) there's no pointer: beneath the tile.
          const x = e.clientX || r.left + 8;
          const y = e.clientY || r.bottom;
          setBotMenu({ id, x, y, hidden });
        }}
      >
        <span className="crew-side-bot-avatar">
          <Portrait agent={a} size={44} avatar={item.bot ? item.bot.avatar : undefined} />
          {a.state === "done" && <span className="crew-unread crew-side-bot-unread" aria-hidden="true" />}
        </span>
        <span className="crew-side-bot-name">{title}</span>
      </button>
    );
  };

  const card = (item: SideCard) => {
    const a = item.agent;
    const running = a.state === "running";
    const ws = item.workspace;
    // Its host (always, the user's ask, unless grouping says it), its workspace when that isn't the agent's own name (a
    // lone agent's worktree is often named for it), its project when grouping doesn't say it, and when it was last active.
    const meta = [
      group !== "host" && then !== "host" ? item.host.name : "",
      ws && words(ws.name) !== words(a.name) ? ws.name : "",
      group !== "project" && then !== "project" && item.project ? item.project.name : "",
    ].filter(Boolean);
    const title = a.name;
    const stateName = STATE_NAMES[a.state];
    const ago = item.active || item.created ? shortAgo((item.active ?? item.created)!, now) : "";
    const here = props.selected === a.key;
    const ids = item.ids;
    return (
      <Fragment key={a.key}>
      <button
        className="crew-side-card"
        data-key={a.key}
        data-state={a.state}
        aria-current={props.selected === a.key ? "true" : undefined}
        onClick={() => {
          // The card is its main conversation: a fork or subagent shown in its place goes.
          clearShownFork();
          props.open(a.key);
        }}
      >
        <Portrait agent={a} size={36} />
        <span className="crew-side-card-text">
          <span className="crew-side-card-name">
            {a.state === "done" && <span className="crew-unread" aria-label="Unread reply" role="img" />}
            <span className="crew-side-card-title">{title}</span>
            {ws && <span className="crew-side-card-medals">{props.medals(ws, 16)}</span>}
          </span>
          <span className="crew-side-card-state">
            <i aria-hidden="true" />
            <b>{stateName}</b>
            {a.model && <span>{modelName(a.model)}</span>}
          </span>
          {running && (
            <>
              <span className="crew-side-card-work crew-shimmer">Working…</span>
              <span className="crew-progress" aria-hidden="true">
                <i />
              </span>
            </>
          )}
          {(meta.length > 0 || ago) && (
            <span className="crew-side-card-meta">
              {meta.length > 0 && <span className="crew-side-card-where">{meta.join(" · ")}</span>}
              {ago && (
                <time dateTime={item.active ?? item.created} title={new Date((item.active ?? item.created)!).toLocaleString()}>
                  {ago}
                </time>
              )}
            </span>
          )}
        </span>
      </button>
      {ids && (
        <SideTree
          treeKey={a.key}
          name={title}
          forks={allForks.get(forkAgentKey(ids.host, ids.daemon)) ?? []}
          subagents={item.subagents ?? []}
          model={a.model}
          shownFork={
            props.focusedFork
              ? props.focusedFork.agent === ids.client
                ? props.focusedFork.id
                : null
              : here && shownFork?.agent === ids.client
                ? shownFork.id
                : null
          }
          shownSubagent={here ? (props.shownSubagent ?? null) : null}
          onFork={(id) => {
            if (props.openFork) {
              props.openFork(a.key, ids.client, id);
              return;
            }
            showFork(ids.client, id);
            // From another agent, or one of this one's subagents: its own conversation, where the fork shows.
            if (!here || props.shownSubagent) props.open(a.key);
          }}
          onSubagent={(id) => {
            clearShownFork();
            props.openSubagent(a.key, id);
          }}
        />
      )}
      </Fragment>
    );
  };

  /** One of the Display menu's sections: its title over its choices, the one in use ticked. */
  const menuGroup = <V extends string>(title: string, options: { value: V; label: string }[], value: V, choose: (v: V) => void) => (
    <div className="crew-side-menu-group" role="group" aria-label={title}>
      <p aria-hidden="true">{title}</p>
      {options.map((o) => (
        <button key={o.value} role="menuitemradio" aria-checked={value === o.value} onClick={() => choose(o.value)}>
          {value === o.value ? <Check size={13} aria-hidden="true" /> : <span className="crew-side-menu-gap" />}
          {o.label}
        </button>
      ))}
    </div>
  );
  const NEEDS = ["failed", "approval", "question", "asking"];
  /** A group and its head (folding it), then its inner groups' (one level in, slightly indented) or its cards. */
  const section = (g: SideGroupOf<SideCard>, by: SideGroup, level: number): ReactNode => {
    const folded = shut(g);
    const needs = g.items.filter((i) => NEEDS.includes(i.state)).length;
    // A status heading says it already, at its level or above.
    const saysNeeds = by === "status" || (level > 0 && group === "status");
    return (
      <section key={g.key} className={level ? "crew-side-group crew-side-subgroup" : "crew-side-group"} aria-label={g.label || "Agents"}>
        {g.label && (
          <button className="crew-side-group-head" data-level={level} aria-expanded={!folded} onClick={() => toggle(g.key)}>
            <ChevronDown size={12} aria-hidden="true" />
            <span className="crew-side-group-name">{g.label}</span>
            {needs > 0 && !saysNeeds && (
              <span className="crew-side-group-needs" data-tip={`${needs} need${needs === 1 ? "s" : ""} you`}>
                {needs}
              </span>
            )}
            <span className="crew-side-group-count">{g.items.length}</span>
          </button>
        )}
        {!folded &&
          (g.groups ? (
            <div className="crew-side-subgroups">{g.groups.map((x) => section(x, then, level + 1))}</div>
          ) : (
            <div className="crew-side-cards">{g.items.map(card)}</div>
          ))}
      </section>
    );
  };

  return (
    <nav className="crew-side" id="crew-side" aria-label="Crew list" style={{ width: props.width }} onKeyDown={keys}>
      <div className="crew-side-head">
        <div className="crew-side-search">
          <Search size={13} aria-hidden="true" />
          <input
            ref={searchRef}
            type="search"
            value={query}
            placeholder="Search"
            aria-label="Search agents"
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && query) {
                e.preventDefault();
                e.stopPropagation();
                setQuery("");
              } else if (e.key === "ArrowDown") {
                const first = list.current?.querySelector<HTMLButtonElement>(".crew-side-bot, .crew-side-card, .crew-side-group-head");
                if (first) {
                  e.preventDefault();
                  first.focus();
                }
              }
            }}
          />
          {query && (
            <button
              type="button"
              className="crew-side-search-clear"
              aria-label="Clear search"
              onClick={() => {
                setQuery("");
                searchRef.current?.focus();
              }}
            >
              <X size={12} aria-hidden="true" />
            </button>
          )}
        </div>
        {props.onNewAgent && (
          <button
            type="button"
            className="crew-side-hide crew-side-compose"
            aria-label="New agent"
            data-tip="New agent (D)"
            onClick={props.onNewAgent}
          >
            <SquarePen size={14} aria-hidden="true" />
          </button>
        )}
        <div className="crew-side-menu-wrap" ref={menuRef}>
          <button
            className="crew-side-hide"
            aria-label="Display preferences"
            aria-haspopup="menu"
            aria-expanded={menu}
            data-tip="Group and sort"
            onClick={() => setMenu((m) => !m)}
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
          </button>
          {menu && (
            <div className="crew-side-menu" role="menu" aria-label="Display preferences">
              {menuGroup("Group by", SIDE_GROUPS, group, setCrewSideGroup)}
              {group !== "none" && menuGroup("Then by", thenChoices(group), then, setCrewSideThen)}
              {menuGroup("Sort by", SIDE_SORTS, sort, setCrewSideSort)}
            </div>
          )}
        </div>
        <button className="crew-side-hide" aria-label="Hide the crew list" aria-keyshortcuts="Meta+S" data-tip="Hide the crew list (⌘S)" onClick={props.hide}>
          <PanelLeftClose size={14} aria-hidden="true" />
        </button>
      </div>
      <div className="crew-side-list" ref={list}>
        {(!q || visibleBots.length > 0) && (allBots.length > 0 || props.onAddBot || props.addBotUnavailable) && (
          <section className="crew-side-group crew-side-bots" aria-label="Bots">
            <div className="crew-side-bots-head">
              <button className="crew-side-group-head" data-level={0} aria-expanded={!botsShut} onClick={() => toggle(BOTS)}>
                <ChevronDown size={12} aria-hidden="true" />
                <span className="crew-side-group-name">Bots</span>
                {(() => {
                  const needs = allBots.filter((b) => NEEDS.includes(b.state)).length;
                  return needs > 0 ? (
                    <span className="crew-side-group-needs" data-tip={`${needs} need${needs === 1 ? "s" : ""} you`}>
                      {needs}
                    </span>
                  ) : null;
                })()}
                <span className="crew-side-group-count">{allBots.length}</span>
              </button>
              <InboxButton />
              {!q && tucked > 0 && (
                <button
                  type="button"
                  className="crew-side-bots-reveal"
                  aria-pressed={reveal}
                  data-tip={reveal ? "Tuck the hidden bots away again" : `Show ${tucked} hidden bot${tucked === 1 ? "" : "s"}`}
                  onClick={() => {
                    setReveal((v) => !v);
                    if (botsShut) toggle(BOTS);
                  }}
                >
                  {reveal ? <EyeOff size={12} aria-hidden="true" /> : <Eye size={12} aria-hidden="true" />}
                  <span>{reveal ? "Hide" : `${tucked} hidden`}</span>
                </button>
              )}
              <button
                type="button"
                className="crew-side-bots-add"
                aria-label="Add bot"
                data-tip={props.onAddBot ? "Add bot" : props.addBotUnavailable || "Add bot"}
                aria-disabled={!props.onAddBot || undefined}
                onClick={() => props.onAddBot?.()}
              >
                <Plus size={13} aria-hidden="true" />
              </button>
            </div>
            {!botsShut && botTiles.length > 0 && (
              // As many ~150 px columns as fit, up to two and no more than the tiles: they always fill the list's width.
              <div
                className="crew-side-bots-grid"
                data-cols={botCols}
                style={{ "--bot-cols": botCols } as CSSProperties}
              >
                {botTiles.map(botTile)}
              </div>
            )}
            {!botsShut && allBots.length > 0 && !botTiles.length && !q && (
              <p className="crew-side-bots-empty">Every bot is hidden. They come back here while they work or need you.</p>
            )}
            {!botsShut && !allBots.length && (
              <p className="crew-side-bots-empty">A bot watches over a project: ask it about the sessions, or have it dispatch work.</p>
            )}
          </section>
        )}
        {groups.map((g) => section(g, group, 0))}
        {!props.items.length && !allBots.length && <p className="crew-side-empty">No agents yet.</p>}
        {(props.items.length > 0 || allBots.length > 0) && !visibleItems.length && !visibleBots.length && (
          <div className="crew-side-empty">
            <p>No matching agents.</p>
            <button type="button" className="link-btn" onClick={() => setQuery("")}>
              Clear search
            </button>
          </div>
        )}
      </div>
      {/* Portaled to the body: inside .crew-side (z-index 4) it painted behind the bot roster beside the list. */}
      {botMenu &&
        createPortal(
        <div
          ref={botMenuRef}
          className="popover-menu crew-side-bot-menu"
          role="menu"
          aria-label="Bot"
          style={{
            left: Math.max(8, Math.min(layoutPixels(botMenu.x), layoutPixels(window.innerWidth) - 180)),
            top: Math.max(8, Math.min(layoutPixels(botMenu.y), layoutPixels(window.innerHeight) - 84)),
          }}
        >
          {menuAvatar && (
            <button
              type="button"
              role="menuitem"
              className="hq-menu-item"
              onClick={() => {
                setBotMenu(null);
                menuAvatar();
              }}
            >
              <Palette size={13} aria-hidden="true" />
              <span>Customize avatar…</span>
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            className="hq-menu-item"
            onClick={() => {
              setBotHidden(botMenu.id, !botMenu.hidden);
              setBotMenu(null);
            }}
          >
            {botMenu.hidden ? <Eye size={13} aria-hidden="true" /> : <EyeOff size={13} aria-hidden="true" />}
            <span>{botMenu.hidden ? "Show in Bots" : "Hide from Bots"}</span>
          </button>
        </div>,
          document.body,
        )}
      <ResizeEdge
        label="Resize the crew list"
        controls="crew-side"
        value={props.width}
        min={SIDE.min}
        max={SIDE.max}
        grows="right"
        onResize={props.resize}
        onReset={() => props.resize(null)}
      />
    </nav>
  );
}
