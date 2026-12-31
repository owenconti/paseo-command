/**
 * The session header's links: a workspace's pull request and its Linear issue.
 *
 * The PR comes from Paseo first: the daemon reports each workspace's forge
 * facts (`githubRuntime.pullRequest`, the same field the Paseo app reads), so
 * remote hosts are covered too. Only when Paseo can't tell (an older daemon,
 * forge features off, its own lookup failing) is GitHub asked, with the
 * GitHub token (`githubApi.ts`, only while the integration is on), for the
 * branch's PR in the workspace's repository (its checkout's remote), so remote
 * hosts' workspaces too. Answers are cached per repository and branch for
 * `GITHUB_LOOKUP.ttlMs`.
 *
 * CI: Paseo's `checks` and `checksStatus`, else GitHub's `statusCheckRollup`,
 * folded the way Paseo folds them. Merge queue: Paseo reports only whether
 * the base branch uses one and whether the PR is in it (its GitHub facts);
 * the entry's state, position and estimate come from a read-only GraphQL
 * query (`githubMergeQueue`).
 *
 * Linear: Paseo stores no Linear link (no field in its protocol or app), so
 * the issue key is found in the browser (src/links.ts). When Linear is enabled and has a key in secrets.json, the issue's title and state are read here for the
 * tooltip; without it nothing is fetched.
 */
import { ciSummary } from "../.blood/engine";
import { githubGraphql, githubReady } from "./githubApi";
import { integrationKey } from "./integrations";

export type PrState = "open" | "draft" | "merged" | "closed";
export type PullRequest = {
  number: number;
  title: string;
  state: PrState;
  url: string;
  /** From GitHub only (Paseo doesn't report it): for finding a Linear key. */
  body?: string;
  /** Its head's CI checks; absent when unknown. */
  ci?: Ci;
  /** Its merge queue standing; absent when unknown. */
  queue?: MergeQueue;
  /** Its review decision; absent when unknown or none. */
  review?: ReviewState;
  /** Whether it conflicts with its base branch; absent while GitHub hasn't worked it out. */
  conflicts?: boolean;
  /** Auto-merge, when it's on: GitHub merges it once its requirements pass. */
  autoMerge?: AutoMerge;
};
export type AutoMerge = {
  /** How it will merge: merge, squash or rebase. */
  method?: "merge" | "squash" | "rebase";
  /** Who turned it on. */
  by?: string;
};
export type ReviewState = "pending" | "approved" | "changes_requested";
/** One check as Paseo words it (GitHub's conclusions folded the same way). */
export type CheckStatus =
  "success" | "failure" | "pending" | "skipped" | "cancelled";
export type Check = { name: string; status: CheckStatus; url?: string };
/** The PR head's checks, rolled up as Paseo does (`computeChecksStatus`). */
export type CiState = "passing" | "failing" | "pending" | "none";
export type Ci = { state: CiState; checks: Check[] };
/** GitHub's `MergeQueueEntryState`, lower-cased. */
export type QueueState =
  "queued" | "awaiting_checks" | "mergeable" | "unmergeable" | "locked";
export type MergeQueue = {
  /** The base branch merges through a merge queue. */
  enabled: boolean;
  /** The PR is in it. */
  queued: boolean;
  /** Entry details, from GitHub only (Paseo reports just the two flags). */
  state?: QueueState;
  position?: number;
  enqueuedAt?: string;
  etaSeconds?: number;
};

const str = (v: unknown) => (typeof v === "string" ? v : "");
const httpsUrl = (v: unknown) => {
  try {
    const url = new URL(str(v));
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
};
const numberOf = (n: unknown, url: string) =>
  typeof n === "number" && Number.isInteger(n) && n > 0
    ? n
    : Number(/\/pull\/(\d+)(?:[/?#]|$)/.exec(url)?.[1]) || 0;
function stateOf(state: unknown, merged: boolean, draft: boolean): PrState {
  const s = str(state).toLowerCase();
  if (merged || s === "merged") return "merged";
  if (s === "closed") return "closed";
  return draft || s === "draft" ? "draft" : "open";
}
/** Paseo's review decision, or GitHub's (`APPROVED`, `REVIEW_REQUIRED`, …). */
function reviewOf(decision: unknown): ReviewState | undefined {
  switch (str(decision).toLowerCase()) {
    case "approved":
      return "approved";
    case "changes_requested":
      return "changes_requested";
    case "pending":
    case "review_required":
      return "pending";
  }
  return undefined;
}
/** GitHub's `mergeable` (Paseo's and GitHub's): `CONFLICTING` or `MERGEABLE`; `UNKNOWN` while it works it out. */
function conflictsOf(mergeable: unknown): boolean | undefined {
  const m = str(mergeable).toUpperCase();
  return m === "CONFLICTING" ? true : m === "MERGEABLE" ? false : undefined;
}
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s);

// ── CI checks ──────────────────────────────────────────────────────────────
/** At most this many checks travel to the browser (failing ones first). */
export const MAX_CHECKS = 40;
type Facts = Parameters<typeof ciSummary>[0]["items"][number];
type Result = { state: CiState | ""; checks: { index: number; status: CheckStatus }[] };

/** Preserve the daemon's own rollup when it supplies one. The operations on
 * titles, run attempts and states are shared with the Blood review engine.
 * Browser URLs stay on the host and only returned rows need parsing. */
function summary(raw: unknown, source: "daemon" | "github", reported = ""): Ci | undefined {
  const items: Facts[] = [];
  const links: unknown[] = [];
  if (Array.isArray(raw)) for (const c of raw) {
    if (!c || typeof c !== "object") continue;
    const context = source === "github" && (c.__typename === "StatusContext" || "context" in c);
    const name = str(context ? c.context : c.name).trim();
    if (!name) continue;
    if (source === "daemon") {
      items.push({ kind: "daemon", name, status: str(c.status) });
      links.push(c.url);
    } else {
      items.push({
        kind: context ? "context" : "run", name,
        status: str(context ? c.state : c.status).toUpperCase(),
        conclusion: str(c.conclusion).toUpperCase(),
        at: timeOf(c.startedAt, c.createdAt, c.completedAt),
      });
      links.push(context ? c.targetUrl : c.detailsUrl);
    }
  }
  const { state, checks } = ciSummary<Result>({ items, reported, listed: Array.isArray(raw), limit: MAX_CHECKS });
  if (!state) return undefined;
  return {
    state,
    checks: checks.map(({ index, status }) => {
      const url = httpsUrl(links[index]);
      return { name: clip(items[index].name!, 120), status, ...(url ? { url } : {}) };
    }),
  };
}

export function rollUp(checks: Check[]): CiState {
  const items = checks.map(c => ({ kind: "daemon", status: c.status }));
  return ciSummary<Result>({ items, limit: 0 }).state || "none";
}

export function ciFromRuntime(pr: Record<string, unknown>): Ci | undefined {
  return summary(pr.checks, "daemon", str(pr.checksStatus));
}

const timeOf = (...values: unknown[]) => {
  for (const v of values) {
    const t = Date.parse(str(v));
    if (Number.isFinite(t)) return t;
  }
  return 0;
};

/**
 * GitHub's `statusCheckRollup` contexts as checks: check runs and commit
 * status contexts, one per name (a re-run's latest attempt wins). Undefined
 * when GitHub didn't answer the field.
 */
export function ciFromRollup(rollup: unknown): Ci | undefined {
  return summary(rollup, "github");
}

// ── Merge queue ────────────────────────────────────────────────────────────
/**
 * The merge-queue flags Paseo reports among its GitHub facts
 * (`forgeSpecific`, or `github` as older daemons put it). No position or
 * state: those come from GitHub (`githubMergeQueue`). Undefined when absent.
 */
export function queueFromRuntime(
  pr: Record<string, unknown>,
): MergeQueue | undefined {
  for (const raw of [pr.forgeSpecific, pr.github]) {
    const facts = raw as Record<string, unknown> | null | undefined;
    if (!facts || typeof facts !== "object") continue;
    if (facts.forge !== undefined && facts.forge !== "github") continue;
    const queue = queueFlags(facts);
    if (queue) return queue;
  }
  return undefined;
}

function queueFlags({ isMergeQueueEnabled: enabled, isInMergeQueue: queued }: Record<string, unknown>): MergeQueue | undefined {
  if (typeof enabled !== "boolean" && typeof queued !== "boolean") return undefined;
  return { enabled: enabled === true || queued === true, queued: queued === true };
}

/** GitHub's `autoMergeRequest` (Paseo's facts or GitHub's), or undefined when it's off. */
export function autoMergeOf(raw: unknown): AutoMerge | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const method = str(r.mergeMethod).toLowerCase();
  // Paseo reports a login; GitHub an actor object.
  const by = clip(
    str(r.enabledBy) ||
      str((r.enabledBy as Record<string, unknown> | null)?.login),
    100,
  );
  return {
    ...(method === "merge" || method === "squash" || method === "rebase" ? { method } : {}),
    ...(by ? { by } : {}),
  };
}
/** Auto-merge as Paseo's GitHub facts report it (`autoMergeRequest`). */
export function autoMergeFromRuntime(
  pr: Record<string, unknown>,
): AutoMerge | undefined {
  for (const raw of [pr.forgeSpecific, pr.github]) {
    const facts = raw as Record<string, unknown> | null | undefined;
    if (!facts || typeof facts !== "object") continue;
    if (facts.forge !== undefined && facts.forge !== "github") continue;
    return autoMergeOf(facts.autoMergeRequest);
  }
  return undefined;
}

const QUEUE_STATES = new Set<string>([
  "queued",
  "awaiting_checks",
  "mergeable",
  "unmergeable",
  "locked",
]);
/** GitHub's GraphQL answer about one PR's merge queue standing. */
export function queueFromGraphql(raw: unknown): MergeQueue | null {
  const body = raw as {
    data?: { repository?: { pullRequest?: Record<string, unknown> | null } };
  } | null;
  const pr = body?.data?.repository?.pullRequest;
  if (!pr || typeof pr !== "object") return null;
  const entry = pr.mergeQueueEntry as Record<string, unknown> | null;
  const queued = pr.isInMergeQueue === true || !!entry;
  const out: MergeQueue = {
    enabled: pr.isMergeQueueEnabled === true || queued,
    queued,
  };
  if (entry && typeof entry === "object") {
    const state = str(entry.state).toLowerCase();
    if (QUEUE_STATES.has(state)) out.state = state as QueueState;
    const position = entry.position;
    if (typeof position === "number" && Number.isInteger(position))
      out.position = position;
    if (Number.isFinite(Date.parse(str(entry.enqueuedAt))))
      out.enqueuedAt = str(entry.enqueuedAt);
    const eta = entry.estimatedTimeToMerge;
    if (typeof eta === "number" && Number.isFinite(eta) && eta >= 0)
      out.etaSeconds = Math.round(eta);
  }
  return out;
}

/** The PR's state in the same GraphQL answer; undefined when unknown. */
export function prStateFromGraphql(raw: unknown): PrState | undefined {
  const body = raw as {
    data?: { repository?: { pullRequest?: Record<string, unknown> | null } };
  } | null;
  const pr = body?.data?.repository?.pullRequest;
  if (!pr || typeof pr !== "object" || !str(pr.state)) return undefined;
  return stateOf(pr.state, false, pr.isDraft === true);
}

/** The owner, repository and number of a github.com pull request URL. */
export function prCoordinates(url: string) {
  const m =
    /^https:\/\/github\.com\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100})\/pull\/(\d{1,9})(?:[/?#]|$)/.exec(
      url,
    );
  return m ? { owner: m[1], name: m[2], number: Number(m[3]) } : null;
}

/**
 * A workspace's PR as Paseo reports it: the PR, null when Paseo says there
 * is none, undefined when Paseo can't tell (then GitHub may be asked).
 */
export function prFromRuntime(
  runtime: unknown,
): PullRequest | null | undefined {
  if (!runtime || typeof runtime !== "object") return undefined;
  const rt = runtime as Record<string, unknown>;
  if (rt.featuresEnabled === false || rt.error) return undefined;
  if (rt.pullRequest === null) return null;
  const pr = rt.pullRequest as Record<string, unknown> | undefined;
  if (!pr || typeof pr !== "object") return undefined;
  const url = httpsUrl(pr.url);
  if (!url) return undefined;
  const number = numberOf(pr.number, url);
  if (!number) return undefined;
  const ci = ciFromRuntime(pr);
  const queue = queueFromRuntime(pr);
  const review = reviewOf(pr.reviewDecision);
  const conflicts = conflictsOf(pr.mergeable);
  const autoMerge = autoMergeFromRuntime(pr);
  return {
    number,
    title: clip(str(pr.title), 300),
    state: stateOf(pr.state, pr.isMerged === true, pr.isDraft === true),
    url,
    ...(ci ? { ci } : {}),
    ...(queue ? { queue } : {}),
    ...(review ? { review } : {}),
    ...(conflicts !== undefined ? { conflicts } : {}),
    ...(autoMerge ? { autoMerge } : {}),
  };
}

// ── GitHub fallback ────────────────────────────────────────────────────────
export const GITHUB_LOOKUP = { ttlMs: 15000 };
export type PrAnswer = { available: boolean; pr: PullRequest | null };
/** Branches that never have a PR of their own. */
export const BASE_BRANCHES = /^(main|master|HEAD)?$/;

/** `owner/name` from a repository's page (`https://github.com/owner/name`) or `owner/name` itself. */
export function repoCoordinates(repo: string | undefined | null) {
  const m = /^(?:https:\/\/github\.com\/)?([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100})\/?$/.exec(repo ?? "");
  if (!m || m[2] === "." || m[2] === "..") return null;
  return { owner: m[1]!, name: m[2]!.replace(/\.git$/, "") };
}

const PR_FIELDS = `number title state isDraft url body reviewDecision mergeable isMergeQueueEnabled isInMergeQueue
  autoMergeRequest { mergeMethod enabledBy { login } }
  commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100) { nodes {
    __typename
    ... on CheckRun { name status conclusion detailsUrl startedAt completedAt }
    ... on StatusContext { context state targetUrl createdAt }
  } } } } } }`;
const BRANCH_PR_QUERY = `query BranchPullRequest($owner: String!, $name: String!, $branch: String!) {
  repository(owner: $owner, name: $name) {
    pullRequests(headRefName: $branch, first: 1, orderBy: { field: CREATED_AT, direction: DESC }) { nodes { ${PR_FIELDS} } }
  }
}`;

/** A GraphQL pull request (`PR_FIELDS`) as a PullRequest, its checks included. */
export function prFromGraphql(raw: unknown): PullRequest | null {
  const pr = raw as Record<string, unknown> | null;
  const url = httpsUrl(pr?.url);
  if (!pr || !url) return null;
  const number = numberOf(pr.number, url);
  if (!number) return null;
  const commit = (pr.commits as { nodes?: { commit?: { statusCheckRollup?: { contexts?: { nodes?: unknown } } | null } }[] } | null)
    ?.nodes?.[0]?.commit;
  const rollup = commit?.statusCheckRollup;
  const ci = rollup ? ciFromRollup(rollup.contexts?.nodes) : undefined;
  const review = reviewOf(pr.reviewDecision);
  const conflicts = conflictsOf(pr.mergeable);
  const queue = queueFlags(pr);
  const autoMerge = autoMergeOf(pr.autoMergeRequest);
  return {
    number,
    title: clip(str(pr.title), 300),
    state: stateOf(pr.state, false, pr.isDraft === true),
    url,
    ...(str(pr.body) ? { body: clip(str(pr.body), 4000) } : {}),
    ...(ci ? { ci } : {}),
    ...(queue ? { queue } : {}),
    ...(review ? { review } : {}),
    ...(conflicts !== undefined ? { conflicts } : {}),
    ...(autoMerge ? { autoMerge } : {}),
  };
}

const prCache = new Map<string, { at: number; value: Promise<PrAnswer> }>();

/**
 * The newest PR GitHub has for `branch` in `repo` (its page or `owner/name`).
 * Never throws: GitHub off, no token, or failing is `available: false`;
 * no PR for the branch is `pr: null`.
 */
export function githubPullRequest(repo: string | undefined | null, branch: string, now = Date.now()): Promise<PrAnswer> {
  if (BASE_BRANCHES.test(branch.trim())) return Promise.resolve({ available: true, pr: null });
  const at = repoCoordinates(repo);
  if (!at || !branch.trim() || !githubReady()) return Promise.resolve({ available: false, pr: null });
  const key = `${at.owner}/${at.name}\n${branch}`;
  const hit = prCache.get(key);
  if (hit && now - hit.at < GITHUB_LOOKUP.ttlMs) return hit.value;
  const value = githubGraphql(BRANCH_PR_QUERY, { owner: at.owner, name: at.name, branch }).then(
    (data): PrAnswer => {
      const repository = data.repository as { pullRequests?: { nodes?: unknown[] } } | null;
      if (!repository) return { available: false, pr: null };
      const node = repository.pullRequests?.nodes?.[0];
      return { available: true, pr: node ? prFromGraphql(node) : null };
    },
    (): PrAnswer => ({ available: false, pr: null }),
  );
  prCache.set(key, { at: now, value });
  if (prCache.size > 500) prCache.delete(prCache.keys().next().value!);
  return value;
}
const QUEUE_QUERY = `query PullRequestMergeQueue($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      state
      isDraft
      isMergeQueueEnabled
      isInMergeQueue
      mergeQueueEntry { state position estimatedTimeToMerge enqueuedAt }
    }
  }
}`;
export type QueueAnswer = {
  available: boolean;
  queue: MergeQueue | null;
  /** The PR's state as GitHub has it now, which Paseo's may lag behind. */
  state?: PrState;
};
const queueCache = new Map<
  string,
  { at: number; value: Promise<QueueAnswer> }
>();

/**
 * The PR's merge queue standing, from a read-only GraphQL query; github.com
 * PRs only. Never throws: GitHub off, no token, or failing is
 * `available: false`; a PR GitHub doesn't know is `queue: null`.
 */
export function githubMergeQueue(
  prUrl: string,
  now = Date.now(),
): Promise<QueueAnswer> {
  const at = prCoordinates(prUrl);
  if (!at || !githubReady()) return Promise.resolve({ available: false, queue: null });
  const key = `${at.owner}/${at.name}#${at.number}`;
  const hit = queueCache.get(key);
  if (hit && now - hit.at < GITHUB_LOOKUP.ttlMs) return hit.value;
  const value = githubGraphql(QUEUE_QUERY, { owner: at.owner, name: at.name, number: at.number }).then(
    (data): QueueAnswer => {
      const raw = { data };
      const state = prStateFromGraphql(raw);
      return {
        available: true,
        queue: queueFromGraphql(raw),
        ...(state && { state }),
      };
    },
    (): QueueAnswer => ({ available: false, queue: null }),
  );
  queueCache.set(key, { at: now, value });
  if (queueCache.size > 500) queueCache.delete(queueCache.keys().next().value!);
  return value;
}

// ── Linear ─────────────────────────────────────────────────────────────────
export const LINEAR = {
  ttlMs: 60000,
  timeoutMs: 8000,
  endpoint: "https://api.linear.app/graphql",
  /** Tests inject this; nothing else calls Linear. */
  fetch: ((...args: Parameters<typeof fetch>) =>
    fetch(...args)) as typeof fetch,
};
export type LinearAnswer =
  | { available: false }
  | {
      available: true;
      issue: { key: string; title: string; state: string; url: string } | null;
    };
const KEY = /^([a-z]{2,5}\d?)-(\d{1,6})$/i;
const issueCache = new Map<
  string,
  { token: string; at: number; value: Promise<LinearAnswer> }
>();

/** The issue's title and state, only when Linear is enabled and configured. */
export function linearIssue(
  rawKey: string,
  now = Date.now(),
): Promise<LinearAnswer> {
  const key = rawKey.trim().toUpperCase();
  if (!KEY.test(key)) return Promise.reject(new Error("Invalid issue key"));
  const token = integrationKey("linear");
  if (!token) return Promise.resolve({ available: false });
  const hit = issueCache.get(key);
  if (hit?.token === token && now - hit.at < LINEAR.ttlMs) return hit.value;
  const value = (async (): Promise<LinearAnswer> => {
    const res = await LINEAR.fetch(LINEAR.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: token },
      body: JSON.stringify({
        query:
          "query Issue($id: String!) { issue(id: $id) { identifier title url state { name } } }",
        variables: { id: key },
      }),
      signal: AbortSignal.timeout(LINEAR.timeoutMs),
    });
    const body = (await res.json().catch(() => null)) as {
      data?: { issue?: Record<string, unknown> | null };
    } | null;
    const issue = body?.data?.issue;
    if (!res.ok || !body?.data) return { available: false };
    if (!issue) return { available: true, issue: null };
    const state = issue.state as { name?: unknown } | null;
    return {
      available: true,
      issue: {
        key: str(issue.identifier).toUpperCase() || key,
        title: clip(str(issue.title), 300),
        state: clip(str(state?.name), 60),
        url: httpsUrl(issue.url) ?? "",
      },
    };
  })().catch((): LinearAnswer => ({ available: false }));
  issueCache.set(key, { token, at: now, value });
  if (issueCache.size > 500) issueCache.delete(issueCache.keys().next().value!);
  return value;
}

/**
 * Forgets what's looked up about a PR (`owner/name` and number) and its
 * repository's branch PRs, after the GitHub tab changed it (merged, closed,
 * auto-merge, queued): the map's medallions and the header ask again.
 */
export function forgetPullRequest(repo: string, number: number) {
  const r = repo.toLowerCase();
  for (const key of [...prCache.keys()]) if (key.toLowerCase().startsWith(`${r}\n`)) prCache.delete(key);
  for (const key of [...queueCache.keys()]) if (key.toLowerCase() === `${r}#${number}`) queueCache.delete(key);
}

export function resetLinks() {
  prCache.clear();
  queueCache.clear();
  issueCache.clear();
}
