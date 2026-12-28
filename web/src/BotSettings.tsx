/**
 * A Bot's Settings tab (beside its threads, Memory, Files, Terminal and Browser): its name, avatar and linked projects
 * (Save or ⌘S), whether the sessions it dispatches share its personality and memory, whether the Bots list shows it, the
 * model it runs, and Reset, Archive and Remove. Its personality is the Memory tab's.
 */
import { useEffect, useState, type ReactNode } from "react";
import type { Recipe } from "@diagonal-hq/bot-studio";
import { api, errorMessage } from "./api";
import { daemonAgentId } from "./agentIdentity";
import { AvatarField } from "./BotLook";
import { loadBotMemory, saveBotSharing, useBotMemory } from "./botMemoryStore";
import { setBotHidden, useHiddenBots } from "./crew/hiddenBots";
import { botAvatarOf, botConfigOf, botIdOf, type HQConfigMap } from "./hqConfig";
import { getHQConfig, patchHQConfigs, refreshHQConfigs } from "./hqConfigStore";
import { LinkedProjects } from "./LinkedProjects";
import { modelName } from "./model/fleet";
import { agentName, placeText } from "./names";
import { isDefaultHQName, lookToSave, sameLook, type HQSession } from "./ProjectHQ";
import type { Agent, Host, Project, Workspace } from "./types";

/** What's changed and not saved, per thread, kept while another tab shows; a part left alone follows what's saved. */
type Draft = { name?: string; linked?: string[]; avatar?: Recipe };
const drafts = new Map<string, Draft>();
const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((k) => b.includes(k));

export function BotSettings({
  hq,
  agent,
  botName,
  hostLabel,
  allProjects,
  workspaces,
  hosts,
  configs,
  bots,
  online,
  onSaved,
  onNotice,
}: {
  hq: HQSession;
  /** The bot's open thread, whose name this is. */
  agent: Agent;
  botName: string;
  hostLabel: string;
  allProjects: Project[];
  workspaces: Workspace[];
  hosts: Host[];
  configs: HQConfigMap;
  /** Every bot's threads, whose looks a shuffle keeps away from. */
  bots: Agent[];
  online: boolean;
  onSaved: () => void;
  onNotice: (text: string) => void;
}) {
  const project = hq.project;
  const botId = botIdOf(agent) ?? agent.id;
  const config = getHQConfig(configs, agent.host, botId);
  const memory = useBotMemory(botId, agent.host);
  const hidden = useHiddenBots().includes(hq.botId);

  const savedName = isDefaultHQName(agent, project) ? "" : agentName(agent);
  const savedLinked = config.linkedProjects ?? [];
  const savedAvatar = botAvatarOf(configs, agent);
  const [draft, setDraft] = useState<Draft>(() => drafts.get(agent.id) ?? {});
  const change = (next: Draft) => {
    drafts.set(agent.id, next);
    setDraft(next);
  };
  const name = draft.name ?? savedName;
  const linked = draft.linked ?? savedLinked;
  const avatar = draft.avatar ?? savedAvatar;
  // The name just saved, which the fleet has a moment later.
  const [sentName, setSentName] = useState<string>();
  const named = draft.name !== undefined && draft.name.trim() !== (sentName ?? savedName);
  const relinked = draft.linked !== undefined && !sameList(draft.linked, savedLinked);
  const redrawn = draft.avatar !== undefined && !sameLook(draft.avatar, savedAvatar);
  const dirty = named || relinked || redrawn;

  const [customizing, setCustomizing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sharingBusy, setSharingBusy] = useState(false);
  const [error, setError] = useState("");
  const team = bots.filter((b) => botIdOf(b) !== botId || b.host !== agent.host).map((b) => botAvatarOf(configs, b));

  const save = async () => {
    if (!dirty || busy || !online) return;
    setBusy(true);
    setError("");
    try {
      // Instructions an old version kept only in this page's storage: saved with the rest, or they'd be left behind.
      const legacy =
        config.instructions && !botConfigOf(configs, agent.host, botId)?.instructions && !memory.data?.personality
          ? config.instructions
          : undefined;
      const result = await api<{ hq?: unknown }>("hq", {
        projectId: project.projectId,
        ...(project.host ? { host: project.host } : {}),
        replace: daemonAgentId(agent),
        edit: true,
        ...(named ? { name: name.trim() } : {}),
        ...(relinked ? { linkedProjects: linked } : {}),
        ...(redrawn ? { avatar: lookToSave(avatar, agent) } : {}),
        ...(legacy ? { instructions: legacy } : {}),
      });
      if (result.hq !== undefined) patchHQConfigs(result.hq);
      else await refreshHQConfigs();
      if (legacy) void loadBotMemory(botId, agent.host);
      if (named) setSentName(name.trim());
      change(named ? { name: name.trim() } : {});
      setCustomizing(false);
      onSaved();
      onNotice("Saved the bot’s settings");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    setSentName(undefined);
    if (draft.name !== undefined && draft.name.trim() === savedName) change({ ...draft, name: undefined });
  }, [savedName]);

  const share = async (sharing: boolean) => {
    setSharingBusy(true);
    setError("");
    try {
      await saveBotSharing(botId, agent.host, sharing);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSharingBusy(false);
    }
  };
  const sharing = memory.data?.sharing;
  const there = agent.host ? hostLabel : "this Mac";
  const sharingNote = !memory.data
    ? memory.error
      ? `Couldn’t ask ${there}: ${memory.error}`
      : "Asking the bot’s host…"
    : !memory.data.available
      ? `Needs the bot-memory plugin, which isn’t running on ${there}.`
      : sharing === undefined
        ? `Needs a newer bot-memory plugin on ${there}: run “paseo plugin update bot-memory” there.`
        : memory.data.remote === true
          ? "Sessions dispatched on any host connected to the shared bot-memory store share this bot’s personality and memories. Changes apply as each session opens."
          : `They work as the bot itself, in several conversations at once. Only sessions on ${there}, and a change applies as each one opens.`;
  const waiting = online ? "Wait for the bot to finish first" : "Offline";

  return (
    <section
      className="hq-memory hq-settings"
      aria-label="Bot settings"
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "s") {
          e.preventDefault();
          e.stopPropagation();
          void save();
        }
      }}
    >
      <header className="hq-roster-head">
        <div className="hq-roster-head-top">
          <div className="hq-roster-title">
            <h3>Settings</h3>
            <span className="hq-pill" data-tip={hostLabel}>
              {botName}
            </span>
          </div>
          <div className="hq-roster-actions">
            {dirty && <span className="hq-memory-dirty">Unsaved</span>}
            {dirty && (
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => {
                  change({});
                  setCustomizing(false);
                }}
              >
                Discard
              </button>
            )}
            <button type="button" className="primary" disabled={!dirty || busy || !online} onClick={() => void save()} data-tip="⌘S">
              {busy ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      </header>
      <div className="hq-roster-body hq-memory-body">
        {error && (
          <div className="hq-memory-banner" role="alert">
            <p>{error}</p>
          </div>
        )}
        <Section title="Bot">
          <div className="new-agent-form hq-settings-form">
            <label className="hq-instructions">
              Name
              <input
                maxLength={60}
                value={name}
                placeholder={`${placeText(project.name, "Project")} bot`}
                disabled={busy || !online}
                onChange={(e) => change({ ...draft, name: e.target.value })}
              />
              {hq.threadCount > 1 && <span className="hq-field-note">Names this thread; the bot has {hq.threadCount}.</span>}
            </label>
            <AvatarField
              avatar={avatar}
              team={team}
              open={customizing}
              disabled={busy || !online}
              onOpen={setCustomizing}
              onChange={(look) => change({ ...draft, avatar: sameLook(look, savedAvatar) ? undefined : look })}
            />
            <LinkedProjects
              className="hq-instructions"
              project={project}
              allProjects={allProjects}
              workspaces={workspaces}
              hosts={hosts}
              linked={linked}
              disabled={busy || !online}
              onChange={(next) => change({ ...draft, linked: next })}
            />
          </div>
        </Section>
        <Section title="Memory">
          <div className="hq-settings-card">
            <Row title="Personality and memories" note="Its role, voice and standing rules, and what it remembers.">
              <button type="button" className="secondary" onClick={hq.openMemory}>
                Open Memory
              </button>
            </Row>
            <SwitchRow
              title="Share with the sessions it dispatches"
              note={sharingNote}
              checked={sharing ?? false}
              disabled={sharing === undefined || sharingBusy || !online}
              onChange={(on) => void share(on)}
            />
          </div>
        </Section>
        <Section title="Sidebar">
          <div className="hq-settings-card">
            <SwitchRow
              title="Show in Bots"
              note="Off, it’s tucked away until it’s working, needs you or is open."
              checked={!hidden}
              onChange={(on) => setBotHidden(hq.botId, !on)}
            />
          </div>
        </Section>
        <Section title="Session">
          <div className="hq-settings-card">
            <Row
              title={[modelName(agent.provider), agent.thinking].filter(Boolean).join(" · ")}
              note="Reset starts a fresh conversation, with another model or mode if you like. Its memories stay unless you say so."
            >
              <button type="button" className="secondary" disabled={!hq.reset} data-tip={hq.reset ? undefined : waiting} onClick={hq.reset}>
                Reset bot…
              </button>
            </Row>
            {hq.threadCount > 1 ? (
              <Row title="Archive this thread" note="The bot and its other threads stay.">
                <button
                  type="button"
                  className="danger"
                  disabled={!hq.archiveThread || hq.busy}
                  data-tip={hq.archiveThread ? undefined : waiting}
                  onClick={hq.archiveThread}
                >
                  Archive thread
                </button>
              </Row>
            ) : (
              <Row title="Remove this bot" note="Archives its conversation and deletes its settings and memories.">
                <button type="button" className="danger" disabled={!hq.remove} data-tip={hq.remove ? undefined : waiting} onClick={hq.remove}>
                  Remove bot…
                </button>
              </Row>
            )}
          </div>
        </Section>
      </div>
    </section>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="hq-roster-section" aria-label={title}>
      <h4 className="hq-roster-section-title">{title}</h4>
      {children}
    </section>
  );
}

function Row({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <div className="hq-settings-row">
      <span className="settings-row-text">
        <b>{title}</b>
        <small>{note}</small>
      </span>
      {children}
    </div>
  );
}

function SwitchRow({
  title,
  note,
  checked,
  disabled,
  onChange,
}: {
  title: string;
  note: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="hq-settings-row">
      <span className="settings-row-text">
        <b>{title}</b>
        <small>{note}</small>
      </span>
      <input
        type="checkbox"
        role="switch"
        aria-label={title}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}
