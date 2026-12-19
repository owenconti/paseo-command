import { useEffect, useSyncExternalStore } from "react";
import { api, readStore } from "./api";
import { sanitizeHQConfigs, type HQConfig, type HQConfigMap } from "./hqConfig";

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
      () => setState({ loaded: true }),
    )
    .finally(() => {
      inflight = undefined;
    });
  return inflight;
}

/** Reads server-persisted HQ config with fallback to legacy localStorage instructions. */
export function getHQConfig(configs: HQConfigMap, key: string): HQConfig {
  const saved = configs[key];
  if (saved) return saved;
  const legacy = readStore<{ instructions?: string }>(`hq:${key}`, {});
  return legacy.instructions ? { instructions: legacy.instructions } : {};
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

if (typeof window !== "undefined") {
  window.addEventListener("focus", () => void refreshHQConfigs());
}
