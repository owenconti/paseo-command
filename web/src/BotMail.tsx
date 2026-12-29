import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Inbox, X } from "lucide-react";
import type { Recipe } from "@diagonal-hq/bot-studio";
import {
  actions,
  botKey,
  pending,
  running,
  type Action,
  type Address,
  type Request,
  type Stage,
  type Ticket,
} from "../../plugins/bot-mail/shared/mail";
import { api, errorMessage, retainSnapshot, readStore, writeStore } from "./api";
import { botAvatarOf, botIdOf, type HQConfigMap } from "./hqConfig";
import { agentClientId, daemonAgentId } from "./agentIdentity";
import { hashText } from "./github/rows";
import { agentName } from "./names";
import type { Agent, Host } from "./types";
import type { Lead } from "./ProjectHQ";
import { BotAvatar } from "./crew/BotAvatar";
import { useFocusTrap } from "./focus";
import "./botMail.css";

export type Recipient = { address: Address; projectName: string; hostLabel: string; avatar: Recipe; offline: boolean };
export type Row = Ticket & { broker: string };
type Data = { broker: string; unavailable: boolean; tickets: Row[] };
const stateText: Record<Stage, string> = {
  review: "Needs approval",
  queued: "Queued",
  offline: "Waiting for host",
  busy: "Waiting for bot",
  paused: "Paused",
  starting: "Starting",
  running: "Working",
  stopping: "Stop requested",
  answered: "Answered",
  declined: "Declined",
  cancelled: "Cancelled",
  expired: "Expired",
  unknown: "Outcome unknown",
  failed: "Needs attention",
};
export const actionText: Record<Action, string> = {
  approve: "Allow once",
  decline: "Decline",
  pause: "Pause",
  resume: "Resume",
  answer: "Answer yourself",
  cancel: "Cancel request",
  dismiss: "Dismiss",
};
export const mailActions = actions;
const requiresAction = (r: Row) => ["review", "unknown", "failed", "expired"].includes(r.state);
const localId = (hosts: Host[]) => hosts.find((h) => h.local)?.serverId || "local";
function addressOf(agent: Agent, hosts: Host[]): Address {
  return {
    host: agent.host || localId(hosts),
    thread: daemonAgentId(agent),
    name: agentName(agent),
    ...(agent.hq ? { bot: botIdOf(agent), project: agent.projectId } : {}),
  };
}

export function useMailbox(
  leads: Lead[],
  hosts: Host[],
  configs: HQConfigMap,
  agents: Agent[],
  openAgent: (id: string) => void,
) {
  const [data, setData] = useState<Data>();
  const [error, setError] = useState("");
  const [opened, show] = useState<string | null>(null);
  const [intent, setIntent] = useState<{ id: string; action: Action } | null>(null);
  const [seen, setSeen] = useState(() => readStore<Record<string, number>>("mail-seen", {}));
  const generation = useRef(0);
  const loading = useRef(false);
  const refresh = useCallback(async () => {
    const request = ++generation.current;
    loading.current = true;
    try {
      const result = await api<Data>("bot-mail");
      if (!Array.isArray(result?.tickets) || typeof result.broker !== "string") throw Error("Inbox unavailable");
      if (request !== generation.current) return;
      setData((old) => retainSnapshot(old, result));
      setError("");
    } catch (e) {
      if (request === generation.current) setError(errorMessage(e));
    } finally {
      if (request === generation.current) loading.current = false;
    }
  }, []);
  const tickets = data?.tickets ?? [];
  const active = tickets.some((t) => pending(t.state) || running(t.state));
  useEffect(() => {
    void refresh();
    const poll = window.setInterval(
      () => {
        if (!document.hidden && !loading.current) void refresh();
      },
      active ? 2500 : 15000,
    );
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(poll);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh, active]);
  const known = useRef<Recipient[]>([]);
  const people = useMemo(() => {
    const byBot = new Map<string, Recipient>();
    for (const { agent, project, hostLabel, state } of leads) {
      const address = addressOf(agent, hosts);
      address.project = project.projectId;
      address.name = !address.name || address.name === "HQ" || address.name === "Bot" ? project.name : address.name;
      const key = botKey(address);
      const offline = !!agent.stale || state === "offline";
      if (!byBot.has(key) || (byBot.get(key)?.offline && !offline))
        byBot.set(key, { address, projectName: project.name, hostLabel, avatar: botAvatarOf(configs, agent), offline });
    }
    // Some daemons disappear from the live list on disconnect. Retain the
    // specific address only while the registry still knows that offline host.
    for (const person of known.current) {
      const key = botKey(person.address);
      const host = hosts.find((h) => h.serverId === person.address.host);
      if (host && (host.state === "offline" || host.status === "offline") && !byBot.has(key))
        byBot.set(key, { ...person, offline: true });
    }
    return [...byBot.values()];
  }, [leads, hosts, configs]);
  useEffect(() => {
    known.current = people;
  }, [people]);
  function open(id = "", action?: Action) {
    show(id);
    setIntent(action ? { id, action } : null);
    void refresh();
  }
  useEffect(() => {
    if (opened === null || !data) return;
    const latest = Object.fromEntries(data.tickets.map((t) => [t.id, t.revision]));
    setSeen(latest);
    writeStore("mail-seen", latest);
  }, [opened, data]);
  async function mutate(body: unknown) {
    try {
      const result = await api<{ ok: boolean }>("bot-mail", body);
      if (!result.ok) throw Error("Check the inbox before resending.");
    } finally {
      await refresh();
    }
  }
  function conversation(t: Row) {
    const id = agentClientId(t.source.thread, t.source.host === localId(hosts) ? undefined : t.source.host);
    if (!agents.some((a) => a.id === id)) return;
    return () => {
      show(null);
      openAgent(id);
    };
  }
  return {
    tickets,
    people,
    hosts,
    open,
    show,
    opened,
    intent,
    setIntent,
    error,
    broker: data?.broker,
    unavailable: !!data?.unavailable,
    conversation,
    count: tickets.filter((t) => requiresAction(t) || (t.state === "answered" && seen[t.id] !== t.revision)).length,
    hostName: (id: string) =>
      hosts.find((h) => h.serverId === id)?.label || (id === "local" ? "This Mac" : "Unknown host"),
    source: (a: Agent) => addressOf(a, hosts),
    configure: async (next: string) => mutate({ op: "configure", broker: data?.broker, next }),
    ask: async (request: Request, broker: string) => mutate({ op: "ask", broker, request }),
    change: async (t: Row, action: Action, answer?: string) =>
      mutate({ op: "change", broker: t.broker, change: { id: t.id, revision: t.revision, action, answer } }),
  };
}

export const MailContext = createContext<ReturnType<typeof useMailbox> | null>(null);
export const useBotMail = () => useContext(MailContext);
export function InboxButton() {
  const mail = useBotMail();
  if (!mail) return null;
  return (
    <button
      className="crew-side-bots-add mail-button"
      type="button"
      aria-label="Bot inbox"
      data-tip="Bot inbox"
      onClick={() => mail.open()}
    >
      <Inbox size={14} />
      {mail.count > 0 && <span>{mail.count}</span>}
    </button>
  );
}

function clock(at: number) {
  return new Date(at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
function Face({ target }: { target: Address }) {
  const mail = useBotMail()!;
  const person = mail.people.find((p) => botKey(p.address) === botKey(target));
  return <BotAvatar size={24} state="idle" avatar={person?.avatar ?? { v: 1, seed: target.bot || target.thread }} />;
}

function MailCard({ t, inline = false }: { t: Row; inline?: boolean }) {
  const mail = useBotMail()!;
  const [compose, setCompose] = useState(false);
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const ref = useRef<HTMLElement>(null);
  const highlighted = mail.opened === t.id && !inline;
  const prompt = highlighted && mail.intent?.id === t.id ? mail.intent.action : undefined;
  useEffect(() => {
    if (highlighted) ref.current?.scrollIntoView({ block: "nearest" });
  }, [highlighted]);
  useEffect(() => {
    if (prompt === "answer" && !pending(t.state)) setCompose(true);
  }, [prompt, t.state]);
  const execute = async (action: Action) => {
    setSaving(true);
    setError("");
    try {
      await mail.change(t, action, answer);
      setCompose(false);
      mail.setIntent(null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };
  const takeOver = async () => {
    setSaving(true);
    setError("");
    try {
      if (pending(t.state)) await mail.change(t, "pause");
      setCompose(true);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };
  const author = t.fromBot ? t.source.name : "You";
  const openConversation = !inline && mail.conversation(t);
  const person = mail.people.find((p) => botKey(p.address) === botKey(t.target));
  return (
    <article
      ref={ref}
      className={"mail-item" + (highlighted ? " selected" : "") + (inline ? " inline" : "")}
      data-stage={t.state}
    >
      <div className="mail-heading">
        <Face target={t.target} />
        <b>
          {author} → {t.target.name}
        </b>
        <span className={requiresAction(t) ? "mail-warning" : ""}>{stateText[t.state]}</span>
      </div>
      <small>
        {person?.projectName || t.target.project} · {mail.hostName(t.target.host)} · {clock(t.created)}
      </small>
      <p>{t.question}</p>
      {(pending(t.state) || t.state === "paused" || t.state === "review") && expanded && (
        <small>Expires {clock(t.expires)}</small>
      )}
      {t.answer && (
        <div className="mail-answer">
          <b>{t.manual ? "You" : t.target.name}</b>
          <p>{showAll || t.answer.length <= 640 ? t.answer : t.answer.slice(0, 640) + "…"}</p>
          {t.answer.length > 640 && (
            <button type="button" className="ghost-btn" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
              {showAll ? "Show less" : "Read full reply"}
            </button>
          )}
        </div>
      )}
      {t.reason && <p className="mail-warning">{t.reason}</p>}
      {!inline && t.state === "review" && (
        <p className="mail-warning">
          Allow one separate question from {t.source.name} on {mail.hostName(t.source.host)}. The reply will be
          available to that bot.
        </p>
      )}
      {expanded && (
        <small>
          From {t.source.name} · {mail.hostName(t.source.host)} · {t.broker ? mail.hostName(t.broker) : "On device"}
        </small>
      )}
      {expanded && (
        <ol>
          {t.trace.map((step, i) => (
            <li key={i}>
              <time>{clock(step.at)}</time> {stateText[step.state]}
            </li>
          ))}
        </ol>
      )}
      {compose && actions(t.state).includes("answer") && (
        <textarea
          autoFocus
          rows={3}
          maxLength={12000}
          aria-label="Your answer"
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
        />
      )}
      {error && <p role="alert">{error}</p>}
      <div className="mail-actions">
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <ChevronDown size={12} />
          Activity
        </button>
        {openConversation && (
          <button type="button" onClick={openConversation}>
            Show conversation
          </button>
        )}
        {inline ? (
          <button type="button" onClick={() => mail.open(t.id)}>
            Open in inbox
          </button>
        ) : (
          actions(t.state).map((a) => (
            <button
              type="button"
              key={a}
              disabled={saving || (a === "answer" && compose && !answer.trim())}
              className={a === prompt || a === "approve" ? "primary" : ""}
              onClick={() => (a === "answer" && !compose ? void takeOver() : void execute(a))}
            >
              {a === "answer" && compose ? "Send answer" : actionText[a]}
            </button>
          ))
        )}
      </div>
    </article>
  );
}

export function InlineMail({ rows }: { rows: Row[] }) {
  return (
    <>
      {rows.map((t) => (
        <MailCard key={t.id} t={t} inline />
      ))}
    </>
  );
}

export function InboxDialog() {
  const mail = useBotMail()!;
  const ref = useRef<HTMLElement>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const recipients = new Map(mail.tickets.map((t) => [botKey(t.target), t.target]));
  const [setting, setSetting] = useState(false);
  const [issue, setIssue] = useState("");
  const [destination, setDestination] = useState<string>();
  const changeHost = async () => {
    if (destination === undefined) return;
    setSetting(true);
    setIssue("");
    try {
      await mail.configure(destination);
      setDestination(undefined);
    } catch (e) {
      setIssue(errorMessage(e));
    } finally {
      setSetting(false);
    }
  };
  useFocusTrap(ref);
  const close = () => mail.show(null);
  const visible = mail.tickets.filter(
    (t) =>
      (!recipients.has(filter) || botKey(t.target) === filter) &&
      [t.source.name, t.target.name, t.question, t.answer, stateText[t.state]]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  return createPortal(
    <div className="modal-backdrop" onClick={close}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Bot inbox"
        ref={ref}
        tabIndex={-1}
        className="command-dialog panel mail-dialog"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            close();
          }
          if (e.key !== "Tab") e.stopPropagation();
        }}
      >
        <div className="dialog-heading">
          <div>
            <h2>Bot inbox</h2>
            <p>
              {mail.broker
                ? "Delivered by " + mail.hostName(mail.broker)
                : "Queued on this device. Delivery runs while the Command server is on."}
            </p>
          </div>
          <button className="icon-btn" aria-label="Close inbox" onClick={close}>
            <X size={16} />
          </button>
        </div>
        <details className="mail-host" open={mail.opened === "configure" || undefined}>
          <summary>Delivery settings</summary>
          <p>
            Choose an always-on host with the Bot inbox plugin to deliver while Command is closed. That host stores new
            questions and replies and must be able to reach your bots. Existing mail stays on its original host.
          </p>
          <div className="mail-actions">
            <select
              aria-label="Deliver new bot questions through"
              disabled={setting || mail.broker === undefined}
              value={destination ?? mail.broker ?? ""}
              onChange={(e) => {
                setDestination(e.target.value);
                setIssue("");
              }}
            >
              <option value="">This app</option>
              {mail.hosts.map((h) => (
                <option value={h.serverId} key={h.serverId}>
                  {h.label} · Daemon
                </option>
              ))}
              {mail.broker && !mail.hosts.some((h) => h.serverId === mail.broker) && (
                <option value={mail.broker}>Unavailable host</option>
              )}
            </select>
            <button
              type="button"
              disabled={setting || destination === undefined || destination === mail.broker}
              onClick={() => void changeHost()}
            >
              Save delivery setting
            </button>
          </div>
          {issue && <p role="alert">{issue}</p>}
        </details>
        <div className="mail-filters">
          {recipients.size > 1 && (
            <select aria-label="Filter inbox by bot" value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="">All bots</option>
              {[...recipients].map(([k, a]) => (
                <option value={k} key={k}>
                  {a.name} · {mail.hostName(a.host)}
                </option>
              ))}
            </select>
          )}
          <input
            type="search"
            aria-label="Search bot inbox"
            placeholder="Search bots, questions and replies"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {(mail.error || mail.unavailable) && (
          <p role="alert">{mail.error || "Inbox host unavailable. Only on-device questions are shown."}</p>
        )}
        <div className="mail-scroll">
          {visible.map((t) => (
            <MailCard key={t.id} t={t} />
          ))}
          {!visible.length && !mail.error && (
            <p className="timeline-note">
              {query ? "No matching questions." : "Type @ in a conversation and choose a bot to ask a question."}
            </p>
          )}
        </div>
      </section>
    </div>,
    document.querySelector("main.command-app") ?? document.body,
  );
}

/** A bot without the tool can propose a question. Plain text has no authority:
 * only the person's explicit choice sends it, and an ambiguous name never routes. */
export function ProposedMail({ agent, text, after }: { agent: Agent; text: string; after: string }) {
  const mail = useBotMail();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  if (!mail || !agent.hq) return null;
  const proposal = /^@([^:\n]{1,160}):[ \t]+([^\n]{1,4000})$/m.exec(text);
  if (!proposal) return null;
  const [, name, question] = proposal;
  const recipients = mail.people.filter((p) => p.address.name.toLowerCase() === name.trim().toLowerCase());
  if (recipients.length !== 1) return null;
  const person = recipients[0],
    source = mail.source(agent);
  if (botKey(source) === botKey(person.address)) return null;
  const root = "suggested-" + hashText(JSON.stringify([source.host, source.thread, after, question]));
  if (mail.tickets.some((t) => t.root === root)) return null;
  async function send() {
    if (!mail || mail.broker === undefined || mail.unavailable) return;
    setSending(true);
    try {
      await mail.ask({ root, source, targets: [person.address], question, after }, mail.broker);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSending(false);
    }
  }
  return (
    <div className="mail-proposal">
      <span>
        {person.projectName} · {person.hostLabel}
      </span>
      <button
        type="button"
        className="hq-reply-dispatch"
        disabled={sending || mail.broker === undefined || mail.unavailable}
        data-tip={"Send only this question to " + person.address.name + " · " + question}
        onClick={() => void send()}
      >
        Ask @{person.address.name} once
      </button>
      {error && <span role="alert">{error}</span>}
    </div>
  );
}
