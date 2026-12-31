import { reviewIndex, reviewKeys } from "../../.blood/engine";
import { lastActive } from "../fleetView";
import { hostText, placeText } from "../names";
import { isArchived, isWorking, type Agent, type Host, type Workspace } from "../types";
import { prPlaceOf } from "./place";

/** What a PR says about where its branch lives: its repository, number, head branch and head repository. */
export type PrHead = {
  repo: string;
  number: number;
  headRef: string;
  /** The repository its branch is in (a fork's for a PR from one); null when GitHub has none (a deleted fork), absent when unknown. */
  headRepo?: string | null;
};

/** A Paseo workspace with the PR's branch checked out, and its most recent agent (none: the workspace itself opens). */
export type PaseoMatch = {
  workspace: Workspace;
  agent?: Agent;
  /** Only last-known session data is available from this host. */
  offline?: boolean;
  /** Paseo names this PR as the workspace's, or the branch and remote match. */
  by: "pr" | "branch";
  /** How the chooser names it: host · project · workspace. */
  label: string;
};

/** `owner/name` from a workspace's repository page (`https://github.com/owner/name`). */
export function repoOf(page: string | undefined): string | undefined {
  const m = page && /^https:\/\/(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(page);
  return m ? `${m[1]}/${m[2]}` : undefined;
}

/**
 * The workspaces (on any host) that have the PR's head branch checked out:
 * those Paseo already names the PR for, then those on the head branch whose
 * remote is the PR's head repository (a fork's, for a PR from one; never the
 * base's then). A workspace Paseo names another PR for doesn't match by its
 * branch. Each comes with its most recent agent (one working counts as
 * active now; listed subagents and archived ones aside); Paseo's own
 * matches first, then by that agent's last activity.
 */
export function paseoMatches(pr: PrHead, workspaces: Workspace[], agentsOf: (w: Workspace) => Agent[], hosts: Host[] = [], now = Date.now()): PaseoMatch[] {
  return workspaceMatches(workspaces, agentsOf, hosts, now)(pr);
}

type IndexedMatch = { key: string; workspace: number; agent: number; by: PaseoMatch["by"]; offline: boolean };

/** The GitHub list asks once per visible PR. Prepare the associations lazily
 * and keep them for this fleet revision, including for a newly opened PR. */
export function workspaceMatches(workspaces: Workspace[], agentsOf: (w: Workspace) => Agent[], hosts: Host[], time?: number) {
  let index: Map<string, PaseoMatch[]> | undefined;
  function build() {
    const now = time ?? Date.now();
    const groups = workspaces.map(agentsOf);
    const links = reviewIndex<IndexedMatch[]>({
      now,
      workspaces: workspaces.map((w, i) => {
        const named = w.pr && prPlaceOf(w.pr.url);
        const host = hosts.find(h => w.host ? h.serverId === w.host : h.local);
        return {
          remote: repoOf(w.repo)?.toLowerCase(), branch: w.branch || "",
          namedRepo: named?.repo.toLowerCase(), number: named?.number,
          offline: !!w.stale || host?.state === "offline" || host?.state === "stale" || host?.status === "offline",
          members: groups[i].map(agent => {
            const at = lastActive(agent, {}, now);
            return {
              archived: isArchived(agent), child: !!agent.child, working: isWorking(agent),
              stale: !!agent.stale, at: Number.isFinite(at) ? at : undefined,
            };
          }),
        };
      }),
    });
    const result = new Map<string, PaseoMatch[]>();
    for (const link of links) {
      const workspace = workspaces[link.workspace];
      const agent = groups[link.workspace][link.agent];
      const rows = result.get(link.key) ?? [];
      rows.push({ workspace, by: link.by, label: matchLabel(workspace, hosts),
        ...(agent ? { agent } : {}), ...(link.offline ? { offline: true } : {}) });
      result.set(link.key, rows);
    }
    return result;
  }
  return (pr: PrHead) => {
    const head = pr.headRepo === undefined ? pr.repo : pr.headRepo;
    const keys = reviewKeys<string[]>({
      repo: pr.repo.toLowerCase(), number: pr.number, headRepo: head?.toLowerCase() ?? "", branch: pr.headRef || "",
    });
    const known = index ??= build();
    return keys.flatMap(key => known.get(key) ?? []);
  };
}

/** How a match is named in the chooser: host (by the hosts list's name, else the row's) · project · workspace. */
export function matchLabel(w: Workspace, hosts: Host[] = []) {
  const host = w.host ? hosts.find((h) => h.serverId === w.host) : undefined;
  return [w.host ? hostText(host ?? w) : "local", placeText(w.project, "Project"), placeText(w.name || w.branch, "Workspace")].join(" · ");
}
