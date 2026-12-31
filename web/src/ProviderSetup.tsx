import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, Check, RefreshCw, SquarePen } from "lucide-react";
import { providerSetup } from "../.blood/engine";
import { api, retainSnapshot } from "./api";
import { openExternal } from "./links";
import type { Provider } from "./types";

export const providerGuides = [
  { id: "codex", name: "Codex", url: "https://developers.openai.com/codex/cli/" },
  { id: "claude", name: "Claude Code", url: "https://code.claude.com/docs/en/quickstart" },
];

const labels = {
  checking: "Checking…", loading: "Starting…", offline: "Offline",
  failed: "Check failed", disabled: "Disabled", missing: "None detected", ready: "Ready",
};
type Setup = { status: keyof typeof labels; names: string[]; ready: number[]; check: boolean; install: boolean; retryMs: number };
function readiness(rows: Provider[], online: boolean, pending: boolean, failed: boolean) {
  return providerSetup<Setup>({
    online, pending, failed,
    providers: rows.map(p => ({
      provider: p.provider, label: p.label || p.provider, status: p.status, enabled: p.enabled !== "Disabled",
    })),
  });
}

export type ProviderCatalog = ReturnType<typeof useLocalProviders>;
/** One local provider list for Overview, Settings and every draft. A late
 * answer from a former connection cannot overwrite an explicit recheck. */
export function useLocalProviders(online: boolean) {
  const [rows, setRows] = useState<Provider[]>([]);
  const [pending, setPending] = useState(true);
  const [failed, setFailed] = useState(false);
  const active = useRef<AbortController | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const load = useCallback(async (force = false) => {
    active.current?.abort();
    window.clearTimeout(timer.current);
    const controller = new AbortController();
    active.current = controller;
    let retryMs = 15000;
    if (force) setPending(true);
    try {
      const data = await api<Provider[]>(force ? "providers/refresh" : "providers", force ? {} : undefined, controller.signal);
      if (controller.signal.aborted) return;
      if (!Array.isArray(data)) throw new Error("Expected a provider list.");
      setRows(previous => retainSnapshot(previous, data));
      retryMs = readiness(data, true, false, false).retryMs;
      setFailed(false);
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (!controller.signal.aborted) {
        setPending(false);
        active.current = null;
        timer.current = window.setTimeout(() => void load(), retryMs);
      }
    }
  }, []);
  useEffect(() => {
    if (!online) return;
    setPending(true);
    void load();
    return () => {
      active.current?.abort();
      window.clearTimeout(timer.current);
    };
  }, [online, load]);
  const setup = useMemo(() => readiness(rows, online, pending, failed), [rows, online, pending, failed]);
  const refresh = useCallback(() => { if (setup.check) void load(true); }, [setup.check, load]);
  return { rows, setup, refresh };
}

/** No login or installer runs here. The daemon verifies the provider.
 * Links open only the providers' public getting-started pages. */
export function ProviderSetup({ catalog, settings = false }: { catalog: ProviderCatalog; settings?: boolean }) {
  const { setup, refresh } = catalog;
  const detail = setup.status === "ready" ? setup.names.join(", ") : labels[setup.status];
  return (
    <div className={settings ? "provider-setup settings-row" : "provider-setup"}>
      <div className="provider-status">
        {!settings && <SquarePen size={16} aria-hidden="true" />}
        <b>{settings ? "Local coding providers" : "Coding providers"}</b>
        <span role="status" data-ready={setup.status === "ready" || undefined}>
          {setup.status === "ready" && <Check size={13} aria-hidden="true" />}{detail}
        </span>
        {!setup.install && (settings || setup.status !== "ready") && <button type="button" className="icon-btn"
          aria-label="Check local providers" data-tip="Check local providers" disabled={!setup.check} onClick={refresh}>
          <RefreshCw size={14} aria-hidden="true" />
        </button>}
      </div>
      {setup.install && <>
        <p>Install a coding provider on this Mac and sign in. Then check again to start your first conversation.</p>
        <div className="provider-guides">
          {providerGuides.map(guide => <button key={guide.id} type="button" onClick={() => openExternal(guide.url)}>
            {guide.name} setup <ArrowUpRight size={13} aria-hidden="true" />
          </button>)}
          <button className="secondary" type="button" onClick={refresh}>Check again</button>
        </div>
      </>}
      {setup.status === "failed" && <p>The daemon couldn’t check your providers. Try again in a moment.</p>}
      {setup.status === "disabled" && <p>Enable a provider in your Paseo daemon settings, then check again.</p>}
    </div>
  );
}
