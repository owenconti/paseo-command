/** What is open, as Crew shows it: the app's own detail (the agent's `Session`, a subagent's, New agent, a workspace,
 * a project or Add project, main.tsx's `detailView`), with the open agent's robot beside each reply and in the working
 * row (`ChatDecorContext`) and its strip above the message box (`ChatFooterContext`, `Stage`): its robot, state and
 * progress, workspace and medallions, and its browser's button. The same component in Crew's drawer, on the Command
 * tab, and in the session panel beside the other tabs (GitHub, Activity). */
import { useMemo, type ReactNode } from "react";
import { selectionKey } from "../atlasData";
import { ChatDecorContext, ChatFooterContext, ChatHeaderMedalsContext, type ChatDecor } from "../chatDecor";
import type { Recipe } from "@diagonal-hq/bot-studio";
import type { State } from "../model/fleet";
import type { Selection } from "../types";
import { Medals, Robot, Stage, useCrewData, type CrewFleet, type CrewWorkspace } from "./parts";
import { robotColorOf } from "./sheets";
import { BotAvatar } from "./BotAvatar";
import { useBotAvatars } from "../hqConfigStore";

export type CrewDetailProps = CrewFleet & {
  selection: Selection;
  select: (value: Selection) => void;
  /** The open conversation, New agent, workspace or project. */
  detail: ReactNode;
};

/** The open agent beside its replies and in its working row: its robot, or a Bot's own avatar. */
function chatDecorOf(agent: { model: string; state: State }, look: Recipe | null | undefined): ChatDecor {
  const robot = (state: State, size: number) =>
    look === undefined ? <Robot color={robotColorOf(agent.model)} state={state} size={size} /> : <BotAvatar avatar={look} state={state} size={size} />;
  return {
    replyAvatar: (live) => robot(live && agent.state === "running" ? "running" : "idle", 30),
    working: robot("running", 24),
  };
}

export function CrewDetail(props: CrewDetailProps) {
  const { snapshot, data } = useCrewData(props);
  const selected = selectionKey(props.selection, snapshot);
  const shownAgent = props.selection?.type === "agent" ? data.agents.find((a) => a.key === selected) : undefined;
  const shownWorkspace = shownAgent?.workspace ? data.workspaces.find((w) => w.key === shownAgent.workspace) : undefined;
  const workspaceRow = (key: string) => {
    const s = snapshot.workspaces.find((x) => x.key === key);
    return s && props.workspaces.find((x) => x.workspaceId === s.id && (x.host || "local") === s.hostId);
  };
  const sel = props.selection;
  const rawAgent = sel?.type === "agent" ? props.agents.find((a) => a.id === sel.id) : undefined;
  const look = useBotAvatars()(rawAgent);
  const decor = useMemo<ChatDecor>(() => {
    if (!shownAgent) return {};
    return chatDecorOf(shownAgent, look);
    // By the recipe's text: the settings are read again as the window comes back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownAgent?.model, shownAgent?.state, JSON.stringify(look)]);
  const medals = (w: CrewWorkspace, size: number) => <Medals workspace={w} pr={workspaceRow(w.key)?.pr} size={size} />;
  return (
    <div className="detail-content crew-detail" id="detail-panel">
      <ChatDecorContext.Provider value={decor}>
        <ChatHeaderMedalsContext.Provider value={shownWorkspace ? medals(shownWorkspace, 20) : null}>
          <ChatFooterContext.Provider
            value={shownAgent && <Stage agent={shownAgent} idleLabel={rawAgent?.hq ? "Ready" : undefined} avatar={look} />}
          >
            {props.detail}
          </ChatFooterContext.Provider>
        </ChatHeaderMedalsContext.Provider>
      </ChatDecorContext.Provider>
    </div>
  );
}

/** Per-agent chat decor (robot reply avatars + stage bar above composer + header workspace medallions) for a tiled agent pane. */
export function AgentTileDecor(props: CrewFleet & {
  agentId: string;
  children: ReactNode;
}) {
  const { snapshot, data } = useCrewData(props);
  const selected = selectionKey({ type: "agent", id: props.agentId }, snapshot);
  const shownAgent = data.agents.find((a) => a.key === selected);
  const shownWorkspace = shownAgent?.workspace ? data.workspaces.find((w) => w.key === shownAgent.workspace) : undefined;
  const workspaceRow = (key: string) => {
    const s = snapshot.workspaces.find((x) => x.key === key);
    return s && props.workspaces.find((x) => x.workspaceId === s.id && (x.host || "local") === s.hostId);
  };
  const rawAgent = props.agents.find((a) => a.id === props.agentId);
  const look = useBotAvatars()(rawAgent);
  const decor = useMemo<ChatDecor>(() => {
    if (!shownAgent) return {};
    return chatDecorOf(shownAgent, look);
    // By the recipe's text: the settings are read again as the window comes back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownAgent?.model, shownAgent?.state, JSON.stringify(look)]);
  const medals = (w: CrewWorkspace, size: number) => <Medals workspace={w} pr={workspaceRow(w.key)?.pr} size={size} />;
  return (
    <div className="detail-content crew-detail">
      <ChatDecorContext.Provider value={decor}>
        <ChatHeaderMedalsContext.Provider value={shownWorkspace ? medals(shownWorkspace, 20) : null}>
          <ChatFooterContext.Provider
            value={shownAgent && <Stage agent={shownAgent} idleLabel={rawAgent?.hq ? "Ready" : undefined} avatar={look} />}
          >
            {props.children}
          </ChatFooterContext.Provider>
        </ChatHeaderMedalsContext.Provider>
      </ChatDecorContext.Provider>
    </div>
  );
}
