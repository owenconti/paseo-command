/** Command (in the macOS app and a browser alike): the crew list down the left (`CrewSide`: the Bots above the grouped
 * sessions) and what is open beside it: an agent in its workspace's tiling (`tiledWorkspace`), else the conversation,
 * New agent, a workspace or a project (`CrewDetail`, the same component the session panel shows beside the other tabs),
 * with its tools (Files, the terminal and the browser, main's siblings of this frame) on the right under their tabs.
 * With nothing open, a word in its place. (The Crew map that once stood here was removed at the user's request.)
 * The robots, drones, marks, glows and medallions are `parts.tsx`'s. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { FolderTree, Globe, Terminal, X } from "lucide-react";
import { selectionKey } from "../atlasData";
import { targetSelection } from "../worldBridge";
import { daemonAgentId } from "../agentIdentity";
import { readStore, writeStore } from "../api";
import { ResizeEdge } from "../ResizeEdge";
import { placeText } from "../names";
import { projectKey } from "../workspaces";
import type { Agent, Selection } from "../types";
import { buildRoster, type RosterAgent, type RosterWorkspace } from "./roster";
import { CrewDetail } from "./CrewDetail";
import { orderHosts, showHosts, useHostOrder } from "./hostOrder";
import { Medals, useCrewData, type CrewFleet } from "./parts";
import { CrewSide, type SideCard } from "./CrewSide";
import { hqThreadLabel } from "../ProjectHQ";
import { useBotAvatars } from "../hqConfigStore";
import { botIdOf, botTilingKey } from "../hqConfig";
import { setSideOrder } from "./sideOrder";
import { readCrewSideWidth, setCrewSideHidden, toggleCrewSide, useCrewSideHidden, writeCrewSideWidth } from "./sideStore";
import { onAppCommand } from "../appCommands";
import { modalOpen } from "../focus";
import { notifyTileLayout } from "../tiling/store";
import { readBotRosterWidth, useBotRosterHidden, writeBotRosterWidth, BOT_ROSTER } from "./botRosterStore";
import "./crew.css";

type Props = CrewFleet & {
  selection: Selection;
  select: (value: Selection) => void;
  /** The open conversation, New agent, workspace or project (main.tsx's detail). */
  detail: ReactNode;
  /** Tiled workspace view (agents, forks, subagents, Files, Terminal, Browser) shown while an agent is open. */
  tiledWorkspace?: ReactNode;
  /** A selected Bot's roster (HQRoster), attached between the crew list and the working panel while it isn't tucked away. */
  botRoster?: ReactNode;
  /** Focus an agent's tab in the workspace layout when its card in CrewSide is clicked. */
  onFocusAgent?: (agentId: string) => void;
  /** Open a fork tab in the workspace layout when clicked in CrewSide's tree. */
  onOpenFork?: (agentId: string, forkId: string) => void;
  /** Currently focused fork tab in the workspace layout, if any. */
  focusedFork?: { agent: string; id: string } | null;
  /** Nothing is open: a word stands in the detail's place. */
  empty: boolean;
  /** Add a bot (the HQ dialog) from the crew list's Bots section, else why it can't be added now. */
  onAddBot?: () => void;
  addBotUnavailable?: string;
  editBotAvatar?: (id: string) => (() => void) | undefined;
  blocked: boolean;
  /** The open agent's browser (the macOS app's): shown beside its conversation, its tabs, B's toggle. */
  browser?: { shown: boolean; tabs: number; toggle: () => void };
  /** The Files tab (src/code/FilesPane.tsx): the workspace's changes and files in the app's own editor; F's toggle. */
  code?: { shown: boolean; toggle: () => void };
  /** A terminal in its workspace beside the conversation (the workspace's shell, kept): shown or hidden, ⇧⌘T's toggle. */
  terminal?: { shown: boolean; toggle: () => void };
  /** Open the New agent canvas from the sidebar compose action. */
  onNewAgent?: () => void;
};

/** The conversation's width beside its tools, once resized. */
const CHAT_WIDTH = "crew:focusChatWidth";
const CHAT_MIN = 380;
/** The tools (files, browser) keep at least this much beside the conversation. */
const TOOLS_KEEP = 360;

export function CrewCommand(props: Props) {
  const { snapshot, data } = useCrewData(props);
  const roster = useMemoRoster(data);
  // The hosts in the user's order (⌘K), the rest after as the fleet has them: the crew list's host groups and J/K follow it.
  const { order: hostOrder } = useHostOrder();
  const hosts = useMemo(() => orderHosts(roster.hosts, hostOrder), [roster.hosts, hostOrder]);
  const shownHosts = hosts.map((h) => h.key).join("\n");
  useEffect(() => showHosts(shownHosts ? shownHosts.split("\n") : []), [shownHosts]);
  const selected = selectionKey(props.selection, snapshot);
  const open = !props.empty;
  const root = useRef<HTMLDivElement>(null);
  const drawer = useRef<HTMLElement>(null);
  // The tools (Files, the terminal and the browser: main's FilesPane, WorkspaceTerminal and BoardBrowser, beside this
  // frame) fill the right of an open agent's conversation.
  const toolsShown = open && !!(props.browser?.shown || props.terminal?.shown || props.code?.shown);
  // The crew list down the left, unless hidden (⌘S, ⌘K).
  const sideHidden = useCrewSideHidden();
  const sideShown = !sideHidden;
  const [sideWidth, setSideWidth] = useState(readCrewSideWidth);
  const sideListW = sideShown ? sideWidth : 0;
  // A selected Bot's roster sits right of the crew list; the working panel and its tools step right of both (--crew-side
  // is their sum, so the native terminal and browser follow).
  const rosterHidden = useBotRosterHidden();
  const rosterShown = open && !!props.tiledWorkspace && !!props.botRoster && !rosterHidden;
  const [rosterWidth, setRosterWidth] = useState(readBotRosterWidth);
  const rosterW = rosterShown ? rosterWidth : 0;
  const sideW = sideListW + rosterW;
  useLayoutEffect(() => {
    const frame = root.current?.parentElement;
    if (!frame) return;
    frame.style.setProperty("--crew-side", `${sideW}px`);
    frame.style.setProperty("--crew-side-list", `${sideListW}px`);
    notifyTileLayout();
    return () => {
      frame.style.removeProperty("--crew-side");
      frame.style.removeProperty("--crew-side-list");
    };
  }, [sideW, sideListW]);
  // ⌘S hides or shows it wherever the keyboard is on Command, but the Files tab (where ⌘S saves) and dialogs.
  useEffect(() => {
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
  }, []);
  // The conversation's width beside its tools, dragged on its right edge. Set on the frame, where the tools (its
  // siblings) read it too.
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
  const pick = (key: string) => {
    if (props.blocked) return;
    const s = targetSelection({ kind: "agent", key }, snapshot);
    if (!s) return;
    props.select(s);
    if (s.type === "agent") props.onFocusAgent?.(s.id);
  };
  // The crew list's cards: every agent with its project, workspace, host and times, in the roster's order; the Bots (HQ
  // leads) apart, pinned above the rest by project, then age.
  const botAvatar = useBotAvatars();
  const { sideItems, botItems: plainBots } = useMemo(() => {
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
      if (!project) return { ...card, bot: { title: card.agent.name, showProject: false }, row };
      const siblings = withProject.filter((o) => o.bot === bot).map((o) => o.row);
      const labels = hqThreadLabel(row, project, siblings);
      return {
        ...card,
        project: { key: card.project?.key ?? projectKey(project), name: placeText(project.name, "Project") },
        bot: { title: labels.isDefault ? labels.heading : labels.threadLabel, showProject: !labels.isDefault },
        row,
      };
    });
    return { sideItems: out, botItems };
  }, [hosts, props.agents, props.projects, props.workspaces, snapshot]);
  const botItems = plainBots.map(({ row, ...card }): SideCard => ({ ...card, bot: { ...card.bot, avatar: botAvatar(row) ?? null } }));
  const workspaceRow = (w: { key: string } | undefined) => {
    const s = w && snapshot.workspaces.find((x) => x.key === w.key);
    return s && props.workspaces.find((x) => x.workspaceId === s.id && (x.host || "local") === s.hostId);
  };

  const medals = (w: Parameters<typeof Medals>[0]["workspace"], size: number) => <Medals workspace={w} pr={workspaceRow(w)?.pr} size={size} />;

  return (
    <div
      ref={root}
      className="crew-map"
      data-world="crew"
      data-open={open || undefined}
      data-tools={toolsShown || undefined}
    >
      {sideShown && (
        <CrewSide
          items={sideItems}
          bots={botItems}
          onAddBot={props.onAddBot}
          addBotUnavailable={props.addBotUnavailable}
          editBotAvatar={props.editBotAvatar}
          selected={selected}
          open={pick}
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
      {rosterShown && (
        <aside className="crew-bot-roster" id="crew-bot-roster" aria-label="Bot roster" style={{ width: rosterWidth }}>
          {props.botRoster}
          <ResizeEdge
            label="Resize the bot roster"
            controls="crew-bot-roster"
            value={rosterWidth}
            min={BOT_ROSTER.min}
            max={BOT_ROSTER.max}
            grows="right"
            onResize={(w) => setRosterWidth(writeBotRosterWidth(w))}
            onReset={() => setRosterWidth(writeBotRosterWidth(null))}
          />
        </aside>
      )}
      {!open && (
        <div className="crew-command-empty">
          <p>No conversation is open.</p>
          <p>Open an agent from the crew list, or step through agents with J and K.</p>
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
      {open &&
        (props.tiledWorkspace ? (
          props.tiledWorkspace
        ) : (
          <aside ref={drawer} className="crew-drawer" id="crew-drawer" aria-label="Conversation">
            {toolsShown && (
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
