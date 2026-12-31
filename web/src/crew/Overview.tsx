import { useMemo } from "react";
import {
  ArrowUpRight, Check, CircleAlert, CircleHelp, Clock3, FolderPlus, GitBranch, Inbox,
  LoaderCircle, MessageCircle, Monitor, OctagonAlert, ShieldCheck, SquarePen,
} from "lucide-react";
import { inbox } from "../../.blood/engine";
import { shortAgo } from "../activity/rows";
import { STATE_NAMES, STATE_PRIORITY, type State } from "../model/fleet";
import type { Provider } from "../types";
import { time } from "./sideList";
import type { SideCard, SideWorkspace } from "./CrewSide";
import kite from "../brand/kite.svg";
import "./overview.css";

type Sections = { attention: number[]; replies: number[]; recent: number[]; running: number; offline: number };
const icon = {
  running: LoaderCircle, idle: Clock3, failed: OctagonAlert, approval: ShieldCheck,
  question: CircleHelp, asking: MessageCircle, done: Inbox, offline: CircleAlert,
};
const label: Record<State, string> = {
  running: "Working", idle: "Idle", failed: "Failed", approval: "Approval",
  question: "Question", asking: "Needs reply", done: "Unread", offline: "Offline",
};
type Props = {
  items: SideWorkspace[];
  bots: SideCard[];
  projects: number;
  providers?: Provider[];
  connected: boolean;
  pending: boolean;
  add: () => void;
  start?: () => void;
  open: (key: string) => void;
  blocked: boolean;
};

/** A view of the same cards the sidebar opens, never a second source of
 * truth for unread replies, open requests, or the selected agent. */
export function Overview({ items, bots, projects, providers, connected, pending, add, start, open, blocked }: Props) {
  const { cards, groups } = useMemo(() => {
    const cards = [...bots, ...items.flatMap(item => item.cards)];
    const groups = inbox<Sections>(cards.map(card => ({
      state: STATE_PRIORITY.indexOf(card.state),
      at: time(card.active ?? card.created),
    })));
    return { cards, groups };
  }, [items, bots]);
  const ready = providers?.filter(p => p.status === "available");
  const setup = !projects && !items.length && !bots.length;
  const now = Date.now();
  const show = (name: string, ids: number[], max?: number) => ids.length > 0 && (
    <section className="overview-group" aria-label={name}>
      <h2>{name}{!max && <span>{ids.length}</span>}</h2>
      {ids.slice(0, max).map(index => {
        const card = cards[index];
        const title = card.bot?.title ?? card.agent.name;
        const scope = [card.project?.name, card.workspace?.name, card.host.local ? "" : card.host.name]
          .filter(Boolean).join(" / ");
        const stamp = card.active ?? card.created;
        const state = connected ? card.state : "offline";
        const Icon = icon[state];
        return (
          <button key={card.key} type="button" className="overview-task" data-state={state}
            onClick={() => open(card.key)} disabled={blocked} data-tip={[title, scope, STATE_NAMES[state]].filter(Boolean).join("\n")}>
            <Icon aria-hidden="true" size={17} strokeWidth={1.65} />
            <span className="overview-task-text">
              <b>{title}</b>
              {scope && <small><GitBranch aria-hidden="true" size={11} />{scope}</small>}
            </span>
            <span className="overview-state">{label[state]}</span>
            {stamp && time(stamp) > 0 && <time dateTime={stamp}>{shortAgo(stamp, now)}</time>}
            <ArrowUpRight aria-hidden="true" className="overview-open" size={15} />
          </button>
        );
      })}
    </section>
  );
  const actions = (
    <div className="overview-actions">
      {!setup && start && <button type="button" className="overview-primary" aria-label="Start a new conversation"
        disabled={blocked} onClick={start}><SquarePen size={15} />New agent<kbd>⌘N</kbd></button>}
      <button type="button" className={setup ? "overview-primary" : "overview-secondary"}
        disabled={blocked || !connected} onClick={add}><FolderPlus size={16} />Add project</button>
    </div>
  );

  return (
    <div className="crew-command-empty">
      <div className="overview-content">
        {setup ? (
          <div className="overview-start">
            <img width="52" height="52" src={kite} alt="" />
            <h1>{pending ? "Connecting to your Mac…" : connected ? "Start with a project" : "Your Mac is offline"}</h1>
            <p>{pending ? "Checking the local daemon." : connected
              ? "Open a local folder or clone a repository. Each conversation keeps its files, terminal and changes together."
              : "Reconnect to the local daemon to load your projects."}</p>
            {connected && actions}
            {connected && <div className="overview-setup" aria-label="Local setup">
              <div><Monitor size={16} />Local daemon<span><Check size={13} />Connected</span></div>
              <div><SquarePen size={16} />Coding providers<span>{!ready ? "Checking…" : ready.length ? ready.map(p => p.label || p.provider).join(", ") : "None detected"}</span></div>
              {ready && !ready.length && <p>Install and sign in to a coding CLI such as Codex or Claude Code, then reopen Kiteford.</p>}
            </div>}
          </div>
        ) : (
          <>
            <header className="overview-head">
              <h1>Overview</h1>
              {actions}
            </header>
            <p className="overview-summary">
              {pending ? "Connecting…" : !connected ? "Connection lost. Showing the last known activity." :
                [groups.running ? groups.running + " working" : "No agents working",
                 projects + (projects === 1 ? " project" : " projects"),
                 groups.offline ? groups.offline + " offline" : ""].filter(Boolean).join(" · ")}
            </p>
            {connected && show("Needs you", groups.attention)}
            {connected && show("Unread replies", groups.replies)}
            {show("Recent sessions", connected ? groups.recent : cards.map((_, i) => i), 6)}
            {connected && !groups.recent.length && !groups.attention.length && !groups.replies.length && (
              <div className="overview-guidance">
                <h2>{groups.offline ? "Sessions are offline" : "Your project is ready"}</h2>
                <p>{groups.offline ? "Reconnect the host to see its latest activity." : "Start a new agent and give it a task. Approvals, questions and replies will appear here."}</p>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
