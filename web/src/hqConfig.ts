import type { Recipe } from "@diagonal-hq/bot-studio";
import type { Project, Workspace } from "./types";
import { projectKey } from "./workspaces";

/** Persisted per-bot settings kept in settings.json under `hq[botConfigKey]`. */
export type HQConfig = {
  /** Additional host-qualified project keys (`projectKey`) monitored by this HQ across any host. */
  linkedProjects?: string[];
  /** Custom system instructions preserved across app restarts and Dev/Release copies. */
  instructions?: string;
  /** Optional agent profile, thinking level, and permission mode used when creating/resetting this HQ. */
  profile?: string;
  thinking?: string;
  mode?: string;
  /** What the user made of its avatar (@diagonal-hq/bot-studio); without one it is drawn from the bot's id. */
  avatar?: Recipe;
};

export type HQConfigMap = Record<string, HQConfig>;

/** A bot made since bots had their own identity (`paseo-command.bot`); older bots are named by their project id. */
export const isBotId = (botId: string) => /^bot_[a-zA-Z0-9._:-]{1,120}$/.test(botId);

/** A Bot's identity: its `paseo-command.bot` label, else (a bot made before bots had one) its project id. */
export const botIdOf = (agent: { botId?: string; projectId?: string }) => agent.botId || agent.projectId;

/** Bot ids are global. A legacy project's id is unique only on its own host. */
export function botConfigKey(host: string | undefined, botId: string): string {
  return isBotId(botId) ? botId : projectKey({ projectId: botId, host });
}

/** Prefer the global entry, falling back to this host's old settings until the first save. */
export function botConfigOf(configs: HQConfigMap, host: string | undefined, botId: string): HQConfig | undefined {
  return configs[botConfigKey(host, botId)] ?? (isBotId(botId) ? configs[`${host || "local"}|${botId}`] : undefined);
}

/** A bot's workspace tiling key: its threads share one tab bar, apart from other bots in the same folder. */
export function botTilingKey(host: string | undefined, botId: string): string {
  return isBotId(botId) ? `bot:${host || "local"}:${botId}` : `hq:${projectKey({ projectId: botId, ...(host ? { host } : {}) })}`;
}

const MAX_LINKED = 50;
const MAX_KEY = 512;
/** The bot-memory plugin keeps personalities up to 16,000 characters; the mirror here keeps as much. */
export const MAX_INSTRUCTIONS = 16000;
const MAX_OPT = 120;

const cleanStr = (v: unknown, max: number): string | undefined => {
  if (typeof v !== "string") return undefined;
  const trimmed = v.trim();
  if (!trimmed || trimmed.length > max || trimmed.includes("\0")) return undefined;
  return trimmed;
};

/** An avatar's recipe as saved: a seed, a roll and at most 64 changes, each a number, toggle or short word. What a change means
 *  is the package's to say (it ignores those it doesn't know), so a newer version's parts are kept. */
export function cleanAvatar(raw: unknown): Recipe | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const { v, seed, mix, o } = raw as Record<string, unknown>;
  const name = cleanStr(seed, 200);
  if (!name) return undefined;
  const out: Recipe = { v: typeof v === "number" && Number.isInteger(v) && v > 0 ? v : 1, seed: name };
  const roll = cleanStr(mix, 64);
  if (roll) out.mix = roll;
  if (o && typeof o === "object" && !Array.isArray(o)) {
    const changes = Object.entries(o)
      .filter(
        ([key, value]) =>
          /^[a-zA-Z][a-zA-Z0-9]{0,31}$/.test(key) &&
          (typeof value === "boolean" || Number.isFinite(value) || cleanStr(value, 64) !== undefined),
      )
      .slice(0, 64);
    if (changes.length) out.o = Object.fromEntries(changes);
  }
  return out;
}

/** How a bot looks: as the user left it, else drawn from its own id, so renaming it changes nothing and its threads match. */
export function botAvatarOf(configs: HQConfigMap, agent: { id: string; host?: string; botId?: string; projectId?: string }): Recipe {
  const id = botIdOf(agent) || agent.id;
  return botConfigOf(configs, agent.host, id)?.avatar ?? { v: 1, seed: id };
}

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
  const avatar = cleanAvatar(obj.avatar);
  if (avatar) out.avatar = avatar;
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
