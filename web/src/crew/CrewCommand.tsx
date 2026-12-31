import { closeDrawer, useDrawer } from "./drawer";
/** Command (in the macOS app and a browser alike): the crew list down the left (`CrewSide`: the Bots above the grouped
 * workspaces) and what is open beside it: a workspace and its agents in their tiling (`tiledWorkspace`), else the conversation,
 * New agent, a workspace or a project (`CrewDetail`, the same component the session panel shows beside the other tabs),
 * with its tools (Files, the terminal and the browser, main's siblings of this frame) on the right under their tabs.
 * With nothing open, a word in its place. (The Crew map that once stood here was removed at the user's request.)
 * The robots, drones, marks, glows and medallions are `parts.tsx`'s. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { FolderTree, Globe, Terminal, X } from "lucide-react";
import { selectionKey } from "../atlasData";
import { targetSelection, worldKey } from "../worldBridge";
import { daemonAgentId } from "../agentIdentity";
import { readStore, writeStore } from "../api";
import { ResizeEdge } from "../ResizeEdge";
import { placeText, sessionName } from "../names";
import { projectKey, workspaceKey } from "../workspaces";
import type { Agent, Selection, Workspace } from "../types";
import { projectCrew, recent, time } from "./sideList";
import { STATE_PRIORITY } from "../model/fleet";
import { Overview } from "./Overview";
import type { ProviderCatalog } from "../ProviderSetup";
import { CrewDetail } from "./CrewDetail";
import { orderHosts, showHosts, useHostOrder } from "./hostOrder";
import { useCrewData, type CrewFleet } from "./parts";
import { CrewSide, type SideCard, type SideWorkspace, type WorkspaceActions } from "./CrewSide";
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
  workspaceActions: (w: Workspace) => WorkspaceActions;
  toolFocused: boolean;
  select: (value: Selection) => void;
  /** The open conversation, New agent, workspace or project (main.tsx's detail). */
  detail: ReactNode;
  /** Tiled workspace view (agents, forks, subagents, Files, Terminal, Browser) for any registered workspace. */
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
  connected: boolean;
  pending: boolean;
  localProviders: ProviderCatalog;
  onAddProject: () => void;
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
  // The hosts in the user's order (⌘K), the rest after as the fleet has them: the crew list's host groups and J/K follow it.
  const { order: hostOrder } = useHostOrder();
  const hosts = useMemo(() => {
    const known = new Map(data.hosts.map((h) => [h.key, h]));
    for (const { host } of [...data.workspaces, ...data.agents]) {
      if (!known.has(host)) known.set(host, { key: host, name: "Remote host", local: false, online: false });
    }
    return orderHosts([...known.values()], hostOrder);
  }, [data, hostOrder]);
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
  const compact = useDrawer() !== "wide";
  const sideListW = sideShown && !compact ? sideWidth : 0;
  // A selected Bot's roster sits right of the crew list; the working panel and its tools step right of both (--crew-side
  // is their sum, so the native terminal and browser follow).
  const rosterHidden = useBotRosterHidden();
  const rosterShown = open && !!props.tiledWorkspace && !!props.botRoster && !rosterHidden;
  const [rosterWidth, setRosterWidth] = useState(readBotRosterWidth);
  const rosterW = rosterShown && !compact ? rosterWidth : 0;
  const overlay = compact && (sideShown || rosterShown);
  useEffect(() => () => closeDrawer(), []);
  useLayoutEffect(() => {
    if (!overlay || !root.current) return;
    // Keep keyboard navigation out of the obscured conversation without
    // unmounting it (drafts, terminals and scroll positions must survive).
    const behind = Array.from(root.current.children).filter((el): el is HTMLElement =>
      el instanceof HTMLElement && !el.matches(".crew-side, .crew-bot-roster, .crew-drawer-shade") && !el.inert);
    for (const el of behind) el.inert = true;
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || modalOpen()) return;
      if (e.target instanceof HTMLInputElement && e.target.value) return;
      if (root.current?.querySelector('[role="menu"]')) return;
      e.preventDefault();
      e.stopPropagation();
      closeDrawer();
      document.querySelector<HTMLButtonElement>(".app-show-crew")?.focus();
    };
    window.addEventListener("keydown", escape, true);
    return () => {
      for (const el of behind) el.inert = false;
      window.removeEventListener("keydown", escape, true);
    };
  }, [overlay]);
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
  // Seed from workspaces first so empty worktrees and workspaces without a project survive.
  // Bots have independent tab sets and stay above the workspace list.
  const botAvatar = useBotAvatars();
  const { sideItems, botItems: plainBots } = useMemo(() => {
    const rows = new Map(props.agents.map((r) => [`${r.host || "local"}|${r.id}`, r]));
    const projects = new Map(data.projects.map((p) => [p.key, p]));
    const workspaces = new Map(props.workspaces.map((w) => [worldKey(w.host, w.workspaceId), w]));
    const snapshots = new Map(snapshot.agents.map((a) => [a.key, a]));
    const members = data.agents.map(a => {
      const snap = snapshots.get(a.key);
      const row = snap && rows.get([snap.hostId, snap.clientId ?? snap.id].join("|"));
      const active = [row?.updatedAt, row?.lastUserMessageAt].filter((t): t is string => !!t).sort().at(-1);
      return { row, active, prompted: row?.lastUserMessageAt ?? undefined, created: a.created };
    });
    const model = projectCrew(hosts.map(h => h.key), data.workspaces, data.agents.map((a, i) => ({
      host: a.host, workspace: a.workspace, bot: !!members[i].row?.hq,
      state: a.state, at: time(recent(members[i])),
    })));
    const byHost = new Map(hosts.map(h => [h.key, h]));
    const byWorkspace = new Map(data.workspaces.map(w => [w.key, w]));
    const makeCard = (i: number, order: number): SideCard => {
      const a = data.agents[i];
      const { row, active, prompted } = members[i];
      const workspace = a.workspace ? byWorkspace.get(a.workspace) : undefined;
      const branch = workspace && workspaces.get(workspace.key)?.branch;
      return {
        key: a.key, state: a.state, created: a.created, prompted, active,
        project: a.project ? projects.get(a.project) : undefined, host: byHost.get(a.host)!, order, workspace,
        agent: row?.title && !row.hq ? { ...a, name: sessionName(row, branch) } : a,
        ...(row ? { ids: { client: row.id, host: row.host, daemon: daemonAgentId(row) } } : {}),
        subagents: row?.subagents,
      };
    };
    const out = model.rows.map((item, order): SideWorkspace => {
      const w = item.workspace < 0 ? undefined : data.workspaces[item.workspace];
      const row = w && workspaces.get(w.key);
      const cards = item.agents.map(makeCard);
      const first = cards[0];
      const loose = !w && members[item.agents[0]].row;
      return {
        key: row ? workspaceKey(row) : "loose:" + first.key,
        name: w?.name ?? ((loose && loose.cwd.split("/").filter(Boolean).at(-1)) || "Without a workspace"),
        row, workspace: w, host: hosts[item.host], order, cards,
        project: w ? (w.project ? projects.get(w.project) : undefined) : first.project,
        created: w ? w.created : first.created, state: STATE_PRIORITY[item.state],
        prompted: item.latest < 0 ? row?.updatedAt : recent(members[item.latest]),
      };
    });
    const bots = model.bots.map(i => ({ card: makeCard(i, 0), row: members[i].row! }));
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
  }, [data, hosts, props.agents, props.projects, props.workspaces, snapshot]);
  const botItems = plainBots.map(({ row, ...card }): SideCard => ({ ...card, bot: { ...card.bot, avatar: botAvatar(row) ?? null } }));
  return (
    <div
      ref={root}
      className="crew-map"
      data-world="crew"
      data-compact={compact || undefined}
      onClick={overlay ? e => {
        const clicked = e.target as HTMLElement;
        if (clicked.closest(".crew-side-card, .crew-side-bot, .crew-ws-open, .crew-ws-add, .crew-side-compose, .crew-side-overview, .crew-side-palette, .hq-worker-main, .hq-roster-bot, .hq-roster-icon, .crew-tree-row:not([aria-expanded])")) closeDrawer();
      } : undefined}
      data-open={open || undefined}
      data-tools={toolsShown || undefined}
    >
      {overlay && <div className="crew-drawer-shade" aria-hidden="true" onClick={closeDrawer} />}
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
          workspaceActions={props.workspaceActions}
          toolFocused={props.toolFocused}
          openWorkspace={(w) => {
            if (!props.blocked) props.select({ type: "workspace", id: workspaceKey(w) });
          }}
          width={sideWidth}
          resize={(w) => setSideWidth(writeCrewSideWidth(w))}
          hide={() => setCrewSideHidden(true)}
          onNewAgent={props.onNewAgent}
          onOverview={() => props.select(null)}
          overview={!open}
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
        <Overview items={sideItems} bots={botItems} projects={props.projects.length} localProviders={props.localProviders}
          connected={props.connected} pending={props.pending} add={props.onAddProject} start={props.onNewAgent}
          open={pick} blocked={props.blocked} />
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
                value={chatWidth ?? drawer.current?.offsetWidth ?? 560}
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
