/** The crew as a list down the Command tab's left (the user's ask: a persistent sidebar beside the conversation; the Crew
 *  tab keeps the map). After Paseo's app and T3 Code: no host level; its agents grouped by project (across hosts, by
 *  name), status, host or not at all, optionally then by a second of those (Host then Project…), most recently active
 *  first or as created (its Display menu, ⌘K; `sideStore.ts`).
 *  Each agent is a card in the look of the strip above the message box: its robot with its glow, mark and drones, its
 *  name, its state in its colour and its model, what it is doing with a bar while it runs, its workspace (when not its
 *  own name), host (when not this Mac) and how long ago it was active, on a wash of its state's colour, its workspace's
 *  medallions in its corner. What is open is marked and kept in view; a click opens it, as the map's does. ⌘S (and ⌘K)
 *  hides or shows the list; its right edge resizes it.
 *  Above the sessions, pinned whatever the Display menu says, the Bots (HQ leads, blended into Command from the old HQ
 *  tab): one card per active thread, its + adding a bot (the HQ dialog). The search filters both. */
import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Check, ChevronDown, Map as MapIcon, PanelLeftClose, Plus, Search, SlidersHorizontal, SquarePen, X } from "lucide-react";
import { STATE_NAMES, modelName } from "../model/fleet";
import { readStore, writeStore } from "../api";
import { ResizeEdge } from "../ResizeEdge";
import { shortAgo } from "../activity/rows";
import { Portrait } from "./parts";
import type { RosterAgent, RosterWorkspace } from "./roster";
import { groupItems, type SideGroupOf, type SideItem } from "./sideList";
import { SideTree } from "./SideTree";
import { clearShownFork, forkAgentKey, showFork, useAllForks, useShownForkAnywhere } from "../forks/store";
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
  /** A Bot's (an HQ lead's) card: its title (the project, else its thread's name, `hqThreadLabel`) and whether its
   *  meta names the project (a thread with a name of its own). */
  bot?: { title: string; showProject: boolean };
};

type Props = {
  items: SideCard[];
  /** The Bots' cards, pinned above the sessions in this order (not grouped or sorted by the Display menu). */
  bots?: SideCard[];
  /** Add a bot (the HQ dialog), else why it can't be added now (its tooltip). */
  onAddBot?: () => void;
  addBotUnavailable?: string;
  /** Show the Crew map. */
  onShowMap?: () => void;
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
  const list = useRef<HTMLDivElement>(null);
  // What is open stays in view (chosen here, on the map, with J/K, ⌘K or a notification).
  useEffect(() => {
    if (props.selected) list.current?.querySelector(`[data-key="${CSS.escape(props.selected)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [props.selected, group, then]);
  /** ↑/↓ (Home/End) move through its cards and group heads. */
  const keys = (e: KeyboardEvent<HTMLElement>) => {
    if (e.target instanceof HTMLInputElement) return;
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key) || e.metaKey || e.altKey || menu) return;
    const rows = [...(list.current?.querySelectorAll<HTMLButtonElement>(".crew-side-card, .crew-side-group-head, .crew-tree-row") ?? [])];
    if (!rows.length) return;
    e.preventDefault();
    const at = rows.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === "Home" ? 0 : e.key === "End" ? rows.length - 1 : Math.max(0, Math.min(rows.length - 1, at < 0 ? 0 : at + (e.key === "ArrowDown" ? 1 : -1)));
    rows[next]?.focus();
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
  const visibleBots = useMemo(() => allBots.filter(matches), [allBots, matches]);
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

  const card = (item: SideCard) => {
    const a = item.agent;
    const running = a.state === "running";
    const ws = item.workspace;
    // Its host (always, the user's ask, unless grouping says it), its workspace when that isn't the agent's own name (a
    // lone agent's worktree is often named for it), its project when grouping doesn't say it, and when it was last active.
    const bot = item.bot;
    // A Bot's: its host, and its project when its title is its thread's own name.
    const meta = bot
      ? [item.host.name, bot.showProject && item.project ? item.project.name : ""].filter(Boolean)
      : [
          group !== "host" && then !== "host" ? item.host.name : "",
          ws && words(ws.name) !== words(a.name) ? ws.name : "",
          group !== "project" && then !== "project" && item.project ? item.project.name : "",
        ].filter(Boolean);
    const title = bot?.title ?? a.name;
    // A Bot sleeping between turns is ready, never "Idle" or "Closed" (as its conversation's strip says).
    const stateName = bot && a.state === "idle" ? "Ready" : STATE_NAMES[a.state];
    const ago = item.active || item.created ? shortAgo((item.active ?? item.created)!, now) : "";
    const here = props.selected === a.key;
    const ids = item.ids;
    return (
      <Fragment key={a.key}>
      <button
        className={bot ? "crew-side-card crew-side-bot" : "crew-side-card"}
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
            {ws && !bot && <span className="crew-side-card-medals">{props.medals(ws, 16)}</span>}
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
                const first = list.current?.querySelector<HTMLButtonElement>(".crew-side-card, .crew-side-group-head");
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
        {props.onShowMap && (
          <button type="button" className="crew-side-hide crew-side-map" aria-label="Show the crew map" data-tip="Crew map" onClick={props.onShowMap}>
            <MapIcon size={14} aria-hidden="true" />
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
            {!botsShut && visibleBots.length > 0 && <div className="crew-side-cards">{visibleBots.map(card)}</div>}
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
