import { useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  Brain,
  Building2,
  Laptop,
  Link2,
  MessageSquarePlus,
  MoreHorizontal,
  Palette,
  Pencil,
  RotateCcw,
  Send,
  Server,
  SlidersHorizontal,
  Trash2,
  Users,
  X,
  Eye,
  EyeOff,
} from "lucide-react";
import { api, errorMessage, removeStore } from "./api";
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
import { type State as FleetState } from "./model/fleet";
import { providerModes } from "./Dispatch";
import type { Recipe } from "@diagonal-hq/bot-studio";
import { AvatarField, AvatarStudio } from "./BotLook";
import { firstLook } from "./botLooks";
import { botAvatarOf, botConfigKey, botIdOf, isBotId, monitoredProjects, type HQConfigMap } from "./hqConfig";
import { loadBotMemory, useBotMemory } from "./botMemoryStore";
import { getHQConfig, patchHQConfigs, refreshHQConfigs } from "./hqConfigStore";
import { notifyTileLayout } from "./tiling/store";
import { useBotRosterHidden } from "./crew/botRosterStore";
import "./hq.css";
import { setBotHidden, useHiddenBots } from "./crew/hiddenBots";


/** Where the page once kept a bot's instructions (before settings.json): only bots named by their project had them. */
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
  | { kind: "edit" | "avatar" | "reset" | "remove"; lead: Lead };

const isDefaultHQName = (agent: Agent, project: Project) => {
  const projectName = placeText(project.name, "Project").trim().toLowerCase();
  const raw = agentName(agent).trim();
  const lower = raw.toLowerCase();
  return !raw || raw === "-" || lower === "hq" || lower === "bot" || lower === projectName;
};

/** Computes clean, non-redundant display labels for a Bot's (an HQ lead's) thread among its bot's threads
 * (`botThreads`: never another bot's in the same folder). An unnamed thread of a named bot is called after it. */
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
  const named = projectThreads.find((a) => !isDefaultHQName(a, project));
  if (named) {
    const label = `${agentName(named).trim()} ${(idx < 0 ? 0 : idx) + 2}`;
    return { isDefault: true, tabLabel: label, threadLabel: label, heading: `${projectName} · ${label}`, renameValue: label };
  }
  const nth = idx > 0 ? idx + 1 : 1;
  return {
    isDefault: true,
    tabLabel: nth === 1 ? projectName : `Bot ${nth}`,
    threadLabel: nth === 1 ? "Bot" : `Bot ${nth}`,
    heading: nth === 1 ? projectName : `${projectName} · Bot ${nth}`,
    renameValue: nth === 1 ? raw || "Bot" : `Bot ${nth}`,
  };
}

export type HQSession = {
  /** The bot's page id (`Agent.id`), the key hidden bots are kept by (`crew/hiddenBots.ts`). */
  botId: string;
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
  /** Show or hide the attached roster sidebar. */
  openRoster?: () => void;
  /** Show the bot's Memory tab (its personality and memories). */
  openMemory?: () => void;
  edit?: () => void;
  /** Open the bot's avatar editor. */
  avatar?: () => void;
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
  const rosterHidden = useBotRosterHidden();
  return (
    <div className="hq-tools">
      {pulse.total > 0 ? (
        <button
          type="button"
          className="hq-sessions-btn"
          data-attention={pulse.attention > 0 || undefined}
          onClick={hq.openRoster}
          aria-pressed={hq.openRoster ? !rosterHidden : undefined}
          data-tip={rosterHidden ? "Show the bot roster" : "Hide the bot roster"}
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
            data-tip="Link projects across hosts so the bot can oversee their sessions"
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
          data-tip="Review the bot’s latest reply in a New agent tab"
        >
          <Send size={12} aria-hidden="true" />
          Dispatch reply…
        </button>
      )}
    </div>
  );
}

/** Overflow menu (`⋯`) in HQ's top toolbar row for Edit, the roster sidebar, Reset, and Remove. */
export function HQMenu({ hq }: { hq: HQSession }) {
  const [open, setOpen] = useState(false);
  const hidden = useHiddenBots().includes(hq.botId);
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
        aria-label="Bot options"
        aria-haspopup="menu"
        aria-expanded={open}
        data-tip="Bot settings, reset, or remove"
        onClick={() => setOpen((v) => !v)}
      >
        <MoreHorizontal size={15} />
      </button>
      {open && (
        <div className="popover-menu hq-menu" role="menu" aria-label="Bot options">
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
              <span>New bot thread</span>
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
          {(hq.spawn || hq.clear) && (hq.edit || hq.openRoster || hq.openMemory) && (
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
              <span>Edit bot instructions &amp; linked projects…</span>
            </button>
          )}
          {hq.avatar && (
            <button
              type="button"
              role="menuitem"
              className="hq-menu-item"
              onClick={() => {
                setOpen(false);
                hq.avatar?.();
              }}
            >
              <Palette size={13} aria-hidden="true" />
              <span>Customize avatar…</span>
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
              <span>Show or hide the roster</span>
            </button>
          )}
          {hq.openMemory && (
            <button
              type="button"
              role="menuitem"
              className="hq-menu-item"
              onClick={() => {
                setOpen(false);
                hq.openMemory?.();
              }}
            >
              <Brain size={13} aria-hidden="true" />
              <span>Personality &amp; memories</span>
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            className="hq-menu-item"
            onClick={() => {
              setOpen(false);
              setBotHidden(hq.botId, !hidden);
            }}
          >
            {hidden ? <Eye size={13} aria-hidden="true" /> : <EyeOff size={13} aria-hidden="true" />}
            <span>{hidden ? "Show in Bots" : "Hide from Bots"}</span>
          </button>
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
              <span>Reset bot…</span>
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
                <span>Remove bot…</span>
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
  bots,
  close,
  done,
}: {
  action: HQAction;
  choices: Project[];
  allProjects: Project[];
  workspaces: Workspace[];
  hosts: Host[];
  configs: HQConfigMap;
  /** Every bot's threads, whose looks a new one keeps away from. */
  bots: Agent[];
  close: () => void;
  done: (id?: string, warning?: string) => void;
}) {
  const dialog = useRef<HTMLElement>(null);
  useFocusTrap(dialog);
  const outside = useRef(false);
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
      ? "Add bot"
      : action.kind === "edit"
        ? "Edit bot"
        : action.kind === "avatar"
          ? "Customize avatar"
          : action.kind === "remove"
            ? "Remove bot"
            : "Reset bot";

  return (
    // Only a click that began outside closes it: a slider or the avatar dragged past the edge ends out here too.
    <div
      className="modal-backdrop"
      onPointerDown={(e) => {
        outside.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (!busy && outside.current && e.target === e.currentTarget) close();
      }}
    >
      <section
        ref={dialog}
        className="command-dialog archive-dialog hq-dialog panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="hq-title"
        // A click on its blank parts or the avatar leaves the keyboard here, so Esc still closes it.
        tabIndex={-1}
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
          <p className="hq-target">
            {action.kind === "avatar" && !isDefaultHQName(lead.agent, lead.project) && `${agentName(lead.agent)} · `}
            {where(lead.project, hostLabelOf(lead.project))}
          </p>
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
        {lead && action.kind === "avatar" ? (
          <AvatarForm lead={lead} configs={configs} busy={busy} setBusy={setBusy} close={close} done={done} />
        ) : project ? (
          <HQForm
            key={`${action.kind}:${projectKey(project)}`}
            kind={action.kind === "avatar" ? "edit" : action.kind}
            project={project}
            agent={lead?.agent}
            allProjects={allProjects}
            workspaces={workspaces}
            hosts={hosts}
            configs={configs}
            bots={bots}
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

/** A bot's look, on its own: the editor and Save. Its threads share it. */
function AvatarForm({
  lead,
  configs,
  busy,
  setBusy,
  close,
  done,
}: {
  lead: Lead;
  configs: HQConfigMap;
  busy: boolean;
  setBusy: (value: boolean) => void;
  close: () => void;
  done: () => void;
}) {
  const [saved] = useState(() => botAvatarOf(configs, lead.agent));
  const [avatar, setAvatar] = useState(saved);
  const [error, setError] = useState("");
  const save = async () => {
    if (sameLook(avatar, saved)) return close();
    setBusy(true);
    setError("");
    try {
      const result = await api<{ hq?: unknown }>("hq", {
        projectId: lead.project.projectId,
        ...(lead.project.host ? { host: lead.project.host } : {}),
        replace: daemonAgentId(lead.agent),
        edit: true,
        avatar: lookToSave(avatar, lead.agent),
      });
      if (result.hq !== undefined) patchHQConfigs(result.hq);
      else await refreshHQConfigs();
      done();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };
  return (
    <>
      <div className="archive-content">
        <AvatarStudio avatar={avatar} onChange={setAvatar} />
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
        <button className="primary" disabled={busy} onClick={() => void save()}>
          {busy ? "Saving…" : "Save avatar"}
        </button>
      </div>
    </>
  );
}

const sameLook = (a: Recipe, b: Recipe) => JSON.stringify(a) === JSON.stringify(b);
/** What to save: nothing once it's back to the look drawn from the bot's own id. */
const lookToSave = (avatar: Recipe, agent: Agent) => (sameLook(avatar, botAvatarOf({}, agent)) ? null : avatar);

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
  bots,
  busy,
  setBusy,
  close,
  done,
}: {
  kind: Exclude<HQAction["kind"], "avatar">;
  project: Project;
  agent?: Agent;
  allProjects: Project[];
  workspaces: Workspace[];
  hosts: Host[];
  configs: HQConfigMap;
  bots: Agent[];
  busy: boolean;
  setBusy: (value: boolean) => void;
  close: () => void;
  done: (id?: string, warning?: string) => void;
}) {
  const removing = kind === "remove";
  const editing = kind === "edit";
  const configuringModel = kind === "add" || kind === "reset";
  const pKey = projectKey(project);
  // A bot's own settings (`botConfigKey`); a new bot starts with none, whatever other bots in the folder have.
  const botId = agent ? botIdOf(agent) : undefined;
  const cfgKey = botId ? botConfigKey(agent?.host, botId) : undefined;
  const saved = useMemo(() => (cfgKey ? getHQConfig(configs, cfgKey) : {}), [configs, cfgKey]);
  // The bot can change its own personality (the bot-memory plugin): edit what it has now, not an older copy.
  const memory = useBotMemory(editing ? botId : undefined, agent?.host);
  const pluginPersonality = memory.data?.available ? memory.data.personality : undefined;

  const [providers, setProviders] = useState<Provider[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [models, setModels] = useState<Model[]>([]);
  const [profileId, setProfileId] = useState(saved.profile ?? "");
  const [provider, setProvider] = useState(agent?.provider.split("/")[0] ?? "");
  const [model, setModel] = useState(agent?.provider.split("/").slice(1).join("/") ?? "");
  const [thinking, setThinking] = useState(saved.thinking ?? agent?.thinking ?? "");
  const [mode, setMode] = useState(saved.mode ?? "");
  const [name, setName] = useState(agent?.name === "HQ" || agent?.name === "Bot" ? "" : (agent?.name ?? ""));
  const [instructions, setInstructions] = useState(saved.instructions ?? "");
  const touchedInstructions = useRef(false);
  useEffect(() => {
    if (pluginPersonality !== undefined && !touchedInstructions.current) setInstructions(pluginPersonality);
  }, [pluginPersonality]);
  const [linked, setLinked] = useState<string[]>(() => saved.linkedProjects ?? []);
  const [error, setError] = useState("");
  // One add, one bot, even if the request is sent twice.
  const clientKey = useRef(`add-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);
  // Its look: a new bot's is drawn from its name as it's typed (rolled again if another bot looks like that), until one
  // is chosen (shuffled or customized), which a new name then leaves alone.
  const [team] = useState(() => bots.filter((b) => !agent || botIdOf(b) !== botId || b.host !== agent.host).map((b) => botAvatarOf(configs, b)));
  const [savedLook] = useState(() => (agent ? botAvatarOf(configs, agent) : undefined));
  const unnamed = placeText(project.name, "Project") + " bot";
  const seed = name.trim() || unnamed;
  const drawn = useMemo(() => savedLook ?? firstLook(seed, team), [savedLook, seed, team]);
  const [chosen, setChosen] = useState<Recipe | null>(null);
  const avatar = chosen ?? drawn;
  const [customizing, setCustomizing] = useState(false);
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
        if (agent && chosen) body.avatar = lookToSave(avatar, agent);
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
      if (kind === "add") {
        body.clientKey = clientKey.current;
        body.avatar = avatar;
      }
      const result = await api<{ agentId?: string; warning?: string; hq?: unknown; botId?: string }>("hq", body);
      if (removing && botId && !isBotId(botId)) removeStore(settingsKey(project));
      if (result.hq !== undefined) patchHQConfigs(result.hq);
      else void refreshHQConfigs();
      const savedBot = result.botId ?? botId;
      if (savedBot && !removing && body.instructions !== undefined) void loadBotMemory(savedBot, project.host);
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
            This archives the bot’s conversation for {placeText(project.name, "Project")} and removes the bot.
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
                  placeholder={unnamed}
                  disabled={busy}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              {kind !== "reset" && (
                <AvatarField
                  avatar={avatar}
                  team={team}
                  open={customizing}
                  disabled={busy}
                  onOpen={setCustomizing}
                  onChange={(look) => setChosen(sameLook(look, drawn) ? null : look)}
                />
              )}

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
                    Sessions in linked projects appear in this bot’s roster and status snapshots.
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
                Personality &amp; instructions
                <textarea
                  rows={4}
                  maxLength={16000}
                  disabled={busy}
                  value={instructions}
                  onChange={(e) => {
                    touchedInstructions.current = true;
                    setInstructions(e.target.value);
                  }}
                  placeholder="For example, use Claude for reviews and Codex for implementation."
                />
                {editing && (
                  <span className="hq-field-note">
                    Name and linked projects update immediately.{" "}
                    {pluginPersonality !== undefined
                      ? "The personality is saved to the bot’s memory at once; new threads start with it."
                      : "Updated instructions apply on the next reset."}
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
                  ? "Reset bot"
                  : "Create bot"}
        </button>
      </div>
    </>
  );
}
