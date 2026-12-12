import { useEffect, useRef, useState } from "react";
import { Pin, X } from "lucide-react";
import { api, errorMessage, readStore, writeStore } from "./api";
import { agentClientId, daemonAgentId } from "./agentIdentity";
import { useFocusTrap } from "./focus";
import { agentName, placeText } from "./names";
import { hostQuery, type Agent, type Model, type Project, type Provider } from "./types";
import { projectKey } from "./workspaces";

type Settings = { provider?: string; model?: string; instructions?: string };
const settingsKey = (p: Project) => `hq:${projectKey(p)}`;
function defaults(p: Project) {
  const last = readStore<Settings>("dispatch", {});
  return readStore<Settings>(settingsKey(p), { provider: last.provider });
}

export async function startHQ(p: Project, reset?: { agent: Agent; settings: Settings }) {
  const settings = reset?.settings ?? defaults(p);
  const result = await api<{ agentId: string; warning?: string }>("hq", {
    projectId: p.projectId,
    host: p.host,
    provider: settings.provider,
    model: settings.model,
    instructions: settings.instructions,
    ...(reset ? { replace: daemonAgentId(reset.agent), confirm: true } : {}),
  });
  if (reset) writeStore(settingsKey(p), settings);
  return { id: agentClientId(result.agentId, p.host), warning: result.warning };
}

/** A shortcut before a project's HQ conversation has been opened. */
export function HQButton({
  project,
  open,
  disabled,
  host,
}: {
  project: Project;
  open: (p: Project) => void;
  disabled?: boolean;
  host?: string;
}) {
  const label = `Open HQ for ${placeText(project.name, "Project")}${host ? " on " + host : ""}`;
  return (
    <button
      className="hq-link"
      aria-label={label}
      data-tip={label}
      disabled={disabled}
      onClick={() => open(project)}
    >
      <Pin size={12} aria-hidden="true" /> HQ{host && <span> · {host}</span>}
    </button>
  );
}

export type HQSession = {
  project: Project;
  others: Agent[];
  status: (a: Agent) => string;
  open: (id: string) => void;
  reset?: () => void;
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
    </div>
  );
}

export function ResetHQ({
  project,
  agent,
  close,
  opened,
}: {
  project: Project;
  agent: Agent;
  close: () => void;
  opened: (result: Awaited<ReturnType<typeof startHQ>>) => void;
}) {
  const root = useRef<HTMLElement>(null);
  useFocusTrap(root);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [models, setModels] = useState<Model[]>([]);
  const initialProvider = agent.provider.split("/")[0];
  const [provider, setProvider] = useState(initialProvider);
  const [model, setModel] = useState(agent.provider.split("/").slice(1).join("/"));
  const [instructions, setInstructions] = useState(() => defaults(project).instructions ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const query = hostQuery(project.host);
  useEffect(() => {
    const controller = new AbortController();
    api<Provider[]>(`providers${query}`, undefined, controller.signal)
      .then((rows) => {
        const available = rows.filter((p) => p.status === "available");
        setProviders(available);
        if (!available.length) setError("No available providers on this host.");
        else if (!available.some((p) => p.provider === initialProvider)) {
          setProvider(available[0].provider);
          setModel("");
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(errorMessage(e));
      });
    return () => controller.abort();
  }, [query, initialProvider]);
  useEffect(() => {
    const controller = new AbortController();
    setModels([]);
    api<Model[]>(`providers/${encodeURIComponent(provider)}/models${query}`, undefined, controller.signal)
      .then(setModels)
      .catch(() => {});
    return () => controller.abort();
  }, [provider, query]);
  const submit = async () => {
    setBusy(true);
    try {
      opened(
        await startHQ(project, { agent, settings: { provider, model, instructions: instructions.trim() } }),
      );
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };
  return (
    <div className="modal-backdrop" onClick={() => !busy && close()}>
      <section
        className="command-dialog archive-dialog panel"
        ref={root}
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
          <Pin size={18} />
          <h2 id="hq-title">Reset HQ for {placeText(project.name, "Project")}</h2>
          <button className="icon-btn" aria-label="Close" disabled={busy} onClick={close}>
            <X size={16} />
          </button>
        </div>
        <div className="archive-content">
          <p>This archives the current HQ conversation and pins a fresh one. Other sessions keep running.</p>
          <div className="new-agent-form">
            <label>
              Provider
              <select
                disabled={busy}
                value={provider}
                onChange={(e) => {
                  setProvider(e.target.value);
                  setModel("");
                }}
              >
                {providers.map((p) => (
                  <option key={p.provider} value={p.provider}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Model
              <select disabled={busy} value={model} onChange={(e) => setModel(e.target.value)}>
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
          <button className="primary" disabled={busy || !providers.length} onClick={submit}>
            {busy ? "Resetting…" : "Reset HQ"}
          </button>
        </div>
      </section>
    </div>
  );
}
