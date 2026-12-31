import { useDrawer } from "../crew/drawer";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { AtSign, ExternalLink, Eye, GitPullRequest, PanelLeftClose, PanelLeftOpen, RefreshCw, Star, UserRound } from "lucide-react";
import { readStore, removeStore, writeStore } from "../api";
import { onAppCommand } from "../appCommands";
import { modalOpen } from "../focus";
import { ResizeEdge } from "../ResizeEdge";
import { macApp, postAppLink } from "../worldBridge";
import { isTyping } from "../worldShortcut";
import { copyText } from "../nativePlatform";
import { invalidate, readPath, useGithubRead } from "./api";
import { createGithubToken } from "../GithubTokenSetup";
import { Avatar } from "./bits";
import { DiffWorkers } from "./diffWorkers";
import { useDiffSidebar } from "./DiffComments";
import type { DiffSidebar } from "./commentList";
import type { DiffLayout, DiffViewHandle } from "./DiffView";
import {
  checkPlace,
  placeLink,
  PR_TABS,
  readConversationOrder,
  readPlace,
  readRepoFilters,
  redirectChanges,
  samePlace,
  writeConversationOrder,
  writePlace,
  writeRepoFilters,
  type ConversationOrder,
  type GithubPlace,
  type PrTab,
} from "./place";
import { checkFilters, FILTER_FIELDS, type FilterField, type RepoFilters } from "./filters";
import { RepoFilterButton, RepoFilterChips, setFilter, type RepoFilterControl } from "./RepoFilters";
import { orgStarred, RepoNav, repoOrder, repoStarred, REPOS_PATH, setStar, type RepoNavControl } from "./RepoNav";
import { SCOPE_TITLE } from "./names";
import { LIST_POLL_MS, PrList } from "./PrList";
import type { PaseoMatch, PrHead } from "./paseo";
import { PrView, type ConversationThreads, type PrViewApi, type ThreadsCommand , type PrToOpen } from "./PrView";
import { actionKey, actionLabel, MERGE_ACTION_KINDS, mergeActions, mergeMethodFor, type MergeAction } from "./merge";
import { PR_SCOPES, type PrDetail, type PrList as PrListData, type PrScope, type RepoList, type ReviewEvent, type Viewer } from "./types";
import "./github.css";
import { MainHistory, type HistoryState } from "./MainHistory";

const THREADS_COMMANDS: ThreadsCommand[] = ["show-resolved", "hide-resolved", "fold", "unfold"];

/** What ⌘K needs to know: where the view is, and what the open PR or diff allows. */
export type GithubViewState = {
  place: GithubPlace;
  layout: DiffLayout;
  listShown: boolean;
  /** A diff shows (Files changed). */
  diff: boolean;
  /** The diff sidebar's Files or Comments, and how many comments its list shows. */
  sidebar: DiffSidebar;
  comments: number;
  pr?: {
    repo: string;
    number: number;
    url: string;
    title: string;
    viewerIsAuthor: boolean;
    /** Whether the token may add and remove its labels. */
    canLabel: boolean;
    open: boolean;
    pending: number;
    headRef: string;
    headRepo: string | null;
    /** The merge box's actions that apply now (a merge and auto-merge once per allowed method, the remembered first), with their words. */
    actions: { key: string; label: string; action: MergeAction }[];
    /** The Conversation's line comments: resolved ones (shown or not) and the reviews with threads (how many folded). */
    threads?: ConversationThreads;
  };
  /** The Conversation's order. */
  conversationOrder: ConversationOrder;
  canBack: boolean;
  /** The sidebar's repositories, favourites first. */
  repos: { repo: string; favourite: boolean }[];
  /** The repository in view (its list, or the open PR's) and whether it, or its owner, is starred. */
  repo?: { name: string; owner: string; starred: boolean; ownerStarred: boolean };
  /** A repository's list shows: its filters. */
  filters?: RepoFilters;
  sidebarHidden: boolean;
  history?: HistoryState;
};

const PANELS = { sidebar: 220, sidebarMin: 170, mainMin: 480 };
const SCOPE_ICON: Record<PrScope, typeof Eye> = { review: Eye, assigned: GitPullRequest, mine: UserRound, involved: AtSign };
const SCOPE_HINT: Record<PrScope, string> = {
  review: "Open pull requests waiting on your review",
  assigned: "Open pull requests assigned to you",
  mine: "Open pull requests you opened",
  involved: "Open pull requests you're assigned, mentioned in or have commented on",
};

/** The merge box's actions for ⌘K: one entry for the queue, direct merges and auto-merges per allowed method. */
function prActions(pr: PrDetail): { key: string; label: string; action: MergeAction }[] {
  const first = mergeMethodFor(pr.repo, pr.merge.methods);
  const methods = pr.merge.methods.filter((m) => m === first).concat(pr.merge.methods.filter((m) => m !== first));
  return mergeActions(pr, first)
    .flatMap((a): MergeAction[] => (a.kind === "merge" || a.kind === "auto" ? methods.map((method) => ({ kind: a.kind, method })) : [a]))
    .map((action) => ({ key: actionKey(action), label: actionLabel(action, pr), action }));
}

/**
 * The GitHub tab, in the map's place (the macOS app's mode bar), through the
 * user's own classic token (Settings → GitHub): pull requests to review:
 * those waiting on you, yours and those involving you, and each repository's
 * (favourites, starred, first) with its filters, each opening to its
 * conversation, files (the review), commits and checks.
 * Keys while the keyboard is in the view (not typing): J/K or ↓/↑ move
 * through a list (and through a diff's files), Enter or O open, Esc goes back,
 * 1–4 a PR's tabs, R review, C comment, V viewed, U unified/split, F the file
 * list (a repository's filters), T filters a diff's files,
 * S stars the repository; ⌘F finds in a diff (`DiffView`); ⇧⌘C copies the PR's
 * (or the repository's pull requests') github.com address.
 * The sidebar's inner edge resizes it and ⌘S hides
 * or shows it (both kept), whatever shows beside it.
 */
export function GitHubView({
  onNotice,
  onViewState,
  paseoFor,
  onOpenPaseo,
  onOpenInAgent,
}: {
  onNotice: (message: string) => void;
  /** Shared by list indicators and the open PR's Open Paseo agent action. */
  paseoFor?: (pr: PrHead) => PaseoMatch[];
  onOpenPaseo?: (m: PaseoMatch) => void;
  /** Open New agent on a pull request (its host chosen there). */
  onOpenInAgent?: (pr: PrToOpen) => void;
  /** The view's state for ⌘K (undefined once it goes). */
  onViewState?: (state: GithubViewState | undefined) => void;
}) {
  const compact = useDrawer() !== "wide";
  const [drawer, setDrawer] = useState(false);
  useEffect(() => { if (!compact) setDrawer(false); }, [compact]);
  const [historyState, setHistoryState] = useState<HistoryState>();
  const [place, setPlaceState] = useState<GithubPlace>(readPlace);
  // A workspace’s changes, remembered from when they were this tab’s: your editor’s now.
  useEffect(() => {
    if (redirectChanges(readStore<unknown>("github:place", null))) writePlace(place);
  }, []);
  // Where Back goes from a PR: the place it was opened from.
  const [from, setFrom] = useState<GithubPlace | null>(() => {
    const kept = readStore<unknown>("github:from", null);
    return kept ? checkPlace(kept) : null;
  });
  const go = useCallback((next: GithubPlace, keepFrom = false) => {
    setDrawer(false);
    setPlaceState((was) => {
      if (samePlace(was, next)) return was;
      if (next.kind === "pr" && !keepFrom && !(was.kind === "pr" && was.repo === next.repo && was.number === next.number)) {
        const back = was.kind === "pr" ? null : was;
        setFrom(back);
        if (back) writeStore("github:from", back);
        else removeStore("github:from");
      }
      writePlace(next);
      return next;
    });
  }, []);
  const back = useCallback(() => {
    setPlaceState((was) => {
      if (was.kind === "commits") {
        const to: GithubPlace = was.sha ? { kind: "commits", repo: was.repo } : { kind: "repo", repo: was.repo };
        writePlace(to); return to;
      }
      if (was.kind !== "pr") return was;
      const to = from ?? { kind: "prs" as const, scope: "review" as const };
      writePlace(to);
      return to;
    });
  }, [from]);

  const [layout, setLayoutState] = useState<DiffLayout>(() => (readStore<string>("github:layout", "unified") === "split" ? "split" : "unified"));
  const setLayout = (l: DiffLayout) => {
    setLayoutState(l);
    writeStore("github:layout", l);
  };
  const [savedList, setSavedList] = useState(() => readStore<boolean>("github:fileList", true) !== false);
  const [compactList, setCompactList] = useState(false);
  const listShown = compact ? compactList : savedList;
  const setListShown = useCallback((shown: boolean) => {
    if (compact) return setCompactList(shown);
    setSavedList(shown);
    writeStore("github:fileList", shown);
  }, [compact]);
  const closeCompactList = useCallback(() => setCompactList(false), []);
  const [sidebar, setSidebar] = useDiffSidebar("pr");
  const [noteCount, setNoteCount] = useState(0);
  // ⇧C: the diff's sidebar shows its comments, or its files again (shown first if hidden).
  const toggleDiffSidebar = (to?: DiffSidebar) => {
    if (!listShown) {
      setListShown(true);
      setSidebar(to ?? "comments");
    } else setSidebar(to ?? (sidebar === "comments" ? "files" : "comments"));
  };
  const [conversationOrder, setConversationOrderState] = useState<ConversationOrder>(readConversationOrder);
  const setConversationOrder = (o: ConversationOrder) => {
    setConversationOrderState(o);
    writeConversationOrder(o);
  };

  const viewer = useGithubRead<Viewer>(readPath("viewer"));
  // The sidebar's counts: each list, asked once shown (the open one polls).
  const countOf = (r: {data?: PrListData}) => r.data?.total ?? r.data?.rows.length;
  const counts = {
    review:countOf(useGithubRead<PrListData>(readPath("prs",{scope:"review"}),LIST_POLL_MS)),
    assigned:countOf(useGithubRead<PrListData>(readPath("prs",{scope:"assigned"}),LIST_POLL_MS)),
    mine:countOf(useGithubRead<PrListData>(readPath("prs",{scope:"mine"}))),
    involved:countOf(useGithubRead<PrListData>(readPath("prs",{scope:"involved"}))),
  };
  const repos = useGithubRead<RepoList>(REPOS_PATH);
  // The repository's filters, kept for each (place.ts).
  const [filtersTick, setFiltersTick] = useState(0);
  const filters = useMemo(() => (place.kind === "repo" ? readRepoFilters(place.repo) : undefined), [place, filtersTick]);
  const setFilters = useCallback((repo: string, next: RepoFilters) => {
    writeRepoFilters(repo, next);
    setFiltersTick((t) => t + 1);
  }, []);
  const filterControl = useRef<RepoFilterControl | null>(null);
  const repoNav = useRef<RepoNavControl | null>(null);
  const currentRepo = place.kind !== "prs" ? place.repo : undefined;
  const repoState = currentRepo
    ? {
        name: currentRepo,
        owner: currentRepo.split("/")[0]!,
        starred: repoStarred(repos.data?.stars, currentRepo),
        ownerStarred: orgStarred(repos.data?.stars, currentRepo.split("/")[0]!),
      }
    : undefined;
  const star = useCallback(
    (kind: "repo" | "org", name: string, starred: boolean) =>
      setStar(kind, name, starred).catch((e: unknown) => onNotice(`Couldn’t ${starred ? "star" : "unstar"} ${name}: ${e instanceof Error ? e.message : String(e)}`)),
    [onNotice],
  );

  // Opened from elsewhere (a PR link, a workspace's Changes' Review #N, Activity).
  useEffect(
    () =>
      onAppCommand("github-open", (arg) => {
        if (!redirectChanges(arg)) go(checkPlace(arg));
      }),
    [go],
  );

  // The view's size: the sidebar's width is kept, within what leaves the main column room.
  const [view, setView] = useState<HTMLElement | null>(null);
  const [viewWidth, setViewWidth] = useState(0);
  useEffect(() => {
    if (!view) return;
    const watch = new ResizeObserver(() => setViewWidth(view.clientWidth));
    watch.observe(view);
    return () => watch.disconnect();
  }, [view]);
  const [sidebarWidth, setSidebarWidth] = useState(() => readStore<number>("github:sidebarWidth", PANELS.sidebar));
  const sidebarMax = Math.max(PANELS.sidebarMin, (viewWidth || 1600) - PANELS.mainMin);
  const sidebarW = Math.round(Math.min(sidebarMax, Math.max(PANELS.sidebarMin, sidebarWidth)));
  const [savedHidden, setSavedHidden] = useState(() => readStore<boolean>("github:sidebarHidden", false) === true);
  const sidebarHidden = compact ? !drawer : savedHidden;
  const toggleSidebar = useCallback(() => {
    if (compact) return setDrawer(open => !open);
    setSavedHidden(hidden => {
      writeStore("github:sidebarHidden", !hidden);
      return !hidden;
    });
  }, [compact]);
  const findRepo = useCallback(() => {
    if (compact) setDrawer(true);
    else setSavedHidden(hidden => {
      if (hidden) writeStore("github:sidebarHidden", false);
      return false;
    });
    requestAnimationFrame(() => repoNav.current?.find());
  }, [compact]);
  useEffect(() => {
    if (!compact || !drawer || !view) return;
    const nav = view.querySelector<HTMLElement>(".gh-sidebar");
    if (!nav?.contains(document.activeElement)) nav?.querySelector<HTMLElement>(".gh-nav-item.selected, .gh-nav-item")?.focus();
    return () => { view.querySelector<HTMLElement>(".gh-show-sidebar")?.focus({ preventScroll: true }); };
  }, [compact, drawer, view]);
  // ⌘S: while GitHub shows, the page has the key, and it goes no further.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        e.stopImmediatePropagation();
        toggleSidebar();
      }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [toggleSidebar]);
  // ⇧⌘C: the shown PR's address (or the repository's pull requests'), wherever in the view, but not while typing
  // (a field keeps the key) or under a dialog. The macOS app's menus have no ⇧⌘C, so it reaches the page.
  const copyLink = useCallback(
    (url: string) =>
      void copyText(url).then(
        () => onNotice("Link copied"),
        (e: unknown) => onNotice(`Couldn’t copy the link: ${e instanceof Error ? e.message : String(e)}`),
      ),
    [onNotice],
  );
  const shownLink = placeLink(place);
  useEffect(() => {
    if (!shownLink) return;
    const key = (e: KeyboardEvent) => {
      if (!(e.metaKey && e.shiftKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === "c")) return;
      if (isTyping(e.target as HTMLElement | null) || modalOpen()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      copyLink(shownLink);
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [shownLink, copyLink]);
  const resizeSidebar = (w: number | null) => {
    const next = w === null ? PANELS.sidebar : Math.round(Math.min(sidebarMax, Math.max(PANELS.sidebarMin, w)));
    setSidebarWidth(next);
    writeStore("github:sidebarWidth", next);
  };

  const external = useCallback((url: string) => {
    // Your default browser (direct: not back to this tab); a browser opens it in another.
    if (macApp()) postAppLink(url, true);
    else window.open(url, "_blank", "noopener");
  }, []);

  const diffHandle = useRef<DiffViewHandle | null>(null);
  const prApi = useRef<PrViewApi | null>(null);
  const listKeys = useRef<((e: KeyboardEvent | React.KeyboardEvent) => boolean) | null>(null);
  const [openPr, setOpenPr] = useState<{ pr?: PrDetail; pending: number; threads?: ConversationThreads }>({ pending: 0 });
  const onPrLoaded = useCallback(
    (pr: PrDetail | undefined, pending: number, threads?: ConversationThreads) => setOpenPr({ pr, pending, ...(threads ? { threads } : {}) }),
    [],
  );

  const setTab = useCallback(
    (tab: PrTab) => setPlaceState((was) => (was.kind === "pr" && was.tab !== tab ? (writePlace({ ...was, tab }), { ...was, tab }) : was)),
    [],
  );
  const openRow = useCallback((repo: string, number: number, tab: PrTab = "conversation") => go({ kind: "pr", repo, number, tab }), [go]);

  const diffShown = (place.kind === "pr" && place.tab === "files") || (place.kind === "commits" && !!place.sha);
  useEffect(() => {
    if (!diffShown || !compact) setCompactList(false);
  }, [diffShown, compact]);
  const toggleViewed = () => {
    const path = diffHandle.current?.current();
    const pr = openPr.pr;
    if (!path || !pr || place.kind !== "pr") return;
    const on = pr.files.find((f) => f.path === path)?.viewed !== "viewed";
    // Through the view's own toggle, so the file folds as a click would.
    const box = view?.querySelector<HTMLInputElement>(`.gd-file[data-path="${CSS.escape(path)}"] .gd-viewed input`);
    if (box) box.click();
    else if (on) diffHandle.current?.step(1);
  };
  // The diff's file filter: the list shows first (hidden, its field isn't there).
  const filterDiffFiles = () => {
    if (diffHandle.current?.filterFiles()) return;
    setListShown(true);
    requestAnimationFrame(() => diffHandle.current?.filterFiles());
  };
  const refresh = () => invalidate("github/q/", "changes?");

  // ⌘K's commands.
  const current = useRef({ place, layout, listShown, diffShown, toggleViewed, filterDiffFiles, toggleDiffSidebar, setTab, back, refresh, external, openPr, filters, setFilters, star, conversationOrder });
  current.current = { place, layout, listShown, diffShown, toggleViewed, filterDiffFiles, toggleDiffSidebar, setTab, back, refresh, external, openPr, filters, setFilters, star, conversationOrder };
  useEffect(() => {
    const c = () => current.current;
    const offs = [
      onAppCommand("github-go", (arg) => {
        if (!redirectChanges(arg)) go(checkPlace(arg));
      }),
      onAppCommand("github-refresh", () => c().refresh()),
      onAppCommand("github-back", () => c().back()),
      onAppCommand("github-tab", (arg) => {
        if (PR_TABS.includes(arg as PrTab)) c().setTab(arg as PrTab);
      }),
      onAppCommand("github-layout", () => setLayout(c().layout === "split" ? "unified" : "split")),
      onAppCommand("github-files", () => setListShown(!c().listShown)),
      onAppCommand("github-filter-files", () => {
        if (c().diffShown) c().filterDiffFiles();
      }),
      onAppCommand("github-find", () => {
        if (c().diffShown) diffHandle.current?.find();
      }),
      onAppCommand("github-review", (arg) => {
        if (c().place.kind !== "pr") return;
        prApi.current?.openReview(arg === "APPROVE" || arg === "REQUEST_CHANGES" || arg === "COMMENT" ? (arg as ReviewEvent) : undefined);
      }),
      onAppCommand("github-conversation-order", (arg) =>
        setConversationOrder(arg === "newest" || arg === "oldest" ? arg : c().conversationOrder === "newest" ? "oldest" : "newest"),
      ),
      onAppCommand("github-comment", () => prApi.current?.focusComment()),
      onAppCommand("github-threads", (arg) => {
        if (c().place.kind === "pr" && THREADS_COMMANDS.includes(arg as ThreadsCommand)) prApi.current?.threads(arg as ThreadsCommand);
      }),
      onAppCommand("github-merge", (arg) => {
        const a = arg as MergeAction | undefined;
        const pr = c().openPr.pr;
        if (c().place.kind !== "pr" || !pr || !a || !MERGE_ACTION_KINDS.includes(a.kind)) return;
        // Only what applies to it now (the method among the repository's).
        if (!prActions(pr).some((x) => actionKey(x.action) === actionKey(a))) return;
        prApi.current?.mergeAction(a);
      }),
      onAppCommand("github-reviewers", () => {
        if (c().place.kind === "pr") prApi.current?.editSide("reviewers");
      }),
      onAppCommand("github-assignees", () => {
        if (c().place.kind === "pr") prApi.current?.editSide("assignees");
      }),
      onAppCommand("github-labels", () => {
        if (c().place.kind === "pr" && c().openPr.pr?.canLabel) prApi.current?.editSide("labels");
      }),
      onAppCommand("github-diff-sidebar", (arg) => {
        if (c().diffShown) c().toggleDiffSidebar(arg === "files" || arg === "comments" ? arg : undefined);
      }),
      onAppCommand("github-next-comment", () => diffHandle.current?.stepComment(1)),
      onAppCommand("github-prev-comment", () => diffHandle.current?.stepComment(-1)),
      onAppCommand("github-next-file", () => diffHandle.current?.step(1)),
      onAppCommand("github-prev-file", () => diffHandle.current?.step(-1)),
      onAppCommand("github-viewed", () => c().toggleViewed()),
      onAppCommand("github-open-browser", () => {
        const { place, openPr } = c();
        if (place.kind === "pr" && openPr.pr) c().external(openPr.pr.url);
        else if (place.kind === "commits") c().external(placeLink(place)!);
        else if (place.kind === "repo") c().external(`https://github.com/${place.repo}/pulls`);
      }),
      onAppCommand("github-star", (arg) => {
        const a = arg as { kind?: unknown; name?: unknown; starred?: unknown } | undefined;
        if ((a?.kind === "repo" || a?.kind === "org") && typeof a.name === "string" && typeof a.starred === "boolean") void c().star(a.kind, a.name, a.starred);
      }),
      onAppCommand("github-copy-link", () => {
        const url = placeLink(c().place);
        if (url) copyLink(url);
      }),
      onAppCommand("github-find-repo", () => findRepo()),
      onAppCommand("github-sidebar", () => toggleSidebar()),
      onAppCommand("github-filter", (arg) => {
        if (c().place.kind === "repo") filterControl.current?.open(FILTER_FIELDS.includes(arg as FilterField) ? (arg as FilterField) : undefined);
      }),
      onAppCommand("github-set-filter", (arg) => {
        const { place, filters } = c();
        if (place.kind !== "repo" || !filters) return;
        if (arg === "clear") return c().setFilters(place.repo, checkFilters({}));
        const a = arg as { field?: unknown; value?: unknown } | undefined;
        const value = typeof a?.value === "string" || (Array.isArray(a?.value) && a.value.every((v) => typeof v === "string")) ? (a!.value as string | string[]) : null;
        if (FILTER_FIELDS.includes(a?.field as FilterField)) c().setFilters(place.repo, checkFilters(setFilter(filters, a!.field as FilterField, value)));
      }),
    ];
    return () => offs.forEach((off) => off());
  }, [go, findRepo, toggleSidebar, copyLink]);

  useEffect(() => {
    const pr = place.kind === "pr" ? openPr.pr : undefined;
    onViewState?.({
      place,
      layout,
      listShown,
      diff: diffShown,
      sidebar,
      comments: diffShown ? noteCount : 0,
      conversationOrder,
      canBack: place.kind === "pr" || place.kind === "commits",
      ...(place.kind === "commits" && historyState ? { history: historyState } : {}),
      repos: repoOrder(repos.data),
      sidebarHidden,
      ...(repoState ? { repo: repoState } : {}),
      ...(filters ? { filters } : {}),
      ...(pr
        ? {
            pr: {
              repo: pr.repo,
              number: pr.number,
              url: pr.url,
              title: pr.title,
              viewerIsAuthor: pr.viewerIsAuthor,
              canLabel: pr.canLabel,
              open: pr.state === "open" || pr.state === "draft",
              pending: openPr.pending,
              headRef: pr.headRef,
              headRepo: pr.headRepo ?? null,
              actions: prActions(pr),
              ...(openPr.threads ? { threads: openPr.threads } : {}),
            },
          }
        : {}),
    });
  }, [place, layout, listShown, diffShown, sidebar, noteCount, conversationOrder, openPr, onViewState, repos.data, repoState?.starred, repoState?.ownerStarred, filters, sidebarHidden, historyState]);
  useEffect(() => () => onViewState?.(undefined), [onViewState]);

  const onKey = (e: ReactKeyboardEvent<HTMLElement>) => {
    const target = e.target as HTMLElement;
    if (!e.currentTarget.contains(target) || !e.key || modalOpen() || e.defaultPrevented) return;
    if (compact && drawer) {
      if (e.key === "Escape" && !isTyping(target)) { e.preventDefault(); setDrawer(false); }
      e.stopPropagation();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey || isTyping(target)) return;
    if (compact && compactList && e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setCompactList(false);
      return;
    }
    const key = e.key;
    const lower = key.toLowerCase();
    const onButton = !!target.closest("button,a,[role=button],input,label");
    let handled = true;
    if ((place.kind === "prs" || place.kind === "repo") && !(key === "Enter" && onButton) && listKeys.current?.(e)) handled = true;
    else if (place.kind === "repo" && lower === "f") filterControl.current?.open();
    else if (repoState && lower === "s") void star("repo", repoState.name, !repoState.starred);
    else if (diffShown && (lower === "j" || key === "ArrowDown") && !onButton) diffHandle.current?.step(1);
    else if (diffShown && (lower === "k" || key === "ArrowUp") && !onButton) diffHandle.current?.step(-1);
    else if (diffShown && lower === "u") setLayout(layout === "split" ? "unified" : "split");
    else if (diffShown && lower === "f") setListShown(!listShown);
    else if (diffShown && lower === "t") filterDiffFiles();
    else if (diffShown && key === "C") toggleDiffSidebar();
    else if (diffShown && lower === "n") diffHandle.current?.stepComment(e.shiftKey ? -1 : 1);
    else if (place.kind === "pr" && place.tab === "files" && lower === "v") toggleViewed();
    else if (place.kind === "pr" && /^[1-4]$/.test(key)) setTab(PR_TABS[Number(key) - 1]!);
    else if (place.kind === "pr" && lower === "r") prApi.current?.openReview();
    else if (place.kind === "pr" && lower === "c") prApi.current?.focusComment();
    else if (key === "Escape") {
      // Esc stops here: the page's own would clear the map's (hidden) selection.
      if (place.kind === "pr" || place.kind === "commits") back();
    } else handled = false;
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    } else if (/^[a-z]$/i.test(key) || key.startsWith("Arrow")) e.stopPropagation();
  };

  const navItem = (key: string, selected: boolean, icon: ReactNode, label: ReactNode, hint: string, onClick: () => void, count?: number, disabled = false) => (
    <button
      key={key}
      className={`gh-nav-item${selected ? " selected" : ""}`}
      aria-current={selected ? "page" : undefined}
      data-tip={hint}
      disabled={disabled}
      onClick={onClick}
    >
      {icon}
      <span className="gh-nav-label">{label}</span>
      {count !== undefined && count > 0 && <span className="gh-count">{count}</span>}
    </button>
  );

  const listTitle = from?.kind === "prs" ? SCOPE_TITLE[from.scope] : from?.kind === "repo" ? from.repo : SCOPE_TITLE.review;

  let main: ReactNode;
  if (place.kind === "prs") main = <PrList scope={place.scope} paseoFor={paseoFor} onOpen={(row) => openRow(row.repo, row.number)} keys={listKeys} />;
  else if (place.kind === "repo") {
    const repo = place.repo;
    const f = filters ?? checkFilters({});
    const starred = repoStarred(repos.data?.stars, repo);
    main = (
      <PrList
        key={repo.toLowerCase()}
        repo={repo}
        paseoFor={paseoFor}
        filters={f}
        title={<span>{repo}</span>}
        tools={
          <>
            <button className="page-btn" onClick={() => go({ kind: "commits", repo })}>Main commits</button>
            <RepoFilterButton repo={repo} filters={f} onFilters={(next) => setFilters(repo, next)} control={filterControl} />
            <button
              className={`icon-btn gh-star${starred ? " on" : ""}`}
              aria-pressed={starred}
              aria-label={`${starred ? "Unstar" : "Star"} ${repo}`}
              data-tip={starred ? "Unstar (S)" : "Star as a favourite (S)"}
              onClick={() => void star("repo", repo, !starred)}
            >
              <Star size={13} aria-hidden="true" fill={starred ? "currentColor" : "none"} />
            </button>
            <button className="icon-btn" aria-label={`Open ${repo}'s pull requests on GitHub`} data-tip="Open on GitHub" onClick={() => external(`https://github.com/${repo}/pulls`)}>
              <ExternalLink size={13} aria-hidden="true" />
            </button>
          </>
        }
        below={<RepoFilterChips repo={repo} filters={f} onFilters={(next) => setFilters(repo, next)} />}
        onOpen={(row) => openRow(row.repo, row.number)}
        keys={listKeys}
      />
    );
  }
  else if (place.kind === "commits") main = <MainHistory key={place.repo} repo={place.repo} sha={place.sha}
    onCommit={(sha) => go({ kind: "commits", repo: place.repo, ...(sha ? { sha } : {}) })}
    onPulls={() => go({ kind: "repo", repo: place.repo })} onExternal={external}
    layout={layout} listShown={listShown} handle={diffHandle} onState={setHistoryState}
    setCompactList={compact ? setListShown : undefined} />;
  else
    main = (
      <PrView
        key={`${place.repo}#${place.number}`}
        repo={place.repo}
        number={place.number}
        tab={place.tab}
        setTab={setTab}
        layout={layout}
        setLayout={setLayout}
        listShown={listShown}
        dismissList={compact ? closeCompactList : undefined}
        setListShown={setListShown}
        sidebar={sidebar}
        setSidebar={setSidebar}
        onNoteCount={setNoteCount}
        onBack={back}
        backLabel={listTitle}
        onExternal={external}
        onNotice={onNotice}
        diffHandle={diffHandle}
        api={prApi}
        onLoaded={onPrLoaded}
        order={conversationOrder}
        setOrder={setConversationOrder}
        {...(paseoFor && onOpenPaseo ? { paseoFor, onOpenPaseo } : {})}
        {...(onOpenInAgent ? { onOpenInAgent } : {})}
      />
    );

  return (
    <DiffWorkers>
      <section
        className={`github-view${sidebarHidden ? " sidebar-hidden" : ""}`}
        aria-label="GitHub"
        data-compact={compact || undefined}
        ref={setView}
        style={{ gridTemplateColumns: sidebarHidden ? "minmax(0, 1fr)" : `${sidebarW}px minmax(0, 1fr)` }}
        tabIndex={-1}
        onKeyDown={onKey}
      >
        {compact && drawer && <div className="gh-nav-shade" aria-hidden="true" onClick={() => setDrawer(false)} />}
        <nav className="gh-sidebar" id="github-sidebar" aria-label="GitHub places" hidden={sidebarHidden}>
            <div className="gh-sidebar-head">
              <h2>GitHub</h2>
              {compact && <button className="icon-btn" aria-label="Hide the GitHub sidebar" onClick={toggleSidebar}>
                <PanelLeftClose size={16} aria-hidden="true" />
              </button>}
              <button className="icon-btn" aria-label="Refresh GitHub" data-tip="Refresh" onClick={refresh}>
                <RefreshCw size={13} aria-hidden="true" />
              </button>
            </div>
            <div className="gh-nav">
              <h3>Pull requests</h3>
              {PR_SCOPES.map((scope) => {
                const Icon = SCOPE_ICON[scope];
                return navItem(
                  scope,
                  place.kind === "prs" && place.scope === scope,
                  <Icon size={14} aria-hidden="true" />,
                  SCOPE_TITLE[scope],
                  SCOPE_HINT[scope],
                  () => go({ kind: "prs", scope }),
                  counts[scope],
                );
              })}
              {place.kind === "pr" &&
                navItem(
                  "open-pr",
                  true,
                  <GitPullRequest size={14} aria-hidden="true" />,
                  `${place.repo.split("/")[1]}#${place.number}`,
                  `${place.repo}#${place.number}`,
                  () => setDrawer(false),
                )}
              {currentRepo && navItem("main-history", place.kind === "commits", <GitPullRequest size={14} aria-hidden="true" />, "Main commits", `Monitor ${currentRepo}’s main branch`, () => go({ kind: "commits", repo: currentRepo }))}
              <RepoNav
                list={repos.data}
                unavailable={repos.unavailable}
                current={currentRepo}
                selected={place.kind === "repo"}
                onOpen={(repo) => go({ kind: place.kind === "commits" ? "commits" : "repo", repo })}
                onNotice={onNotice}
                control={repoNav}
              />
            </div>
            {!!viewer.data?.missingScopes?.length && (
              <div className="gh-scopes" role="status">
                <p>
                  The GitHub token lacks {viewer.data.missingScopes.join(", ")}, so some of this tab won’t work.
                </p>
                <button className="page-btn" onClick={createGithubToken}>
                  Create a new token
                </button>
              </div>
            )}
            {(viewer.data || viewer.unavailable) && (
              <p className="gh-sidebar-foot">
                {viewer.data ? (
                  <>
                    <Avatar person={viewer.data.viewer} size={18} />
                    <span>{viewer.data.viewer.login}</span>
                  </>
                ) : (
                  <span className="gh-hint">{viewer.unavailable}</span>
                )}
              </p>
            )}
            <ResizeEdge
              label="Resize the GitHub sidebar"
              controls="github-sidebar"
              value={sidebarW}
              min={PANELS.sidebarMin}
              max={sidebarMax}
              grows="right"
              onResize={resizeSidebar}
              onReset={() => resizeSidebar(null)}
            />
        </nav>
        {sidebarHidden && (
          <button className="icon-btn gh-show-sidebar" aria-label="Show the GitHub sidebar" data-tip="Show the sidebar (⌘S)" onClick={toggleSidebar}>
            <PanelLeftOpen size={14} aria-hidden="true" />
          </button>
        )}
        <div className="gh-main" inert={compact && drawer}>{main}</div>
      </section>
    </DiffWorkers>
  );
}
