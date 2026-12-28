import { useEffect, useSyncExternalStore } from "react";
import { api, readStore } from "./api";
import type { Recipe } from "@diagonal-hq/bot-studio";
import { botAvatarOf, botConfigKey, botConfigOf, sanitizeHQConfigs, type HQConfig, type HQConfigMap } from "./hqConfig";
import type { Agent } from "./types";

type State = {
  configs: HQConfigMap;
  loaded: boolean;
};

let state: State = { configs: {}, loaded: false };
const listeners = new Set<() => void>();
let inflight: Promise<void> | undefined;

const emit = () => listeners.forEach((l) => l());
const setState = (next: Partial<State>) => {
  state = { ...state, ...next };
  emit();
};

export function patchHQConfigs(raw: unknown) {
  setState({ configs: sanitizeHQConfigs(raw), loaded: true });
}

export async function refreshHQConfigs() {
  if (inflight) return inflight;
  inflight = api<{ hq?: unknown }>("hq")
    .then(
      (res) => setState({ configs: sanitizeHQConfigs(res.hq), loaded: true }),
      () => setState({ configs: { ...state.configs }, loaded: true }),
    )
    .finally(() => {
      inflight = undefined;
    });
  return inflight;
}

/** Reads server-persisted HQ config with fallback to legacy localStorage instructions. */
export function getHQConfig(configs: HQConfigMap, host: string | undefined, botId: string): HQConfig {
  const saved = botConfigOf(configs, host, botId);
  // Only an avatar saved: the old instructions haven't been moved to the file yet.
  if (saved && Object.keys(saved).some((k) => k !== "avatar")) return saved;
  const legacy = readStore<{ instructions?: string }>(`hq:${botConfigKey(host, botId)}`, {});
  return { ...(legacy.instructions ? { instructions: legacy.instructions } : {}), ...saved };
}

export function useHQConfigs(): HQConfigMap {
  const value = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state.configs,
  );
  useEffect(() => {
    if (!state.loaded) void refreshHQConfigs();
  }, []);
  return value;
}

/** How each bot looks: its recipe, null until the settings are read (a blank, never the wrong face for a moment), and
 *  undefined for an agent that isn't a bot, which keeps its robot in its model's colour. */
export function useBotAvatars(): (agent: Agent | undefined) => Recipe | null | undefined {
  const configs = useHQConfigs();
  const loaded = state.loaded;
  return (agent) => (agent?.hq ? (loaded ? botAvatarOf(configs, agent) : null) : undefined);
}

if (typeof window !== "undefined") {
  window.addEventListener("focus", () => void refreshHQConfigs());
}
