import { checks, review } from "../../.blood/engine";
/**
 * A PR's merge box, as GitHub's: what's blocking a merge and why, and which
 * actions apply to it now that the token may take (merge, auto-merge, the
 * merge queue, ready for review or draft, update branch, close, reopen,
 * delete branch). The header, the Merge section and ⌘K all ask here, so each
 * offers the same actions under the same conditions.
 */
import { readStore, writeStore } from "../api";
import type { MergeMethod, PrDetail } from "./types";

export const METHOD_BUTTON: Record<MergeMethod, string> = {
  merge: "Merge pull request",
  squash: "Squash and merge",
  rebase: "Rebase and merge",
};
export const METHOD_HINT: Record<MergeMethod, string> = {
  merge: "All commits from this branch will be added to the base branch via a merge commit.",
  squash: "The commits from this branch will be combined into one commit in the base branch.",
  rebase: "The commits from this branch will be rebased and added to the base branch.",
};
/** How auto-merge (or a past merge) merges, in a sentence: "squash and merge". */
export const METHOD_WORDS: Record<MergeMethod, string> = { merge: "merge commit", squash: "squash and merge", rebase: "rebase and merge" };

/** Something standing between the PR and merging: `block` stops it, `warn` is worth knowing. */
export type Blocker = { key: string; text: string; level: "block" | "warn" };

/** Its checks' state, from its check runs (as the header's icon). */
export function checksOf(pr: Pick<PrDetail, "checkRuns">): "passing" | "failing" | "pending" | null {
  return checks<"passing" | "failing" | "pending" | "">(pr.checkRuns.map(c => c.state)) || null;
}

type MergeView = {
  ready: boolean;
  admin: boolean;
  direct: boolean;
  automatic: boolean;
  primary: boolean;
  notices: Blocker[];
  actions: MergeAction[];
};

/** Only current branch rules and capabilities go into the decision. The
 * provider token and the mutation itself stay behind the local API. */
function mergeView(pr: PrDetail, chosen?: MergeMethod | null) {
  const m = pr.merge;
  return review<MergeView>({
    state: pr.state, status: m.status, conflict: pr.mergeable === "conflicting",
    review: pr.reviewDecision ?? "", checks: pr.checkRuns.map(c => c.state),
    methods: m.methods, note: m.methodsNote ?? "", chosen: chosen ?? "",
    queue_required: m.queueRequired, queued: !!m.queue, automatic: !!m.autoMerge,
    auto_allowed: m.autoMergeAllowed, enable: m.canEnableAutoMerge, disable: m.canDisableAutoMerge,
    merge: m.canMerge, admin: m.canMergeAsAdmin, update: m.canUpdate,
    update_branch: m.canUpdateBranch, close: m.canClose, reopen: m.canReopen, delete: m.canDeleteBranch,
  });
}

export const mergeableNow = (pr: PrDetail): boolean => mergeView(pr).ready;
export const blockers = (pr: PrDetail): Blocker[] => mergeView(pr).notices;

/** What the merge box can do with it. Each needs confirming but Ready, Draft, Update, Reopen, Disable auto-merge and the queue. */
export type MergeAction =
  | { kind: "merge"; method: MergeMethod }
  | { kind: "auto"; method: MergeMethod }
  | { kind: "auto-queue" }
  | { kind: "auto-off" }
  | { kind: "queue" }
  | { kind: "dequeue" }
  | { kind: "ready" }
  | { kind: "draft" }
  | { kind: "update"; method: "merge" | "rebase" }
  | { kind: "close" }
  | { kind: "reopen" }
  | { kind: "delete-branch" };

export const MERGE_ACTION_KINDS: MergeAction["kind"][] = ["merge", "auto", "auto-queue", "auto-off", "queue", "dequeue", "ready", "draft", "update", "close", "reopen", "delete-branch"];

export const adminMerge = (pr: PrDetail): boolean => mergeView(pr).admin;
export const canMergeNow = (pr: PrDetail): boolean => mergeView(pr).direct;
export const canAutoMerge = (pr: PrDetail): boolean => mergeView(pr).automatic;
export const mergeActions = (pr: PrDetail, chosen: MergeMethod | null): MergeAction[] =>
  mergeView(pr, chosen).actions;

/** An action's words, for the menus and ⌘K (those that open a confirmation end in "…"). */
export function actionLabel(a: MergeAction, pr: Pick<PrDetail, "headRef">): string {
  switch (a.kind) {
    case "merge":
      return `${METHOD_BUTTON[a.method]}…`;
    case "auto":
      return `Enable auto-merge (${METHOD_WORDS[a.method]})…`;
    case "auto-queue":
      return "Merge when ready (enable auto-merge into the merge queue)";
    case "auto-off":
      return "Disable auto-merge";
    case "queue":
      return "Merge when ready (add to the merge queue)";
    case "dequeue":
      return "Remove from the merge queue";
    case "ready":
      return "Ready for review";
    case "draft":
      return "Convert to draft";
    case "update":
      return a.method === "merge" ? "Update branch with a merge commit" : "Update branch by rebasing";
    case "close":
      return "Close pull request…";
    case "reopen":
      return "Reopen pull request";
    case "delete-branch":
      return `Delete branch ${pr.headRef}`;
  }
}

/**
 * An action's short words, for the Merge section's buttons (⌘K and ⋯ keep
 * `actionLabel`'s). A merge past unmet requirements says it bypasses them.
 */
export function shortActionLabel(a: MergeAction, pr: PrDetail): string {
  switch (a.kind) {
    case "merge":
      return `${mergeButton(pr, a.method)}…`;
    case "auto":
      return "Auto-merge…";
    case "auto-queue":
    case "queue":
      return "Merge when ready";
    case "dequeue":
      return "Remove from queue";
    case "update":
      return a.method === "merge" ? "Update branch" : "Rebase branch";
    case "close":
      return "Close…";
    case "reopen":
      return "Reopen";
    case "delete-branch":
      return "Delete branch";
    default:
      return actionLabel(a, pr);
  }
}

/** The merge button's words: its method's, and "(bypass)" for an administrator's merge past unmet requirements. */
export const mergeButton = (pr: PrDetail, method: MergeMethod) => (adminMerge(pr) && !mergeableNow(pr) ? `${METHOD_BUTTON[method]} (bypass)` : METHOD_BUTTON[method]);

/**
 * Merging is the PR's next step: it can merge (or join its queue) now, its
 * requirements met. Then Merge is the view's primary action; otherwise (a
 * review required, checks pending, an administrator's bypass) Review is.
 */
export function mergeLeads(pr: PrDetail, chosen: MergeMethod | null): boolean {
  return mergeView(pr, chosen).primary;
}

/** An action as a stable key (⌘K's id, a menu item's). */
export const actionKey = (a: MergeAction) => ("method" in a ? `${a.kind}:${a.method}` : a.kind);

// ── Remembered choices ───────────────────────────────────────────────────────
/** The merge method last used in `repo`, while it's still allowed; else the first allowed; null when none is. */
export function mergeMethodFor(repo: string, methods: MergeMethod[]): MergeMethod | null {
  const kept = readStore<Record<string, string>>("github:mergeMethod", {})[repo.toLowerCase()];
  return methods.includes(kept as MergeMethod) ? (kept as MergeMethod) : (methods[0] ?? null);
}
export function rememberMergeMethod(repo: string, method: MergeMethod): void {
  const kept = readStore<Record<string, string>>("github:mergeMethod", {});
  writeStore("github:mergeMethod", { ...kept, [repo.toLowerCase()]: method });
}
/** Whether to delete the head branch after merging (one choice for every PR; on by default, as GitHub suggests it). */
export const deleteAfterMerge = () => readStore<boolean>("github:deleteBranchAfterMerge", true) !== false;
export const rememberDeleteAfterMerge = (on: boolean) => writeStore("github:deleteBranchAfterMerge", on);

/** It can offer deleting the branch after merging: the token may, and the repository doesn't already. */
export const offersDelete = (pr: PrDetail) => pr.merge.canDeleteBranch && !pr.merge.deleteBranchOnMerge;
