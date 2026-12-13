import { useEffect, useRef, useState, type ReactNode } from "react";
import { Building2, Map, Plus, X } from "lucide-react";
import { api, errorMessage, readStore, removeStore, writeStore } from "./api";
import { agentClientId, daemonAgentId } from "./agentIdentity";
import { useFocusTrap } from "./focus";
import { agentName, hostText, placeText } from "./names";
import { hostQuery, type Agent, type Model, type Project, type Provider } from "./types";
import { projectKey } from "./workspaces";
import { ProviderIcon } from "./ui";
import { modelName } from "./model/fleet";
import "./hq.css";

const settingsKey = (p: Project) => `hq:${projectKey(p)}`;
const where = (p: Project) => `${placeText(p.name, "Project")} · ${p.host ? hostText(p) : "local"}`;

export type Lead = { agent: Agent; project: Project };
export type HQAction = { kind: "add" } | { kind: "reset" | "remove"; lead: Lead };

export function HQPage({
  leads,
  selected,
  loading,
  add,
  open,
  map,
  status,
  children,
  unavailable,
}: {
  leads: Lead[];
  selected?: string;
  loading: boolean;
  add?: () => void;
  open: (agent: Agent) => void;
  map: () => void;
  status: (agent: Agent) => string;
  children: ReactNode;
  unavailable: string;
}) {
  const addButton = (
    <button className="primary" disabled={!add} onClick={add} data-tip={add ? undefined : unavailable}>
      <Plus size={14} />
      Add HQ agent
    </button>
  );
  return (
    <section className="crew-map hq-page" aria-label="HQ">
      {leads.length ? (
        <>
          <nav className="hq-rail" aria-label="HQ agents">
            <header>
              <h2>HQ</h2>
              <button
                className="icon-btn"
                aria-label="Add HQ agent"
                disabled={!add}
                data-tip={add ? "Add HQ agent" : unavailable}
                onClick={add}
              >
                <Plus size={16} />
              </button>
            </header>
            <div className="hq-rows">
              {leads.map(({ project, agent }) => (
                <button
                  key={agent.id}
                  className="hq-row"
                  aria-current={selected === agent.id ? "true" : undefined}
                  onClick={() => open(agent)}
                >
                  <ProviderIcon provider={agent.provider} />
                  <span>
                    <b>{agent.name === "HQ" ? placeText(project.name, "Project") : agentName(agent)}</b>
                    <small>
                      {agent.name === "HQ" ? (project.host ? hostText(project) : "local") : where(project)}
                    </small>
                    <small>
                      {modelName(agent.provider)} · {status(agent)}
                    </small>
                  </span>
                </button>
              ))}
            </div>
            <button className="ghost-btn" onClick={map}>
              <Map size={15} /> Crew map
            </button>
          </nav>
          <div className="hq-chat">{children}</div>
        </>
      ) : (
        <div className="hq-empty">
          <Building2 size={36} strokeWidth={1.5} aria-hidden />
          <h2>Project HQ</h2>
          <p>
            {loading
              ? "Loading HQ agents…"
              : "Give a project a lead you can come back to. Discuss ideas, check on sessions and hand off work to a new agent."}
          </p>
          {!loading && (add ? addButton : <p>{unavailable}</p>)}
          <button className="ghost-btn" onClick={map}>
            <Map size={15} /> Crew map
          </button>
        </div>
      )}
    </section>
  );
}

export type HQSession = {
  project: Project;
  others: Agent[];
  status: (a: Agent) => string;
  open: (id: string) => void;
  reset?: () => void;
  remove?: () => void;
  dispatch?: () => void;
  reportReply: (reply: { id: string; text: string; key: string } | null) => void;
};

export function HQTools({ hq }: { hq: HQSession }) {
  return (
    <div className="hq-tools">
      <select
        aria-label="Open a project session"
        value=""
        disabled={!hq.others.length}
        onChange={(e) => hq.open(e.target.value)}
      >
        <option value="" disabled>
          {hq.others.length} other session{hq.others.length === 1 ? "" : "s"}
        </option>
        {hq.others.map((a) => (
          <option key={a.id} value={a.id}>
            {agentName(a)} · {hq.status(a)}
          </option>
        ))}
      </select>
      {hq.dispatch && (
        <button
          className="ghost-btn"
          onClick={hq.dispatch}
          data-tip="Review the latest HQ reply in New agent"
        >
          Dispatch reply…
        </button>
      )}
      {hq.reset && (
        <button className="ghost-btn" onClick={hq.reset}>
          Reset HQ…
        </button>
      )}
      {hq.remove && (
        <button className="ghost-btn" onClick={hq.remove}>
          Remove from HQ…
        </button>
      )}
    </div>
  );
}

export function HQDialog({
  action,
  choices,
  close,
  done,
}: {
  action: HQAction;
  choices: Project[];
  close: () => void;
  done: (id?: string, warning?: string) => void;
}) {
  const dialog = useRef<HTMLElement>(null);
  useFocusTrap(dialog);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const lead = action.kind === "add" ? undefined : action.lead;
  const project = lead?.project ?? choices.find((p) => projectKey(p) === key);
  const title =
    action.kind === "add" ? "Add HQ agent" : action.kind === "remove" ? "Remove HQ agent" : "Reset HQ agent";
  return (
    <div className="modal-backdrop" onClick={() => !busy && close()}>
      <section
        ref={dialog}
        className="command-dialog archive-dialog panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="hq-title"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            if (!busy) close();
          }
        }}
      >
        <div className="dialog-heading">
          <Building2 size={18} />
          <h2 id="hq-title">{title}</h2>
          <button className="icon-btn" aria-label="Close" disabled={busy} onClick={close}>
            <X size={16} />
          </button>
        </div>
        {lead ? (
          <p className="hq-target">{where(lead.project)}</p>
        ) : (
          <div className="new-agent-form">
            <label className="hq-instructions">
              Project
              <select value={key} disabled={busy} onChange={(e) => setKey(e.target.value)}>
                <option value="" disabled>
                  Choose a project…
                </option>
                {choices.map((p) => (
                  <option key={projectKey(p)} value={projectKey(p)}>
                    {where(p)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        {project ? (
          <HQForm
            key={projectKey(project)}
            project={project}
            agent={lead?.agent}
            removing={action.kind === "remove"}
            busy={busy}
            setBusy={setBusy}
            close={close}
            done={done}
          />
        ) : (
          <div className="dialog-actions">
            <button className="secondary" onClick={close}>
              Cancel
            </button>
          </div>
        )}
      </section>
    </div>
  );
}

// Remount when the user changes project. Models, providers and instructions
// from a different host must never carry over.
function HQForm({
  project,
  agent,
  removing,
  busy,
  setBusy,
  close,
  done,
}: {
  project: Project;
  agent?: Agent;
  removing: boolean;
  busy: boolean;
  setBusy: (value: boolean) => void;
  close: () => void;
  done: (id?: string, warning?: string) => void;
}) {
  const [providers, setProviders] = useState<Provider[]>([]);
  const [models, setModels] = useState<Model[]>([]);
  const [provider, setProvider] = useState(agent?.provider.split("/")[0] ?? "");
  const [model, setModel] = useState(agent?.provider.split("/").slice(1).join("/") ?? "");
  const [name, setName] = useState(agent?.name ?? "");
  const [instructions, setInstructions] = useState(
    () => readStore<{ instructions?: string }>(settingsKey(project), {}).instructions ?? "",
  );
  const [error, setError] = useState("");
  const query = hostQuery(project.host);
  useEffect(() => {
    if (removing) return;
    const controller = new AbortController();
    api<Provider[]>(`providers${query}`, undefined, controller.signal)
      .then((rows) => {
        const available = rows.filter((p) => p.status === "available");
        setProviders(available);
        if (!available.length) setError("No available providers on this host.");
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(errorMessage(e));
      });
    return () => controller.abort();
  }, [query, removing]);
  useEffect(() => {
    if (removing || !provider) return;
    const controller = new AbortController();
    api<Model[]>(`providers/${encodeURIComponent(provider)}/models${query}`, undefined, controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted && Array.isArray(rows)) setModels(rows);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [provider, query, removing]);
  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      const settings = { provider, model, name: name.trim(), instructions: instructions.trim() };
      const result = await api<{ agentId?: string; warning?: string }>("hq", {
        projectId: project.projectId,
        host: project.host,
        ...(agent ? { replace: daemonAgentId(agent), confirm: true } : {}),
        ...(removing ? { remove: true } : settings),
      });
      if (removing) removeStore(settingsKey(project));
      else writeStore(settingsKey(project), settings);
      done(result.agentId ? agentClientId(result.agentId, project.host) : undefined, result.warning);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };
  return (
    <>
      <div className="archive-content">
        {removing ? (
          <p>
            This archives the HQ conversation for {placeText(project.name, "Project")} and removes it from HQ.
            Other sessions keep running.
          </p>
        ) : (
          <>
            {agent && (
              <p>Reset archives the current conversation and starts a fresh one with these settings.</p>
            )}
            <div className="new-agent-form">
              <label className="hq-instructions">
                Agent name
                <input
                  maxLength={60}
                  value={name}
                  placeholder={placeText(project.name, "Project") + " HQ"}
                  disabled={busy}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label>
                Provider
                <select
                  disabled={busy}
                  value={provider}
                  onChange={(e) => {
                    setProvider(e.target.value);
                    setModel("");
                    setModels([]);
                  }}
                >
                  <option value="" disabled>
                    Choose a provider…
                  </option>
                  {provider && !providers.some((p) => p.provider === provider) && (
                    <option disabled value={provider}>
                      {provider}
                    </option>
                  )}
                  {providers.map((p) => (
                    <option key={p.provider} value={p.provider}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Model
                <select disabled={busy || !provider} value={model} onChange={(e) => setModel(e.target.value)}>
                  <option value="">Default model</option>
                  {model && !models.some((m) => m.id === model) && <option value={model}>{model}</option>}
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.model}
                    </option>
                  ))}
                </select>
              </label>
              <label className="hq-instructions">
                Additional system instructions
                <textarea
                  rows={5}
                  maxLength={4000}
                  disabled={busy}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  placeholder="For example, use Claude for reviews and Codex for implementation."
                />
              </label>
            </div>
          </>
        )}
        {error && (
          <p role="alert" className="archive-error">
            {error}
          </p>
        )}
      </div>
      <div className="dialog-actions">
        <button className="secondary" disabled={busy} onClick={close}>
          Cancel
        </button>
        <button
          className={removing ? "danger" : "primary"}
          disabled={busy || (!removing && !providers.some((p) => p.provider === provider))}
          onClick={submit}
        >
          {busy ? "Saving…" : removing ? "Remove and archive" : agent ? "Reset HQ" : "Create HQ agent"}
        </button>
      </div>
    </>
  );
}
