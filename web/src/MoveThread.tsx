import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  GitBranch,
  Laptop,
  MonitorUp,
  Server,
  X,
} from "lucide-react";
import { api, errorMessage, readStore } from "./api";
import { daemonAgentId } from "./agentIdentity";
import { useAttachmentDraft } from "./composer/useAttachments";
import { useFocusTrap } from "./focus";
import { readQueue } from "./queue";
import type { Agent } from "./types";
import type {
  MoveContext,
  MovePlan,
  MoveProposal,
  MoveResult,
} from "./threadMove";

export type MoveRequest = { agent: Agent; proposal?: MoveProposal };
const address = (a: Agent) => ({ agent: daemonAgentId(a), host: a.host });
export function useMoveContext(
  agent: Agent,
  active: boolean,
  running: boolean,
) {
  const [state, set] = useState<MoveContext>({ history: [] });
  const [error, setError] = useState("");
  useEffect(() => {
    if (
      !agent.moveKey &&
      (!active || agent.hq || agent.child || running || agent.stale)
    )
      return;
    const stop = new AbortController();
    const query = new URLSearchParams({
      agent: daemonAgentId(agent),
      host: agent.host ?? "",
      history: agent.moveKey ? "1" : "",
    });
    api<MoveContext>("move-context?" + query, undefined, stop.signal)
      .then((data) => {
        if (!stop.signal.aborted && Array.isArray(data.history)) {
          set(data);
          setError("");
        }
      })
      .catch(() => {
        if (!stop.signal.aborted && agent.moveKey)
          setError("Earlier messages couldn’t be loaded from this host.");
      });
    return () => stop.abort();
  }, [agent.id, agent.moveKey, active, running, agent.stale]);
  return {
    ...state,
    error,
    dismiss: () => {
      if (state.proposal)
        void api("move-context", {
          ...address(agent),
          token: state.proposal.token,
        }).catch(() => setError("Couldn’t dismiss the move request."));
      set({ ...state, proposal: undefined });
    },
  };
}

export function MoveEvent({ from, to }: { from: string; to: string }) {
  return (
    <div className="move-event">
      <MonitorUp size={15} /> Thread moved
      <span>
        <Laptop size={14} />
        {from}
      </span>
      <ArrowRight size={13} />
      <span>
        <Server size={14} />
        {to}
      </span>
    </div>
  );
}

export function MoveThread({
  request: { agent, proposal },
  close,
  done,
}: {
  request: MoveRequest;
  close: () => void;
  done: (result: MoveResult) => void;
}) {
  const [attachments] = useAttachmentDraft(agent.id);
  const dialog = useRef<HTMLElement>(null);
  useFocusTrap(dialog);
  const [plan, setPlan] = useState<MovePlan>();
  const [selected, select] = useState("auto");
  const [include, setInclude] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const requested = proposal?.target ?? "auto";
  useEffect(() => {
    const controller = new AbortController();
    api<MovePlan>("move-preview", address(agent), controller.signal)
      .then((p) => {
        if (controller.signal.aborted) return;
        const matches = p.choices.filter(
          (h) =>
            h.label.toLowerCase() === requested.toLowerCase() ||
            h.serverId === requested,
        );
        if (requested !== "auto")
          select(matches.length === 1 ? matches[0].serverId : "");
        setPlan(p);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(errorMessage(e));
      });
    return () => controller.abort();
  }, [agent.id, requested]);
  const best = plan?.choices.find((h) => !h.reason);
  const target =
    selected === "auto"
      ? best
      : plan?.choices.find((h) => h.serverId === selected);
  async function move() {
    if (!plan || busy || !target || target.reason) return;
    if (
      attachments.length ||
      readStore("draft:" + agent.id, "") ||
      readStore("answers:" + agent.id, []).length ||
      readStore("mail-recipients:" + agent.id, []).length
    )
      return setError(
        "Send or clear the unsent draft before moving this conversation.",
      );
    if (readQueue(agent.id).length)
      return setError("Send or remove queued messages first.");
    setBusy(true);
    try {
      const result = await api<MoveResult>("move-thread", {
        ...address(agent),
        confirm: true,
        includeFiles: include,
        target: target.serverId,
        projectId: target.projectId,
        digest: plan.digest,
        head: plan.head,
        repo: plan.repo,
        provider: plan.provider,
      });
      done(result);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }
  return (
    <div
      className="modal-backdrop"
      onClick={() => !busy && close()}
      onKeyDown={(e) => {
        if (!busy && e.key === "Escape") close();
      }}
    >
      <section
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="move-heading"
        tabIndex={-1}
        className="command-dialog panel archive-dialog move-dialog"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dialog-heading">
          <MonitorUp size={20} />
          <h2 id="move-heading">Move to another host</h2>
          <button
            className="icon-btn"
            aria-label="Close"
            onClick={close}
            disabled={busy}
          >
            <X size={17} />
          </button>
        </div>
        <div className="archive-content">
          {!plan && !error && (
            <p role="status">Checking the branch and available hosts…</p>
          )}
          {plan && (
            <>
              <div className="move-path">
                <GitBranch size={14} />
                {plan.repo} · {plan.branch} · {plan.head.slice(0, 8)}
              </div>
              <p>
                Move from <strong>{plan.source}</strong> to
              </p>
              <fieldset disabled={busy} aria-label="Destination">
                <label>
                  <input
                    type="radio"
                    name="move"
                    checked={selected === "auto"}
                    disabled={!best}
                    onChange={() => select("auto")}
                  />
                  Pick best host (auto)<small>{best?.label}</small>
                </label>
                {plan.choices.map((h) => (
                  <label key={h.serverId} title={h.serverId}>
                    <input
                      type="radio"
                      name="move"
                      disabled={!!h.reason}
                      checked={selected === h.serverId}
                      onChange={() => select(h.serverId)}
                    />
                    <span>{h.label}</span>
                    <small>
                      {h.reason ||
                        [
                          plan.provider + " ready",
                          h.running + " running",
                          h.cpu != null ? "CPU " + h.cpu + "%" : "",
                          h.ram != null ? "RAM " + h.ram + "%" : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                    </small>
                  </label>
                ))}
              </fieldset>
              {!best ? (
                <p>
                  No other eligible host has this repository. Both hosts need
                  the thread-move plugin and Paseo 0.23+.
                </p>
              ) : (
                !selected && (
                  <p role="alert">
                    Couldn’t uniquely match “{requested}”. Choose a destination.
                  </p>
                )
              )}
              <p className="move-note">
                Copies recent conversation history and unpushed commits
                privately. Ignored files and attachments stay here. A busy
                branch gets a new name at the same commit. The original thread
                is archived once the new one is ready.
              </p>
              {!!plan.files.length && (
                <>
                  <pre>
                    {plan.files
                      .map((f) =>
                        f.replace(/[\r\n\t]/g, (c) =>
                          JSON.stringify(c).slice(1, -1),
                        ),
                      )
                      .join("\n")}
                  </pre>
                  <label className="move-include">
                    <input
                      type="checkbox"
                      disabled={busy}
                      checked={include}
                      onChange={(e) => setInclude(e.target.checked)}
                    />
                    Include these edits and new files
                  </label>
                </>
              )}
            </>
          )}
          {error && (
            <div className="archive-error" role="alert">
              {error}
            </div>
          )}
        </div>
        <div className="dialog-actions">
          <button className="secondary" disabled={busy} onClick={close}>
            Cancel
          </button>
          <button
            className="primary"
            disabled={
              busy ||
              !!error ||
              !target ||
              !!target.reason ||
              (!!plan?.files.length && !include)
            }
            onClick={() => void move()}
          >
            {busy
              ? "Moving thread…"
              : target
                ? "Move to " + target.label
                : "Move thread"}
          </button>
        </div>
      </section>
    </div>
  );
}
