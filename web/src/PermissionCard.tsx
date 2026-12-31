import { questionCard } from "../.blood/engine";
import { useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  LoaderCircle,
  MessageCircleQuestion,
  ShieldAlert,
  X,
} from "lucide-react";
import { Markdown } from "./Markdown";
import type { Permission } from "./types";
import { plainText } from "./ui";
import { onOwnedAppCommand } from "./appCommands";

/** Question cards folded away, by permission id, so a fold outlasts
 * switching agents while the question waits. */
const folded = new Set<string>();

export type PermissionDecision = {
  behavior: "allow" | "deny";
  answers?: Record<string, string>;
  actionId?: string;
};

/** Mirrors the Paseo app: question forms, custom actions, or plain approve/deny. */
export function PermissionCard({
  permission: p,
  busy,
  onRespond,
  imageHost,
  paletteToggle,
}: {
  permission: Permission;
  busy: boolean;
  /** Answer ⌘K's "Collapse/Expand the agent's question" (the open agent's card only). */
  paletteToggle?: boolean;
  /** The agent's host, when remote: its local image files aren't readable here. */
  imageHost?: string;
  onRespond: (decision: PermissionDecision) => void;
}) {
  type Model = { fields: { selected: number[]; text: string }[]; values: string[]; complete: boolean };
  type Change = { kind: "pick"; row: number; option: number } | { kind: "text"; row: number; text: string };
  const questions = p.questions ?? [];
  const sheet = useMemo(() => {
    const rows = (p.questions ?? []).map(q => ({
      options: q.options.map(o => o.label), multiple: !!q.multiSelect, other: !!q.allowOther, empty: !!q.allowEmpty,
    }));
    return {
      key: JSON.stringify([p.id, p.questions]), rows,
      initial: rows.length ? questionCard<Model>({ questions: rows }) : { fields: [], values: [], complete: false },
    };
  }, [p.id, p.questions]);
  // A refreshed action with different choices must not inherit the previous
  // answer merely because the daemon reused an ID.
  const [draft, setDraft] = useState<{ key: string; model: Model }>();
  const model = draft?.key === sheet.key ? draft.model : sheet.initial;
  const edit = (change: Change) => setDraft(previous => ({
    key: sheet.key,
    model: questionCard<Model>({
      questions: sheet.rows,
      fields: previous?.key === sheet.key ? previous.model.fields : [],
      edit: change,
    }),
  }));
  const complete = model.complete;
  const submit = () => {
    if (busy || !p.id || !complete) return;
    onRespond({ behavior: "allow", answers: Object.fromEntries(questions.map((q, i) => [q.header, model.values[i]])) });
  };
  const [collapsed, setCollapsedState] = useState(() => !!p.id && folded.has(p.id));
  const setCollapsed = (next: boolean) => {
    if (p.id) {
      if (next) folded.add(p.id);
      else folded.delete(p.id);
    }
    setCollapsedState(next);
  };
  useEffect(() => {
    if (!paletteToggle || !questions.length) return;
    return onOwnedAppCommand("agent-question-toggle", () =>
      setCollapsedState((was) => {
        if (p.id) {
          if (was) folded.delete(p.id);
          else folded.add(p.id);
        }
        return !was;
      }),
    );
  }, [paletteToggle, questions.length, p.id]);

  if (questions.length)
    return (
      <div className={`permission question-card${collapsed ? " collapsed" : ""}`}>
        <button
          type="button"
          className="question-card-head"
          aria-expanded={!collapsed}
          aria-description={collapsed ? "Show the question" : "Fold the question away"}
          onClick={() => setCollapsed(!collapsed)}
        >
          <MessageCircleQuestion size={14} />
          <b>
            {questions.length === 1
              ? "The agent has a question"
              : `The agent has ${questions.length} questions`}
          </b>
          {collapsed && (
            <span className="question-card-summary">{questions[0].question}</span>
          )}
          {collapsed ? (
            <ChevronRight size={14} className="question-card-chevron" />
          ) : (
            <ChevronDown size={14} className="question-card-chevron" />
          )}
        </button>
        {!collapsed && questions.map((q, qi) => (
          <fieldset key={qi} className="question">
            <legend>
              <span className="question-header">{q.header}</span>
              {q.multiSelect && <small>Choose any</small>}
            </legend>
            <p className="question-text">{q.question}</p>
            <div
              className="question-options"
              role={q.multiSelect ? "group" : "radiogroup"}
            >
              {q.options.map((o, oi) => {
                const on = model.fields[qi].selected.includes(oi);
                return (
                  <button
                    aria-description={o.description}
                    key={oi}
                    type="button"
                    role={q.multiSelect ? "checkbox" : "radio"}
                    aria-checked={on}
                    className={on ? "on" : ""}
                    disabled={busy}
                    onClick={() => edit({ kind: "pick", row: qi, option: oi })}
                  >
                    <span className={`tick ${q.multiSelect ? "square" : ""}`}>
                      {on && <Check size={11} />}
                    </span>
                    <span>
                      <b>{o.label}</b>
                      {o.description && <small>{o.description}</small>}
                    </span>
                  </button>
                );
              })}
            </div>
            {q.allowOther && (
              <input
                {...plainText}
                className="question-other"
                value={model.fields[qi].text}
                disabled={busy}
                placeholder={
                  q.options.length
                    ? "Other — type your own answer"
                    : "Type your answer"
                }
                onChange={e => edit({ kind: "text", row: qi, text: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing && complete) {
                    e.preventDefault();
                    submit();
                  }
                }}
              />
            )}
          </fieldset>
        ))}
        {!collapsed && <div>
          <button
            aria-description={
              complete
                ? "Send your answers to the agent"
                : "Answer every question first"
            }
            className="approve"
            disabled={busy || !p.id || !complete}
            onClick={submit}
          >
            {busy ? (
              <LoaderCircle size={13} className="spinning" />
            ) : (
              <Check size={13} />
            )}
            Submit {questions.length === 1 ? "answer" : "answers"}
          </button>
          <button
            aria-description="Decline to answer; the agent carries on without"
            disabled={busy}
            onClick={() => onRespond({ behavior: "deny" })}
          >
            <X size={13} />
            Dismiss
          </button>
        </div>}
      </div>
    );

  return (
    <div className="permission">
      <b>
        {p.plan ? <ClipboardList size={14} /> : <ShieldAlert size={14} />}
        {p.plan ? "Proposed plan" : "Approval requested"} · {p.name}
      </b>
      {p.description && p.description !== "-" && <p>{p.description}</p>}
      {p.plan && (
        <div className="permission-plan">
          <Markdown text={p.plan} imageHost={imageHost} />
        </div>
      )}
      {p.detail && p.detail !== p.description && (
        <details>
          <summary aria-description="Show or hide the full request">
            Details
          </summary>
          <pre>{p.detail}</pre>
        </details>
      )}
      <div>
        {p.actions?.length ? (
          p.actions.map((a) => (
            <button
              aria-description={`${a.label}: ${a.behavior === "allow" ? "allow" : "deny"} this request`}
              key={a.id}
              className={a.behavior === "allow" ? "approve" : ""}
              disabled={busy || !p.id}
              onClick={() =>
                onRespond({ behavior: a.behavior, actionId: a.id })
              }
            >
              {a.behavior === "allow" ? <Check size={13} /> : <X size={13} />}
              {a.label}
            </button>
          ))
        ) : (
          <>
            <button
              aria-description={
                p.plan
                  ? "Approve the plan; the agent starts on it"
                  : `Allow ${p.name}`
              }
              className="approve"
              disabled={busy || !p.id}
              onClick={() => onRespond({ behavior: "allow" })}
            >
              <Check size={13} />
              {p.plan ? "Approve plan" : "Approve"}
            </button>
            <button
              aria-description={p.plan ? "Reject the plan" : `Deny ${p.name}`}
              disabled={busy || !p.id}
              onClick={() => onRespond({ behavior: "deny" })}
            >
              <X size={13} />
              Deny
            </button>
          </>
        )}
      </div>
    </div>
  );
}
