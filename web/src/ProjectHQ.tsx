import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Archive,
  Building2,
  Laptop,
  Link2,
  Map as MapIcon,
  MessageSquarePlus,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Send,
  Server,
  SlidersHorizontal,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { api, errorMessage, readStore, removeStore, writeStore } from "./api";
import { agentClientId, daemonAgentId } from "./agentIdentity";
import { useFocusTrap } from "./focus";
import { agentName, hostText, placeText } from "./names";
import {
  hostQuery,
  type Agent,
  type Host,
  type Model,
  type Profile,
  type Project,
  type Provider,
  type Workspace,
} from "./types";
import { projectKey } from "./workspaces";
import { ProviderIcon } from "./ui";
import { modelName, type State as FleetState } from "./model/fleet";
import { providerModes } from "./Dispatch";
import { monitoredProjects, type HQConfigMap } from "./hqConfig";
import { getHQConfig, patchHQConfigs, refreshHQConfigs } from "./hqConfigStore";
import { notifyTileLayout } from "./tiling/store";
import "./hq.css";

const RAIL_WIDTH_KEY = "hq:railWidth";
const RAIL_MIN = 220;
const RAIL_MAX = 420;
const RAIL_DEFAULT = 268;

const settingsKey = (p: Project) => `hq:${projectKey(p)}`;
const where = (p: Project, hostLabel?: string) =>
  `${placeText(p.name, "Project")} · ${hostLabel || (p.host ? hostText(p) : "local")}`;

export type HQPulse = {
  total: number;
  working: number;
  attention: number;
  unread: number;
};

export type Lead = {
  agent: Agent;
  project: Project;
  state: FleetState;
  statusLabel: string;
  hostLabel: string;
  pulse: HQPulse;
};

export type HQAction =
  | { kind: "add" }
  | { kind: "edit" | "reset" | "remove"; lead: Lead };

const isDefaultHQName = (agent: Agent, project: Project) => {
  const projectName = placeText(project.name, "Project").trim().toLowerCase();
  const raw = agentName(agent).trim();
  const lower = raw.toLowerCase();
  return !raw || raw === "-" || lower === "hq" || lower === projectName;
};

/** Computes clean, non-redundant display labels for an HQ conversation within its project. */
export function hqThreadLabel(agent: Agent, project: Project, projectThreads: Agent[]) {
  const projectName = placeText(project.name, "Project");
  const raw = agentName(agent).trim();
  const isDefault = isDefaultHQName(agent, project);
  if (!isDefault) {
    return {
      isDefault: false,
      tabLabel: raw,
      threadLabel: raw,
      heading: `${projectName} · ${raw}`,
      renameValue: raw,
    };
  }
  const unnamed = projectThreads.filter((a) => isDefaultHQName(a, project));
  const idx = unnamed.findIndex((a) => a.id === agent.id);
  const nth = idx > 0 ? idx + 1 : 1;
  return {
    isDefault: true,
    tabLabel: nth === 1 ? projectName : `HQ ${nth}`,
    threadLabel: nth === 1 ? "HQ" : `HQ ${nth}`,
    heading: nth === 1 ? projectName : `${projectName} · HQ ${nth}`,
    renameValue: nth === 1 ? raw || "HQ" : `HQ ${nth}`,
  };
}

type HQGroup = {
  key: string;
  project: Project;
  hostLabel: string;
  pulse: HQPulse;
  threads: Lead[];
};

export function HQPage({
  leads,
  selected,
  loading,
  add,
  spawn,
  spawning,
  open,
  map,
  children,
  unavailable,
}: {
  leads: Lead[];
  selected?: string;
  loading: boolean;
  add?: () => void;
  spawn?: (lead: Lead) => void;
  spawning?: string | null;
  open: (agent: Agent) => void;
  map: () => void;
  children: ReactNode;
  unavailable: string;
}) {
  const [query, setQuery] = useState("");
  const [railWidth, setRailWidth] = useState(() => {
    const saved = readStore<number>(RAIL_WIDTH_KEY, RAIL_DEFAULT);
    return Number.isFinite(saved) ? Math.max(RAIL_MIN, Math.min(RAIL_MAX, saved)) : RAIL_DEFAULT;
  });
  const [resizing, setResizing] = useState(false);

  const groups = useMemo<HQGroup[]>(() => {
    const byKey = new Map<string, HQGroup>();
    for (const lead of leads) {
      const k = projectKey(lead.project);
      let g = byKey.get(k);
      if (!g) {
        g = {
          key: k,
          project: lead.project,
          hostLabel: lead.hostLabel,
          pulse: lead.pulse,
          threads: [],
        };
        byKey.set(k, g);
      }
      g.threads.push(lead);
    }
    return [...byKey.values()];
  }, [leads]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter((g) => {
      const hay = [
        g.project.name,
        g.hostLabel,
        ...g.threads.map((t) => `${agentName(t.agent)} ${modelName(t.agent.provider)}`),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [groups, query]);

  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const startW = railWidth;
    setResizing(true);
    const onMove = (ev: PointerEvent) => {
      const next = Math.max(RAIL_MIN, Math.min(RAIL_MAX, Math.round(startW + (ev.clientX - startX))));
      setRailWidth(next);
      writeStore(RAIL_WIDTH_KEY, next);
      notifyTileLayout();
    };
    const onUp = () => {
      setResizing(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      notifyTileLayout();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const addButton = (
    <button className="primary" disabled={!add} onClick={add} data-tip={add ? undefined : unavailable}>
      <Plus size={14} />
      Add HQ agent
    </button>
  );

  return (
    <section className={`crew-map hq-page${resizing ? " resizing" : ""}`} aria-label="HQ">
      {leads.length ? (
        <>
          <nav
            className="hq-rail"
            aria-label="HQ agents"
            style={{ width: `${railWidth}px` }}
          >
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
            {leads.length >= 4 && (
              <div className="hq-search">
                <Search size={13} aria-hidden="true" />
                <input
                  type="search"
                  value={query}
                  placeholder="Filter HQ…"
                  aria-label="Filter HQ agents"
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
            )}
            <div className="hq-rows">
              {filtered.map((group) => {
                const { key: groupKey, project, hostLabel, pulse, threads } = group;
                const projectAgents = threads.map((t) => t.agent);
                const projectName = placeText(project.name, "Project");
                const isSpawning = spawning === groupKey;
                if (threads.length === 1) {
                  const lead = threads[0];
                  const { agent, state, statusLabel } = lead;
                  const labels = hqThreadLabel(agent, project, projectAgents);
                  const displayName = labels.isDefault ? projectName : labels.threadLabel;
                  const activeLeadState = state !== "idle" && state !== "offline";
                  const isSelected = selected === agent.id;
                  return (
                    <div
                      key={groupKey}
                      className="hq-row-wrap"
                      data-selected={isSelected || undefined}
                    >
                      <button
                        type="button"
                        className="hq-row"
                        data-state={state}
                        aria-current={isSelected ? "true" : undefined}
                        onClick={() => open(agent)}
                      >
                        <span className="hq-row-icon">
                          <ProviderIcon provider={agent.provider} />
                          {activeLeadState && (
                            <i className="hq-row-dot" data-state={state} aria-hidden="true" />
                          )}
                        </span>
                        <span className="hq-row-body">
                          <span className="hq-row-top">
                            <b>{displayName}</b>
                            {state === "done" && <i className="hq-row-unread" aria-hidden="true" />}
                          </span>
                          <small className="hq-row-sub">
                            {!labels.isDefault && <span>{projectName} · </span>}
                            {hostLabel}
                          </small>
                          <small className="hq-row-meta">
                            <span>{modelName(agent.provider)}</span>
                            <span className="hq-row-sep">·</span>
                            <span className="hq-row-status" data-state={state}>
                              {statusLabel}
                            </span>
                          </small>
                          {pulse.total > 0 && (
                            <span className="hq-row-pulse">
                              {pulse.attention > 0 && (
                                <span className="hq-pulse-item attention">
                                  {pulse.attention} needs you
                                </span>
                              )}
                              {pulse.working > 0 && (
                                <span className="hq-pulse-item running">
                                  {pulse.working} working
                                </span>
                              )}
                              {pulse.attention === 0 && pulse.working === 0 && (
                                <span className="hq-pulse-item">
                                  {pulse.total} session{pulse.total === 1 ? "" : "s"}
                                </span>
                              )}
                            </span>
                          )}
                        </span>
                      </button>
                      {spawn && (
                        <button
                          type="button"
                          className="icon-btn hq-row-add"
                          aria-label={`New HQ conversation for ${projectName}`}
                          data-tip="New HQ conversation"
                          disabled={isSpawning}
                          onClick={(e) => {
                            e.stopPropagation();
                            spawn(lead);
                          }}
                        >
                          <Plus size={13} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  );
                }
                const selectedInGroup = threads.find((t) => t.agent.id === selected);
                const anchorLead = selectedInGroup ?? threads[0];
                return (
                  <div
                    key={groupKey}
                    className="hq-group"
                    data-active={selectedInGroup ? "true" : undefined}
                  >
                    <div className="hq-group-head">
                      <button
                        type="button"
                        className="hq-group-btn"
                        onClick={() => open(anchorLead.agent)}
                      >
                        <span className="hq-group-title-row">
                          <b>{projectName}</b>
                          <span className="hq-group-count" aria-label={`${threads.length} HQ conversations`}>
                            {threads.length}
                          </span>
                        </span>
                        <small className="hq-row-sub">{hostLabel}</small>
                        {pulse.total > 0 && (
                          <span className="hq-row-pulse">
                            {pulse.attention > 0 && (
                              <span className="hq-pulse-item attention">
                                {pulse.attention} needs you
                              </span>
                            )}
                            {pulse.working > 0 && (
                              <span className="hq-pulse-item running">
                                {pulse.working} working
                              </span>
                            )}
                            {pulse.attention === 0 && pulse.working === 0 && (
                              <span className="hq-pulse-item">
                                {pulse.total} session{pulse.total === 1 ? "" : "s"}
                              </span>
                            )}
                          </span>
                        )}
                      </button>
                      {spawn && (
                        <button
                          type="button"
                          className="icon-btn hq-group-add"
                          aria-label={`New HQ conversation for ${projectName}`}
                          data-tip="New HQ conversation"
                          disabled={isSpawning}
                          onClick={() => spawn(anchorLead)}
                        >
                          <Plus size={13} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                    <div className="hq-threads" role="list" aria-label={`${projectName} HQ conversations`}>
                      {threads.map((lead) => {
                        const { agent, state, statusLabel } = lead;
                        const labels = hqThreadLabel(agent, project, projectAgents);
                        const activeLeadState = state !== "idle" && state !== "offline";
                        const isSelected = selected === agent.id;
                        return (
                          <button
                            key={agent.id}
                            type="button"
                            className="hq-thread-row"
                            data-state={state}
                            aria-current={isSelected ? "true" : undefined}
                            onClick={() => open(agent)}
                          >
                            <span className="hq-row-icon">
                              <ProviderIcon provider={agent.provider} />
                              {activeLeadState && (
                                <i className="hq-row-dot" data-state={state} aria-hidden="true" />
                              )}
                            </span>
                            <span className="hq-thread-body">
                              <span className="hq-row-top">
                                <b>{labels.threadLabel}</b>
                                {state === "done" && <i className="hq-row-unread" aria-hidden="true" />}
                              </span>
                              <small className="hq-row-meta">
                                <span>{modelName(agent.provider)}</span>
                                <span className="hq-row-sep">·</span>
                                <span className="hq-row-status" data-state={state}>
                                  {statusLabel}
                                </span>
                              </small>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
            <button className="ghost-btn hq-map-btn" onClick={map}>
              <MapIcon size={15} /> Crew map
            </button>
            <div
              className="resize-edge"
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize HQ sidebar"
              onPointerDown={startResize}
            />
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
              : "Give a project a lead you can come back to. Discuss ideas, oversee sessions across hosts, and hand off work to new agents."}
          </p>
          {!loading && (add ? addButton : <p>{unavailable}</p>)}
          <button className="ghost-btn" onClick={map}>
            <MapIcon size={15} /> Crew map
          </button>
        </div>
      )}
    </section>
  );
}

export type HQSession = {
  project: Project;
  others: Agent[];
  pulse: HQPulse;
  linkedCount: number;
  /** Number of active HQ conversations for this project. */
  threadCount: number;
  /** Non-redundant labels for this HQ conversation within its project. */
  labels: ReturnType<typeof hqThreadLabel>;
  /** True while an HQ thread spawn/clear/archive mutation is in flight. */
  busy?: boolean;
  status: (a: Agent) => string;
  open: (id: string) => void;
  openRoster?: () => void;
  edit?: () => void;
  /** Immediately spawn another HQ conversation for this project with the same settings. */
  spawn?: () => void;
  /** Immediately clear and restart this HQ conversation with the exact same settings. */
  clear?: () => void;
  /** Archive this HQ thread when sibling HQ conversations exist (keeps project HQ config). */
  archiveThread?: () => void;
  reset?: () => void;
  remove?: () => void;
  dispatch?: (brief?: { key: string; text: string }) => void;
  canDispatchLatest?: boolean;
  reportReply: (reply: { id: string; text: string; key: string } | null) => void;
};

/** Compact live session pulse + Dispatch reply action inside the HQ conversation header. */
export function HQTools({ hq }: { hq: HQSession }) {
  const { pulse } = hq;
  return (
    <div className="hq-tools">
      {pulse.total > 0 ? (
        <button
          type="button"
          className="hq-sessions-btn"
          data-attention={pulse.attention > 0 || undefined}
          onClick={hq.openRoster}
          data-tip="Open the Project roster tile"
        >
          <Users size={12} aria-hidden="true" />
          <span>
            {pulse.total} session{pulse.total === 1 ? "" : "s"}
          </span>
          {pulse.attention > 0 && (
            <span className="hq-sessions-badge attention">{pulse.attention} needs you</span>
          )}
          {pulse.working > 0 && (
            <span className="hq-sessions-badge running">{pulse.working} working</span>
          )}
        </button>
      ) : (
        hq.edit && (
          <button
            type="button"
            className="ghost-btn hq-link-btn"
            onClick={hq.edit}
            data-tip="Link projects across hosts so HQ can oversee their sessions"
          >
            <Link2 size={12} aria-hidden="true" />
            Link projects…
          </button>
        )
      )}
      {hq.dispatch && hq.canDispatchLatest && (
        <button
          type="button"
          className="ghost-btn hq-dispatch-btn"
          onClick={() => hq.dispatch?.()}
          data-tip="Review the latest HQ reply in a New agent tab"
        >
          <Send size={12} aria-hidden="true" />
          Dispatch reply…
        </button>
      )}
    </div>
  );
}

/** Overflow menu (`⋯`) in HQ's top toolbar row for Edit, Roster, Reset, and Remove. */
export function HQMenu({ hq }: { hq: HQSession }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    notifyTileLayout();
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (wrapRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  return (
    <div className="hq-menu-wrap" ref={wrapRef}>
      <button
        type="button"
        className="icon-btn"
        aria-label="HQ options"
        aria-haspopup="menu"
        aria-expanded={open}
        data-tip="HQ settings, reset, or remove"
        onClick={() => setOpen((v) => !v)}
      >
        <MoreHorizontal size={15} />
      </button>
      {open && (
        <div className="popover-menu hq-menu" role="menu" aria-label="HQ options">
          {hq.spawn && (
            <button
              type="button"
              role="menuitem"
              className="hq-menu-item"
              disabled={hq.busy}
              onClick={() => {
                setOpen(false);
                hq.spawn?.();
              }}
            >
              <MessageSquarePlus size={13} aria-hidden="true" />
              <span>New HQ conversation</span>
            </button>
          )}
          {hq.clear && (
            <button
              type="button"
              role="menuitem"
              className="hq-menu-item"
              disabled={hq.busy}
              onClick={() => {
                setOpen(false);
                hq.clear?.();
              }}
            >
              <RotateCcw size={13} aria-hidden="true" />
              <span>Clear &amp; restart</span>
            </button>
          )}
          {(hq.spawn || hq.clear) && (hq.edit || hq.openRoster) && (
            <div className="hq-menu-sep" role="separator" />
          )}
          {hq.edit && (
            <button
              type="button"
              role="menuitem"
              className="hq-menu-item"
              onClick={() => {
                setOpen(false);
                hq.edit?.();
              }}
            >
              <Pencil size={13} aria-hidden="true" />
              <span>Edit HQ &amp; linked projects…</span>
            </button>
          )}
          {hq.openRoster && (
            <button
              type="button"
              role="menuitem"
              className="hq-menu-item"
              onClick={() => {
                setOpen(false);
                hq.openRoster?.();
              }}
            >
              <Users size={13} aria-hidden="true" />
              <span>Open project roster</span>
            </button>
          )}
          {(hq.reset || hq.archiveThread || hq.remove) && <div className="hq-menu-sep" role="separator" />}
          {hq.reset && (
            <button
              type="button"
              role="menuitem"
              className="hq-menu-item"
              onClick={() => {
                setOpen(false);
                hq.reset?.();
              }}
            >
              <SlidersHorizontal size={13} aria-hidden="true" />
              <span>Reset HQ…</span>
            </button>
          )}
          {hq.archiveThread ? (
            <button
              type="button"
              role="menuitem"
              className="hq-menu-item danger"
              disabled={hq.busy}
              onClick={() => {
                setOpen(false);
                hq.archiveThread?.();
              }}
            >
              <Archive size={13} aria-hidden="true" />
              <span>Archive this thread</span>
            </button>
          ) : (
            hq.remove && (
              <button
                type="button"
                role="menuitem"
                className="hq-menu-item danger"
                onClick={() => {
                  setOpen(false);
                  hq.remove?.();
                }}
              >
                <Trash2 size={13} aria-hidden="true" />
                <span>Remove from HQ…</span>
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
}

export function HQDialog({
  action,
  choices,
  allProjects,
  workspaces,
  hosts,
  configs,
  close,
  done,
}: {
  action: HQAction;
  choices: Project[];
  allProjects: Project[];
  workspaces: Workspace[];
  hosts: Host[];
  configs: HQConfigMap;
  close: () => void;
  done: (id?: string, warning?: string) => void;
}) {
  const dialog = useRef<HTMLElement>(null);
  useFocusTrap(dialog);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const lead = action.kind === "add" ? undefined : action.lead;
  const project = lead?.project ?? choices.find((p) => projectKey(p) === key);

  const hostLabelOf = (p: Project) => {
    if (!p.host) return "local";
    const found = hosts.find((h) => h.serverId === p.host);
    return found ? hostText(found) : hostText(p);
  };

  const title =
    action.kind === "add"
      ? "Add HQ agent"
      : action.kind === "edit"
        ? "Edit HQ settings"
        : action.kind === "remove"
          ? "Remove HQ agent"
          : "Reset HQ agent";

  return (
    <div className="modal-backdrop" onClick={() => !busy && close()}>
      <section
        ref={dialog}
        className="command-dialog archive-dialog hq-dialog panel"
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
          <p className="hq-target">{where(lead.project, hostLabelOf(lead.project))}</p>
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
                    {where(p, hostLabelOf(p))}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        {project ? (
          <HQForm
            key={`${action.kind}:${projectKey(project)}`}
            kind={action.kind}
            project={project}
            agent={lead?.agent}
            allProjects={allProjects}
            workspaces={workspaces}
            hosts={hosts}
            configs={configs}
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

// Remount when the user changes project. Models, providers, profiles and instructions
// from a different host must never carry over.
function HQForm({
  kind,
  project,
  agent,
  allProjects,
  workspaces,
  hosts,
  configs,
  busy,
  setBusy,
  close,
  done,
}: {
  kind: HQAction["kind"];
  project: Project;
  agent?: Agent;
  allProjects: Project[];
  workspaces: Workspace[];
  hosts: Host[];
  configs: HQConfigMap;
  busy: boolean;
  setBusy: (value: boolean) => void;
  close: () => void;
  done: (id?: string, warning?: string) => void;
}) {
  const removing = kind === "remove";
  const editing = kind === "edit";
  const configuringModel = kind === "add" || kind === "reset";
  const pKey = projectKey(project);
  const saved = useMemo(() => getHQConfig(configs, pKey), [configs, pKey]);

  const [providers, setProviders] = useState<Provider[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [models, setModels] = useState<Model[]>([]);
  const [profileId, setProfileId] = useState(saved.profile ?? "");
  const [provider, setProvider] = useState(agent?.provider.split("/")[0] ?? "");
  const [model, setModel] = useState(agent?.provider.split("/").slice(1).join("/") ?? "");
  const [thinking, setThinking] = useState(saved.thinking ?? agent?.thinking ?? "");
  const [mode, setMode] = useState(saved.mode ?? "");
  const [name, setName] = useState(agent?.name === "HQ" ? "" : (agent?.name ?? ""));
  const [instructions, setInstructions] = useState(saved.instructions ?? "");
  const [linked, setLinked] = useState<string[]>(() => saved.linkedProjects ?? []);
  const [error, setError] = useState("");
  const query = hostQuery(project.host);

  const monitored = useMemo(
    () => monitoredProjects(project, allProjects, workspaces, linked),
    [project, allProjects, workspaces, linked],
  );
  const otherProjects = useMemo(
    () =>
      allProjects
        .filter((p) => !p.stale && projectKey(p) !== pKey)
        .sort((a, b) => a.name.localeCompare(b.name) || (a.host ?? "").localeCompare(b.host ?? "")),
    [allProjects, pKey],
  );
  const hostLabelOf = (p: Project) => {
    if (!p.host) return "local";
    const found = hosts.find((h) => h.serverId === p.host);
    return found ? hostText(found) : hostText(p);
  };

  useEffect(() => {
    if (!configuringModel) return;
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
    api<Profile[]>(`profiles${query}`, undefined, controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted && Array.isArray(rows)) setProfiles(rows);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [query, configuringModel]);

  useEffect(() => {
    if (!configuringModel || !provider) return;
    const controller = new AbortController();
    api<Model[]>(`providers/${encodeURIComponent(provider)}/models${query}`, undefined, controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted && Array.isArray(rows)) setModels(rows);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [provider, query, configuringModel]);

  const activeModel = models.find((m) => m.id === model || m.model === model);
  const thinkingOptions = activeModel?.thinkingOptionIds ?? [];
  const modes = provider ? providerModes(provider) : [];

  const applyProfile = (id: string) => {
    setProfileId(id);
    if (!id) return;
    const found = profiles.find((p) => p.id === id);
    if (!found) return;
    setProvider(found.provider);
    setModel(found.model ?? "");
    setThinking(found.thinking ?? "");
    setMode(found.mode ?? "");
  };

  const toggleLinked = (k: string) => {
    setLinked((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]));
  };

  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      const chosenProfile = profileId ? profiles.find((p) => p.id === profileId) : undefined;
      const profileUnchanged =
        chosenProfile &&
        chosenProfile.provider === provider &&
        (chosenProfile.model ?? "") === model &&
        (chosenProfile.thinking ?? "") === thinking &&
        (chosenProfile.mode ?? "") === mode;
      const trimmedInstructions = instructions.trim();
      const body: Record<string, unknown> = {
        projectId: project.projectId,
        ...(project.host ? { host: project.host } : {}),
        ...(agent ? { replace: daemonAgentId(agent) } : {}),
      };
      if (removing) {
        body.confirm = true;
        body.remove = true;
      } else if (editing) {
        body.edit = true;
        body.name = name.trim();
        body.linkedProjects = linked;
        body.instructions = trimmedInstructions;
      } else {
        if (agent) body.confirm = true;
        body.provider = provider;
        if (model) body.model = model;
        if (thinking) body.thinking = thinking;
        if (mode) body.mode = mode;
        if (profileUnchanged && chosenProfile?.id) body.profile = chosenProfile.id;
        if (profileUnchanged && chosenProfile?.features) body.features = chosenProfile.features;
        body.name = name.trim();
        body.instructions = trimmedInstructions;
        body.linkedProjects = linked;
      }
      const result = await api<{ agentId?: string; warning?: string; hq?: unknown }>("hq", body);
      if (removing) removeStore(settingsKey(project));
      else writeStore(settingsKey(project), { instructions: trimmedInstructions });
      if (result.hq !== undefined) patchHQConfigs(result.hq);
      else void refreshHQConfigs();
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
            {kind === "reset" && (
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

              {configuringModel && profiles.length > 0 && (
                <label className="hq-instructions">
                  Agent profile
                  <select
                    disabled={busy}
                    value={profileId}
                    onChange={(e) => applyProfile(e.target.value)}
                  >
                    <option value="">Custom provider &amp; model</option>
                    {profiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.provider}{p.model ? ` / ${p.model}` : ""})
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {configuringModel && (
                <>
                  <label>
                    Provider
                    <select
                      disabled={busy}
                      value={provider}
                      onChange={(e) => {
                        setProfileId("");
                        setProvider(e.target.value);
                        setModel("");
                        setThinking("");
                        setMode("");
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
                    <select
                      disabled={busy || !provider}
                      value={model}
                      onChange={(e) => {
                        setProfileId("");
                        setModel(e.target.value);
                        setThinking("");
                      }}
                    >
                      <option value="">Default model</option>
                      {model && !models.some((m) => m.id === model) && (
                        <option value={model}>{model}</option>
                      )}
                      {models.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.model}
                        </option>
                      ))}
                    </select>
                  </label>
                  {thinkingOptions.length > 0 && (
                    <label>
                      Thinking
                      <select
                        disabled={busy}
                        value={thinking}
                        onChange={(e) => {
                          setProfileId("");
                          setThinking(e.target.value);
                        }}
                      >
                        <option value="">Default</option>
                        {thinkingOptions.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {modes.length > 0 && (
                    <label>
                      Permission mode
                      <select
                        disabled={busy}
                        value={mode}
                        onChange={(e) => {
                          setProfileId("");
                          setMode(e.target.value);
                        }}
                      >
                        <option value="">Default</option>
                        {modes.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </>
              )}

              {otherProjects.length > 0 && (
                <fieldset className="hq-instructions hq-link-fieldset">
                  <legend>Linked projects (monitored across hosts)</legend>
                  <p className="hq-field-note">
                    Sessions in linked projects appear in this HQ’s roster and status snapshots.
                  </p>
                  <div className="hq-link-list">
                    {otherProjects.map((p) => {
                      const pk = projectKey(p);
                      const isAuto = monitored.autoKeys.has(pk);
                      const checked = isAuto || linked.includes(pk);
                      return (
                        <label key={pk} className={`hq-link-row${isAuto ? " auto" : ""}`}>
                          <input
                            type="checkbox"
                            disabled={busy || isAuto}
                            checked={checked}
                            onChange={() => toggleLinked(pk)}
                          />
                          <span className="hq-link-name">{placeText(p.name, "Project")}</span>
                          <span className="hq-link-host">
                            {p.host ? <Server size={10} aria-hidden="true" /> : <Laptop size={10} aria-hidden="true" />}
                            {hostLabelOf(p)}
                          </span>
                          {isAuto && <span className="hq-link-tag">same repo</span>}
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              )}

              <label className="hq-instructions">
                Additional system instructions
                <textarea
                  rows={4}
                  maxLength={4000}
                  disabled={busy}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  placeholder="For example, use Claude for reviews and Codex for implementation."
                />
                {editing && (
                  <span className="hq-field-note">
                    Name and linked projects update immediately; updated instructions apply on the next reset.
                  </span>
                )}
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
          disabled={busy || (configuringModel && !providers.some((p) => p.provider === provider))}
          onClick={submit}
        >
          {busy
            ? "Saving…"
            : removing
              ? "Remove and archive"
              : editing
                ? "Save changes"
                : kind === "reset"
                  ? "Reset HQ"
                  : "Create HQ agent"}
        </button>
      </div>
    </>
  );
}
