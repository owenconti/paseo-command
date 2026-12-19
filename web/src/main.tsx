import { modalOpen } from "./focus";
import { isTyping } from "./worldShortcut";
import "./mermaid/mermaid.css";
import { mermaidPalette, useMermaidCommands } from "./mermaidCommands";
import { useMapBridge } from "./mapBridge";
import { conversationOrder } from "./conversationOrder";
import { inSideOrder, useSideOrder } from "./crew/sideOrder";
import { hostRank, resetHostOrder, stepHost, useHostOrder } from "./crew/hostOrder";
import {
  browserFollowsSetting,
  setBrowserFollows,
  setBrowserTools,
  useBrowserFollows,
  useBrowserTools,
} from "./browser/settings";
import { browserDo, browserKey, browserStateKnown, onBrowserEvent, postBrowserHost, tabLabel, useBoardBrowsers } from "./browser/browserBridge";
import { takeWorktreeOpen, useWorkspaceUrl } from "./browser/workspaceUrl";
import { focusEditor } from "./files/editorBridge";
import { useAsks } from "./useAsks";
import { useWorkingOn } from "./useWorkingOn";
import {
  macApp,
  nativeEvents,
  postAppActivity,
  postAppLink,
  postAppMenu,
} from "./worldBridge";
import { installDispatchShortcut } from "./dispatchShortcut";
import {
  agentClientId,
  daemonAgentId,
  hasCompleteAgentOwners,
  migrateAgentStorage,
} from "./agentIdentity";
import { activeAgents, onAgentArchived } from "./activeAgents";
import { installNativeLinks } from "./nativePlatform";
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import { AnimatePresence, motion, MotionConfig } from "framer-motion";
import {
  CircleAlert,
  CircleCheck,
  Info,
  LoaderCircle,
  MessageSquare,
  RotateCw,
  X,
} from "lucide-react";
import { HQDialog, HQPage, hqThreadLabel, type HQSession, type HQAction, type HQPulse, type Lead } from "./ProjectHQ";
import { HQRoster, type RosterWorker } from "./HQRoster";
import { monitoredProjects } from "./hqConfig";
import { getHQConfig, useHQConfigs } from "./hqConfigStore";
import { ArchiveWorkspaceDialog } from "./ArchiveWorkspaceDialog";
import { RemoveProjectDialog } from "./RemoveProjectDialog";
import {
  dismissArchive,
  isArchiving,
  onArchiveSettled,
  startArchive,
  useArchiveJobs,
  type ArchiveJob,
} from "./archives";
import { SettingsPage } from "./SettingsPage";
import { closeSettings, openSettings, useSettingsShown } from "./settingsStore";
import { usePageTextKeys } from "./pageText";
import { setSoundSettings, useSoundSettings } from "./sounds";
import { setMusicSettings, useMusic } from "./music";
import { setIntegration, useIntegrations } from "./integrationSettings";
import { openPresetEditor, usePresets } from "./presetsStore";
import { toggleConversationOnly, useConversationOnly } from "./chatView";
import { remotePage, setTailnetOn, useTailnet } from "./tailnetStore";
import { presetNeedsPr } from "./presets";
import { copyText } from "./nativePlatform";
import { CommandPalette } from "./CommandPalette";
import { PresetsEditorHost } from "./PresetsEditor";
import { ProfilesEditorHost } from "./ProfilesEditor";
import { openProfileEditor } from "./profilesStore";
import { isBranchChangesShortcut, onAppCommand, runAppCommand, type AppCommand } from "./appCommands";
import type { Command, Page } from "./palette";
import {
  linearKey,
  linearUrl,
  openExternal,
  useLinearIssue,
  useLinearWorkspace,
  usePullRequest,
} from "./links";
import { NewAgent, type DispatchTarget, type DraftSettings } from "./Dispatch";
import { installPageRefresh } from "./pageRefresh";
import { appTabs, modeKey, showMode, shownModes, useAppMode, type AppMode } from "./appMode";
import type { ActivityViewState } from "./activity/ActivityView";
import type { GithubViewState } from "./github/GitHubView";
import { openGithubPlace, prPlaceOf } from "./github/place";
import { paseoMatches, type PaseoMatch, type PrHead } from "./github/paseo";
import { SCOPE_TITLE as PR_SCOPE_TITLE, TAB_LABEL as PR_TAB_LABEL } from "./github/names";
import type { MergeAction } from "./github/merge";
import { FILTERS as PR_FILTERS, fieldLabel as prFieldLabel, filtersSet as prFiltersSet, ME as PR_ME, PEOPLE_FIELDS as PR_PEOPLE_FIELDS, VALUE_FIELDS as PR_VALUE_FIELDS } from "./github/filters";
import { useActivityUnread } from "./activity/store";
import { SOURCE_LABEL } from "./activity/rows";
import { createGithubToken } from "./GithubTokenSetup";
import { useAppUpdate } from "./releases";
import { AddProject } from "./AddProject";
import {
  attentionRank,
  needsAttention,
  nextNeedingYou,
  unreadAgents,
} from "./fleetView";
import { ProjectView, WorkspaceView } from "./PlaceView";
import { FloatingPanel } from "./FloatingPanel";
import { AppPanel } from "./AppPanel";
import { CrewDetail, AgentTileDecor } from "./crew/CrewDetail";
import { useGlanceData } from "./crew/Glance";
import { toggleWrapSetting, useWrapSetting } from "./code/wrapSetting";
import { SIDE_GROUPS, SIDE_SORTS, setCrewSideGroup, setCrewSideSort, useCrewSide } from "./crew/sideStore";
import { setEveryTree, useTreeCounts } from "./crew/SideTree";
import { forkAgentKey, forkState, getForkDraft, patchFork, useAllForks, useShownForkAnywhere } from "./forks/store";
import { reopenFork } from "./forks/api";
import { forkName, nextColour } from "./forks/types";
import { TiledForkPane } from "./forks/ForkPane";
import { setForkLayout, useForkLayout } from "./forks/layoutSetting";
import { FILES_ASK_EVENT, askFilesTab, type FilesAsk } from "./code/filesAsks";
import { useOpenAgentMode } from "./agentModeStore";
import { CrewMap } from "./crew/CrewMap";
import { Session } from "./Session";
import { SubagentSession, subagentOrder, subagentStatus, subagentWorking } from "./Subagents";
import type { State as FleetState } from "./model/fleet";
import {
  activeTabInFocusedPane,
  agentTabId,
  allOpenTabs,
  allPanes,
  draftTabId,
  findPane,
  findPaneWithTab,
  forkTabId,
  isDraftTab,
  parseTabId,
  reconcileLayout,
  rosterTabId,
  subagentTabId,
  toolTabId,
  totalTabs,
  type TabId,
  type ToolKind,
  type WorkspaceLayout,
} from "./tiling/layout";
import {
  closeWorkspaceTab,
  cycleWorkspaceTab,
  getWorkspaceLayout,
  hasStoredWorkspaceLayout,
  openWorkspaceTab,
  openWorkspaceTabInPane,
  replaceWorkspaceTab,
  resetWorkspaceLayout,
  setMaximizedPane,
  setWorkspaceLayout,
  toggleWorkspaceTool,
  toggleWorkspaceTools,
  useMaximizedPane,
  useWorkspaceLayout,
} from "./tiling/store";
import { TilingWorkspace } from "./tiling/TilingWorkspace";
import type { WorkspaceTabItem } from "./tiling/WorkspaceBar";
import {
  api,
  errorMessage,
  readStore,
  writeStore,
  retainRows,
  retainSnapshot,
} from "./api";
import { connectFleet, rowsOf, type Resource } from "./live";
import { EVENT_OF_CUE, LiveCueWatcher, soundEvent } from "./soundCues";
import "./sounds";
import { useAttention } from "./attention";
import { useQueueRunner } from "./queue";
import { TooltipLayer } from "./Tooltip";
import { setKnownIds } from "./display";
import {
  settleRenames,
  useRenames,
  requestRename,
  agentRenameTarget,
  withAgentRenames,
  withProjectRenames,
  withRenames,
} from "./renames";
import { withLocalWorkspaces, projectKey, workspaceKey } from "./workspaces";
import { captureHotkey, onAppCapture, prepareCaptureDraft, rememberOpenPlace } from "./capture/appCapture";
import { CrashBoundary } from "./CrashBoundary";
import { installCrashReports } from "./crashReport";
import { readUrlState, selectionKey as placeKey, urlSearch } from "./urlState";
import type {
  Agent,
  Health,
  Host,
  PendingPermission,
  Project,
  Provider,
  Selection,
  UsageReport,
  Workspace,
} from "./types";
import { isArchived, isRunning, isWorking, markDegraded, sameHost, shownStatus } from "./types";
import "@fontsource-variable/inter";
import "./style.css";
import "./app.css";
import "./themes.css";
import "./world-ui.css";
import { agentName, hostText, idLike, placeText, useKnownIds } from "./names";
import { PeersContext, type Peers } from "./peers";

installNativeLinks();
// The palette's page for each of the mode bar's places (its entries for the page on screen win ties).
const MODE_PAGES: Record<AppMode, Page> = {
  hq: "HQ",
  crew: "Command",
  command: "Command",
  activity: "Activity",
  github: "GitHub",
  settings: "Settings",
};
// The map's place (Crew, on the Command tab) beside the docked session panel (the other tabs').
const native = true;
const unity = true;
/** The browser attached to the open agent, beside its conversation on Crew (src/browser/). */
const BoardBrowser = React.lazy(() =>
  import("./browser/BoardBrowser").then((module) => ({ default: module.BoardBrowser })),
);
// The Activity tab (GitHub and Linear notifications), drawn over the map while the app's mode bar shows it.
const ActivityView = React.lazy(() =>
  import("./activity/ActivityView").then((module) => ({ default: module.ActivityView })),
);
// The GitHub tab (pull requests to review, the selected workspace's changes), likewise.
const GitHubView = React.lazy(() =>
  import("./github/GitHubView").then((module) => ({ default: module.GitHubView })),
);
// The Files tab (the selected workspace's files, read only), likewise.
const FilesPane = React.lazy(() => import("./code/FilesPane").then((module) => ({ default: module.FilesPane })));
const WorkspaceTerminal = React.lazy(() => import("./crew/WorkspaceTerminal").then((module) => ({ default: module.WorkspaceTerminal })));

/** Keeps the mode bar's Activity tab showing the feed's unread count (macOS app only). */
function ActivityBadge() {
  const unread = useActivityUnread();
  useEffect(() => {
    postAppActivity(unread ?? 0);
  }, [unread]);
  return null;
}

/** ⌘K's words for the open PR's merge box actions. */
const PR_ACTION_WORDS: Record<MergeAction["kind"], string> = {
  merge: "merge squash rebase commit land ship confirm",
  auto: "auto-merge automerge auto merge when ready checks pass enable",
  "auto-off": "auto-merge automerge disable turn off cancel stop",
  queue: "merge queue enqueue add when ready land",
  dequeue: "merge queue dequeue remove leave",
  ready: "ready for review undraft publish draft",
  draft: "convert to draft work in progress wip",
  update: "update branch behind base sync main merge rebase out of date",
  close: "close pull request reject abandon comment",
  reopen: "reopen pull request open again",
  "delete-branch": "delete branch remove head ref cleanup",
};
const spring = { type: "spring" as const, stiffness: 300, damping: 30 };
function parsePermissions(value: unknown): PendingPermission[] {
  // Daemon versions name the fields differently.
  const rows: Record<string, unknown>[] = Array.isArray(value) ? value : [];
  return rows
    .map((p) => ({
      id: String(p.id || p.requestId || p.request_id || p.Id || ""),
      agentId: String(p.agentId || p.agent || p.AgentId || p.agent_id || ""),
      name: String(
        p.name || p.toolName || p.tool_name || p.title || "Permission request",
      ),
      description: String(p.description || p.message || ""),
      host: p.host as string | undefined,
      kind: typeof p.kind === "string" ? p.kind : undefined,
    }))
    .filter((p) => p.agentId);
}

/** Focus the chat input on screen (the focused tile's, else #composer, else any visible tiled conversation);
 * false when none is shown. */
function focusComposer() {
  const usable = (el: HTMLTextAreaElement | null) =>
    !!el && !el.disabled && !el.closest("[inert]") && el.getClientRects().length > 0;
  const focusedTile = document.querySelector<HTMLTextAreaElement>(
    '.wt-pane[data-focused="true"]:not([data-hidden]) textarea#composer, .wt-pane[data-focused="true"]:not([data-hidden]) .composer2 textarea',
  );
  if (usable(focusedTile)) {
    focusedTile!.focus();
    return true;
  }
  const composer = [
    ...document.querySelectorAll<HTMLTextAreaElement>("#composer"),
  ].find(usable);
  if (composer) {
    composer.focus();
    return true;
  }
  const anyTiled = [
    ...document.querySelectorAll<HTMLTextAreaElement>(
      ".wt-pane:not([data-hidden]) .crew-detail .composer2 textarea, .wt-pane:not([data-hidden]) .fork-pane .composer2 textarea",
    ),
  ].find(usable);
  anyTiled?.focus();
  return !!anyTiled;
}

/** The workspace selected on the map or in the panel (or the open agent's): the Files tab's, and its PR's for ⌘K. */
type SelectedWorkspace = {
  id: string;
  host?: string;
  name: string;
  branch?: string;
  /** Its PR, as the panel knows it. */
  pr?: { number: number; url: string; title: string } | null;
};

function App() {
  const [liveAgents, setAgents] = useState<Agent[]>([]),
    [liveProjects, setProjects] = useState<Project[]>([]),
    [liveWorkspaces, setWorkspaces] = useState<Workspace[]>([]),
    [providers, setProviders] = useState<Provider[]>([]),
    [hosts, setHosts] = useState<Host[]>([]),
    [usage, setUsage] = useState<UsageReport[]>([]),
    [permissions, setPermissions] = useState<PendingPermission[]>([]),
    [health, setHealth] = useState<Health | null>(null);
  // Renames show at once, everywhere the rows are read (the list, headers,
  // the world), until the fleet has them (src/renames.ts).
  const renames = useRenames();
  const agents = useMemo(
    () => withAgentRenames(liveAgents, renames),
    [liveAgents, renames],
  );
  const { projects, workspaces } = useMemo(
    () =>
      withProjectRenames(
        liveProjects,
        withRenames(liveWorkspaces, "workspace", workspaceKey, renames),
        renames,
      ),
    [liveProjects, liveWorkspaces, renames],
  );
  // Once saved, a rename is dropped when the fleet shows it (it may have
  // arrived before the answer).
  useEffect(() => {
    settleRenames(liveAgents, "agent", (a) => a.id);
    settleRenames(liveWorkspaces, "workspace", workspaceKey);
    settleRenames(liveProjects, "project", projectKey);
  }, [liveAgents, liveWorkspaces, liveProjects, renames]);
  // Every ID the app knows (agents', workspaces', projects', hosts') stays
  // out of every label; the UI re-renders when the set changes, before
  // the browser paints.
  useLayoutEffect(
    () =>
      setKnownIds([
        // IDs can be plain words ("atlas", "long"), which must stay in
        // names: only ID-like ones.
        ...[
          ...agents.flatMap((a) => [a.id, a.shortId]),
          ...workspaces.map((w) => w.workspaceId),
          ...projects.map((p) => p.projectId),
          ...hosts.map((h) => h.serverId),
        ].filter(idLike),
      ]),
    [agents, workspaces, projects, hosts],
  );
  useKnownIds();
  // Where the user was, from the page's query (a refresh returns there).
  const [initial] = useState(() => readUrlState());
  // Rises with each new choice: the session panel shows it, opening if it was hidden.
  const [focusRevision, setFocusRevision] = useState(initial.selection ? 1 : 0);
  const [dispatchRevision, setDispatchRevision] = useState(0);
  const [floatingVisibility, setFloatingVisibility] = useState({
    compact: true,
    collapsed:
      unity &&
      readStore<{ collapsed?: boolean } | null>("unity-panel", null)
        ?.collapsed === true,
  });
  const [commandSelection, setSelection] = useState<Selection>(initial.selection);
  // Kept in the URL: a new selection is a new history entry (Back returns to
  // the last); a subagent's opening or closing replaces the current one.
  const shownPlace = useRef(placeKey(initial.selection));
  useEffect(() => {
    const search = urlSearch({ selection: commandSelection });
    if (search === location.search) return;
    const place = placeKey(commandSelection);
    const url = `${location.pathname}${search}${location.hash}`;
    if (place !== shownPlace.current) history.pushState(null, "", url);
    else history.replaceState(null, "", url);
    shownPlace.current = place;
  }, [commandSelection]);
  useEffect(() => {
    const restore = () => {
      const state = readUrlState();
      shownPlace.current = placeKey(state.selection);
      setSelection(state.selection);
      if (state.selection) setFocusRevision((revision) => revision + 1);
    };
    addEventListener("popstate", restore);
    return () => removeEventListener("popstate", restore);
  }, []);
  const [errors, setErrors] = useState<string[]>([]),
    [loading, setLoading] = useState(true),
    [commandDraft, setDispatchTarget] = useState<DispatchTarget | null>(null),
    [commandAdding, setAddingProject] = useState(false),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  const [archiveWorkspace, setArchiveWorkspace] = useState<Workspace | null>(
    null,
  );
  const [removeProject, setRemoveProject] = useState<Project | null>(null);
  // Projects (by key) whose removal is under way.
  const [removingProjects, setRemovingProjects] = useState<Set<string>>(
    () => new Set(),
  );
  const [hqAction, setHQAction] = useState<HQAction | null>(null);
  const [hqSelection, setHQSelection] = useState(() => ({ id: readStore("hq:selected", ""), subagent: undefined as string | undefined }));
  const [hqReply, setHQReply] = useState<{ id: string; text: string; key: string } | null>(null);
  const [draftTargets, setDraftTargets] = useState<Record<TabId, DispatchTarget>>({});
  const hqConfigs = useHQConfigs();
  /** A confirming dialog is open: it stays modal. */
  const confirming = !!archiveWorkspace || !!removeProject || !!hqAction;
  useEffect(
    () =>
      onAgentArchived((id, host) => {
        const qualified = agentClientId(id, host);
        setAgents((rows) => rows.filter((a) => a.id !== qualified));
        setSelection((value) =>
          value?.type === "agent" && value.id === qualified ? null : value,
        );
        setPermissions((rows) => rows.filter((p) => p.agentId !== qualified));
      }),
    [],
  );
  const permissionAgents = useMemo(
    () => new Set(permissions.map((p) => p.agentId)),
    [permissions],
  );
  const questionAgents = useMemo(
    () =>
      new Set(
        permissions
          .filter((p) => p.kind === "question" || p.questions?.length)
          .map((p) => p.agentId),
      ),
    [permissions],
  );
  const active = useMemo(() => activeAgents(agents), [agents]);
  const workingOn = useWorkingOn(active, permissionAgents);
  const {
    integrations,
    loaded: integrationsLoaded,
    saving: integrationsSaving,
  } = useIntegrations();
  const asks = useAsks(active, integrations.typesafe);
  // Idle agents whose last reply waits on you: they need you as approvals do.
  const askingKey = active
    .filter((a) => asks[a.id]?.waiting && !permissionAgents.has(a.id))
    .map((a) => a.id)
    .sort()
    .join("\n");
  const asking = useMemo(
    () => new Set(askingKey ? askingKey.split("\n") : []),
    [askingKey],
  );
  const needYou = useMemo(
    () => new Set([...permissionAgents, ...asking]),
    [permissionAgents, asking],
  );
  const listedWorkspaces = useMemo(
    () => withLocalWorkspaces(projects, workspaces, active),
    [projects, workspaces, active],
  );
  const realWorkspaceIds = useMemo(
    () => new Set(workspaces.map(workspaceKey)),
    [workspaces],
  );
  // The agent's own workspace first, as the world places it: one checkout can
  // be registered as several workspaces.
  const workspaceOf = useCallback(
    (a: Agent) =>
      (a.workspaceId &&
        listedWorkspaces.find(
          (w) => w.workspaceId === a.workspaceId && sameHost(w, a),
        )) ||
      listedWorkspaces.find(
        (w) =>
          w.cwd.replace(/\/+$/, "") === a.cwd.replace(/\/+$/, "") &&
          sameHost(w, a),
      ),
    [listedWorkspaces],
  );
  const projectOf = useCallback(
    (a: Agent) => {
      const ws = workspaceOf(a);
      return (
        projects.find((p) => p.projectId === a.projectId && sameHost(p, a)) ||
        (ws
          ? projects.find((p) => p.name === ws.project && sameHost(p, ws))
          : undefined)
      );
    },
    [projects, workspaceOf],
  );
  const agentsAt = useCallback(
    (key: string) =>
      active.filter((a) => {
        const ws = workspaceOf(a);
        return ws && workspaceKey(ws) === key;
      }),
    [active, workspaceOf],
  );

  // The fleet is pushed (src/live.ts); reads only fill in until the first
  // reset, back it up while the stream is down, and confirm a command.
  const liveFleet = useRef<ReturnType<typeof connectFleet> | null>(null);
  const refresh = useCallback(async () => {
    await liveFleet.current?.refresh();
  }, []);
  useEffect(() => {
    const keep = <T,>(set: React.Dispatch<React.SetStateAction<T>>, next: T) =>
      set((previous) => retainSnapshot(previous, next));
    // Preserve row identity across live updates.
    const keepRows = <T,>(
      set: React.Dispatch<React.SetStateAction<T[]>>,
      next: T[],
    ) => set((previous) => retainRows(previous, next));
    const sounds = new LiveCueWatcher();
    const live = connectFleet({
      changed: (state, resources, source) => {
        const hostRows = rowsOf(state, "hosts") as Host[];
        // Rows from a host whose chip says it isn't answering are stale.
        const rows = (r: Resource) => markDegraded(rowsOf(state, r), hostRows);
        // Agents' live transitions sound; snapshots only set the baseline.
        if (
          resources.includes("agents") ||
          resources.includes("permissions") ||
          resources.includes("hosts")
        ) {
          const cue = sounds.observe(
            activeAgents(rows("agents") as Agent[]),
            parsePermissions(rows("permissions")),
            source,
            state.live,
            performance.now(),
          );
          if (cue) soundEvent(EVENT_OF_CUE[cue]);
        }
        if (resources.includes("agents") || resources.includes("hosts")) {
          try {
            migrateAgentStorage(
              activeAgents(rows("agents") as Agent[]),
              localStorage,
              { complete: hasCompleteAgentOwners(state, hostRows) },
            );
          } catch {
            setNotice(
              "Some older saved state could not be upgraded. Keep this browser’s storage so it can be retried.",
            );
          }
        }
        for (const r of resources) {
          if (r === "agents")
            keepRows(setAgents, activeAgents(rows("agents") as Agent[]));
          else if (r === "projects")
            keepRows(setProjects, rows("projects") as Project[]);
          else if (r === "workspaces")
            keepRows(setWorkspaces, rows("workspaces") as Workspace[]);
          else if (r === "permissions")
            keep(setPermissions, parsePermissions(rows("permissions")));
          else if (r === "hosts") keep(setHosts, hostRows);
          else if (r === "status")
            keep(setHealth, state.status as Health | null);
        }
        // Degradation follows the host chips.
        if (resources.includes("hosts") && !resources.includes("agents")) {
          keepRows(setAgents, activeAgents(rows("agents") as Agent[]));
          keepRows(setProjects, rows("projects") as Project[]);
          keepRows(setWorkspaces, rows("workspaces") as Workspace[]);
        }
        setLoading(false);
      },
      errors: (failures) => keep(setErrors, failures),
    });
    liveFleet.current = live;
    // Providers aren't pushed; they change rarely.
    const providers = () =>
      api<Provider[]>("providers")
        .then((rows) => Array.isArray(rows) && keep(setProviders, rows))
        .catch(() => {});
    providers();
    const timer = setInterval(providers, 300000);
    return () => {
      live.close();
      clearInterval(timer);
      if (liveFleet.current === live) liveFleet.current = null;
    };
  }, []);
  useEffect(() => {
    const load = () =>
      api<UsageReport[]>("usage")
        .then(
          (rows) =>
            Array.isArray(rows) && setUsage((p) => retainSnapshot(p, rows)),
        )
        .catch(() => {});
    load();
    const timer = setInterval(load, 300000);
    return () => clearInterval(timer);
  }, []);
  const busiestProject = useMemo(() => {
    const top = [...projects]
      .filter((p) => !p.host)
      .sort(
        (a, b) =>
          active.filter((x) => projectOf(x) === b).length -
          active.filter((x) => projectOf(x) === a).length,
      )[0];
    return top && projectKey(top);
  }, [projects, active, projectOf]);
  // Keep the Command conversation (including a draft) independent of the HQ tab.
  const appMode = useAppMode();
  const settingsShown = useSettingsShown(appMode);
  const hqShown = appMode === "hq" && !settingsShown;
  const rawLeads = useMemo(() => active.flatMap((agent) => {
    if (!agent.hq) return [];
    const project = projectOf(agent);
    return project ? [{ agent, project }] : [];
  }).sort((a, b) =>
    a.project.name.localeCompare(b.project.name) ||
    projectKey(a.project).localeCompare(projectKey(b.project)) ||
    (a.agent.createdAt || "").localeCompare(b.agent.createdAt || "") ||
    a.agent.id.localeCompare(b.agent.id),
  ), [active, projectOf]);
  const currentRawHQ = rawLeads.find((l) => l.agent.id === hqSelection.id) ?? rawLeads[0];
  const currentHQId = currentRawHQ?.agent.id;
  const selection = useMemo<Selection>(() => {
    if (!hqShown) return commandSelection;
    if (!currentHQId) return null;
    const subagent = hqSelection.id === currentHQId ? hqSelection.subagent : undefined;
    return { type: "agent", id: currentHQId, ...(subagent ? { subagent } : {}) };
  }, [hqShown, commandSelection, currentHQId, hqSelection]);
  const dispatchTarget = hqShown ? null : commandDraft;
  const addingProject = !hqShown && commandAdding;
  const openLead = useCallback((id: string, subagent?: string) => {
    setHQSelection({ id, subagent });
    writeStore("hq:selected", id);
    if (!macApp()) closeSettings();
    showMode("hq");
  }, []);
  const routing = useRef({ leads: rawLeads, hqShown });
  routing.current = { leads: rawLeads, hqShown };
  const select = useCallback((s: Selection) => {
    if (s?.type === "agent" && routing.current.leads.some((l) => l.agent.id === s.id))
      return openLead(s.id, s.subagent);
    if (s && routing.current.hqShown) showMode("command");
    if (s) setFocusRevision((revision) => revision + 1);
    setSelection(s);
    // Choosing anything leaves a new agent unstarted (its draft is kept).
    setDispatchTarget(null);
    setAddingProject(false);
  }, [openLead]);
  const selected = useRef<Selection>(null);
  selected.current = selection;
  /** The user chose something (in the list, the world or a notification). */
  const choose = useCallback(
    (s: Selection) => {
      const was = selected.current;
      if (
        s &&
        (s.type !== was?.type || s.id !== was.id || s.subagent !== was.subagent)
      )
        soundEvent("selected");
      select(s);
    },
    [select],
  );
  const peers = useMemo<Peers>(() => {
    const byId = new Map(agents.map((a) => [daemonAgentId(a), a]));
    return {
      find: (id) => byId.get(id),
      open: (a) => choose({ type: "agent", id: a.id }),
    };
  }, [agents, choose]);

  const previousAgentIds = useRef(new Set<string>());
  useEffect(() => {
    const ids = new Set(agents.map((a) => a.id));
    const removed = new Set(
      [...previousAgentIds.current].filter((id) => !ids.has(id)),
    );
    previousAgentIds.current = ids;
    if (!removed.size) return;
    if (commandSelection?.type === "agent" && removed.has(commandSelection.id)) setSelection(null);
  }, [agents, commandSelection]);
  // The map's frame: Crew's place on the Command tab; its rectangle goes to the macOS app (mapBridge.ts).
  const worldFrame = useRef<HTMLDivElement>(null);
  // Agents' own browser tools open and drive its tabs (Settings → Browser): the macOS app is told, and registers
  // with the daemons as their browser while it is on.
  const browserTools = useBrowserTools();
  const browserFollows = useBrowserFollows();
  const boardBrowsers = useBoardBrowsers();
  useEffect(() => {
    if (macApp()) postBrowserHost(browserTools);
  }, [browserTools]);
  // Crew, the map, on the Command tab (a chat app in the map's place, in a browser too): its drawer is where what is
  // open shows, and the session panel is gone while it does. Beside the other tabs the session panel shows it instead.
  // The macOS app opens the map from HQ. A browser shows the map and conversation together.
  const crewShown = (appMode === "crew" || appMode === "command") && !settingsShown;
  const crewPlace: "map" | "conversation" | "both" = !macApp() ? "both" : appMode === "crew" ? "map" : "conversation";
  const crewSide = useCrewSide();
  // The crew list's trees of forks and subagents (SideTree.tsx): how many show, and how many are unfolded.
  const crewTrees = useTreeCounts();
  // The fork shown in place of the open agent's conversation (forks/store.ts), for ⌘K's Rename.
  const shownFork = useShownForkAnywhere();
  const forkLayout = useForkLayout();
  const filesWrap = useWrapSetting();
  const crewSideHidden = crewSide.hidden;
  // Reading an agent's conversation views it: Crew's drawer, or the session panel while it isn't hidden.
  const viewing =
    selection?.type === "agent" && (hqShown || (crewShown && crewPlace !== "map") || (!macApp() && !floatingVisibility.collapsed))
      ? selection.id
      : undefined;
  // As in the Paseo app, listed subagents never notify or count as unread.
  const notifying = useMemo(() => agents.filter((a) => !a.child), [agents]);
  const notifyingPermissions = useMemo(() => {
    const children = new Set(agents.filter((a) => a.child).map((a) => a.id));
    return children.size
      ? permissions.filter((p) => !children.has(p.agentId))
      : permissions;
  }, [agents, permissions]);
  const attention = useAttention(
    notifying,
    notifyingPermissions,
    viewing,
    (id) => choose({ type: "agent", id }),
  );
  // Agents whose daemon attention flag this tab has just cleared, with the
  // attention time it cleared: they read as read until the daemon's push
  // arrives, or until a later finish is flagged.
  const [cleared, setCleared] = useState<Record<string, string | null>>({});
  // Unread replies: the daemon's flag where it reports one, else this app's
  // own record of finishes and reads.
  const unreadNow = unreadAgents(agents, attention.unread, viewing, cleared);
  const unreadKey = [...unreadNow].sort().join("\n");
  // Preserve the unread set until its members change.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by its members
  const unread = useMemo(() => unreadNow, [unreadKey]);
  const { markSeen } = attention;
  const agentsNow = useRef(agents);
  agentsNow.current = agents;
  /** Mark agents read here and, where the daemon flagged them, in Paseo too. */
  const markRead = useCallback(
    (ids: string[]) => {
      markSeen(ids);
      const flagged = agentsNow.current.filter(
        (a) => ids.includes(a.id) && a.unread,
      );
      if (!flagged.length) return;
      setCleared((c) => ({
        ...c,
        ...Object.fromEntries(
          flagged.map((a) => [a.id, a.attentionTimestamp ?? null]),
        ),
      }));
      for (const a of flagged)
        void api(`agents/${a.id}/read`, a.host ? { host: a.host } : {}).catch(
          () =>
            // Still unread on the daemon: show it so.
            setCleared((c) => {
              if (c[a.id] !== (a.attentionTimestamp ?? null)) return c;
              const rest = { ...c };
              delete rest[a.id];
              return rest;
            }),
        );
    },
    [markSeen],
  );
  // Viewing an agent reads its reply, once per flagged finish (a failed
  // clear isn't retried until the agent is opened again).
  const viewed = viewing ? agents.find((a) => a.id === viewing) : undefined;
  const viewedKey = viewed?.unread
    ? `${viewed.id}\n${viewed.attentionTimestamp ?? ""}`
    : "";
  const viewedId = viewed?.id;
  useEffect(() => {
    if (!viewedKey || !viewedId) return;
    let done = false;
    const read = () => {
      if (done || document.hidden) return;
      done = true;
      markRead([viewedId]);
    };
    read();
    document.addEventListener("visibilitychange", read);
    return () => document.removeEventListener("visibilitychange", read);
  }, [viewedKey, viewedId, markRead]);
  // Queued messages go out as their agents become idle, whatever is open.
  useQueueRunner({
    agents,
    online: health?.connectedDaemon === "reachable",
    permissionAgents,
    onSent: refresh,
    onFailed: (message) => {
      soundEvent("actionFailed");
      setNotice(message);
    },
  });
  // J/K, ‹ › and N walk a stable roster: host, project, workspace, then age (reading a reply never reorders it); while
  // the crew list shows beside the conversation, its order as shown instead (its grouping and sort: the card below).
  const { order: hostOrder, shown: shownHosts } = useHostOrder();
  const sideOrder = useSideOrder();
  const navigationOrder = useMemo(
    () => hqShown ? rawLeads.map((l) => l.agent) : inSideOrder(conversationOrder(active.filter((a) => !a.hq), hostRank(hostOrder)), sideOrder),
    [active, hqShown, rawLeads, hostOrder, sideOrder],
  );
  const order = navigationOrder;
  const attentionAgents = useMemo(
    () => active.filter((a) => needsAttention(a, needYou)),
    [active, needYou],
  );
  // The tab title also counts unread finishes, as notifications do.
  const attentionCount = active.filter(
    (a) => needsAttention(a, needYou) || unread.has(a.id),
  ).length;
  useEffect(() => {
    document.title = attentionCount
      ? `(${attentionCount}) Paseo Command`
      : "Paseo Command · Agent operations";
  }, [attentionCount]);
  const rank = useCallback(
    (a: Agent) => attentionRank(a, { permissionAgents: needYou, unread }),
    [needYou, unread],
  );

  const step = useCallback(
    (delta: number) => {
      if (!navigationOrder.length) return;
      const index = navigationOrder.findIndex((a) => a.id === selection?.id);
      const next =
        index < 0
          ? delta > 0
            ? 0
            : navigationOrder.length - 1
          : (index + delta + navigationOrder.length) % navigationOrder.length;
      choose({ type: "agent", id: navigationOrder[next].id });
    },
    [navigationOrder, selection, choose],
  );
  const nextAttention = useCallback(() => {
    // In the listed order, cycling, then any the list doesn't show.
    const next = nextNeedingYou(order, attentionAgents, selection?.id, rank);
    if (next) choose({ type: "agent", id: next.id });
    else setNotice("All clear — nothing needs you right now.");
  }, [order, attentionAgents, selection, choose, rank]);

  const agent =
    selection?.type === "agent"
      ? agents.find((a) => a.id === selection.id)
      : undefined;
  const agentWorkspace = agent ? workspaceOf(agent) : undefined;
  const agentHasRealWorkspace = !!(
    agentWorkspace && realWorkspaceIds.has(workspaceKey(agentWorkspace))
  );
  // Tiling is active on both Command and HQ whenever an agent is open, in both the macOS app and browser.
  const tiledCommand =
    crewShown &&
    crewPlace !== "map" &&
    !!agent &&
    !dispatchTarget &&
    !addingProject;
  const tiledHQ =
    hqShown &&
    !!agent &&
    !!agent.hq &&
    !dispatchTarget &&
    !addingProject;
  const tiledActive = tiledCommand || tiledHQ;
  const crewBrowsing = tiledActive && macApp();
  const wsKeyOfAgent = useCallback(
    (a: Agent) => {
      if (a.hq) {
        const p = projectOf(a);
        if (p) return `hq:${projectKey(p)}`;
      }
      const ws = workspaceOf(a);
      return ws ? `ws:${workspaceKey(ws)}` : `agent:${a.id}`;
    },
    [workspaceOf, projectOf],
  );
  const tilingWsKey = agent ? wsKeyOfAgent(agent) : undefined;
  const primaryTabId = agent ? agentTabId(agent.id) : undefined;
  const allForks = useAllForks();
  const storedLayout = useWorkspaceLayout(tilingWsKey, primaryTabId);
  const maximizedPaneId = useMaximizedPane(tilingWsKey);

  // All workspace agents in Command; on HQ, all active HQ conversations for this project (workers live in the Project Roster tab).
  const wsAgents = useMemo(() => {
    if (!agent) return [];
    if (agent.hq) {
      const p = projectOf(agent);
      if (!p) return [agent];
      const pk = projectKey(p);
      const list = rawLeads
        .filter((l) => projectKey(l.project) === pk)
        .map((l) => l.agent);
      return list.some((a) => a.id === agent.id) ? list : [agent, ...list];
    }
    if (!agentWorkspace) return [agent];
    const list = agentsAt(workspaceKey(agentWorkspace)).filter((a) => !a.hq);
    return list.some((a) => a.id === agent.id) ? list : [agent, ...list];
  }, [agent, agentWorkspace, agentsAt, projectOf, rawLeads]);

  const storedOpenTabsKey = storedLayout ? [...allOpenTabs(storedLayout.root)].sort().join("\0") : "";
  const storedOpenTabs = useMemo(
    () => (storedOpenTabsKey ? new Set<TabId>(storedOpenTabsKey.split("\0")) : new Set<TabId>()),
    [storedOpenTabsKey],
  );

  // Build every available tab for this workspace (agents, forks, subagents, Roster on HQ, plus Files, Terminal, Browser).
  const agentBrowser = agent
    ? boardBrowsers.browsers[browserKey(agent.host, daemonAgentId(agent))]
    : undefined;
  const browserTab =
    agentBrowser?.tabs.find((t) => t.id === agentBrowser.current) ??
    agentBrowser?.tabs[0];

  const hostLabelOf = useCallback(
    (target?: { host?: string; hostLabel?: string } | null) => {
      if (!target?.host) return "local";
      const found = hosts.find((h) => h.serverId === target.host);
      return found ? hostText(found) : hostText(target);
    },
    [hosts],
  );

  const stateOfAgent = useCallback(
    (a: Agent): FleetState => {
      const s = shownStatus(a);
      if (s === "failed" || s === "error") return "failed";
      if (questionAgents.has(a.id)) return "question";
      if (permissionAgents.has(a.id)) return "approval";
      if (isWorking(a)) return "running";
      if (asking.has(a.id)) return "asking";
      if (unread.has(a.id)) return "done";
      return "idle";
    },
    [questionAgents, permissionAgents, asking, unread],
  );

  const online = health?.connectedDaemon === "reachable";
  const sessionStatus = useCallback(
    (a: Agent) => {
      if (!online || a.stale) return "offline";
      if (questionAgents.has(a.id) || asking.has(a.id)) return "question";
      if (permissionAgents.has(a.id)) return "awaiting approval";
      if (unread.has(a.id)) return "unread";
      const s = shownStatus(a);
      return a.hq && s === "idle" ? "ready" : s;
    },
    [online, questionAgents, asking, permissionAgents, unread],
  );

  const projectKeyOfAgent = useCallback(
    (a: Agent): string | null => {
      const pid = a.projectId ?? workspaceOf(a)?.projectId;
      return pid ? projectKey({ projectId: pid, host: a.host }) : null;
    },
    [workspaceOf],
  );

  const pulseOfAgents = useCallback(
    (list: Agent[]): HQPulse => {
      let working = 0;
      let attention = 0;
      let unreadCount = 0;
      for (const a of list) {
        const st = stateOfAgent(a);
        if (st === "approval" || st === "question" || st === "failed") attention++;
        else if (st === "running" || st === "asking") working++;
        else if (st === "done") unreadCount++;
      }
      return { total: list.length, working, attention, unread: unreadCount };
    },
    [stateOfAgent],
  );

  const workersForHQProject = useCallback(
    (p: Project) => {
      const cfg = getHQConfig(hqConfigs, projectKey(p));
      const monitored = monitoredProjects(p, projects, workspaces, cfg.linkedProjects);
      const workers = active.filter((a) => {
        if (a.hq) return false;
        const pk = projectKeyOfAgent(a);
        return !!pk && monitored.keys.has(pk);
      });
      return { monitored, workers, pulse: pulseOfAgents(workers) };
    },
    [hqConfigs, projects, workspaces, active, projectKeyOfAgent, pulseOfAgents],
  );

  const leads = useMemo<Lead[]>(
    () =>
      rawLeads.map(({ agent: leadAgent, project }) => {
        const { pulse } = workersForHQProject(project);
        return {
          agent: leadAgent,
          project,
          state: stateOfAgent(leadAgent),
          statusLabel: sessionStatus(leadAgent),
          hostLabel: hostLabelOf(project),
          pulse,
        };
      }),
    [rawLeads, workersForHQProject, stateOfAgent, sessionStatus, hostLabelOf],
  );
  const currentHQ = leads.find((l) => l.agent.id === hqSelection.id) ?? leads[0];

  const hqProject = agent?.hq && !dispatchTarget && !addingProject ? projectOf(agent) : undefined;
  const hqScope = useMemo(
    () => (hqProject ? workersForHQProject(hqProject) : null),
    [hqProject, workersForHQProject],
  );
  const hqWorkers = hqScope?.workers ?? [];
  const hqMonitoredList = useMemo(() => {
    if (!hqProject || !hqScope) return [];
    const ownKey = projectKey(hqProject);
    const out: { project: Project; hostLabel: string; auto?: boolean; own?: boolean }[] = [
      { project: hqProject, hostLabel: hostLabelOf(hqProject), own: true },
    ];
    for (const p of projects) {
      const pk = projectKey(p);
      if (pk === ownKey || !hqScope.monitored.keys.has(pk)) continue;
      out.push({
        project: p,
        hostLabel: hostLabelOf(p),
        auto: hqScope.monitored.autoKeys.has(pk),
      });
    }
    return out;
  }, [hqProject, hqScope, projects, hostLabelOf]);
  const hqRosterWorkers = useMemo<RosterWorker[]>(() => {
    if (!hqProject) return [];
    return hqWorkers.map((w) => {
      const ws = workspaceOf(w);
      const proj = projectOf(w);
      const hostTarget = ws?.host ? ws : w.host ? w : null;
      return {
        agent: w,
        state: stateOfAgent(w),
        statusLabel: sessionStatus(w),
        hostLabel: hostLabelOf(hostTarget),
        remoteHost: Boolean(hostTarget),
        project: proj,
        workspace: ws,
        permission: permissions.find((p) => p.agentId === w.id),
      };
    });
  }, [hqProject, hqWorkers, workspaceOf, projectOf, stateOfAgent, sessionStatus, hostLabelOf, permissions]);

  const workspaceTabs = useMemo<WorkspaceTabItem[]>(() => {
    if (!agent) return [];
    const items: WorkspaceTabItem[] = [];
    if (tiledHQ) {
      for (const a of wsAgents) {
        const hqLabels = a.hq && hqProject ? hqThreadLabel(a, hqProject, wsAgents) : null;
        const name = hqLabels ? hqLabels.tabLabel : agentName(a, agentWorkspace?.branch);
        items.push({
          id: agentTabId(a.id),
          kind: "agent",
          label: name,
          tooltip: hqLabels ? hqLabels.heading : name,
          state: stateOfAgent(a),
          provider: a.provider,
        });
      }
      items.push({
        id: rosterTabId(),
        kind: "roster",
        label: "Roster",
        tooltip: "Live project roster across monitored projects and hosts",
        ...(hqWorkers.length ? { badge: hqWorkers.length } : {}),
      });
    }
    for (const a of wsAgents) {
      const hqLabels = a.hq && hqProject ? hqThreadLabel(a, hqProject, wsAgents) : null;
      const name = hqLabels ? hqLabels.tabLabel : agentName(a, agentWorkspace?.branch);
      if (!tiledHQ) {
        items.push({
          id: agentTabId(a.id),
          kind: "agent",
          label: name,
          tooltip: hqLabels ? hqLabels.heading : name,
          state: stateOfAgent(a),
          provider: a.provider,
        });
      }
      const forks = allForks.get(forkAgentKey(a.host, daemonAgentId(a))) ?? [];
      const draftTab = forkTabId(a.id, "draft");
      if (getForkDraft(a.id).quotes.length > 0 || storedOpenTabs.has(draftTab)) {
        items.push({
          id: draftTab,
          kind: "fork",
          label: "New question",
          tooltip: `New fork on ${name}`,
          forkColour: nextColour(forks.filter((f) => !f.closedAt).map((f) => f.colour)),
          forkTone: "open",
        });
      }
      for (const f of forks) {
        const fTab = forkTabId(a.id, f.id);
        if (f.closedAt && !storedOpenTabs.has(fTab)) continue;
        const st = forkState(f);
        items.push({
          id: fTab,
          kind: "fork",
          label: forkName(f),
          tooltip: f.title ? `${f.title} — ${f.question}` : f.question,
          forkColour: f.colour,
          forkTone: st.tone,
        });
      }
      const subs = subagentOrder(a.subagents ?? []);
      let finishedShown = 0;
      for (const s of subs) {
        const sTab = subagentTabId(a.id, s.id);
        const working = subagentWorking(s);
        const isOpen = storedOpenTabs.has(sTab);
        if (!working && !isOpen) {
          if (finishedShown >= 3) continue;
          finishedShown++;
        }
        const st = subagentStatus(s);
        items.push({
          id: sTab,
          kind: "subagent",
          label: s.name,
          tooltip: `Subagent of ${name}`,
          state: working ? "running" : st === "failed" ? "failed" : "idle",
        });
      }
    }
    if (agentHasRealWorkspace) {
      items.push({
        id: toolTabId("files"),
        kind: "tool",
        tool: "files",
        label: "Files",
        tooltip: "Files and changes (F, ⇧⌘F)",
      });
    }
    if (macApp() && agentHasRealWorkspace) {
      items.push({
        id: toolTabId("terminal"),
        kind: "tool",
        tool: "terminal",
        label: "Terminal",
        tooltip: "Workspace terminal (⇧⌘T)",
      });
    }
    if (macApp()) {
      items.push({
        id: toolTabId("browser"),
        kind: "tool",
        tool: "browser",
        label: "Browser",
        tooltip: "Agent browser (B, ⇧⌘B)",
        ...(agentBrowser?.tabs.length ? { badge: agentBrowser.tabs.length } : {}),
      });
    }
    for (const tab of storedOpenTabs) {
      if (isDraftTab(tab)) {
        const custom = draftTargets[tab];
        items.push({
          id: tab,
          kind: "draft",
          label: custom?.brief ? "Dispatch brief" : "New agent",
          tooltip: custom?.brief ? "Review and dispatch brief to a new agent" : "New agent in this workspace",
        });
      }
    }
    return items;
  }, [agent, wsAgents, hqProject, tiledHQ, hqWorkers.length, agentWorkspace?.branch, stateOfAgent, allForks, storedOpenTabs, agentHasRealWorkspace, agentBrowser?.tabs.length, draftTargets]);

  const workspaceTabIds = useMemo(() => workspaceTabs.map((t) => t.id), [workspaceTabs]);
  const rawLayout = useWorkspaceLayout(tilingWsKey, primaryTabId, workspaceTabIds);
  const [pendingDispatched, setPendingDispatched] = useState<TabId[]>([]);
  useEffect(() => {
    if (!pendingDispatched.length) return;
    const live = new Set(wsAgents.map((a) => agentTabId(a.id)));
    if (pendingDispatched.some((t) => live.has(t))) {
      setPendingDispatched((prev) => prev.filter((t) => !live.has(t)));
    }
  }, [wsAgents, pendingDispatched]);

  // Reconcile layout against live workspace tabs: drop stale tabs, surface newly available ones without stealing focus,
  // and keep open draft/fork/just-dispatched tabs intact.
  const activeLayout = useMemo<WorkspaceLayout | null>(() => {
    if (!rawLayout || !primaryTabId) return null;
    const keepOpen = new Set<TabId>(pendingDispatched);
    const wsAgentIds = new Set(wsAgents.map((a) => a.id));
    for (const tab of allOpenTabs(rawLayout.root)) {
      const parsed = parseTabId(tab);
      if (parsed?.kind === "draft") keepOpen.add(tab);
      else if (parsed?.kind === "fork" && wsAgentIds.has(parsed.agentId)) keepOpen.add(tab);
    }
    return reconcileLayout(rawLayout, workspaceTabIds, primaryTabId, keepOpen);
  }, [rawLayout, primaryTabId, workspaceTabIds, wsAgents, pendingDispatched]);

  // Persist reconciliation when a stored layout was pruned or had newly-arrived workspace tabs surfaced.
  useEffect(() => {
    if (tilingWsKey && rawLayout && activeLayout && activeLayout !== rawLayout) {
      setWorkspaceLayout(tilingWsKey, activeLayout);
    }
  }, [tilingWsKey, rawLayout, activeLayout]);

  const activePaneCount = activeLayout ? allPanes(activeLayout.root).length : 0;
  const focusedTabId = activeLayout ? activeTabInFocusedPane(activeLayout) : null;
  const focusedParsed = focusedTabId ? parseTabId(focusedTabId) : null;
  const focusedFork =
    tiledActive && focusedParsed?.kind === "fork"
      ? { agent: focusedParsed.agentId, id: focusedParsed.forkId }
      : null;
  const effectiveShownSubagent =
    tiledActive && focusedParsed?.kind === "subagent"
      ? focusedParsed.subagentId
      : selection?.type === "agent"
        ? selection.subagent
        : undefined;

  // Which tools are currently visible in any rendered tile (drives ⌘K entries and shortcuts).
  const visibleTabs = useMemo(() => {
    if (!tiledActive || !activeLayout) return new Set<TabId>();
    if (maximizedPaneId) {
      const max = findPane(activeLayout.root, maximizedPaneId);
      return max ? new Set([max.active]) : new Set<TabId>();
    }
    return new Set(allPanes(activeLayout.root).map((p) => p.active));
  }, [tiledActive, activeLayout, maximizedPaneId]);
  const codeShown = tiledActive && visibleTabs.has(toolTabId("files"));
  const terminalShown = tiledActive && visibleTabs.has(toolTabId("terminal"));
  const browserShown = tiledActive && visibleTabs.has(toolTabId("browser"));
  const shownTool: ToolKind | null = codeShown
    ? "files"
    : terminalShown
      ? "terminal"
      : browserShown
        ? "browser"
        : null;

  // When selection switches via CrewSide / CrewMap / HQ rail / J-K / ⌘K, focus or open that agent/subagent tab in its workspace layout.
  // Only react to actual navigation changes (never workspaceTabIds updates or mode toggles), so clicking Roster / Files / Terminal / Browser
  // or any other tab in a pane stays on that tab just like an agent tab.
  const selId = selection?.type === "agent" ? selection.id : undefined;
  const selSub = selection?.type === "agent" ? selection.subagent : undefined;
  const workspaceTabIdsRef = useRef(workspaceTabIds);
  workspaceTabIdsRef.current = workspaceTabIds;
  const lastSyncedByWsRef = useRef<Map<string, string>>(new Map());
  useEffect(() => {
    if (!tiledActive || !tilingWsKey || !primaryTabId || !selId) return;
    if (tiledHQ && hqSelection.id && hqSelection.id !== selId && pendingDispatched.includes(agentTabId(hqSelection.id))) return;
    const navSel = `${selId}|${selSub ?? ""}`;
    const prevSel = lastSyncedByWsRef.current.get(tilingWsKey);
    if (prevSel === navSel) return;
    const firstSync = prevSel === undefined;
    lastSyncedByWsRef.current.set(tilingWsKey, navSel);
    const tabs = workspaceTabIdsRef.current;
    const desired = selSub ? subagentTabId(selId, selSub) : agentTabId(selId);
    const current = getWorkspaceLayout(tilingWsKey, primaryTabId, tabs);
    const focused = activeTabInFocusedPane(current);
    const focusedP = parseTabId(focused);
    // Keep the user's active tab on initial mount of a saved layout (reload / mode switch), when already viewing
    // a fork of this agent, or when viewing a tool/draft/roster split beside this visible agent.
    if (!selSub && focusedP) {
      if (firstSync && hasStoredWorkspaceLayout(tilingWsKey) && (focusedP.kind === "tool" || focusedP.kind === "draft" || focusedP.kind === "roster")) return;
      if (focusedP.kind === "fork" && focusedP.agentId === selId) return;
      if ((focusedP.kind === "tool" || focusedP.kind === "draft" || focusedP.kind === "roster") && allPanes(current.root).some((p) => p.active === desired)) return;
    }
    if (focused !== desired) {
      openWorkspaceTab(tilingWsKey, primaryTabId, desired, "active", tabs);
    }
  }, [tiledActive, tiledHQ, tilingWsKey, primaryTabId, selId, selSub, hqSelection.id, pendingDispatched]);

  // Open a fork tab in its agent's workspace layout (reopening it on the server if closed).
  const openForkTab = useCallback(
    (targetAgentId: string, forkId: string) => {
      const target = agents.find((a) => a.id === targetAgentId);
      if (!target) return;
      const key = wsKeyOfAgent(target);
      const fallback = agentTabId(target.id);
      if (forkId !== "draft") {
        const rows = allForks.get(forkAgentKey(target.host, daemonAgentId(target))) ?? [];
        const existing = rows.find((f) => f.id === forkId);
        if (existing?.closedAt) {
          void reopenFork(forkId)
            .then(patchFork)
            .catch((e) => setNotice(errorMessage(e)));
        }
      }
      openWorkspaceTab(
        key,
        fallback,
        forkTabId(target.id, forkId),
        "fork",
        key === tilingWsKey ? workspaceTabIds : undefined,
      );
    },
    [agents, wsKeyOfAgent, allForks, tilingWsKey, workspaceTabIds],
  );

  const focusAgentTab = useCallback(
    (targetAgentId: string) => {
      const target = agents.find((a) => a.id === targetAgentId);
      if (!target) return;
      const key = wsKeyOfAgent(target);
      if (!hasStoredWorkspaceLayout(key) && key !== tilingWsKey) return;
      openWorkspaceTab(
        key,
        agentTabId(target.id),
        agentTabId(target.id),
        "active",
        key === tilingWsKey ? workspaceTabIds : undefined,
      );
    },
    [agents, wsKeyOfAgent, tilingWsKey, workspaceTabIds],
  );

  // Keep a ref for event listeners (FILES_ASK_EVENT, shortcuts, browser auto-open).
  const tilingRef = useRef({
    tiled: tiledActive,
    tiledHQ,
    agentOpen: false,
    wsKey: tilingWsKey,
    primaryTab: primaryTabId,
    initialTabs: workspaceTabIds,
    agentId: agent?.id,
    codeShown,
    terminalShown,
    browserShown,
    shownTool,
    hasWorkspace: agentHasRealWorkspace,
  });
  Object.assign(tilingRef.current, {
    tiled: tiledActive,
    tiledHQ,
    agentOpen: !!agent,
    wsKey: tilingWsKey,
    primaryTab: primaryTabId,
    initialTabs: workspaceTabIds,
    agentId: agent?.id,
    codeShown,
    terminalShown,
    browserShown,
    shownTool,
    hasWorkspace: agentHasRealWorkspace,
  });
  const hqCmdRef = useRef<{ spawn?: () => void; clear?: () => void }>({});

  // A file link, or ⇧⌘G's branch changes, for a workspace: opens/focuses the Files tile in the workspace layout (Command or HQ).
  useEffect(() => {
    const ask = (event: Event) => {
      if (!macApp()) return;
      const now = tilingRef.current;
      if (!now.agentOpen || !now.wsKey || !now.primaryTab)
        return setNotice("Open one of its agents to see the workspace’s files.");
      if (!(event as CustomEvent<FilesAsk>).detail) return;
      openWorkspaceTab(now.wsKey, now.primaryTab, toolTabId("files"), "tool", now.initialTabs);
      if (!routing.current.hqShown) postAppMenu("command");
    };
    window.addEventListener(FILES_ASK_EVENT, ask);
    return () => window.removeEventListener(FILES_ASK_EVENT, ask);
  }, []);

  const toggleBrowser = () =>
    tilingWsKey && primaryTabId && toggleWorkspaceTool(tilingWsKey, primaryTabId, "browser", workspaceTabIds);
  const toggleTerminal = () =>
    tilingWsKey && primaryTabId && toggleWorkspaceTool(tilingWsKey, primaryTabId, "terminal", workspaceTabIds);
  const toggleCode = () =>
    tilingWsKey && primaryTabId && toggleWorkspaceTool(tilingWsKey, primaryTabId, "files", workspaceTabIds);

  // ⇧⌘F, ⇧⌘T, ⇧⌘B, ⌥⌘B, ⌘E/⇧⌘E, and ⇧⌘D (from anywhere, including the macOS app's View menu).
  useEffect(() => {
    const show = (tool: ToolKind) => {
      const now = tilingRef.current;
      if (tool !== "files" && !macApp())
        return setNotice(`The ${tool} beside a conversation is the macOS app’s.`);
      if (!now.agentOpen || !now.wsKey || !now.primaryTab)
        return setNotice(`Open an agent to show its ${tool}.`);
      if ((tool === "files" || tool === "terminal") && !now.hasWorkspace)
        return setNotice(`This agent has no workspace for ${tool}.`);
      if (macApp() && !routing.current.hqShown) postAppMenu("command");
      openWorkspaceTab(now.wsKey, now.primaryTab, toolTabId(tool), "tool", now.initialTabs);
      // Already shown: give it the keyboard (a new one takes it as it's placed).
      if (tool === "terminal" && now.terminalShown) focusEditor();
      if (tool === "browser" && now.browserShown) browserDo("focus");
      if (tool === "files" && now.codeShown)
        (document.querySelector(".files-view .cm-content") as HTMLElement | null)?.focus();
    };
    const offFiles = onAppCommand("tools-files", () => show("files"));
    const offTerminal = onAppCommand("tools-terminal", () => show("terminal"));
    const offBrowser = onAppCommand("tools-browser", () => show("browser"));
    // ⌥⌘B: hides all visible tool splits (or brings back the last tool used for this workspace).
    const offToggle = onAppCommand("tools-toggle", () => {
      const now = tilingRef.current;
      if (!now.agentOpen || !now.wsKey || !now.primaryTab)
        return setNotice("Open an agent to show its tools.");
      if (macApp() && !routing.current.hqShown) postAppMenu("command");
      toggleWorkspaceTools(now.wsKey, now.primaryTab, now.initialTabs);
    });
    const syncSelectionForTab = (tabId: TabId) => {
      const nextTab = parseTabId(tabId);
      const cur = selected.current;
      const inHQ = routing.current.hqShown;
      const applySel = (next: { id: string; subagent?: string }) => {
        if (inHQ) setHQSelection({ id: next.id, subagent: next.subagent });
        else setSelection({ type: "agent", id: next.id, ...(next.subagent ? { subagent: next.subagent } : {}) });
      };
      if (nextTab?.kind === "agent") {
        if (cur?.type !== "agent" || cur.id !== nextTab.agentId || cur.subagent) {
          applySel({ id: nextTab.agentId });
        }
      } else if (nextTab?.kind === "subagent") {
        if (cur?.type !== "agent" || cur.id !== nextTab.agentId || cur.subagent !== nextTab.subagentId) {
          applySel({ id: nextTab.agentId, subagent: nextTab.subagentId });
        }
      } else if (nextTab?.kind === "fork") {
        if (cur?.type !== "agent" || cur.id !== nextTab.agentId || cur.subagent) {
          applySel({ id: nextTab.agentId });
        }
      }
    };
    const cycleTab = (delta: 1 | -1) => {
      const now = tilingRef.current;
      if (!now.tiled || !now.wsKey || !now.primaryTab || modalOpen()) return;
      const next = cycleWorkspaceTab(now.wsKey, now.primaryTab, delta, now.initialTabs);
      const active = activeTabInFocusedPane(next);
      syncSelectionForTab(active);
      // If rotation focused an already-mounted split Terminal/Browser pane, give it the keyboard.
      if (active === toolTabId("terminal") && now.terminalShown) focusEditor();
      if (active === toolTabId("browser") && now.browserShown) browserDo("focus");
    };
    const offNextTab = onAppCommand("workspace-next-tab", () => cycleTab(1));
    const offPrevTab = onAppCommand("workspace-prev-tab", () => cycleTab(-1));
    const offHQRoster = onAppCommand("hq-roster", () => {
      const now = tilingRef.current;
      if (!now.tiledHQ || !now.wsKey || !now.primaryTab) return;
      openWorkspaceTab(now.wsKey, now.primaryTab, rosterTabId(), "active", now.initialTabs);
    });
    const offHQNew = onAppCommand("hq-new", () => {
      hqCmdRef.current.spawn?.();
    });
    const offHQClear = onAppCommand("hq-clear", () => {
      hqCmdRef.current.clear?.();
    });
    const offComposer = onAppCommand("focus-composer", () => {
      const now = tilingRef.current;
      if (macApp() && now.agentOpen && !routing.current.hqShown) postAppMenu("command");
      if (now.agentOpen && now.wsKey && now.primaryTab && !focusComposer()) {
        openWorkspaceTab(now.wsKey, now.primaryTab, now.primaryTab, "active", now.initialTabs);
      }
      // Once the conversation is drawn (it may have been on another tab).
      requestAnimationFrame(() =>
        requestAnimationFrame(() => focusComposer() || setNotice("No message box is open.")),
      );
    });
    // In a browser (the app's View menu takes them first): ⇧⌘D and ⌘E/⇧⌘E, in a field too.
    const key = (e: KeyboardEvent) => {
      if (macApp() || e.defaultPrevented || !e.metaKey || e.altKey || e.ctrlKey) return;
      const k = e.key.toLowerCase();
      if (k === "d" && e.shiftKey) {
        e.preventDefault();
        runAppCommand("focus-composer");
      } else if (k === "e" && !modalOpen() && tilingRef.current.tiled) {
        e.preventDefault();
        runAppCommand(e.shiftKey ? "workspace-prev-tab" : "workspace-next-tab");
      }
    };
    window.addEventListener("keydown", key);
    return () => {
      offFiles();
      offTerminal();
      offBrowser();
      offToggle();
      offNextTab();
      offPrevTab();
      offHQRoster();
      offHQNew();
      offHQClear();
      offComposer();
      window.removeEventListener("keydown", key);
    };
  }, []);
  // B and F, outside a text field: toggle Browser or Files in the workspace layout (Command and HQ).
  const boardKeys = useRef({ tiled: tiledActive, mac: macApp(), hasWorkspace: agentHasRealWorkspace, toggleBrowser, toggleCode });
  Object.assign(boardKeys.current, { tiled: tiledActive, mac: macApp(), hasWorkspace: agentHasRealWorkspace, toggleBrowser, toggleCode });
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const now = boardKeys.current;
      const k = e.key.toLowerCase();
      if ((k !== "b" && k !== "f") || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat || e.defaultPrevented) return;
      if (!now.tiled || modalOpen() || isTyping(e.target as HTMLElement | null)) return;
      // The files' own keys (the tree's, T…) stay theirs while they have the keyboard.
      if ((e.target as HTMLElement | null)?.closest?.(".crew-files")) return;
      if (k === "b" && !now.mac) return;
      if (k === "f" && !now.hasWorkspace) return;
      e.preventDefault();
      if (k === "b") now.toggleBrowser();
      else now.toggleCode();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  // An agent opened a tab with its browser tools: the open agent's shows it (Settings → Browser); another's says so,
  // once in a while.
  const browserWatch = useRef({
    agents,
    open: crewBrowsing ? agent : undefined,
    wsKey: tilingWsKey,
    primaryTab: primaryTabId,
    initialTabs: workspaceTabIds,
    codeShown,
    terminalShown,
    said: new Map<string, number>(),
  });
  Object.assign(browserWatch.current, {
    agents,
    open: crewBrowsing ? agent : undefined,
    wsKey: tilingWsKey,
    primaryTab: primaryTabId,
    initialTabs: workspaceTabIds,
    codeShown,
    terminalShown,
  });
  useEffect(
    () =>
      onBrowserEvent((event) => {
        if (event.type !== "opened") return;
        const now = browserWatch.current;
        const opener = now.agents.find((a) => (a.host || "local") === event.host && daemonAgentId(a) === event.agent);
        if (!opener) return;
        if (now.open?.id === opener.id && now.wsKey && now.primaryTab) {
          // While Files or Terminal shows, the Browser chip counts the tab instead of taking their place.
          if (!browserFollowsSetting() || now.terminalShown || now.codeShown) return;
          browserDo("select", { tab: event.tab });
          openWorkspaceTab(now.wsKey, now.primaryTab, toolTabId("browser"), "tool", now.initialTabs);
          return;
        }
        if (Date.now() - (now.said.get(opener.id) ?? 0) < 30000) return;
        now.said.set(opener.id, Date.now());
        setNotice(`${agentName(opener)} opened a page in its browser.`);
      }),
    [],
  );
  // A Diagonal workspace's own app (`bin/worktree status`'s URL): opened by itself in the open agent's browser while that
  // has no tab, once an agent and address (`browser/workspaceUrl.ts`).
  const worktreeUrl = useWorkspaceUrl(
    agentWorkspace ? { id: agentWorkspace.workspaceId, ...(agentWorkspace.host ? { host: agentWorkspace.host } : {}), ...(agentWorkspace.repo ? { repo: agentWorkspace.repo } : {}) } : undefined,
    crewBrowsing,
  );
  const agentTabs = agentBrowser?.tabs.length ?? 0;
  const browsersKnown = browserStateKnown();
  useEffect(() => {
    if (!crewBrowsing || !agent || !worktreeUrl || agentTabs > 0 || !browserStateKnown()) return;
    const host = agent.host || "local";
    const id = daemonAgentId(agent);
    if (!takeWorktreeOpen(browserKey(agent.host, id), worktreeUrl)) return;
    browserDo("open", { host, agent: id, ...(agent.workspaceId ? { workspace: agent.workspaceId } : {}), url: worktreeUrl });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [crewBrowsing, agent?.id, worktreeUrl, agentTabs, browsersKnown]);
  // An open subagent conversation; gone (archived) falls back to the agent's.
  const subagent = selection?.subagent
    ? agent?.subagents?.find((s) => s.id === selection.subagent)
    : undefined;
  const workspace =
    selection?.type === "workspace"
      ? listedWorkspaces.find((w) => workspaceKey(w) === selection.id)
      : undefined;
  const project =
    selection?.type === "project"
      ? projects.find((p) => projectKey(p) === selection.id)
      : undefined;
  // Nothing is open: Crew shows its map alone, and the session panel isn't shown beside the other tabs.
  const detailEmpty = !addingProject && !dispatchTarget && !agent && !workspace && !project;
  // In the macOS app what is open (an agent, a workspace, a project, New agent, Add project) is the Command tab's only
  // (the user's call): Crew, GitHub and Activity take the full width, with no session panel or drawer beside them.
  const panelAbsent = hqShown || crewShown || detailEmpty || macApp();
  // So opening something from another tab (a node, J/K, ⌘K, a notification, New agent ⌘N) moves to the Command tab.
  const openKey = !commandSelection && !commandDraft && !commandAdding
    ? ""
    : JSON.stringify([commandSelection, commandDraft ? "dispatch" : "", commandAdding ? "add" : ""]);
  const opened = useRef(openKey);
  useEffect(() => {
    if (openKey === opened.current) return;
    opened.current = openKey;
    if (macApp() && openKey && appMode !== "command" && appMode !== "hq") postAppMenu("command");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openKey]);
  // The open project's repository on GitHub, for G: its workspaces' remote.
  const projectRepo = project
    ? listedWorkspaces.find(
        (w) =>
          w.repo &&
          w.projectId === project.projectId &&
          (w.host ?? "") === (project.host ?? ""),
      )?.repo
    : undefined;
  // The open agent's or workspace's PR and Linear issue, for G and L (the
  // same ones the session header's chips link to).
  const linkWorkspace = agent ? workspaceOf(agent) : workspace;
  const linkPr = usePullRequest(linkWorkspace ?? undefined);
  const issueKey =
    (agent || workspace) && integrations.linear
      ? linearKey({
          branch: linkWorkspace?.branch || agent?.branch,
          prTitle: linkPr?.title,
          prBody: linkPr?.body,
          agentTitle: agent?.name,
        })
      : null;
  const linearSlugSetting = useLinearWorkspace();
  const linearIssue = useLinearIssue(issueKey);
  const issueUrl = issueKey
    ? (linearSlugSetting && linearUrl(linearSlugSetting, issueKey)) ||
      linearIssue?.url ||
      null
    : null;
  // One detail view at a time: the selection is the active detail.
  const activeTarget = selection;
  const activeKey = addingProject
    ? "add-project"
    : dispatchTarget
    ? "new-agent"
    : activeTarget
      ? `${activeTarget.type}:${activeTarget.id}`
      : null;
  const detailLabel = (target: NonNullable<Selection>) => {
    if (target.type === "agent") {
      const row = agents.find((a) => a.id === target.id);
      return row ? agentName(row) : "Agent unavailable";
    }
    if (target.type === "workspace")
      return placeText(
        listedWorkspaces.find((w) => workspaceKey(w) === target.id)?.name,
        "Workspace",
      );
    return placeText(
      projects.find((p) => projectKey(p) === target.id)?.name,
      "Project",
    );
  };

  /** Where a new agent starts when nothing names a place: the selection's workspace, else its project. */
  const contextTarget = useCallback(
    (): DispatchTarget => {
      const a =
        selection?.type === "agent"
          ? agents.find((x) => x.id === selection.id)
          : undefined;
      const ws = a ? workspaceOf(a) : workspace;
      if (ws && realWorkspaceIds.has(workspaceKey(ws)))
        return { workspaceId: workspaceKey(ws) };
      const p = a
        ? projectOf(a)
        : project ||
          projects.find((x) => x.name === ws?.project && ws && sameHost(x, ws));
      return p ? { projectId: projectKey(p) } : {};
    },
    [
      selection,
      agents,
      workspaceOf,
      projectOf,
      workspace,
      project,
      projects,
      realWorkspaceIds,
    ],
  );
  /** New agent: in what is open's place (Crew's drawer, or the session panel beside the other tabs). */
  const openDispatch = useCallback(
    (target?: DispatchTarget) => {
      if (routing.current.hqShown) showMode("command");
      setDispatchRevision((revision) => revision + 1);
      setAddingProject(false);
      setFocusRevision((revision) => revision + 1);
      setDispatchTarget(target ?? contextTarget());
    },
    [contextTarget],
  );
  // Open a New agent tab directly inside a workspace pane without replacing the tiling canvas.
  const draftSeqRef = useRef(0);
  const openWorkspaceDraft = useCallback(
    (paneId?: string, splitRight?: boolean, target?: DispatchTarget) => {
      if (!tilingWsKey || !primaryTabId) {
        openDispatch(target);
        return;
      }
      const tab = draftTabId(`${Date.now().toString(36)}-${++draftSeqRef.current}`);
      if (target) {
        setDraftTargets((prev) => ({ ...prev, [tab]: target }));
      }
      if (paneId) {
        openWorkspaceTabInPane(tilingWsKey, primaryTabId, paneId, tab, splitRight ? "right" : "center", workspaceTabIdsRef.current);
      } else {
        openWorkspaceTab(tilingWsKey, primaryTabId, tab, splitRight ? "side" : "active", workspaceTabIdsRef.current);
      }
    },
    [tilingWsKey, primaryTabId, openDispatch],
  );
  // The Activity tab's filter and selected item, for ⌘K's entries for them.
  const [activityView, setActivityView] = useState<ActivityViewState | undefined>();
  const showActivity = appTabs(integrations).activity;
  // The GitHub tab's place and open PR, for ⌘K's entries for them.
  const [githubView, setGithubView] = useState<GithubViewState | undefined>();
  // The workspace whose files and changes the Files tab shows: the selected one, or the selected agent's.
  const githubWorkspace = useMemo<SelectedWorkspace | undefined>(() => {
    const a = selection?.type === "agent" ? agents.find((x) => x.id === selection.id) : undefined;
    const ws = a ? workspaceOf(a) : workspace;
    if (!ws || !realWorkspaceIds.has(workspaceKey(ws))) return undefined;
    return {
      id: ws.workspaceId,
      ...(ws.host ? { host: ws.host } : {}),
      name: placeText(ws.name, "Workspace"),
      branch: ws.branch,
      pr: ws.pr ? { number: ws.pr.number, url: ws.pr.url, title: ws.pr.title } : ws.pr,
    };
  }, [selection, agents, workspaceOf, workspace, realWorkspaceIds]);
  // What the macOS app hears of the map’s place: the fleet is in, and where the place is.
  useMapBridge(!loading, worldFrame);
  // The Paseo workspaces with a PR's branch checked out (the PR view's Open Paseo agent).
  const paseoFor = useCallback(
    (pr: PrHead) =>
      paseoMatches(
        pr,
        listedWorkspaces.filter((w) => realWorkspaceIds.has(workspaceKey(w))),
        (w) => agentsAt(workspaceKey(w)),
        hosts,
      ),
    [listedWorkspaces, realWorkspaceIds, agentsAt, hosts],
  );
  // Its most recent agent (else the workspace) in the panel, on the map.
  const openPaseo = useCallback(
    (m: PaseoMatch) => {
      choose(m.agent ? { type: "agent", id: m.agent.id } : { type: "workspace", id: workspaceKey(m.workspace) });
      if (!m.agent?.hq) postAppMenu("command");
    },
    [choose],
  );
  // The PR view's Open in agent: New agent on the pull request (its worktree), the host chosen there.
  const openPrInAgent = useCallback(
    (pr: { repo: string; number: number; title?: string; url?: string; headRef?: string }) => {
      openDispatch({
        pr: {
          repo: pr.repo,
          number: pr.number,
          ...(pr.title ? { title: pr.title } : {}),
          ...(pr.url ? { url: pr.url } : {}),
          ...(pr.headRef ? { head: pr.headRef } : {}),
        },
      });
      postAppMenu("command");
    },
    [openDispatch],
  );
  // What is open, for the screen capture send panel, which opens there (capture/appCapture.ts).
  useEffect(() => {
    if (macApp()) rememberOpenPlace(selection ? { type: selection.type, id: selection.id } : null);
  }, [selection?.type, selection?.id]);
  // The screen capture send panel's asks (capture/appCapture.ts): the conversation it sent to, or New agent (in a
  // workspace, or a new workspace of a project) with the capture as its first message.
  useEffect(
    () =>
      onAppCapture((c) => {
        if ("open" in c) {
          choose({ type: "agent", id: c.open });
          if (!routing.current.leads.some((l) => l.agent.id === c.open)) postAppMenu("command");
          return;
        }
        prepareCaptureDraft(c.capture, c.message ?? "", c.newAgent.host, c.images, c.transcript !== false).then(
          () => {
            const place = c.newAgent;
            openDispatch(
              "workspaceId" in place
                ? { workspaceId: workspaceKey(place) }
                : { projectId: projectKey(place), ...(place.isolation ? { isolation: place.isolation } : {}) },
            );
            postAppMenu("command");
          },
          (error) => setNotice(`Couldn’t open the capture in New agent: ${errorMessage(error) || "the request failed."}`),
        );
      }),
    [choose, openDispatch],
  );
  // The workspace's changes: the Files tab's Branch view, beside the open agent's conversation.
  const showWorkspaceChanges = useCallback(() => {
    if (githubWorkspace) askFilesTab({ workspace: githubWorkspace.id, ...(githubWorkspace.host ? { host: githubWorkspace.host } : {}), side: "branch" });
  }, [githubWorkspace]);
  // ⇧⌘G (the macOS app's View → Show Branch Changes, from anywhere; in a browser, the page's own key):
  // the selected workspace's, or agent's, branch changes in the Files tab.
  const branchChanges = useRef(() => {});
  branchChanges.current = () => {
    if (!githubWorkspace) setNotice("Select a workspace or agent to see its branch's changes.");
    else if (!macApp()) setNotice("The Files tab, where changes show, is the macOS app’s.");
    else showWorkspaceChanges();
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // In the macOS app the View menu takes the key first.
      if (macApp() || !isBranchChangesShortcut(e) || e.defaultPrevented) return;
      e.preventDefault();
      branchChanges.current();
    };
    window.addEventListener("keydown", key);
    const offCommand = onAppCommand("branch-changes", () => branchChanges.current());
    return () => {
      window.removeEventListener("keydown", key);
      offCommand();
    };
  }, []);
  // GitHub, Activity and Settings share one text size (⌘+ ⌘− ⌘0, `pageText.ts`).
  const pageShown =
    settingsShown ||
    (appMode === "github" && integrations.github) ||
    (appMode === "activity" && showActivity);
  usePageTextKeys(pageShown);
  // ⌘R: the shown page's own refresh (`pageRefresh.ts`), never a reload of the web page.
  useEffect(() => installPageRefresh(), []);
  const appUpdate = useAppUpdate();

  // Cmd+N, and the native app's File > Dispatch Agent… (which takes the key
  // before WebKit), open the Dispatch Agent flow for the current selection
  // from any focus. An open dispatch keeps its draft; the archive dialog
  // stays modal.
  const newAgent = useRef(() => {});
  newAgent.current = () => {
    if (confirming) return;
    openDispatch();
  };
  useEffect(() => {
    const offKey = installDispatchShortcut(window, () => newAgent.current());
    const offMenu = native
      ? nativeEvents((event) => {
          if (event.type === "menu" && event.action === "dispatch")
            newAgent.current();
        })
      : undefined;
    return () => {
      offKey();
      offMenu?.();
    };
  }, []);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      // Chrome autofill dispatches keydown events without a key.
      if (!e.key) return;
      const editing = target.matches("input,textarea,select,[contenteditable]");
      if (confirming) {
        if (e.key === "Escape") {
          setArchiveWorkspace(null);
          setRemoveProject(null);
        }
        return;
      }
      const layerOpen = () =>
        [...document.querySelectorAll(".popover-menu, .autocomplete, .lightbox, .inline-confirm")].some((layer) => !layer.closest("[inert]"));
      // On Crew, and in the conversation beside the other tabs, Escape in a field (the message box, the filter, New
      // agent's form) only leaves the field; the next Escape closes what is open.
      if (
        e.key === "Escape" &&
        editing &&
        !e.defaultPrevented &&
        !e.metaKey && !e.ctrlKey && !e.altKey &&
        (crewShown ? target.closest(".crew-map") : target.closest(".crew-detail")) &&
        !modalOpen() &&
        !layerOpen()
      ) {
        e.preventDefault();
        target.blur();
        return;
      }
      // On Crew, Escape closes what is open beside the map (a subagent goes back to its agent first), once menus,
      // pickers and previews in it have closed.
      if (
        crewShown &&
        e.key === "Escape" &&
        !e.defaultPrevented &&
        !e.metaKey && !e.ctrlKey && !e.altKey &&
        (selection || dispatchTarget || addingProject) &&
        (target === document.body || target.closest(".crew-map")) &&
        !modalOpen() &&
        !layerOpen()
      ) {
        // Restoring a maximized tile takes precedence over leaving the conversation.
        if (tiledCommand && tilingWsKey && maximizedPaneId) {
          e.preventDefault();
          setMaximizedPane(tilingWsKey, null);
          return;
        }
        // The macOS app’s Command tab stays open. Esc only leaves a
        // subagent for its agent, and New agent or Add project unstarted, back to what was open.
        if (crewPlace === "conversation" && !selection?.subagent && !dispatchTarget && !addingProject) return;
        e.preventDefault();
        if (selection?.subagent) return select({ ...selection, subagent: undefined });
        if (crewPlace === "conversation") {
          setDispatchTarget(null);
          setAddingProject(false);
          return;
        }
        setDispatchTarget(null);
        setAddingProject(false);
        select(null);
        return;
      }
      if (editing || e.metaKey || e.ctrlKey || e.altKey) return;
      // Escape leaves a new agent (or project) unstarted, back to what was open.
      if (addingProject && e.key === "Escape") {
        setAddingProject(false);
        return;
      }
      if (dispatchTarget && e.key === "Escape") {
        setDispatchTarget(null);
        return;
      }
      // Buttons, links and toggles keep their own Enter/Space behaviour.
      if (
        e.key === "Enter" &&
        target.closest("button,a,summary,[role=button],[role=radio],[role=tab]")
      )
        return;
      const key = e.key.toLowerCase();
      if (e.key === "Escape") {
        // Escape closes the innermost layer first (menus, pickers, image
        // previews) before navigating back.
        if (
          [
            ...document.querySelectorAll(
              ".popover-menu, .autocomplete, .lightbox, .inline-confirm",
            ),
          ].some((layer) => !layer.closest("[inert]"))
        )
          return;
        // A subagent's conversation goes back to its agent's; an agent's
        // conversation stays open.
        if (selection?.subagent) select({ ...selection, subagent: undefined });
        else if (selection && selection.type !== "agent") select(null);
      } else if (key === "d") {
        e.preventDefault();
        openDispatch();
      } else if (key === "j" || e.key === "ArrowDown" || (e.key === "ArrowRight" && !e.shiftKey && crewShown)) {
        e.preventDefault();
        step(1);
      } else if (key === "k" || e.key === "ArrowUp" || (e.key === "ArrowLeft" && !e.shiftKey && crewShown)) {
        e.preventDefault();
        step(-1);
      } else if (key === "n") {
        e.preventDefault();
        nextAttention();
      } else if (key === "g" && linkPr) {
        e.preventDefault();
        openExternal(linkPr.url);
      } else if (key === "g" && projectRepo) {
        e.preventDefault();
        openExternal(projectRepo);
      } else if (key === "l" && issueKey) {
        e.preventDefault();
        if (issueUrl) openExternal(issueUrl);
        // Without a Linear workspace yet, the header chip asks for it.
        else document.querySelector<HTMLElement>("button.linear-chip")?.click();
      } else if (
        e.key === "Enter" ||
        (key === "r" && selection?.type === "agent")
      ) {
        if (focusComposer()) e.preventDefault();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [
    confirming,
    dispatchTarget,
    addingProject,
    selection,
    select,
    step,
    nextAttention,
    openDispatch,
    linkPr,
    projectRepo,
    issueKey,
    issueUrl,
    crewShown,
    appMode,
    settingsShown,
    tiledCommand,
    tilingWsKey,
    maximizedPaneId,
  ]);
  // A file dropped outside the session would otherwise make
  // the browser navigate away to open it.
  useEffect(() => {
    const keep = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
    };
    window.addEventListener("dragover", keep);
    window.addEventListener("drop", keep);
    return () => {
      window.removeEventListener("dragover", keep);
      window.removeEventListener("drop", keep);
    };
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  const respond = async (p: PendingPermission, allow: boolean) => {
    setBusy(true);
    try {
      await api(`agents/${p.agentId}/${allow ? "allow" : "deny"}`, {
        requestId: p.id,
        ...(p.host ? { host: p.host } : {}),
      });
      setPermissions((rows) => rows.filter((x) => x.id !== p.id));
      setNotice(allow ? `Approved ${p.name}` : `Denied ${p.name}`);
      await refresh();
    } catch (e) {
      soundEvent("actionFailed");
      setNotice(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  // Workspace archives run in the background (src/archives.ts): confirming
  // closes the dialog at once and the user carries on; the outcome arrives
  // as a toast. The same workspace is never archived twice at once.
  const archiveJobs = useArchiveJobs();
  const archiving = useMemo(
    () =>
      new Set(
        archiveJobs.filter((j) => j.status === "archiving").map((j) => j.key),
      ),
    [archiveJobs],
  );
  /** Confirm archiving a workspace. `keep` leaves the selection (archiving from Crew's map keeps what is open). */
  const openArchive = (w: Workspace, keep = false) => {
    if (isArchiving(workspaceKey(w))) return;
    if (!keep) select({ type: "workspace", id: workspaceKey(w) });
    setDispatchTarget(null);
    setArchiveWorkspace(w);
  };
  const confirmArchive = () => {
    if (!archiveWorkspace) return;
    startArchive(archiveWorkspace);
    setArchiveWorkspace(null);
  };
  // Removing a project archives its workspaces on the daemon, which can take
  // a while: the dialog closes at once and the outcome arrives as a notice.
  const openRemoveProject = (p: Project) => {
    if (removingProjects.has(projectKey(p))) return;
    select({ type: "project", id: projectKey(p) });
    setDispatchTarget(null);
    setRemoveProject(p);
  };
  const confirmRemoveProject = async () => {
    const p = removeProject;
    if (!p) return;
    setRemoveProject(null);
    const key = projectKey(p);
    const name = placeText(p.name, "Project");
    setRemovingProjects((s) => new Set(s).add(key));
    try {
      await api(`projects/${encodeURIComponent(p.projectId)}/remove`, {
        confirm: true,
        ...(p.host ? { host: p.host } : {}),
      });
      setProjects((previous) => previous.filter((x) => projectKey(x) !== key));
      setSelection((current) =>
        current?.type === "project" && current.id === key ? null : current,
      );
      setNotice(`Removed project ${name}. Its folder stays on disk.`);
    } catch (error) {
      soundEvent("actionFailed");
      setNotice(
        `Couldn’t remove ${name}: ${errorMessage(error) || "the request failed."}`,
      );
    } finally {
      setRemovingProjects((s) => {
        const next = new Set(s);
        next.delete(key);
        return next;
      });
    }
  };
  // Settle a finished archive with whatever is current now (the user may
  // have moved on, and the app may have re-rendered since it started).
  const settleArchive = useRef<(job: ArchiveJob) => void>(() => {});
  settleArchive.current = (job) => {
    if (job.status === "failed") {
      soundEvent("actionFailed");
      return;
    }
    setWorkspaces((previous) =>
      previous.filter((w) => workspaceKey(w) !== job.key),
    );
    // Leave the archived workspace (or one of its agents) only if it is
    // still what's open.
    const open = selected.current;
    const openAgent =
      open?.type === "agent" ? agents.find((a) => a.id === open.id) : null;
    const openWorkspace = openAgent ? workspaceOf(openAgent) : null;
    if (
      (open?.type === "workspace" && open.id === job.key) ||
      (openWorkspace && workspaceKey(openWorkspace) === job.key)
    )
      select(null);
    void refresh();
  };
  useEffect(() => onArchiveSettled((job) => settleArchive.current(job)), []);

  // Back (and Esc) lets what is open go: Crew's map, or the session panel closing beside the other tabs.
  const onBack = useCallback(() => select(null), [select]);
  const sounds = useSoundSettings();
  const radio = useMusic();
  const addProject = () => {
    if (hqShown) showMode("command");
    setAddingProject(true);
    setFocusRevision((revision) => revision + 1);
  };
  const availableProjects = projects.filter((p) => !p.stale && !removingProjects.has(projectKey(p))
    && !leads.some((l) => projectKey(l.project) === projectKey(p))
    && (!p.host || hosts.some((h) => h.serverId === p.host && h.status === "online" && h.state !== "offline")));
  const addHQ = online && !loading && availableProjects.length ? () => setHQAction({ kind: "add" }) : undefined;
  const showMap = () => {
    if (!macApp()) select(null);
    showMode("crew");
  };
  const hqLead = agent && hqProject ? leads.find((l) => l.agent.id === agent.id) : undefined;
  const [hqBusy, setHQBusy] = useState<string | null>(null);
  const openLeadFromRail = useCallback(
    (a: Agent) => {
      openLead(a.id);
      const p = projectOf(a);
      if (p) {
        const wsKey = `hq:${projectKey(p)}`;
        if (wsKey === tilingWsKey) {
          const tab = agentTabId(a.id);
          openWorkspaceTab(wsKey, tab, tab, "active", workspaceTabIdsRef.current);
        }
      }
    },
    [openLead, projectOf, tilingWsKey],
  );
  const spawnHQThread = useCallback(
    async (lead: Lead, paneId?: string, splitRight = false) => {
      if (!online || hqBusy) return;
      const pk = projectKey(lead.project);
      setHQBusy(pk);
      try {
        const res = await api<{ agentId?: string; warning?: string }>("hq", {
          projectId: lead.project.projectId,
          ...(lead.project.host ? { host: lead.project.host } : {}),
          spawn: true,
          from: daemonAgentId(lead.agent),
        });
        const nextId = res.agentId ? agentClientId(res.agentId, lead.project.host) : undefined;
        if (nextId) {
          const wsKey = `hq:${pk}`;
          const nextTab = agentTabId(nextId);
          setPendingDispatched((prev) => (prev.includes(nextTab) ? prev : [...prev, nextTab]));
          openLead(nextId);
          if (wsKey === tilingWsKey) {
            const tabs = [...workspaceTabIdsRef.current, nextTab];
            if (paneId) {
              openWorkspaceTabInPane(wsKey, agentTabId(lead.agent.id), paneId, nextTab, splitRight ? "right" : "center", tabs);
            } else {
              openWorkspaceTab(wsKey, agentTabId(lead.agent.id), nextTab, splitRight ? "side" : "active", tabs);
            }
          }
          await refresh();
          requestAnimationFrame(() => requestAnimationFrame(() => focusComposer()));
        }
        if (res.warning) setNotice(res.warning);
        else setNotice("Started a new HQ conversation");
      } catch (e) {
        soundEvent("actionFailed");
        setNotice(errorMessage(e) || "Couldn’t start a new HQ conversation.");
      } finally {
        setHQBusy(null);
      }
    },
    [online, hqBusy, tilingWsKey, openLead, refresh],
  );
  const clearHQThread = useCallback(
    async (lead: Lead) => {
      if (!online || hqBusy) return;
      const pk = projectKey(lead.project);
      setHQBusy(lead.agent.id);
      try {
        const res = await api<{ agentId?: string; warning?: string }>("hq", {
          projectId: lead.project.projectId,
          ...(lead.project.host ? { host: lead.project.host } : {}),
          replace: daemonAgentId(lead.agent),
          confirm: true,
          quick: true,
        });
        const nextId = res.agentId ? agentClientId(res.agentId, lead.project.host) : undefined;
        if (nextId) {
          const wsKey = `hq:${pk}`;
          const oldTab = agentTabId(lead.agent.id);
          const nextTab = agentTabId(nextId);
          setPendingDispatched((prev) => (prev.includes(nextTab) ? prev : [...prev, nextTab]));
          openLead(nextId);
          replaceWorkspaceTab(wsKey, oldTab, oldTab, nextTab, [...workspaceTabIdsRef.current, nextTab]);
          await refresh();
          requestAnimationFrame(() => requestAnimationFrame(() => focusComposer()));
        }
        if (res.warning) setNotice(res.warning);
        else setNotice("HQ conversation cleared and restarted");
      } catch (e) {
        soundEvent("actionFailed");
        setNotice(errorMessage(e) || "Couldn’t clear HQ conversation.");
      } finally {
        setHQBusy(null);
      }
    },
    [online, hqBusy, openLead, refresh],
  );
  const archiveHQThread = useCallback(
    async (lead: Lead) => {
      if (!online || hqBusy) return;
      const pk = projectKey(lead.project);
      const siblings = leads.filter((l) => projectKey(l.project) === pk && l.agent.id !== lead.agent.id);
      if (siblings.length === 0) {
        setHQAction({ kind: "remove", lead });
        return;
      }
      setHQBusy(lead.agent.id);
      try {
        await api<{ removed?: boolean }>("hq", {
          projectId: lead.project.projectId,
          ...(lead.project.host ? { host: lead.project.host } : {}),
          replace: daemonAgentId(lead.agent),
          remove: true,
          confirm: true,
        });
        const wsKey = `hq:${pk}`;
        const nextLead = siblings[0];
        const nextTab = agentTabId(nextLead.agent.id);
        closeWorkspaceTab(wsKey, nextTab, agentTabId(lead.agent.id), workspaceTabIdsRef.current);
        if (hqSelection.id === lead.agent.id) openLead(nextLead.agent.id);
        await refresh();
        setNotice("Archived HQ conversation");
      } catch (e) {
        soundEvent("actionFailed");
        setNotice(errorMessage(e) || "Couldn’t archive HQ conversation.");
      } finally {
        setHQBusy(null);
      }
    },
    [online, hqBusy, leads, hqSelection.id, openLead, refresh],
  );
  const hqDefaultDispatchTarget = useCallback(
    (brief?: { key: string; text: string }): DispatchTarget | undefined => {
      if (!hqProject) return undefined;
      // When HQ lives in a non-git hub repo and links git projects, default dispatch to the first linked git project.
      const linkedGit =
        hqProject.kind !== "git"
          ? hqMonitoredList.find((m) => !m.own && m.project.kind === "git")?.project
          : undefined;
      const targetProj = linkedGit ?? hqProject;
      return {
        projectId: projectKey(targetProj),
        isolation: targetProj.kind === "git" ? "worktree" : "local",
        ...(brief ? { brief } : {}),
      };
    },
    [hqProject, hqMonitoredList],
  );
  const openHQDispatch = useCallback(
    (brief?: { key: string; text: string }, splitRight = true) => {
      const target = hqDefaultDispatchTarget(brief);
      if (tiledHQ && target) {
        openWorkspaceDraft(undefined, splitRight, target);
      } else {
        openDispatch(target);
      }
    },
    [hqDefaultDispatchTarget, tiledHQ, openWorkspaceDraft, openDispatch],
  );
  const hqSessionFor = useCallback(
    (targetAgent: Agent): HQSession | undefined => {
      if (!targetAgent.hq) return undefined;
      const lead = leads.find((l) => l.agent.id === targetAgent.id);
      if (!lead) return undefined;
      const pk = projectKey(lead.project);
      const projectThreads = leads.filter((l) => projectKey(l.project) === pk).map((l) => l.agent);
      const labels = hqThreadLabel(targetAgent, lead.project, projectThreads);
      const canMutate = online && !targetAgent.stale;
      const idle = canMutate && !isWorking(targetAgent) && !permissionAgents.has(targetAgent.id);
      const busy = hqBusy === pk || hqBusy === targetAgent.id;
      const wsKey = `hq:${pk}`;
      const pTab = agentTabId(targetAgent.id);
      return {
        project: lead.project,
        others: hqWorkers,
        pulse: lead.pulse,
        linkedCount: Math.max(0, hqMonitoredList.length - 1),
        threadCount: projectThreads.length,
        labels,
        busy,
        status: sessionStatus,
        open: (id) => choose({ type: "agent", id }),
        openRoster: () =>
          openWorkspaceTab(wsKey, pTab, rosterTabId(), "active", workspaceTabIdsRef.current),
        edit: canMutate ? () => setHQAction({ kind: "edit", lead }) : undefined,
        spawn: canMutate ? () => void spawnHQThread(lead) : undefined,
        reportReply: setHQReply,
        ...(idle
          ? {
              clear: () => void clearHQThread(lead),
              reset: () => setHQAction({ kind: "reset", lead }),
              ...(projectThreads.length > 1
                ? { archiveThread: () => void archiveHQThread(lead) }
                : { remove: () => setHQAction({ kind: "remove", lead }) }),
              canDispatchLatest: Boolean(hqReply?.id === targetAgent.id && hqReply.text),
              dispatch: (brief?: { key: string; text: string }) => {
                const chosen =
                  brief ??
                  (hqReply?.id === targetAgent.id && hqReply.text
                    ? { key: hqReply.key, text: hqReply.text }
                    : undefined);
                openHQDispatch(chosen, true);
              },
            }
          : {}),
      };
    },
    [
      leads,
      online,
      permissionAgents,
      hqBusy,
      hqWorkers,
      hqMonitoredList.length,
      sessionStatus,
      choose,
      spawnHQThread,
      clearHQThread,
      archiveHQThread,
      hqReply,
      openHQDispatch,
    ],
  );
  const hq: HQSession | undefined =
    agent && hqProject && !subagent ? hqSessionFor(agent) : undefined;
  hqCmdRef.current = { spawn: hq?.spawn, clear: hq?.clear };
  // The command palette (Cmd+K): what the app's keys and buttons do, for
  // what is open now, then (found by searching) every agent and place.
  const archivable =
    linkWorkspace && realWorkspaceIds.has(workspaceKey(linkWorkspace)) && !agentsAt(workspaceKey(linkWorkspace)).some((a) => a.hq)
      ? linkWorkspace
      : undefined;
  /** The open agent's own buttons and row actions, for the palette. */
  const openMode = useOpenAgentMode();
  const { presets } = usePresets();
  const conversationOnlyOn = useConversationOnly();
  const tailnet = useTailnet();
  const agentCommands = (a: Agent): Command[] => {
    const name = agentName(a, workspaceOf(a)?.branch);
    const running = isRunning(a.status);
    const permission = permissions.find((p) => p.agentId === a.id);
    const asking =
      permission && (permission.kind === "question" || permission.questions?.length);
    const live = online && !a.stale;
    return [
      ...(permission && !asking
        ? [
            {
              id: "approve",
              group: "Actions",
              page: "Command" as const,
              label: `Approve ${permission.name}`,
              keywords: "allow permission yes",
              run: () => void respond(permission, true),
            },
            {
              id: "deny",
              group: "Actions",
              page: "Command" as const,
              label: `Deny ${permission.name}`,
              keywords: "reject permission no",
              run: () => void respond(permission, false),
            },
          ]
        : []),
      ...(unread.has(a.id)
        ? [
            {
              id: "read",
              group: "Actions",
              page: "Command" as const,
              label: "Mark the agent as read",
              keywords: "unread seen",
              run: () => markRead([a.id]),
            },
          ]
        : []),
      // Conversation only (chatView.ts): the header's button, for every conversation.
      {
        id: "conversation-only",
        group: "Actions",
        page: "Command" as const,
        label: conversationOnlyOn ? "Show thinking and tool calls in conversations" : "Show only the conversation (hide thinking and tool calls)",
        keywords: "conversation only chat messages replies hide show thinking reasoning tool calls steps activity quiet focus",
        run: toggleConversationOnly,
      },
      // The permission mode, changeable for the rest of the conversation: each mode but the one it's in.
      ...(live && openMode?.agentId === a.id
        ? openMode.modes
            .filter((m) => m.id !== openMode.mode)
            .map((m) => ({
              id: `agent-mode-${m.id}`,
              group: "Actions",
              page: "Command" as const,
              label: `Set the permission mode: ${m.label}`,
              keywords: "mode permissions plan accept edits bypass always ask approve auto",
              run: () => runAppCommand("agent-mode", m.id),
            }))
        : []),
      // Preset prompts (settings.json) into the open conversation's message box, as its / menu does.
      // Sent at once, as the tray's buttons do (only when its {{pr}} has a pull request to name).
      ...(live && !isArchived(a) && !selection?.subagent
        ? [
            ...presets.flatMap((p, i) => [
              {
                id: `agent-preset-${i}`,
                group: "Actions",
                page: "Command" as const,
                label: `Use the preset “${p.name}”`,
                keywords: `preset prompt template message fill ${p.prompt.slice(0, 120)}`,
                run: () => {
                  runAppCommand("agent-preset", p.prompt);
                  runAppCommand("focus-composer");
                },
              },
              ...(!presetNeedsPr(p) || workspaceOf(a)?.pr
                ? [
                    {
                      id: `agent-preset-send-${i}`,
                      group: "Actions",
                      page: "Command" as const,
                      label: `Send the preset “${p.name}”`,
                      keywords: `preset prompt template message now ${p.prompt.slice(0, 120)}`,
                      run: () => runAppCommand("agent-preset", { prompt: p.prompt, send: true }),
                    },
                  ]
                : []),
            ]),
          ]
        : []),
      ...(live && running
        ? [
            {
              id: "interrupt",
              group: "Actions",
              page: "Command" as const,
              label: "Interrupt the agent",
              keywords: "stop cancel halt",
              run: () => runAppCommand("agent-interrupt"),
            },
          ]
        : []),
      // Where forks open (floating panel only; Command and HQ arrange forks as workspace tiles).
      ...(!tiledActive
        ? [
            {
              id: "fork-layout",
              group: "Actions",
              page: "Command" as const,
              label: forkLayout === "beside" ? "Open forks in the conversation’s place" : "Open forks beside the conversation",
              keywords: "fork thread side pane beside replace full layout split",
              run: () => setForkLayout(forkLayout === "beside" ? "replace" : "beside"),
            },
          ]
        : []),
      ...(live
        ? [
            ...(!a.hq ? [{
              id: "rename-agent",
              group: "Actions",
              page: "Command" as const,
              label: `Rename “${name}”…`,
              keywords: "title name agent",
              run: () => {
                const target = agentRenameTarget(a);
                requestRename(target.kind, target.key);
              },
            }] : []),
            // The fork shown in its conversation's place or focused tile: its heading's name (ForkPane's InlineName).
            ...((focusedFork ?? shownFork) && (focusedFork ?? shownFork)!.agent === a.id && (focusedFork ?? shownFork)!.id !== "draft"
              ? [
                  {
                    id: "rename-fork",
                    group: "Actions",
                    page: "Command" as const,
                    label: "Rename the fork…",
                    keywords: "fork thread title name side conversation",
                    run: () => requestRename("fork", (focusedFork ?? shownFork)!.id),
                  },
                ]
              : []),
            ...(!running && !a.hq
              ? [
                  {
                    id: "archive-agent",
                    group: "Actions",
                    page: "Command" as const,
                    label: `Archive “${name}”…`,
                    keywords: "remove delete agent",
                    // Its conversation asks.
                    run: () => runAppCommand("agent-archive"),
                  },
                ]
              : []),
          ]
        : []),
      ...(asking && !selection?.subagent
        ? [
            {
              id: "toggle-question",
              group: "Actions",
              page: "Command" as const,
              label: "Collapse or expand the agent’s question",
              keywords: "fold unfold hide show question ask card minimise",
              run: () => runAppCommand("agent-question-toggle"),
            },
          ]
        : []),
      {
        id: "open-paseo",
        group: "Actions",
        page: "Command" as const,
        label: "Open the agent in Paseo",
        keywords: "app external",
        run: () => runAppCommand("agent-open-paseo"),
      },
      {
        id: "copy-agent-id",
        group: "Actions",
        page: "Command" as const,
        label: "Copy the agent's ID",
        keywords: "clipboard identifier",
        run: () =>
          void copyText(daemonAgentId(a)).then(
            () => setNotice("Copied the agent's ID"),
            () => {},
          ),
      },
    ];
  };
  // The mode bar's tabs shown, in order, for ⌘`'s entry.
  const modeNames: Record<AppMode, string> = {
    hq: "HQ",
    crew: "crew",
    command: "conversation",
    activity: "Activity",
    github: "GitHub",
    settings: "Settings",
  };
  const modeTabs = shownModes(integrations).map((mode) => [mode, modeNames[mode]] as const);
  // A tab's ⌘1…⌘3, in the macOS app.
  const tabKeys = (mode: AppMode) => (macApp() ? [modeKey(integrations, mode)] : undefined);
  const diagramCommand = useMermaidCommands();
  // The open agent's browser, beside its conversation on Crew.
  const where = "";
  const browserOf = "the browser";
  // The top bar's glance (crew/Glance.tsx): each count's menu.
  const glance = useGlanceData();
  const glanceEntries = (() => {
    const out: { id: string; group: string; page: "App"; label: string; keywords: string; run: () => void }[] = [];
    const menu = (id: string, label: string, keywords: string, arg: string) =>
      out.push({ id: `crew-glance-${id}`, group: "Navigate", page: "App", label, keywords, run: () => runAppCommand("crew-glance", arg) });
    const l = integrations.linear ? glance?.linear : undefined;
    if (l && "groups" in l)
      for (const g of l.groups)
        menu(`linear-${g.state.toLowerCase()}`, `Show your Linear issues: ${g.state} (${g.total})`, "linear issues assigned mine glance todo progress review", `linear:${g.state.toLowerCase()}`);
    const gh = integrations.github ? glance?.github : undefined;
    if (gh && "review" in gh) {
      menu("review", `Show pull requests asking your review (${gh.review.total})`, "github pull requests prs review requests glance", "review");
      menu("assigned", `Show pull requests assigned to you (${gh.assigned.total})`, "github pull requests prs assigned glance", "assigned");
    }
    if (integrations.health && glance?.health) {
      menu("health", "Show Diagonal’s health", "diagonal health status database services pgsql redis mongodb lights glance", "health");
      out.push({
        id: "crew-glance-refresh",
        group: "Navigate",
        page: "App",
        label: "Check Diagonal’s health now",
        keywords: "diagonal health status check refresh database glance",
        run: () => runAppCommand("crew-glance-refresh"),
      });
    }
    return out;
  })();
  const filesSide = (side: "uncommitted" | "branch" | "tree") => () =>
    void import("./code/store").then((m) => githubWorkspace && m.setSide(m.filesOf({ id: githubWorkspace.id, ...(githubWorkspace.host ? { host: githubWorkspace.host } : {}), name: githubWorkspace.name }), side));
  const tiledPage = tiledHQ ? ("HQ" as const) : ("Command" as const);
  const browserEntries =
    agent && tiledActive
      ? [
          ...(activeLayout && totalTabs(activeLayout.root) > 1
            ? [
                {
                  id: "workspace-next-tab",
                  group: "Navigate",
                  page: tiledPage,
                  label: "Next workspace tab",
                  keys: [["⌘", "E"]],
                  keywords: "workspace tab next cycle rotate switch tile pane agent roster files terminal browser",
                  run: () => runAppCommand("workspace-next-tab"),
                },
                {
                  id: "workspace-prev-tab",
                  group: "Navigate",
                  page: tiledPage,
                  label: "Previous workspace tab",
                  keys: [["⇧", "⌘", "E"]],
                  keywords: "workspace tab previous back cycle rotate switch tile pane agent roster files terminal browser",
                  run: () => runAppCommand("workspace-prev-tab"),
                },
              ]
            : []),
          ...((activePaneCount > 1 || (activeLayout?.closed?.length ?? 0) > 0) && tilingWsKey && primaryTabId
            ? [
                {
                  id: "workspace-layout-reset",
                  group: "Actions",
                  page: tiledPage,
                  label: "Reset workspace layout to a single pane",
                  keywords: "tile split panes grid reset layout workspace tabs",
                  run: () => resetWorkspaceLayout(tilingWsKey, primaryTabId, workspaceTabIds),
                },
              ]
            : []),
          ...((activePaneCount > 1 || !!maximizedPaneId) && tilingWsKey && activeLayout
            ? [
                {
                  id: "workspace-tile-maximize",
                  group: "Actions",
                  page: tiledPage,
                  label: maximizedPaneId ? "Restore split workspace layout" : "Maximize the focused tile",
                  keywords: "tile split pane maximize zoom expand restore workspace",
                  run: () =>
                    setMaximizedPane(
                      tilingWsKey,
                      maximizedPaneId ? null : activeLayout.focusedPane,
                    ),
                },
              ]
            : []),
          ...(crewBrowsing || agentHasRealWorkspace
            ? [
                {
                  id: "tools-toggle",
                  group: "Actions",
                  page: tiledPage,
                  label: shownTool ? "Hide the tools beside the conversation" : "Show the tools beside the conversation",
                  keys: [["⌥", "⌘", "B"]],
                  keywords: "tools panel right side files editor terminal browser toggle hide show collapse",
                  run: () => runAppCommand("tools-toggle"),
                },
              ]
            : []),
          ...(agentHasRealWorkspace
            ? [
                {
                  id: "crew-code-files",
                  group: "Actions",
                  page: tiledPage,
                  label: codeShown ? "Hide the files beside the conversation" : `Show ${agentName(agent, workspaceOf(agent)?.branch)}’s files and changes`,
                  keys: [["⇧", "⌘", "F"]],
                  keywords: "crew files tab code source diff changes uncommitted branch tree editor vim lsp definition usages beside conversation",
                  run: toggleCode,
                },
              ]
            : []),
          ...(codeShown
            ? [
                { id: "files-sidebar", group: "Navigate", page: tiledPage, label: "Show or hide the Files sidebar", keys: [["⌘", "B"]], keywords: "files sidebar list tree changes collapse expand panel hide show", run: () => runAppCommand("files-sidebar") },
                {
                  id: "files-wrap",
                  group: "Navigate",
                  page: tiledPage,
                  label: filesWrap ? "Don't wrap long lines in Files" : "Wrap long lines in Files",
                  keys: [["⌥", "Z"]],
                  keywords: "files wrap line wrapping long lines soft wrap nowrap editor",
                  run: toggleWrapSetting,
                },
                { id: "files-diff-split", group: "Navigate", page: tiledPage, label: "Show diffs side by side in Files", keywords: "files diff split side by side two columns layout base", run: () => void import("./code/store").then((m) => m.setDiffLayout("split")) },
                { id: "files-diff-stacked", group: "Navigate", page: tiledPage, label: "Show diffs stacked in Files", keywords: "files diff stacked unified inline one column layout", run: () => void import("./code/store").then((m) => m.setDiffLayout("stacked")) },
                { id: "files-go-to-file", group: "Navigate", page: tiledPage, label: "Go to file…", keys: [["⌘", "P"]], keywords: "files quick open find file path fuzzy jump", run: () => window.dispatchEvent(new CustomEvent("paseo:files-quick-open")) },
                { id: "files-side-uncommitted", group: "Navigate", page: tiledPage, label: "Show the uncommitted changes in Files", keywords: "files diff changes uncommitted working tree head sidebar", run: filesSide("uncommitted") },
                { id: "files-side-branch", group: "Navigate", page: tiledPage, label: "Show the branch’s changes in Files", keywords: "files diff changes branch base main committed sidebar", run: filesSide("branch") },
                { id: "files-side-tree", group: "Navigate", page: tiledPage, label: "Show all the workspace’s files in Files", keywords: "files tree source browse folders explorer sidebar", run: filesSide("tree") },
              ]
            : []),
          ...(crewBrowsing && agentHasRealWorkspace
            ? [
                {
                  id: "crew-terminal",
                  group: "Actions",
                  page: tiledPage,
                  label: terminalShown ? "Hide the terminal beside the conversation" : `Show a terminal in ${agentName(agent, workspaceOf(agent)?.branch)}’s workspace`,
                  keys: [["⇧", "⌘", "T"]],
                  keywords: "crew terminal shell console zsh bash workspace command line beside conversation",
                  run: toggleTerminal,
                },
              ]
            : []),
          ...(crewBrowsing
            ? [
                {
                  id: "world-talk-browser",
                  group: "Actions",
                  page: tiledPage,
                  label: browserShown ? `Hide the browser${where}` : `Show ${agentName(agent, workspaceOf(agent)?.branch)}’s browser${where}`,
                  keys: browserShown ? [["B"], ["⇧", "⌘", "W"]] : [["B"], ["⇧", "⌘", "B"]],
                  keywords: "crew browser web page tab preview site localhost attached agent close beside conversation",
                  run: toggleBrowser,
                },
              ]
            : []),
          ...(browserShown
            ? [
                { id: "board-browser-new", group: "Actions", page: tiledPage, label: `Open a new tab in ${browserOf}`, keywords: "crew browser web page tab add", run: () => runAppCommand("board-browser-new") },
                { id: "board-browser-address", group: "Actions", page: tiledPage, label: `Type an address in ${browserOf}`, keywords: "crew browser url location go to navigate", run: () => runAppCommand("board-browser-address") },
                { id: "board-browser-fill", group: "Actions", page: tiledPage, label: "Make the browser fill the view, or show the conversation again", keywords: "crew browser expand maximize bigger full size restore", run: () => runAppCommand("board-browser-fill") },
                ...(browserTab
                  ? [
                      { id: "board-browser-reload", group: "Actions", page: tiledPage, label: `Reload ${tabLabel(browserTab)} in ${browserOf}`, keys: [["⌘", "R"]], keywords: "crew browser refresh page", run: () => runAppCommand("board-browser-reload") },
                      ...(browserTab.back ? [{ id: "board-browser-back", group: "Actions", page: tiledPage, label: `Go back in ${browserOf}`, keywords: "crew browser previous page history", run: () => runAppCommand("board-browser-back") }] : []),
                      ...(browserTab.forward ? [{ id: "board-browser-forward", group: "Actions", page: tiledPage, label: `Go forward in ${browserOf}`, keywords: "crew browser next page history", run: () => runAppCommand("board-browser-forward") }] : []),
                      { id: "board-browser-close-tab", group: "Actions", page: tiledPage, label: `Close ${tabLabel(browserTab)} in ${browserOf}`, keywords: "crew browser tab remove", run: () => runAppCommand("board-browser-close-tab") },
                      ...(browserTab.url ? [{ id: "board-browser-conquer", group: "Navigate", page: tiledPage, label: "Open the browser’s page in your default browser", keywords: "crew browser tab move own logins safari chrome external", run: () => runAppCommand("board-browser-conquer") }] : []),
                    ]
                  : []),
              ]
            : []),
        ]
      : [];
  const paletteCommands: Command[] = [
    ...mermaidPalette(diagramCommand),
    ...(!hqShown ? [{
      id: "hq-show", page: "HQ" as const, group: "App", label: "Show HQ",
      keys: tabKeys("hq"), keywords: "back project leads headquarters tab", run: () => {
        if (!macApp()) closeSettings();
        showMode("hq");
      },
    }] : []),
    ...(addHQ ? [{
      id: "add-hq", page: "HQ" as const, group: "Actions", label: "Add HQ agent…",
      keywords: "project lead configure headquarters new", run: addHQ,
    }] : []),
    ...(hq?.spawn ? [{
      id: "new-hq-thread", page: "HQ" as const, group: "Actions", label: "New HQ conversation",
      keywords: "spawn thread conversation another fresh headquarters", run: hq.spawn,
    }] : []),
    ...(hq?.clear ? [{
      id: "clear-hq-thread", page: "HQ" as const, group: "Actions", label: "Clear & restart HQ conversation",
      keywords: "clear restart fresh wipe reset thread headquarters", run: hq.clear,
    }] : []),
    ...(hq?.edit ? [{
      id: "edit-hq", page: "HQ" as const, group: "Actions", label: "Edit HQ settings & linked projects…",
      keywords: "project lead rename link hosts cross-host instructions settings headquarters", run: hq.edit,
    }] : []),
    ...(hq?.openRoster ? [{
      id: "hq-roster", page: "HQ" as const, group: "Navigate", label: "Show the HQ project roster",
      keywords: "project roster sessions workers active agents headquarters", run: hq.openRoster,
    }] : []),
    ...(hq?.archiveThread ? [{
      id: "archive-hq-thread", page: "HQ" as const, group: "Actions", label: "Archive this HQ thread",
      keywords: "archive close remove thread conversation headquarters", run: hq.archiveThread,
    }] : []),
    ...(hq?.remove ? [{
      id: "remove-hq", page: "HQ" as const, group: "Actions", label: "Remove from HQ…",
      keywords: "archive remove project lead", run: hq.remove,
    }] : []),
    ...(!macApp() && hqShown ? [
      { id: "command-show", page: "Command" as const, group: "App", label: "Show Command", keywords: "conversation tab", run: () => showMode("command") },
      { id: "crew-show", page: "Command" as const, group: "App", label: "Show the crew map", keywords: "projects workspaces", run: showMap },
    ] : []),
    ...(hq?.reset ? [{
      id: "reset-hq", page: "HQ" as const, group: "Actions", label: "Reset HQ…",
      keywords: "project lead settings provider model instructions system prompt fresh", run: hq.reset,
    }] : []),
    ...(hq?.dispatch && hq.canDispatchLatest ? [{
      id: "dispatch-hq", page: "HQ" as const, group: "Actions", label: "Dispatch the latest HQ reply…",
      keywords: "project handoff new agent session brief", run: () => hq.dispatch?.(),
    }] : []),
    {
      id: "new-agent",
      group: "Actions",
      page: "Command" as const,
      label: "New agent",
      keys: [["⌘", "N"]],
      keywords: "dispatch start worktree branch pull request PR",
      run: () => openDispatch(),
    },
    {
      id: "add-project",
      group: "Actions",
      page: "Command" as const,
      label: "Add project",
      keywords: "clone folder repository",
      run: addProject,
    },
    ...(agent || dispatchTarget
      ? [
          {
            id: "composer",
            group: "Actions",
            page: "Command" as const,
            label: agent
              ? "Reply to the selected agent"
              : "Focus the message box",
            keys: [["⇧", "⌘", "D"]],
            keywords: "message composer type chat input focus",
            run: focusComposer,
          },
        ]
      : []),
    ...(linkPr
      ? [
          {
            id: "pr",
            group: "Actions",
            page: "Command" as const,
            label: `Open pull request #${linkPr.number}`,
            keys: [["G"]],
            keywords: "github pr",
            run: () => openExternal(linkPr.url),
          },
        ]
      : []),
    ...(projectRepo
      ? [
          {
            id: "repo",
            group: "Actions",
            page: "Command" as const,
            label: `Open ${project?.name || "the project"} on GitHub`,
            keys: [["G"]],
            keywords: "github repository repo",
            run: () => openExternal(projectRepo),
          },
        ]
      : []),
    ...(issueKey
      ? [
          {
            id: "linear",
            group: "Actions",
            page: "Command" as const,
            label: `Open Linear issue ${issueKey}`,
            keys: [["L"]],
            run: () =>
              issueUrl
                ? openExternal(issueUrl)
                : document
                    .querySelector<HTMLElement>("button.linear-chip")
                    ?.click(),
          },
        ]
      : []),
    ...(unread.size
      ? [
          {
            id: "read-all",
            group: "Actions",
            page: "Command" as const,
            label: "Mark all as read",
            keywords: "unread clear",
            run: () => markRead([...unread]),
          },
        ]
      : []),
    ...(archivable && !archiving.has(workspaceKey(archivable))
      ? [
          {
            id: "archive",
            group: "Actions",
            page: "Command" as const,
            label: `Archive workspace “${placeText(archivable.name, "workspace")}”…`,
            keywords: "remove delete",
            run: () => openArchive(archivable),
          },
        ]
      : []),
    ...(project && online && !removingProjects.has(projectKey(project))
      ? [
          {
            id: "rename-project",
            group: "Actions",
            page: "Command" as const,
            label: `Rename project “${placeText(project.name, "project")}”…`,
            keywords: "title name",
            run: () => requestRename("project", projectKey(project)),
          },
          {
            id: "remove-project",
            group: "Actions",
            page: "Command" as const,
            label: `Remove project “${placeText(project.name, "project")}”…`,
            keywords: "delete archive unregister",
            run: () => openRemoveProject(project),
          },
        ]
      : []),
    ...(agent ? agentCommands(agent).map((c) => hqShown && c.page === "Command" ? { ...c, page: "HQ" as const } : c) : []),
    ...(workspace &&
    online &&
    realWorkspaceIds.has(workspaceKey(workspace))
      ? [
          {
            id: "rename-workspace",
            group: "Actions",
            page: "Command" as const,
            label: `Rename workspace “${placeText(workspace.name, "workspace")}”…`,
            keywords: "title name",
            run: () => requestRename("workspace", workspaceKey(workspace)),
          },
        ]
      : []),
    ...(errors.length
      ? [
          {
            id: "retry",
            group: "Actions",
            page: "Command" as const,
            label: "Retry reaching Paseo",
            keywords: "refresh reconnect",
            run: () => void refresh(),
          },
        ]
      : []),
    {
      id: "next",
      group: "Navigate",
      page: hqShown ? "HQ" : "Command",
      label: hqShown ? "Next HQ agent" : "Next agent",
      // Right steps too while Command shows.
      keys: crewShown ? [["J"], ["→"]] : [["J"]],
      run: () => step(1),
    },
    {
      id: "previous",
      group: "Navigate",
      page: hqShown ? "HQ" : "Command",
      label: hqShown ? "Previous HQ agent" : "Previous agent",
      keys: crewShown ? [["K"], ["←"]] : [["K"]],
      run: () => step(-1),
    },
    {
      id: "next-attention",
      group: "Navigate",
      page: "Command" as const,
      label: "Next agent that needs you",
      keys: [["N"]],
      keywords: "attention approval question",
      run: nextAttention,
    },
    ...(selection && (!hqShown || selection.subagent)
      ? [
          {
            id: "back",
            group: "Navigate",
            page: "Command" as const,
            label: selection.subagent
              ? "Back to the parent agent"
              : "Close the open item",
            keys: [["Esc"]],
            keywords: "back deselect",
            run: () =>
              select(
                selection.subagent
                  ? { ...selection, subagent: undefined }
                  : null,
              ),
          },
        ]
      : []),
    // The open agent's workspace tools and tiling layout actions on Command.
    ...(tiledCommand ? browserEntries : []),
    // The top bar's glance: each count's menu.
    ...glanceEntries,
    // Crew's host order (drag a host's head, or ⌥↑ / ⌥↓ on it): each host a step earlier or later, and back to the fleet's.
    ...(crewShown && shownHosts.length > 1
      ? shownHosts.flatMap((key, i) => {
          const name = (key === "local" ? hosts.find((h) => h.local) : hosts.find((h) => h.serverId === key))?.label ?? key;
          return [
            ...(i > 0
              ? [{ id: `host-earlier-${key}`, group: "Actions", page: "Command" as const, label: `Move host “${name}” earlier`, keywords: "reorder order hosts crew up first drag", run: () => stepHost(key, -1) }]
              : []),
            ...(i < shownHosts.length - 1
              ? [{ id: `host-later-${key}`, group: "Actions", page: "Command" as const, label: `Move host “${name}” later`, keywords: "reorder order hosts crew down last drag", run: () => stepHost(key, 1) }]
              : []),
          ];
        })
      : []),
    ...(crewShown && hostOrder.length
      ? [{ id: "host-order-reset", group: "Actions", page: "Command" as const, label: "Reset the host order", keywords: "reorder hosts crew default", run: resetHostOrder }]
      : []),
    // The session panel, beside the other tabs while something is open (Crew's drawer has it on the Command tab).
    ...(!panelAbsent
      ? [
          {
            id: "panel",
            group: "App",
            page: "App" as const,
            label: "Show or hide the panel",
            keys: [["⌘", "B"]],
            keywords: "sidebar collapse react",
            run: () => runAppCommand("toggle-panel"),
          },
        ]
      : []),
    ...(macApp()
      ? [
          ...(
            [
              // The terminal's text size (its font, Settings → Terminal), while it's open beside a conversation.
              ...(terminalShown
                ? ([
                    ["terminal-bigger", "Bigger text in the terminal", "terminal zoom font size larger", ["⌘", "+"]],
                    ["terminal-smaller", "Smaller text in the terminal", "terminal zoom font size", ["⌘", "−"]],
                    ["terminal-actual", "Actual text size in the terminal", "terminal zoom font reset", ["⌘", "0"]],
                  ] as const)
                : []),
              [
                "mode-next",
                `Next in the map's place: ${modeTabs.map(([, name]) => name).join(", ")}`,
                `switch rotate cycle mode tab command ${modeTabs.map(([mode]) => mode).join(" ")}`,
                ["⌘", "`"],
              ],
            ] as const
          ).map(([action, label, keywords, keys]) => ({
            id: action,
            group: "App",
            page: action === "mode-next" ? ("App" as const) : ("Command" as const),
            label,
            keys: [[...keys]],
            keywords,
            run: () => postAppMenu(action),
          })),
          // The crew list beside the Command tab's conversation (CrewSide.tsx), where it is (CrewMap's `sideHere`).
          ...(crewShown && crewPlace === "conversation"
            ? [
                {
                  id: "crew-sidebar",
                  group: "App",
                  page: "Command" as const,
                  label: crewSideHidden ? "Show the crew list beside the conversation" : "Hide the crew list beside the conversation",
                  keys: [["⌘", "S"]],
                  keywords: "crew sidebar list agents left panel toggle",
                  run: () => runAppCommand("crew-sidebar"),
                },
                // Its Display menu's choices: group by, sort by.
                ...SIDE_GROUPS.filter((o) => o.value !== crewSide.group).map((o) => ({
                  id: `crew-sidebar-group-${o.value}`,
                  group: "App",
                  page: "Command" as const,
                  label: o.value === "none" ? "Don't group the crew list" : `Group the crew list by ${o.label.toLowerCase()}`,
                  keywords: "crew sidebar list group display preferences",
                  run: () => setCrewSideGroup(o.value),
                })),
                ...SIDE_SORTS.filter((o) => o.value !== crewSide.sort).map((o) => ({
                  id: `crew-sidebar-sort-${o.value}`,
                  group: "App",
                  page: "Command" as const,
                  label: `Sort the crew list by ${o.label.toLowerCase()}`,
                  keywords: "crew sidebar list sort order display preferences recent",
                  run: () => setCrewSideSort(o.value),
                })),
                // Its cards' forks and subagents, folded or not (one card's: its summary row; ⌥-click: every card's).
                ...(!crewSideHidden && crewTrees.all > 0
                  ? [
                      crewTrees.open < crewTrees.all && {
                        id: "crew-trees-unfold",
                        group: "App",
                        page: "Command" as const,
                        label: "Show every agent’s forks and subagents in the crew list",
                        keywords: "crew sidebar list forks subagents threads tree unfold expand all",
                        run: () => setEveryTree(true),
                      },
                      crewTrees.open > 0 && {
                        id: "crew-trees-fold",
                        group: "App",
                        page: "Command" as const,
                        label: "Fold every agent’s forks and subagents in the crew list",
                        keywords: "crew sidebar list forks subagents threads tree fold collapse hide all",
                        run: () => setEveryTree(false),
                      },
                    ].filter((c) => c !== false)
                  : []),
              ]
            : []),
          ...(appMode !== "crew"
            ? [
                {
                  id: "crew-show",
                  group: "App",
                  page: "Command" as const,
                  label: "Show the crew map",
                  keywords: "crew map agents hosts projects workspaces mode tab",
                  run: () => postAppMenu("crew"),
                },
              ]
            : []),
          ...(appMode !== "command"
            ? [
                {
                  id: "command-show",
                  group: "App",
                  page: "Command" as const,
                  label: hqShown ? "Show Command" : agent ? `Show the conversation with ${agentName(agent, workspaceOf(agent)?.branch)}` : "Show the conversation",
                  keys: tabKeys("command"),
                  keywords: "command conversation chat agent open mode tab",
                  run: () => postAppMenu("command"),
                },
              ]
            : []),
          // Screen captures for agents (the app's hotkey from any app, its menu bar icon; capture/, Capture.swift).
          {
            id: "capture-start",
            group: "App",
            page: "App" as const,
            label: "Start a screen capture for an agent",
            ...(captureHotkey() ? { keys: [captureHotkey()!] } : {}),
            keywords: "screen capture record recording video draw annotate mark ink screenshot gif scrawl send agent",
            run: () => postAppMenu("capture-start"),
          },
          {
            id: "capture-last",
            group: "App",
            page: "App" as const,
            label: "Send the last screen capture to an agent…",
            keywords: "screen capture recording video screenshot last latest previous send agent",
            run: () => postAppMenu("capture-last"),
          },
          {
            id: "restart",
            group: "App",
            page: "App" as const,
            label: "Restart app",
            keywords: "reload update refresh latest build",
            run: () => postAppMenu("reload"),
          },
          // The released app only: dev copies update by being rebuilt.
          ...(appUpdate?.canCheck
            ? [
                {
                  id: "check-updates",
                  group: "App",
                  page: "App" as const,
                  label: "Check for updates",
                  keywords: "update version upgrade latest release sparkle",
                  run: () => postAppMenu("check-updates"),
                },
              ]
            : []),
        ]
      : []),
    ...(integrations.github
      ? [
          {
            id: "github-create-token",
            group: "App",
            page: "Settings" as const,
            label: "Create a classic GitHub token (opens GitHub with its scopes ticked)",
            keywords: "github token pat personal access classic create setup scopes key",
            run: createGithubToken,
          },
        ]
      : []),
    ...(integrations.github && appMode !== "github"
      ? [
          {
            id: "github-show",
            group: "App",
            page: "GitHub" as const,
            label: "Show GitHub (pull requests)",
            keys: tabKeys("github"),
            keywords: "github pull requests prs review diff code mode tab",
            run: () => postAppMenu("github"),
          },
        ]
      : []),
    ...(macApp() && githubWorkspace && agent && !selection?.subagent
      ? [
          {
            id: "files-workspace-changes",
            group: "Actions",
            page: "Command" as const,
            label: `Show ${githubWorkspace.name}’s branch changes in Files`,
            keys: [["⇧", "⌘", "G"]],
            keywords: "files diff changes branch main compare git review workspace base",
            run: showWorkspaceChanges,
          },
        ]
      : []),
    ...(() => {
      const pr = integrations.github && githubWorkspace?.pr ? prPlaceOf(githubWorkspace.pr.url) : null;
      const open = githubView?.place.kind === "pr" && githubView.place.repo === pr?.repo && githubView.place.number === pr?.number;
      return pr && !(appMode === "github" && open)
        ? [
            {
              id: "github-workspace-pr",
              group: "Actions",
              page: "GitHub" as const,
              label: `Review ${githubWorkspace!.name}’s pull request #${pr.number}`,
              keywords: "github pull request pr review diff files approve workspace",
              run: () => {
                openGithubPlace({ ...pr, tab: "files" });
                postAppMenu("github");
              },
            },
          ]
        : [];
    })(),
    ...(() => {
      const pr = integrations.github && appMode === "github" ? githubView?.pr : undefined;
      const matches = pr ? paseoFor(pr) : [];
      return matches.map((m) => ({
        id: `github-open-paseo:${m.workspace.host ?? ""}:${m.workspace.workspaceId}`,
        group: "Actions",
        page: "GitHub" as const,
        label: matches.length > 1 ? `Open the Paseo agent for this pull request in ${m.label}` : "Open the Paseo agent for this pull request",
        keywords: `github pull request pr paseo agent workspace branch map command open ${m.agent?.name ?? ""} ${m.workspace.name}`,
        run: () => openPaseo(m),
      }));
    })(),
    ...(() => {
      const pr = integrations.github && appMode === "github" ? githubView?.pr : undefined;
      return pr?.open
        ? [
            {
              id: "github-open-in-agent",
              group: "Actions",
              page: "GitHub" as const,
              label: "Open the pull request in a new agent…",
              keywords: "github pull request pr new agent dispatch worktree checkout host",
              run: () => openPrInAgent(pr),
            },
          ]
        : [];
    })(),
    ...(integrations.github && appMode === "github" && githubView
      ? (() => {
          const v = githubView;
          const place = v.place;
          const command = (id: AppCommand, label: string, keywords: string, keys?: string[], arg?: unknown, group = "App") => ({
            id: arg === undefined ? id : `${id}:${typeof arg === "object" ? JSON.stringify(arg) : String(arg)}`,
            group,
            page: "GitHub" as const,
            label,
            ...(keys ? { keys: [keys] } : {}),
            keywords: `github ${keywords}`,
            run: () => runAppCommand(id, arg),
          });
          return [
            // ⌘R: what's shown (`pageRefresh.ts`); Refresh GitHub asks again for everything the tab has read.
            command("page-refresh", place.kind === "commits" ? "Refresh main history" : place.kind === "pr" ? "Refresh the pull request" : "Refresh the pull requests", "reload update sync checks comments list", ["⌘", "R"]),
            command("github-refresh", "Refresh GitHub", "reload update sync pull requests everything all counts repositories"),
            command("github-sidebar", "Show or hide the GitHub sidebar", "sidebar navigation collapse panel repositories", ["⌘", "S"]),
            ...(["review", "assigned", "mine", "involved"] as const)
              .filter((scope) => !(place.kind === "prs" && place.scope === scope))
              .map((scope) =>
                command("github-go", `Go to ${PR_SCOPE_TITLE[scope].toLowerCase()} in GitHub`, `pull requests list ${scope}`, undefined, { kind: "prs", scope }, "Navigate"),
              ),
            ...v.repos
              .filter((r) => !(place.kind === "repo" && place.repo.toLowerCase() === r.repo.toLowerCase()))
              .map((r) =>
                command("github-go", `Open ${r.repo}’s pull requests`, `repository repo pull requests list ${r.repo}${r.favourite ? " favourite starred" : ""}`, undefined, { kind: "repo", repo: r.repo }, "Navigate"),
              ),
            ...v.repos.filter((r) => !(place.kind === "commits" && place.repo === r.repo && !place.sha)).map((r) => command("github-go", `Monitor ${r.repo}’s main commits`, "main branch commit log history monitor changes", undefined, { kind: "commits", repo: r.repo }, "Navigate")),
            ...(v.repo && !v.repos.some((r) => r.repo === v.repo!.name) ? [command("github-go", `Monitor ${v.repo.name}’s main commits`, "main branch commit log history monitor changes", undefined, { kind: "commits", repo: v.repo.name }, "Navigate")] : []),
            ...(place.kind === "commits" ? [
              command("github-back", place.sha ? "Back to main history" : "Back to the repository’s pull requests", "back main commits history repository list", ["Esc"]),
              command("github-go", "Show the repository’s pull requests", "main history back pulls", undefined, { kind: "repo", repo: place.repo }, "Navigate"),
              command("github-open-browser", place.sha ? "Open the commit on GitHub" : "Open main history on GitHub", "browser external main commit"),
              command("github-copy-link", place.sha ? "Copy the commit link" : "Copy the main history link", "copy link url sha history", ["⇧", "⌘", "C"]),
            ] : []),
            ...(v.history?.more && !v.history.loading && place.kind === "commits" && !place.sha ? [command("github-history-older", "Load older main commits", "history paginate next page earlier changes")] : []),
            ...(v.history?.newer ? [command("github-history-latest", "Show latest main commits", "history new arrivals monitor")] : []),
            ...(place.kind === "commits" && v.history ? v.history.rows.filter((r) => r.sha !== place.sha).map((r) => command("github-go", `Open commit ${r.sha.slice(0, 7)}: ${r.title}`, "main commit diff changes", undefined, { kind: "commits", repo: place.repo, sha: r.sha }, "Navigate")) : []),
            command("github-find-repo", "Find a GitHub repository…", "search find repository repo organization org owner open star favourite"),
            ...(v.repo
              ? [
                  command(
                    "github-star",
                    v.repo.starred ? `Unstar ${v.repo.name}` : `Star ${v.repo.name} as a favourite`,
                    "favourite star unstar repository repo",
                    ["S"],
                    { kind: "repo", name: v.repo.name, starred: !v.repo.starred },
                  ),
                  command(
                    "github-star",
                    v.repo.ownerStarred ? `Unstar the ${v.repo.owner} organization` : `Star the ${v.repo.owner} organization as a favourite`,
                    "favourite star unstar organization org owner",
                    undefined,
                    { kind: "org", name: v.repo.owner, starred: !v.repo.ownerStarred },
                  ),
                ]
              : []),
            ...(place.kind === "repo" && v.filters
              ? (() => {
                  const f = v.filters;
                  return [
                    command("github-filter", "Filter the repository’s pull requests…", "filter state author reviewer assignee review draft ci checks", ["F"]),
                    command("github-open-browser", "Open the repository’s pull requests on GitHub", "browser web open external repository"),
                    command("github-copy-link", "Copy the repository’s pull requests link", "copy link url address clipboard share github.com pulls repository", ["⇧", "⌘", "C"]),
                    ...PR_VALUE_FIELDS.flatMap((field) =>
                      (Object.entries(PR_FILTERS[field].values) as [string, { text: string }][])
                        .filter(([value]) => f[field] !== value)
                        .map(([value, { text }]) =>
                          command(
                            "github-set-filter",
                            field === "state" ? `Show ${text.toLowerCase()} pull requests` : `Filter by ${PR_FILTERS[field].label === "CI" ? "CI" : PR_FILTERS[field].label.toLowerCase()}: ${text}`,
                            `filter ${field} ${value} ${text}`,
                            undefined,
                            { field, value },
                          ),
                        ),
                    ),
                    ...PR_PEOPLE_FIELDS.map((field) =>
                      command("github-filter", `Filter by ${prFieldLabel(field).toLowerCase()}…`, `filter people person ${field} who contributors collaborators`, undefined, field),
                    ),
                    ...(
                      [
                        ["author", "Show only your pull requests", "mine yours author"],
                        ["reviewer", "Show pull requests you review", "review reviewer requested reviewed mine"],
                        ["assignee", "Show pull requests assigned to you", "assigned assignee mine"],
                      ] as const
                    )
                      .filter(([field]) => !(f[field]?.length === 1 && f[field]![0] === PR_ME))
                      .map(([field, label, keywords]) => command("github-set-filter", label, `filter ${field} me you ${keywords}`, undefined, { field, value: [PR_ME] })),
                    ...[...PR_VALUE_FIELDS, ...PR_PEOPLE_FIELDS]
                      .filter((field) => field !== "state" && (Array.isArray(f[field]) ? f[field]!.length : f[field]))
                      .map((field) =>
                        command(
                          "github-set-filter",
                          field === "author" ? "Show everyone’s pull requests" : `Remove the ${prFieldLabel(field) === "CI" ? "CI" : prFieldLabel(field).toLowerCase()} filter`,
                          `filter clear remove ${field}`,
                          undefined,
                          { field, value: null },
                        ),
                      ),
                    ...(prFiltersSet(f) ? [command("github-set-filter", "Clear the pull request filters", "filter clear reset all", undefined, "clear")] : []),
                  ];
                })()
              : []),
            ...(v.diff
              ? [
                  command("github-next-file", "Next file in the diff", "diff file next down", ["J"]),
                  command("github-prev-file", "Previous file in the diff", "diff file previous up", ["K"]),
                  command("github-layout", v.layout === "split" ? "Unified diff" : "Split diff", "diff layout side by side split unified", ["U"]),
                  command("github-files", v.listShown ? "Hide the diff’s file list" : "Show the diff’s file list", "diff files list tree sidebar", ["F"]),
                  command("github-filter-files", "Filter the diff’s files", "diff files filter search find path name fuzzy go to file", ["T"]),
                  command("github-find", "Find in the diff", "diff search find text content lines match", ["⌘", "F"]),
                  ...(place.kind === "pr" ? [
                  command(
                    "github-diff-sidebar",
                    v.listShown && v.sidebar === "comments" ? "Show the diff’s files" : "Show the diff’s comments",
                    "diff comments list threads review inline sidebar files switch",
                    ["⇧", "C"],
                  )
                  ] : []),
                  ...(v.comments > 0
                    ? [
                        command("github-next-comment", "Next comment in the diff", "diff comment thread next review inline", ["N"]),
                        command("github-prev-comment", "Previous comment in the diff", "diff comment thread previous review inline", ["⇧", "N"]),
                      ]
                    : []),
                ]
              : []),
            ...(place.kind === "pr"
              ? [
                  command("github-back", "Back to the pull request list", "back list close", ["Esc"]),
                  command("github-copy-link", "Copy the pull request’s link", "copy link url address clipboard share github.com pr", ["⇧", "⌘", "C"]),
                  ...(["conversation", "files", "commits", "checks"] as const)
                    .filter((t) => t !== place.tab)
                    .map((t) =>
                      command("github-tab", `Show the pull request’s ${PR_TAB_LABEL[t].toLowerCase()}`, `pull request tab ${t}`, [String(["conversation", "files", "commits", "checks"].indexOf(t) + 1)], t),
                    ),
                  ...(v.pr
                    ? [
                        command("github-open-browser", "Open the pull request on GitHub", "browser web open external"),
                        command("github-comment", "Comment on the pull request", "comment conversation reply write", ["C"]),
                        ...(place.tab === "conversation"
                          ? [
                              v.conversationOrder === "newest"
                                ? command("github-conversation-order", "Show the conversation oldest first", "conversation order sort oldest first chronological timeline comments", undefined, "oldest")
                                : command("github-conversation-order", "Show the conversation newest first", "conversation order sort newest first recent latest reverse timeline comments", undefined, "newest"),
                            ]
                          : []),
                        ...(v.pr.threads && v.pr.threads.resolved > 0
                          ? [
                              v.pr.threads.showResolved
                                ? command("github-threads", "Fold resolved conversations", "resolved threads line comments review conversation fold hide collapse", undefined, "hide-resolved")
                                : command("github-threads", "Show resolved conversations", "resolved threads line comments review conversation show expand unfold", undefined, "show-resolved"),
                            ]
                          : []),
                        ...(v.pr.threads && v.pr.threads.reviews > 0
                          ? [
                              ...(v.pr.threads.folded < v.pr.threads.reviews
                                ? [command("github-threads", "Fold every review’s line comments", "fold collapse hide reviews line comments threads conversation", undefined, "fold")]
                                : []),
                              ...(v.pr.threads.folded > 0
                                ? [command("github-threads", "Show every review’s line comments", "unfold expand show reviews line comments threads conversation", undefined, "unfold")]
                                : []),
                            ]
                          : []),
                        command("github-assignees", "Assign…", "assign assignee assignees unassign people person owner pull request"),
                        ...(v.pr.canLabel ? [command("github-labels", "Edit labels…", "label labels tag tags add remove pull request")] : []),
                        ...v.pr.actions.map((a) => command("github-merge", a.label, `pull request ${PR_ACTION_WORDS[a.action.kind]}`, undefined, a.action)),
                        ...(v.pr.open
                          ? [
                              command("github-reviewers", "Request review…", "request review reviewer reviewers re-request remove people team ask pull request"),
                              command("github-review", v.pr.pending ? `Submit your review (${v.pr.pending} pending)…` : "Submit your review…", "review submit finish comment", ["R"]),
                              ...(!v.pr.viewerIsAuthor
                                ? [
                                    command("github-review", "Approve the pull request…", "review approve lgtm accept", undefined, "APPROVE"),
                                    command("github-review", "Request changes on the pull request…", "review request changes reject block", undefined, "REQUEST_CHANGES"),
                                  ]
                                : []),
                            ]
                          : []),
                        ...(place.tab === "files" ? [command("github-viewed", "Mark this file viewed or not", "viewed reviewed file done check", ["V"])] : []),
                      ]
                    : []),
                ]
              : []),
          ];
        })()
      : []),
    ...(showActivity && appMode !== "activity"
      ? [
          {
            id: "activity-show",
            group: "App",
            page: "Activity" as const,
            label: "Show Activity (GitHub and Linear notifications)",
            keys: tabKeys("activity"),
            keywords: "activity notifications inbox feed github linear mentions reviews mode tab",
            run: () => postAppMenu("activity"),
          },
        ]
      : []),
    ...(showActivity && appMode === "activity" && activityView
      ? [
          {
            id: "activity-refresh",
            group: "App",
            page: "Activity" as const,
            label: "Refresh activity",
            keys: [["⌘", "R"]],
            keywords: "activity notifications reload update sync",
            run: () => runAppCommand("page-refresh"),
          },
          ...(["all", ...(["github", "linear"] as const).filter((source) => integrations[source])] as const)
            .filter((filter) => filter !== activityView.filter)
            .map((filter) => ({
              id: `activity-filter:${filter}`,
              group: "App",
              page: "Activity" as const,
              label: filter === "all" ? "Show all activity" : `Show only ${SOURCE_LABEL[filter]} activity`,
              keywords: `activity filter source ${filter} notifications`,
              run: () => runAppCommand("activity-filter", filter),
            })),
          ...(activityView.filter !== "unread"
            ? [
                {
                  id: "activity-unread-only",
                  group: "App",
                  page: "Activity" as const,
                  label: "Show only unread activity",
                  keywords: "activity filter unread new notifications",
                  run: () => runAppCommand("activity-unread-only"),
                },
              ]
            : []),
          ...(activityView.selected
            ? [
                {
                  id: "activity-open",
                  group: "App",
                  page: "Activity" as const,
                  label: "Open the notification",
                  keys: [["Enter"]],
                  keywords: "activity notification open go view",
                  run: () => runAppCommand("activity-open"),
                },
                activityView.selected.unread
                  ? {
                      id: "activity-read",
                      group: "App",
                      page: "Activity" as const,
                      label: "Mark the notification read",
                      keys: [["U"]],
                      keywords: "activity notification read seen",
                      run: () => runAppCommand("activity-read"),
                    }
                  : null,
                !activityView.selected.unread && activityView.selected.canUnread
                  ? {
                      id: "activity-unread",
                      group: "App",
                      page: "Activity" as const,
                      label: "Mark the notification unread",
                      keys: [["U"]],
                      keywords: "activity notification unread new",
                      run: () => runAppCommand("activity-unread"),
                    }
                  : null,
                {
                  id: "activity-done",
                  group: "App",
                  page: "Activity" as const,
                  label: "Mark the notification done",
                  keys: [["E"]],
                  keywords: "activity notification done archive dismiss remove",
                  run: () => runAppCommand("activity-done"),
                },
              ].filter((command) => command !== null)
            : []),
          ...(activityView.unread > 0
            ? [
                {
                  id: "activity-read-all",
                  group: "App",
                  page: "Activity" as const,
                  label: "Mark all shown activity read",
                  keys: [["⇧", "U"]],
                  keywords: "activity notifications read all clear unread",
                  run: () => runAppCommand("activity-read-all"),
                },
              ]
            : []),
          ...(activityView.shown > 0
            ? [
                {
                  id: "activity-done-all",
                  group: "App",
                  page: "Activity" as const,
                  label: "Mark all shown activity done",
                  keys: [["⇧", "E"]],
                  keywords: "activity notifications done all clear archive dismiss remove",
                  run: () => runAppCommand("activity-done-all"),
                },
              ]
            : []),
        ]
      : []),
    {
      id: "sounds",
      group: "App",
      page: "Settings" as const,
      label: sounds.enabled ? "Turn sounds off" : "Turn sounds on",
      keywords: "audio mute volume",
      run: () => setSoundSettings({ enabled: !sounds.enabled }),
    },
    ...(macApp()
      ? [
          {
            id: "board-browser-tools",
            group: "App",
            page: "Settings" as const,
            label: browserTools
              ? "Stop agents’ browser tools opening tabs in their browser here"
              : "Let agents’ browser tools open tabs in their browser here",
            keywords: "crew browser host agent tool browser_new_tab automation paseo attach web page",
            run: () => setBrowserTools(!browserTools),
          },
          {
            id: "board-browser-follows",
            group: "App",
            page: "Settings" as const,
            label: browserFollows
              ? "Don’t show the browser when the open agent opens a tab"
              : "Show the browser when the open agent opens a tab",
            keywords: "crew browser open tab automatically follow agent",
            run: () => setBrowserFollows(!browserFollows),
          },
        ]
      : []),
    ...(attention.notifications !== "unsupported" &&
    attention.notifications !== "denied"
      ? [
          {
            id: "notifications",
            group: "App",
            page: "Settings" as const,
            label:
              attention.notifications === "granted"
                ? "Turn desktop notifications off"
                : "Turn desktop notifications on",
            keywords: "bell alerts",
            run: () => void attention.requestNotifications(),
          },
        ]
      : []),
    ...(pageShown
      ? (
          [
            ["page-text-bigger", "Bigger text", ["⌘", "+"], "zoom in font size larger"],
            ["page-text-smaller", "Smaller text", ["⌘", "−"], "zoom out font size"],
            ["page-text-actual", "Actual text size", ["⌘", "0"], "zoom reset font size default"],
          ] as const
        ).map(([id, label, keys, words]) => ({
          id,
          group: "App",
          page: "App" as const,
          label,
          keys: [[...keys]],
          keywords: `${words} github activity settings page`,
          run: () => runAppCommand(id),
        }))
      : []),
    // In the macOS app Settings is the bar's gear (⌘,); in a browser a page that closes again.
    ...(!settingsShown
      ? [
          {
            id: "settings",
            group: "App",
            page: "Settings" as const,
            label: "Settings",
            keys: macApp() ? [["⌘", ","]] : undefined,
            keywords:
              "preferences integrations api keys secrets sounds music notifications linear github typesafe gear",
            run: () => openSettings(),
          },
        ]
      : !macApp()
        ? [
            {
              id: "settings",
              group: "App",
              page: "Settings" as const,
              label: "Close settings",
              keys: [["Esc"]],
              keywords: "preferences integrations back",
              run: closeSettings,
            },
          ]
        : []),
    ...(integrationsLoaded && !integrationsSaving
      ? (
          [
            ["linear", "Linear"],
            ["github", "GitHub notifications"],
            ["typesafe", "TypeSafe"],
            ["health", "Diagonal health"],
          ] as const
        ).map(([name, label]) => ({
          id: `integration-${name}`,
          group: "App",
          page: "Settings" as const,
          label: `${integrations[name] ? "Disable" : "Enable"} ${label}`,
          keywords: `settings optional integrations ${name} ${name === "typesafe" ? "questions reply suggestions" : name === "health" ? "diagonal status database services lights crew" : ""}`,
          run: () => {
            openSettings();
            void setIntegration(name, !integrations[name]);
          },
        }))
      : []),
    ...([ ["linear", "Linear", "API key"], ["typesafe", "TypeSafe", "API key"] ] as const)
      .filter(([name]) => integrations[name])
      .map(([name, label, what]) => ({
        id: `manage-${name}-key`,
        group: "App",
        page: "Settings" as const,
        label: `Manage ${label} ${what}…`,
        keywords: `settings ${name} secrets credentials api key token save replace remove`,
        run: () => openSettings(name),
      })),
    {
      id: "presets",
      group: "App",
      page: "Settings" as const,
      label: "Edit preset prompts…",
      keywords: "presets templates settings",
      run: openPresetEditor,
    },
    {
      id: "profiles",
      group: "App",
      page: "Settings" as const,
      label: "Edit agent profiles…",
      keywords: "profiles paseo provider model thinking mode new agent settings",
      run: () => openProfileEditor(),
    },
    {
      id: "terminal-settings",
      group: "App",
      page: "Settings" as const,
      label: "Terminal settings…",
      keywords: "terminal font family size line height spacing letter nerd font icons glyphs editor settings",
      run: () => openSettings("terminal"),
    },
    {
      id: "files-settings",
      group: "App",
      page: "Settings" as const,
      label: "Files tab settings… (text size, line height, vim keys, wrapping)",
      keywords: "files editor font text size line height spacing vim wrap code settings",
      run: () => openSettings("files"),
    },
    // Access over Tailscale (Settings → Tailscale): the release app's only, switched on the Mac.
    ...(tailnet.status?.available
      ? [
          {
            id: "tailscale-settings",
            group: "App",
            page: "Settings" as const,
            label: "Tailscale settings… (open Paseo Command on your tailnet)",
            keywords: "tailscale tailnet remote phone access serve https network",
            run: () => openSettings("tailscale"),
          },
          ...(remotePage() || tailnet.busy
            ? []
            : [
                {
                  id: "tailscale-toggle",
                  group: "App",
                  page: "Settings" as const,
                  label: tailnet.status.enabled
                    ? "Stop serving Paseo Command on your tailnet"
                    : "Open Paseo Command on your tailnet (Tailscale)",
                  keywords: "tailscale tailnet remote phone access serve https turn on off",
                  run: () => void setTailnetOn(!tailnet.status!.enabled),
                },
              ]),
          ...(tailnet.status.enabled && tailnet.status.url
            ? [
                {
                  id: "tailscale-copy",
                  group: "App",
                  page: "Settings" as const,
                  label: "Copy Paseo Command’s Tailscale address",
                  keywords: "tailscale tailnet url link address phone",
                  run: () => void copyText(tailnet.status!.url!),
                },
              ]
            : []),
        ]
      : []),
    {
      id: "radio",
      group: "App",
      page: "Settings" as const,
      label: radio.enabled ? "Turn the lofi radio off" : "Turn the lofi radio on",
      keywords: "music stream audio",
      run: () => setMusicSettings({ enabled: !radio.enabled }),
    },
    ...(!(unity && floatingVisibility.collapsed)
      ? [
          {
            id: "releases",
            group: "App",
            page: "App" as const,
            label: "What's new",
            keywords: "release notes version update changelog",
            run: () => runAppCommand("show-releases"),
          },
        ]
      : []),
    {
      id: "shortcuts",
      group: "App",
      page: "App" as const,
      label: "Keyboard shortcuts",
      keys: [["?"]],
      keywords: "keys help",
      run: () => runAppCommand("show-shortcuts"),
    },
    ...active.filter((a) => !a.hq).map((a) => {
      const ws = workspaceOf(a);
      return {
        id: `agent:${a.id}`,
        group: "Agents",
        page: "Command" as const,
        kind: "Agent",
        label: agentName(a, ws?.branch),
        detail: [ws?.project, placeText(ws?.name, "")]
          .filter(Boolean)
          .join(" · "),
        searchOnly: true,
        run: () => choose({ type: "agent", id: a.id }),
      };
    }),
    ...listedWorkspaces.map((w) => ({
      id: `workspace:${workspaceKey(w)}`,
      group: "Workspaces",
      page: "Command" as const,
      kind: "Workspace",
      label: placeText(w.name, "Workspace"),
      detail: [w.project, w.branch !== w.name ? w.branch : ""]
        .filter(Boolean)
        .join(" · "),
      searchOnly: true,
      run: () => choose({ type: "workspace", id: workspaceKey(w) }),
    })),
    ...leads.map(({ agent, project }) => {
      const pk = projectKey(project);
      const siblings = leads.filter((l) => projectKey(l.project) === pk).map((l) => l.agent);
      const labels = hqThreadLabel(agent, project, siblings);
      return {
        id: `hq:${agent.id}`,
        group: "Agents",
        page: "HQ" as const,
        label: siblings.length > 1 ? `Open HQ: ${labels.heading}` : `Open HQ for ${placeText(project.name, "Project")}`,
        detail: [labels.threadLabel, project.host ? hostText(project) : "local"].join(" · "),
        keywords: "project lead headquarters thread conversation",
        searchOnly: true,
        run: () => openLeadFromRail(agent),
      };
    }),
    ...projects.map((p) => ({
      id: `project:${projectKey(p)}`,
      group: "Projects",
      page: "Command" as const,
      kind: "Project",
      label: placeText(p.name, "Project"),
      searchOnly: true,
      run: () => choose({ type: "project", id: projectKey(p) }),
    })),
  ];
  // The tabs' Show entries in the mode bar's order (HQ, Command, GitHub, Activity),
  // in the places they take among the rest.
  const tabEntries = ["hq-show", "command-show", "github-show", "activity-show"];
  const tabSlots = paletteCommands.flatMap((c, i) => (tabEntries.includes(c.id) ? [i] : []));
  tabSlots
    .map((i) => paletteCommands[i])
    .sort((a, b) => tabEntries.indexOf(a.id) - tabEntries.indexOf(b.id))
    .forEach((c, n) => (paletteCommands[tabSlots[n]] = c));

  // What the panel's detail shows (a conversation, New agent, a workspace or project, Add project), or, on Crew,
  // its conversation side (one copy at a time: the panel's is empty while Crew shows).
  const detailView = (
    <>
                  {addingProject ? (
                    <AddProject
                      hosts={hosts}
                      projects={projects}
                      initialHost={null}
                      online={online}
                      onClose={() => setAddingProject(false)}
                      onNotice={setNotice}
                      onAdded={async (projectId, host) => {
                        await refresh();
                        // A new project has no workspace (so no place on the
                        // map): its first agent makes one.
                        openDispatch({
                          projectId: projectKey({ projectId, host }),
                        });
                      }}
                    />
                  ) : dispatchTarget ? (
                    <NewAgent
                      key={`dispatch-${dispatchRevision}`}
                      projects={projects}
                      workspaces={workspaces}
                      providers={providers}
                      hosts={hosts}
                      initial={dispatchTarget}
                      fallback={busiestProject}
                      online={online}
                      onClose={() => setDispatchTarget(null)}
                      onNotice={setNotice}
                      onDispatched={async (rawId, host) => {
                        const id = rawId ? agentClientId(rawId, host) : undefined;
                        soundEvent("dispatched");
                        setDispatchTarget(null);
                        await refresh();
                        // A handoff may finish refreshing after the user returned to HQ.
                        if (id) setSelection({ type: "agent", id });
                      }}
                    />
                  ) : agent && subagent ? (
                    <SubagentSession
                      key={`${agent.id}:${subagent.id}`}
                      agent={agent}
                      subagent={subagent}
                      parentName={agentName(agent, workspaceOf(agent)?.branch)}
                      hostName={hostLabelOf(workspaceOf(agent) ?? agent)}
                      onParent={() => choose({ type: "agent", id: agent.id })}
                      onOpen={(id) =>
                        choose({ type: "agent", id: agent.id, subagent: id })
                      }
                      onNotice={setNotice}
                    />
                  ) : agent ? (
                    <PeersContext.Provider value={peers}>
                      <Session
                        hq={hq}
                        workingOn={workingOn[agent.id]}
                        asks={asks[agent.id]}
                        key={agent.id}
                        agent={agent}
                        workspace={workspaceOf(agent)}
                        hostName={hostLabelOf(workspaceOf(agent) ?? agent)}
                        waiting={permissionAgents.has(agent.id)}
                        online={online}
                        onBack={hqShown ? undefined : onBack}
                        onSelectWorkspace={() => {
                          const ws = workspaceOf(agent);
                          if (ws)
                            choose({ type: "workspace", id: workspaceKey(ws) });
                        }}
                        onNotice={setNotice}
                        onChanged={refresh}
                        onFreshDraft={(a, settings) => {
                          const ws = workspaceOf(a);
                          const p = projectOf(a);
                          select(null);
                          openDispatch({
                            ...(ws && realWorkspaceIds.has(workspaceKey(ws))
                              ? { workspaceId: workspaceKey(ws) }
                              : p
                                ? { projectId: projectKey(p) }
                                : {}),
                            settings,
                          });
                        }}
                        onNewAgent={() => openDispatch()}
                        onOpenSubagent={(id) =>
                          choose({ type: "agent", id: agent.id, subagent: id })
                        }
                      />
                    </PeersContext.Provider>
                  ) : workspace ? (
                    <WorkspaceView
                      workspace={workspace}
                      hostName={hostLabelOf(workspace)}
                      agents={agentsAt(workspaceKey(workspace))}
                      real={realWorkspaceIds.has(workspaceKey(workspace))}
                      busy={busy}
                      online={online}
                      onBack={onBack}
                      onDispatch={() => openDispatch()}
                      onArchive={() => openArchive(workspace)}
                      archiving={archiving.has(workspaceKey(workspace))}
                      onNotice={setNotice}
                      select={choose}

                      permissionAgents={permissionAgents}
                      unread={unread}
                      onChanges={macApp() ? showWorkspaceChanges : undefined}
                    />
                  ) : project ? (
                    <ProjectView
                      project={project}
                      workspaces={listedWorkspaces.filter(
                        (w) =>
                          w.project === project.name && sameHost(w, project),
                      )}
                      agentsAt={agentsAt}
                      agents={active.filter((a) => projectOf(a) === project)}
                      online={online}
                      onBack={onBack}
                      onDispatch={() =>
                        openDispatch({ projectId: projectKey(project) })
                      }
                      onRemove={() => openRemoveProject(project)}
                      removing={removingProjects.has(projectKey(project))}
                      onNotice={setNotice}
                      select={choose}

                      permissionAgents={permissionAgents}
                      unread={unread}
                    />
                  ) : (
                    <div className="chat-empty">
                      <MessageSquare
                        size={28}
                        strokeWidth={1.5}
                        aria-hidden="true"
                      />
                      <h2>
                        {activeTarget
                          ? "This item is no longer available"
                          : "Open a conversation"}
                      </h2>
                      <p>
                        {activeTarget
                          ? "Choose another from the crew."
                          : "Pick an agent in the crew to open its conversation."}
                      </p>
                    </div>
                  )}
    </>
  );

  // Customizable tiling workspace shared by Command and HQ (agents, Roster on HQ, forks, subagents, Files, Terminal, Browser, and inline New agent drafts).
  const tiledWorkspaceNode =
    tiledActive && tilingWsKey && primaryTabId && activeLayout && agent ? (
      <TilingWorkspace
        items={workspaceTabs}
        layout={activeLayout}
        maximizedPaneId={maximizedPaneId}
        onLayoutChange={(next) => {
          setWorkspaceLayout(tilingWsKey, next);
          const nextTab = parseTabId(activeTabInFocusedPane(next));
          const applySel = (id: string, sub?: string) => {
            if (tiledHQ) {
              setHQSelection({ id, subagent: sub });
              writeStore("hq:selected", id);
            } else {
              setSelection({ type: "agent", id, ...(sub ? { subagent: sub } : {}) });
            }
          };
          if (nextTab?.kind === "agent") {
            if (selection?.type !== "agent" || selection.id !== nextTab.agentId || selection.subagent) {
              applySel(nextTab.agentId);
            }
          } else if (nextTab?.kind === "subagent") {
            if (selection?.type !== "agent" || selection.id !== nextTab.agentId || selection.subagent !== nextTab.subagentId) {
              applySel(nextTab.agentId, nextTab.subagentId);
            }
          } else if (nextTab?.kind === "fork") {
            if (selection?.type !== "agent" || selection.id !== nextTab.agentId || selection.subagent) {
              applySel(nextTab.agentId);
            }
          }
        }}
        onToggleMaximize={(paneId) => setMaximizedPane(tilingWsKey, paneId)}
        onResetLayout={() => resetWorkspaceLayout(tilingWsKey, primaryTabId, workspaceTabIds)}
        onNewAgent={(paneId, splitRight) =>
          openWorkspaceDraft(paneId, splitRight, tiledHQ ? hqDefaultDispatchTarget() : undefined)
        }
        onNewHQThread={
          tiledHQ && hqLead && online
            ? (paneId, splitRight) => void spawnHQThread(hqLead, paneId, splitRight)
            : undefined
        }
        newAgentLabel={tiledHQ ? "Dispatch worker" : undefined}
        renderTab={(tabId, { paneId, focused, visible }) => {
          const parsed = parseTabId(tabId);
          if (!parsed) return null;
          if (parsed.kind === "roster" && tiledHQ && hqProject) {
            return (
              <HQRoster
                hqProject={hqProject}
                monitoredList={hqMonitoredList}
                workers={hqRosterWorkers}
                workingOn={workingOn}
                online={online}
                onOpen={(id) => choose({ type: "agent", id })}
                onDispatch={() => openHQDispatch(undefined, false)}
                onEditLinks={() => hqLead && setHQAction({ kind: "edit", lead: hqLead })}
                onRespondPermission={(p, allow) => void respond(p, allow)}
              />
            );
          }
          if (parsed.kind === "draft") {
            const customTarget = draftTargets[tabId];
            const draftProject = agent ? projectOf(agent) : undefined;
            const initialTarget: DispatchTarget =
              customTarget ??
              (tiledHQ
                ? (hqDefaultDispatchTarget() ?? {})
                : agentWorkspace && realWorkspaceIds.has(workspaceKey(agentWorkspace))
                  ? { workspaceId: workspaceKey(agentWorkspace) }
                  : draftProject
                    ? { projectId: projectKey(draftProject) }
                    : agent.host
                      ? { host: agent.host }
                      : {});
            return (
              <NewAgent
                key={parsed.draftId}
                draftId={parsed.draftId}
                embedded
                active={focused}
                projects={projects}
                workspaces={workspaces}
                providers={providers}
                hosts={hosts}
                initial={initialTarget}
                fallback={busiestProject}
                online={online}
                onClose={() => {
                  setDraftTargets((prev) => {
                    if (!(tabId in prev)) return prev;
                    const rest = { ...prev };
                    delete rest[tabId];
                    return rest;
                  });
                  closeWorkspaceTab(tilingWsKey, primaryTabId, tabId, workspaceTabIdsRef.current);
                }}
                onNotice={setNotice}
                onDispatched={async (rawId, host, dispatchedWsKey) => {
                  const id = rawId ? agentClientId(rawId, host) : undefined;
                  soundEvent("dispatched");
                  setDraftTargets((prev) => {
                    if (!(tabId in prev)) return prev;
                    const rest = { ...prev };
                    delete rest[tabId];
                    return rest;
                  });
                  if (tiledHQ) {
                    closeWorkspaceTab(tilingWsKey, primaryTabId, tabId, workspaceTabIdsRef.current);
                    await refresh();
                    openWorkspaceTab(tilingWsKey, primaryTabId, rosterTabId(), "active", workspaceTabIdsRef.current);
                    setNotice("Dispatched worker — now live in Project roster.");
                    return;
                  }
                  if (id && dispatchedWsKey === tilingWsKey) {
                    const nextTab = agentTabId(id);
                    setPendingDispatched((prev) => (prev.includes(nextTab) ? prev : [...prev, nextTab]));
                    replaceWorkspaceTab(
                      tilingWsKey,
                      primaryTabId,
                      tabId,
                      nextTab,
                      [...workspaceTabIdsRef.current, nextTab],
                    );
                    await refresh();
                    setSelection({ type: "agent", id });
                  } else {
                    closeWorkspaceTab(tilingWsKey, primaryTabId, tabId, workspaceTabIdsRef.current);
                    await refresh();
                    if (id) setSelection({ type: "agent", id });
                  }
                }}
              />
            );
          }
          if (parsed.kind === "agent") {
            const tabAgent = wsAgents.find((a) => a.id === parsed.agentId) ?? agents.find((a) => a.id === parsed.agentId);
            if (!tabAgent) return null;
            const tabWs = workspaceOf(tabAgent);
            return (
              <AgentTileDecor
                hosts={hosts}
                projects={projects}
                workspaces={workspaces}
                agents={active}
                permissions={permissionAgents}
                questions={questionAgents}
                asking={asking}
                unread={unread}
                agentId={tabAgent.id}
                workingOn={workingOn}
              >
                <PeersContext.Provider value={peers}>
                  <Session
                    active={focused}
                    hq={tiledHQ && tabAgent.hq ? hqSessionFor(tabAgent) : undefined}
                    onOpenFork={(forkId) => openForkTab(tabAgent.id, forkId)}
                    workingOn={workingOn[tabAgent.id]}
                    asks={asks[tabAgent.id]}
                    key={tabAgent.id}
                    agent={tabAgent}
                    workspace={tabWs}
                    hostName={hostLabelOf(tabWs ?? tabAgent)}
                    waiting={permissionAgents.has(tabAgent.id)}
                    online={online}
                    onBack={onBack}
                    onSelectWorkspace={() => {
                      if (tabWs) choose({ type: "workspace", id: workspaceKey(tabWs) });
                    }}
                    onNotice={setNotice}
                    onChanged={refresh}
                    onFreshDraft={(a, settings) => {
                      const ws = workspaceOf(a);
                      const p = projectOf(a);
                      select(null);
                      openDispatch({
                        ...(ws && realWorkspaceIds.has(workspaceKey(ws))
                          ? { workspaceId: workspaceKey(ws) }
                          : p
                            ? { projectId: projectKey(p) }
                            : {}),
                        settings,
                      });
                    }}
                    onNewAgent={() => openWorkspaceDraft(paneId, false, tiledHQ ? hqDefaultDispatchTarget() : undefined)}
                    onOpenSubagent={(subId) => {
                      openWorkspaceTab(tilingWsKey, primaryTabId, subagentTabId(tabAgent.id, subId), "active", workspaceTabIds);
                      if (tiledHQ) openLead(tabAgent.id, subId);
                      else choose({ type: "agent", id: tabAgent.id, subagent: subId });
                    }}
                  />
                </PeersContext.Provider>
              </AgentTileDecor>
            );
          }
          if (parsed.kind === "fork") {
            const tabAgent = wsAgents.find((a) => a.id === parsed.agentId) ?? agents.find((a) => a.id === parsed.agentId);
            if (!tabAgent) return null;
            return (
              <TiledForkPane
                key={`${tabAgent.id}:${parsed.forkId}`}
                agent={tabAgent}
                forkId={parsed.forkId}
                active={focused}
                onCreated={(created) =>
                  replaceWorkspaceTab(
                    tilingWsKey,
                    primaryTabId,
                    forkTabId(tabAgent.id, "draft"),
                    forkTabId(tabAgent.id, created.id),
                    workspaceTabIds,
                  )
                }
                onClosed={(closedId) =>
                  closeWorkspaceTab(tilingWsKey, primaryTabId, forkTabId(tabAgent.id, closedId), workspaceTabIds)
                }
                onNotice={setNotice}
              />
            );
          }
          if (parsed.kind === "subagent") {
            const tabAgent = wsAgents.find((a) => a.id === parsed.agentId) ?? agents.find((a) => a.id === parsed.agentId);
            const sub = tabAgent?.subagents?.find((s) => s.id === parsed.subagentId);
            if (!tabAgent || !sub) return null;
            return (
              <SubagentSession
                key={`${tabAgent.id}:${sub.id}`}
                agent={tabAgent}
                subagent={sub}
                parentName={agentName(tabAgent, workspaceOf(tabAgent)?.branch)}
                hostName={hostLabelOf(workspaceOf(tabAgent) ?? tabAgent)}
                onParent={() => {
                  openWorkspaceTab(tilingWsKey, primaryTabId, agentTabId(tabAgent.id), "active", workspaceTabIds);
                  choose({ type: "agent", id: tabAgent.id });
                }}
                onOpen={(subId) => {
                  openWorkspaceTab(tilingWsKey, primaryTabId, subagentTabId(tabAgent.id, subId), "active", workspaceTabIds);
                  choose({ type: "agent", id: tabAgent.id, subagent: subId });
                }}
                onNotice={setNotice}
              />
            );
          }
          if (parsed.kind === "tool") {
            if (parsed.tool === "files" && githubWorkspace) {
              return (
                <CrashBoundary label="the Files tab" className="crew-files beside">
                  <React.Suspense fallback={null}>
                    <FilesPane
                      key={`${githubWorkspace.host ?? ""}|${githubWorkspace.id}`}
                      workspace={{
                        id: githubWorkspace.id,
                        ...(githubWorkspace.host ? { host: githubWorkspace.host } : {}),
                        name: githubWorkspace.name,
                        ...(githubWorkspace.branch ? { branch: githubWorkspace.branch } : {}),
                      }}
                    />
                  </React.Suspense>
                </CrashBoundary>
              );
            }
            if (parsed.tool === "terminal" && githubWorkspace) {
              if (!visible) return null;
              return (
                <CrashBoundary label="the terminal" className="crew-files beside">
                  <React.Suspense fallback={null}>
                    <WorkspaceTerminal
                      key="terminal"
                      mode={tiledHQ ? "hq" : "command"}
                      workspace={{
                        id: githubWorkspace.id,
                        ...(githubWorkspace.host ? { host: githubWorkspace.host } : {}),
                        name: githubWorkspace.name,
                        ...(githubWorkspace.branch ? { branch: githubWorkspace.branch } : {}),
                      }}
                    />
                  </React.Suspense>
                </CrashBoundary>
              );
            }
            if (parsed.tool === "browser") {
              if (!visible) return null;
              return (
                <CrashBoundary label="the browser" className="board-browser crew beside">
                  <React.Suspense fallback={null}>
                    <BoardBrowser
                      agent={agent}
                      name={agentName(agent, workspaceOf(agent)?.branch)}
                      blocked={confirming}
                      github={integrations.github}
                      onClose={() => closeWorkspaceTab(tilingWsKey, primaryTabId, toolTabId("browser"), workspaceTabIds)}
                      onNotice={setNotice}
                    />
                  </React.Suspense>
                </CrashBoundary>
              );
            }
          }
          return null;
        }}
      />
    ) : undefined;

  return (
    <MotionConfig reducedMotion="user" transition={spring}>
      <main
        className={`command-app${native ? ` native-command${unity ? " unity-command" : ""}` : ""}`}
        aria-label="Paseo Command"
      >
        {native && (
          <div className="native-world-frame" ref={worldFrame}>
            {hqShown && (
              <HQPage leads={leads} selected={currentHQ?.agent.id} loading={loading} add={addHQ}
                spawn={online ? (lead) => void spawnHQThread(lead) : undefined}
                spawning={hqBusy}
                unavailable={!online ? "Paseo is offline." : !projects.length ? "Add a project in ⌘K to get started." : "No other online projects are available."}
                open={openLeadFromRail} map={showMap}>
                {tiledWorkspaceNode ?? (
                  <CrewDetail hosts={hosts} projects={projects} workspaces={workspaces} agents={active}
                    permissions={permissionAgents} questions={questionAgents} asking={asking} unread={unread}
                    selection={selection} select={choose} workingOn={workingOn} detail={detailView} />
                )}
              </HQPage>
            )}
            {crewShown && (
              <CrewMap
                hosts={hosts}
                projects={projects}
                workspaces={workspaces}
                agents={active}
                permissions={permissionAgents}
                questions={questionAgents}
                asking={asking}
                unread={unread}
                selection={
                  selection?.type === "agent" && effectiveShownSubagent
                    ? { ...selection, subagent: effectiveShownSubagent }
                    : selection
                }
                select={choose}
                workingOn={workingOn}
                detail={detailView}
                tiledWorkspace={tiledWorkspaceNode}
                onFocusAgent={focusAgentTab}
                onOpenFork={openForkTab}
                focusedFork={focusedFork}
                empty={detailEmpty}
                place={crewPlace}
                onShowMap={showMap}
                onShowHQ={() => showMode("hq")}
                onShowConversation={() => postAppMenu("command")}
                loaded={!loading}
                blocked={confirming}
                onNewAgent={() => openDispatch()}
                onArchive={(w) => openArchive(w, true)}
                archiving={archiving}
              />
            )}
            {integrations.github && appMode === "github" && (
              <CrashBoundary label="the GitHub tab" className="github-view">
              <React.Suspense fallback={null}>
                <GitHubView onNotice={setNotice} onViewState={setGithubView} paseoFor={paseoFor} onOpenPaseo={openPaseo} onOpenInAgent={openPrInAgent} />
              </React.Suspense>
              </CrashBoundary>
            )}
            {showActivity && macApp() && <ActivityBadge />}
            {showActivity && appMode === "activity" && (
              <CrashBoundary label="Activity" className="activity-view">
              <React.Suspense fallback={null}>
                <ActivityView onNotice={setNotice} onViewState={setActivityView} />
              </React.Suspense>
              </CrashBoundary>
            )}
            {settingsShown && (
              <SettingsPage
                notifications={attention.notifications}
                onNotifications={() => void attention.requestNotifications()}
              />
            )}
          </div>
        )}
        {errors.length > 0 && (
          <div className="connection-error" role="alert">
            <CircleAlert size={16} />
            <div>
              <b>Can’t reach part of Paseo</b>
              {placeText(errors[0], "A request failed.")}
              {errors.length > 1 && ` (+${errors.length - 1} more)`}
            </div>
            <button
              aria-description="Ask Paseo again now"
              className="secondary"
              onClick={() => void refresh()}
            >
              <RotateCw size={12} />
              Retry
            </button>
          </div>
        )}
        <FloatingPanel
          enabled={unity}
          suppressed={panelAbsent}
          hq={{ shown: hqShown, show: (mode) => { closeSettings(); showMode(mode); } }}
          activeKey={activeKey}
          activeLabel={
            addingProject
              ? "Add project"
              : dispatchTarget
              ? "New agent"
              : activeTarget
                ? detailLabel(activeTarget)
                : "Active session"
          }
          hasActive={!!activeTarget || !!dispatchTarget || addingProject}
          openRevision={focusRevision}
          onVisibility={setFloatingVisibility}
          usage={usage}
          attention={permissions.length}
          onAttention={nextAttention}
        >
          <AppPanel>
            {/* Beside the other tabs, what is open shows here exactly as in Crew's drawer on the Command tab. */}
            {!hqShown && !crewShown && !detailEmpty && (
              <CrewDetail
                hosts={hosts}
                projects={projects}
                workspaces={workspaces}
                agents={active}
                permissions={permissionAgents}
                questions={questionAgents}
                asking={asking}
                unread={unread}
                selection={selection}
                select={choose}
                workingOn={workingOn}
                detail={detailView}
              />
            )}
          </AppPanel>
        </FloatingPanel>
        <div className="toast-stack">
          <AnimatePresence initial={false}>
            {archiveJobs.map((job) => (
              <ArchiveToast key={job.key} job={job} />
            ))}
          </AnimatePresence>
          <AnimatePresence>
            {notice && (
              <motion.div
                className="toast panel"
                role="status"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 15 }}
              >
                <Info size={15} />
                {/* Messages (some from the server) never show IDs. */}
                {placeText(
                  notice,
                  "Something happened; details are in the session.",
                )}
                <button
                  data-tip="Dismiss"
                  className="icon-btn"
                  onClick={() => setNotice("")}
                  aria-label="Dismiss notification"
                >
                  <X size={14} />
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        {hqAction && (
          <HQDialog
            action={hqAction}
            choices={availableProjects}
            allProjects={projects}
            workspaces={workspaces}
            hosts={hosts}
            configs={hqConfigs}
            close={() => setHQAction(null)}
            done={(id, warning) => {
              if (warning) setNotice(warning);
              const prevAction = hqAction;
              setHQAction(null);
              if (id && prevAction?.kind === "reset") {
                const wsKey = `hq:${projectKey(prevAction.lead.project)}`;
                const oldTab = agentTabId(prevAction.lead.agent.id);
                const nextTab = agentTabId(id);
                setPendingDispatched((prev) => (prev.includes(nextTab) ? prev : [...prev, nextTab]));
                replaceWorkspaceTab(wsKey, oldTab, oldTab, nextTab, [...workspaceTabIdsRef.current, nextTab]);
              }
              if (id) openLead(id);
              else showMode("hq");
              void refresh();
            }}
          />
        )}
        <AnimatePresence>
          {archiveWorkspace && (
            <ArchiveWorkspaceDialog
              workspace={archiveWorkspace}
              agents={active.filter(
                (a) =>
                  a.cwd === archiveWorkspace.cwd &&
                  sameHost(a, archiveWorkspace),
              )}
              onCancel={() => setArchiveWorkspace(null)}
              onConfirm={confirmArchive}
            />
          )}
          {removeProject && (
            <RemoveProjectDialog
              project={removeProject}
              workspaces={listedWorkspaces.filter(
                (w) =>
                  realWorkspaceIds.has(workspaceKey(w)) &&
                  w.project === removeProject.name &&
                  sameHost(w, removeProject),
              )}
              agents={active.filter((a) => projectOf(a) === removeProject)}
              onCancel={() => setRemoveProject(null)}
              onConfirm={() => void confirmRemoveProject()}
            />
          )}
        </AnimatePresence>
        <PresetsEditorHost />
        <ProfilesEditorHost hosts={hosts} providers={providers} />
        <CommandPalette
          commands={paletteCommands}
          shown={settingsShown ? "Settings" : MODE_PAGES[appMode]}
          blocked={confirming}
        />
        <TooltipLayer />
      </main>
    </MotionConfig>
  );
}
/** A background workspace archive: in progress, done, or failed with Retry. */
function ArchiveToast({ job }: { job: ArchiveJob }) {
  const name = placeText(job.workspace.name, "workspace");
  useEffect(() => {
    if (job.status !== "archived") return;
    const timer = setTimeout(() => dismissArchive(job.key), 5000);
    return () => clearTimeout(timer);
  }, [job.status, job.key]);
  const failed = job.status === "failed";
  return (
    <motion.div
      className={`toast panel archive-toast${failed ? " failed" : ""}`}
      role={failed ? "alert" : "status"}
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 15 }}
    >
      {job.status === "archiving" ? (
        <LoaderCircle size={15} className="spinning" />
      ) : failed ? (
        <CircleAlert size={15} />
      ) : (
        <CircleCheck size={15} />
      )}
      <span>
        {job.status === "archiving"
          ? `Archiving “${name}”…`
          : failed
            ? `Couldn’t archive “${name}”: ${placeText(job.error, "the request failed.")}`
            : `Archived workspace “${name}”`}
      </span>
      {failed && (
        <button
          className="secondary"
          aria-description={`Try archiving ${name} again`}
          onClick={() => startArchive(job.workspace)}
        >
          <RotateCw size={12} />
          Retry
        </button>
      )}
      {job.status !== "archiving" && (
        <button
          data-tip="Dismiss"
          className="icon-btn"
          onClick={() => dismissArchive(job.key)}
          aria-label="Dismiss notification"
        >
          <X size={14} />
        </button>
      )}
    </motion.div>
  );
}
// The page's crashes go to the console and the macOS app's log; one in the app leaves a word with Reload, not a blank window.
installCrashReports();
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <CrashBoundary label="Paseo Command" page>
      <App />
    </CrashBoundary>
  </React.StrictMode>,
);
