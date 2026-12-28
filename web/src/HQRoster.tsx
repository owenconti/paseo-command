import { useMemo } from "react";
import { Check, Link2, PanelLeftClose, Plus, Users, X } from "lucide-react";
import { agentName, placeText } from "./names";
import { modelName, type State as FleetState } from "./model/fleet";
import type { Agent, PendingPermission, Project, Workspace } from "./types";
import { projectKey } from "./workspaces";
import { ProviderIcon } from "./ui";
import { BotAvatar } from "./crew/BotAvatar";
import { useBotAvatars } from "./hqConfigStore";

export type RosterWorker = {
  agent: Agent;
  state: FleetState;
  statusLabel: string;
  hostLabel: string;
  remoteHost: boolean;
  project?: Project;
  workspace?: Workspace;
  permission?: PendingPermission;
};

type SectionKey = "attention" | "working" | "unread" | "idle";
const SECTIONS: { key: SectionKey; label: string }[] = [
  { key: "attention", label: "Needs you" },
  { key: "working", label: "Working" },
  { key: "unread", label: "Unread" },
  { key: "idle", label: "Idle" },
];

/** Under Needs you, the one word that tells them apart. */
const NEEDS_LABEL: Partial<Record<FleetState, string>> = { approval: "Approval", question: "Question", failed: "Failed" };

function sectionOf(state: FleetState): SectionKey {
  if (state === "approval" || state === "question" || state === "failed") return "attention";
  if (state === "running" || state === "asking") return "working";
  if (state === "done") return "unread";
  return "idle";
}

/** The selected Bot, pinned at the roster's top: one click back to its own conversation. */
export type RosterBot = {
  agent: Agent;
  name: string;
  state: FleetState;
  statusLabel: string;
};

/** A Bot's project roster, attached as a sidebar between the crew list and the working panel while the Bot is selected:
 *  the Bot itself on top, then its workers by state. Picking one swaps only the working panel to it. */
export function HQRoster({
  hqProject,
  monitoredList,
  workers,
  online,
  bot,
  selectedWorkerId,
  onOpenBot,
  onOpen,
  onDispatch,
  onEditLinks,
  onHide,
  onRespondPermission,
}: {
  hqProject: Project;
  monitoredList: { project: Project; hostLabel: string; auto?: boolean; own?: boolean }[];
  workers: RosterWorker[];
  online: boolean;
  bot?: RosterBot;
  /** The worker shown in the working panel (null: the Bot's own). */
  selectedWorkerId?: string | null;
  onOpenBot?: () => void;
  onOpen: (agentId: string) => void;
  onDispatch: () => void;
  onEditLinks: () => void;
  onHide?: () => void;
  onRespondPermission?: (permission: PendingPermission, allow: boolean) => void;
}) {
  const botAvatar = useBotAvatars();
  const grouped = useMemo(() => {
    const buckets: Record<SectionKey, RosterWorker[]> = {
      attention: [],
      working: [],
      unread: [],
      idle: [],
    };
    for (const w of workers) {
      buckets[sectionOf(w.state)].push(w);
    }
    return buckets;
  }, [workers]);

  const multiProject = monitoredList.length > 1;
  const ownKey = projectKey(hqProject);
  const scopeText = monitoredList
    .map(({ project, hostLabel }) => `${placeText(project.name, "Project")} (${hostLabel})`)
    .join(", ");
  const linkTip = scopeText ? `Link projects… · ${scopeText}` : "Link projects…";

  return (
    <section className="hq-roster" aria-label="Project roster">
      <header className="hq-roster-head hq-roster-bar">
        <div className="hq-roster-heading">
          <h3>Roster</h3>
          <span className="hq-roster-total" data-tip="Sessions in this bot’s projects">
            {workers.length}
          </span>
        </div>
        <div className="hq-roster-tools">
          <button
            type="button"
            className="hq-roster-icon"
            aria-label="Dispatch worker"
            data-tip={online ? "Dispatch worker" : "Dispatch worker · offline"}
            disabled={!online}
            onClick={onDispatch}
          >
            <Plus size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="hq-roster-icon"
            aria-label="Link projects"
            data-tip={linkTip}
            onClick={onEditLinks}
          >
            <Link2 size={14} aria-hidden="true" />
          </button>
          {onHide && (
            <button
              type="button"
              className="hq-roster-icon hq-roster-hide"
              aria-label="Hide roster"
              data-tip="Hide roster"
              onClick={onHide}
            >
              <PanelLeftClose size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      <div className="hq-roster-body">
        {bot && (
          <button
            type="button"
            className="hq-roster-bot"
            data-state={bot.state}
            aria-current={!selectedWorkerId || undefined}
            data-selected={!selectedWorkerId || undefined}
            data-tip={selectedWorkerId ? `Back to ${bot.name}` : undefined}
            onClick={onOpenBot}
          >
            <span className="hq-roster-bot-robot">
              <BotAvatar avatar={botAvatar(bot.agent) ?? null} state={bot.state} size={28} />
            </span>
            <span className="hq-roster-bot-info">
              <b>{bot.name}</b>
              <span className="hq-worker-state" data-state={bot.state}>
                {bot.state === "idle" ? "Ready" : bot.statusLabel}
              </span>
            </span>
          </button>
        )}
        {workers.length === 0 ? (
          <div className="hq-roster-empty">
            <Users size={28} strokeWidth={1.5} aria-hidden="true" />
            <h4>No active workers in scope</h4>
            <p>
              {multiProject
                ? `Watching ${monitoredList.length} projects across your hosts. Dispatch a worker or link another project.`
                : `Watching ${placeText(hqProject.name, "this project")} on ${monitoredList[0]?.hostLabel ?? "local"}. Link projects on other hosts or dispatch a worker to get started.`}
            </p>
            <div className="hq-roster-empty-actions">
              <button type="button" className="primary" disabled={!online} onClick={onDispatch}>
                <Plus size={14} aria-hidden="true" />
                Dispatch worker
              </button>
              <button type="button" className="secondary" onClick={onEditLinks}>
                <Link2 size={14} aria-hidden="true" />
                Link projects…
              </button>
            </div>
          </div>
        ) : (
          SECTIONS.map(({ key, label }) => {
            const list = grouped[key];
            if (!list.length) return null;
            return (
              <div key={key} className="hq-roster-section">
                <h4 className="hq-roster-section-title">
                  <span>{label}</span>
                  <small>{list.length}</small>
                </h4>
                <div className="hq-roster-list">
                  {list.map((item) => {
                    const { agent, state, statusLabel, hostLabel, project, workspace, permission } = item;
                    const name = agentName(agent, workspace?.branch);
                    const branch = workspace?.branch || agent.branch;
                    const pr = workspace?.pr;
                    const showProject = multiProject && project && projectKey(project) !== ownKey;
                    const canQuickApprove =
                      !!permission &&
                      permission.kind !== "question" &&
                      !permission.questions?.length &&
                      !!onRespondPermission &&
                      online;
                    const current = selectedWorkerId === agent.id;
                    const tip = [
                      name,
                      `${statusLabel} · ${modelName(agent.provider)}`,
                      [branch && `Branch ${branch}`, pr && `PR #${pr.number}${pr.title ? ` ${pr.title}` : ""}`]
                        .filter(Boolean)
                        .join(" · "),
                      [project && placeText(project.name, "Project"), hostLabel]
                        .filter(Boolean)
                        .join(" · "),
                    ]
                      .filter(Boolean)
                      .join("\n");
                    return (
                      <div
                        key={agent.id}
                        className="hq-worker-card"
                        data-agent={agent.id}
                        data-state={state}
                        data-selected={current || undefined}
                      >
                        <button
                          type="button"
                          className="hq-worker-main"
                          aria-current={current || undefined}
                          data-tip={tip}
                          onClick={() => onOpen(agent.id)}
                        >
                          <span className="hq-worker-glyph">
                            <ProviderIcon provider={agent.provider} />
                            <i className="hq-worker-dot" data-state={state} aria-hidden="true" />
                          </span>
                          <span className="hq-worker-info">
                            <span className="hq-worker-top">
                              <b className="hq-worker-name">{name}</b>
                              {key === "attention" && (
                                <span className="hq-worker-state" data-state={state}>
                                  {NEEDS_LABEL[state] ?? statusLabel}
                                </span>
                              )}
                            </span>
                            <span className="hq-worker-meta">
                              <span>{hostLabel}</span>
                              {showProject && <span>{placeText(project.name, "Project")}</span>}
                              {pr && <span className={`hq-worker-pr ${pr.state}`}>#{pr.number}</span>}
                              <span>{modelName(agent.provider)}</span>
                            </span>
                          </span>
                        </button>
                        {canQuickApprove && permission && (
                          <div className="hq-worker-perm">
                            <span className="hq-worker-perm-label">
                              Awaiting approval: <b>{permission.name}</b>
                            </span>
                            <div className="hq-worker-perm-actions">
                              <button
                                type="button"
                                className="primary"
                                onClick={() => onRespondPermission(permission, true)}
                              >
                                <Check size={12} aria-hidden="true" />
                                Approve
                              </button>
                              <button
                                type="button"
                                className="secondary"
                                onClick={() => onRespondPermission(permission, false)}
                              >
                                <X size={12} aria-hidden="true" />
                                Deny
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
