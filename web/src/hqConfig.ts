import type { Project, Workspace } from "./types";
import { projectKey } from "./workspaces";

/** Persisted per-HQ settings kept in settings.json under `hq[projectKey]`. */
export type HQConfig = {
  /** Additional host-qualified project keys (`projectKey`) monitored by this HQ across any host. */
  linkedProjects?: string[];
  /** Custom system instructions preserved across app restarts and Dev/Release copies. */
  instructions?: string;
  /** Optional agent profile, thinking level, and permission mode used when creating/resetting this HQ. */
  profile?: string;
  thinking?: string;
  mode?: string;
};

export type HQConfigMap = Record<string, HQConfig>;

const MAX_LINKED = 50;
const MAX_KEY = 512;
const MAX_INSTRUCTIONS = 4000;
const MAX_OPT = 120;

const cleanStr = (v: unknown, max: number): string | undefined => {
  if (typeof v !== "string") return undefined;
  const trimmed = v.trim();
  if (!trimmed || trimmed.length > max || trimmed.includes("\0")) return undefined;
  return trimmed;
};

/** Validates untrusted JSON for a single HQ config entry. */
export function sanitizeHQConfig(raw: unknown): HQConfig | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const out: HQConfig = {};
  if (Array.isArray(obj.linkedProjects)) {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const item of obj.linkedProjects) {
      const k = cleanStr(item, MAX_KEY);
      if (k && !seen.has(k)) {
        seen.add(k);
        list.push(k);
        if (list.length >= MAX_LINKED) break;
      }
    }
    if (list.length) out.linkedProjects = list;
  }
  const instructions = cleanStr(obj.instructions, MAX_INSTRUCTIONS);
  if (instructions) out.instructions = instructions;
  const profile = cleanStr(obj.profile, MAX_OPT);
  if (profile) out.profile = profile;
  const thinking = cleanStr(obj.thinking, MAX_OPT);
  if (thinking) out.thinking = thinking;
  const mode = cleanStr(obj.mode, MAX_OPT);
  if (mode) out.mode = mode;
  return Object.keys(out).length ? out : {};
}

export function sanitizeHQConfigs(raw: unknown): HQConfigMap {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: HQConfigMap = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!key || key.length > MAX_KEY || key.includes("\0")) continue;
    const clean = sanitizeHQConfig(value);
    if (clean && Object.keys(clean).length) out[key] = clean;
  }
  return out;
}

/** Normalized lowercase `owner/name` Git repository for a project, derived from its workspaces. */
export function projectRepo(
  project: Pick<Project, "projectId" | "host">,
  workspaces: Pick<Workspace, "projectId" | "host" | "repo">[],
): string | null {
  const host = project.host ?? "";
  for (const w of workspaces) {
    if (w.projectId === project.projectId && (w.host ?? "") === host && w.repo) {
      const norm = w.repo.trim().toLowerCase();
      if (norm) return norm;
    }
  }
  return null;
}

export type MonitoredProjects = {
  /** All monitored host-qualified project keys (own project + same-repo projects on other hosts + linked projects). */
  keys: Set<string>;
  /** Projects on other hosts automatically matched because they share the same Git repository. */
  autoKeys: Set<string>;
  /** Projects explicitly linked by the user in HQ settings. */
  linkedKeys: Set<string>;
};

/** Computes the full set of projects monitored by an HQ lead across all hosts. */
export function monitoredProjects(
  hqProject: Pick<Project, "projectId" | "host">,
  projects: Pick<Project, "projectId" | "host">[],
  workspaces: Pick<Workspace, "projectId" | "host" | "repo">[],
  linkedProjects?: string[],
): MonitoredProjects {
  const ownKey = projectKey(hqProject);
  const keys = new Set<string>([ownKey]);
  const autoKeys = new Set<string>();
  const linkedKeys = new Set<string>();

  const repo = projectRepo(hqProject, workspaces);
  if (repo) {
    for (const p of projects) {
      const k = projectKey(p);
      if (k === ownKey) continue;
      if (projectRepo(p, workspaces) === repo) {
        autoKeys.add(k);
        keys.add(k);
      }
    }
  }

  if (linkedProjects?.length) {
    for (const k of linkedProjects) {
      if (!k || k === ownKey) continue;
      linkedKeys.add(k);
      keys.add(k);
    }
  }

  return { keys, autoKeys, linkedKeys };
}
