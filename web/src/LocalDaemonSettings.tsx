import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ShieldCheck, RefreshCw } from "lucide-react";
import { onAppCommand, runAppCommand } from "./appCommands";
import { invalidateLocalBotMemory } from "./botMemoryStore";
import type { Command } from "./palette";
import type { ExtensionAction, ExtensionChange, ExtensionSettings, Feature } from "./engine/extensions";

const actionName = { install: "Enable", enable: "Enable", resume: "Resume", reload: "Retry", disable: "Disable" };
const stateName = { available: "Off", disabled: "Off", running: "Running", failed: "Failed", external: "External" };
type Review = { feature: Feature; action: ExtensionAction };
type Choice = { key: string; title: string; run: () => void };

let commands: Command[] = [];
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
function publish(list: Choice[]) {
  commands = list.map(({ key, title }) => ({
    id: "plugin-" + key, group: "App", page: "Settings", label: title,
    keywords: "local daemon plugins extensions tools " + key,
    run: () => runAppCommand("local-plugin", key),
  }));
  listeners.forEach(notify => notify());
}
export function usePluginCommands() {
  return useSyncExternalStore(subscribe, () => commands);
}

export function LocalDaemonSettings() {
  const [current, setCurrent] = useState<ExtensionSettings>();
  const [review, setReview] = useState<Review>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const first = useRef<HTMLButtonElement>(null);
  const endpoint = "/__native/extensions";
  const request = useCallback(async (change?: ExtensionChange) => {
    if (pending.current) return;
    pending.current = true;
    setReview(undefined);
    setBusy(true);
    setError("");
    try {
      const response = await fetch(endpoint, {
        cache: "no-store",
        ...(change && {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change),
        }),
      });
      const result = await response.json();
      if (!response.ok || !Array.isArray(result.items))
        throw new Error(result.error || "Local daemon settings are unavailable.");
      if (change?.id === "bot-memory") invalidateLocalBotMemory();
      setCurrent(result);
    } catch (e) {
      // A write can succeed even if the final status check times out. Don't
      // offer another switch until the user has fetched the actual state.
      setCurrent(undefined);
      setError(e instanceof Error ? e.message : "Couldn’t load plugins.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }, []);
  useEffect(() => { void request(); }, [request]);
  useEffect(() => { if (review) first.current?.focus(); }, [review]);

  const choices = useMemo(() => {
    const list: Choice[] = [];
    if (busy) return list;
    const change = (id: string, action: ExtensionChange["action"]) => void request({
      id, action, allowHost: action !== "disable" && action !== "turn-off" && !current?.enabled, confirmed: true,
    });
    if (review) {
      list.push({ key: "cancel", title: "Cancel plugin change", run: () => setReview(undefined) });
      list.push({ key: "confirm", title: "Allow and enable " + review.feature.name, run: () => change(review.feature.id, review.action) });
      return list;
    }
    list.push({ key: "refresh", title: "Refresh local daemon plugins", run: () => void request() });
    for (const feature of current?.items ?? []) {
      for (const action of feature.actions) list.push({
        key: feature.id + "-" + action,
        title: actionName[action] + " " + feature.name + (action === "disable" ? "" : "…"),
        run: () => action === "disable" ? change(feature.id, action) : setReview({ action, feature }),
      });
    }
    if (current?.canDisable)
      list.push({ key: "turn-off", title: "Turn off local plugin support", run: () => change("", "turn-off") });
    return list;
  }, [review, current, busy, request]);
  const choose = (key: string) => choices.find(c => c.key === key)?.run();
  useEffect(() => {
    publish(choices);
    const off = onAppCommand("local-plugin", key => { if (typeof key === "string") choose(key); });
    return () => { off(); publish([]); };
  }, [choices]);

  const running = current?.items.filter(f => f.state === "running").length ?? 0;
  return (
    <section className="settings-group local-plugins" aria-label="Local plugins" aria-busy={busy}>
      <p className="settings-group-note">
        Kiteford runs a private Paseo daemon on this Mac. These optional plugins ship with the app. New agent tools appear when a conversation starts or reconnects.
      </p>
      <div className="settings-card">
        <div className="settings-row">
          <span className="settings-row-text" role="status">
            <b>Plugin support</b>
            <small>{busy ? current ? "Applying changes…" : "Checking the daemon…" : current ?
              current.enabled ? "On · " + running + (running === 1 ? " plugin running" : " plugins running") : "Off" : "Unavailable"}</small>
          </span>
          <div className="plugin-actions">
            {current?.canDisable && <button className="secondary" disabled={busy || !!review} onClick={() => choose("turn-off")}>Turn off</button>}
            <button className="icon-btn" aria-label="Refresh local daemon plugins" data-tip="Refresh local daemon plugins"
              disabled={busy || !!review} onClick={() => choose("refresh")}><RefreshCw size={14}/></button>
          </div>
        </div>
        {error && <div className="settings-row plugin-error" role="alert">{error}</div>}
        {current?.items.map(feature => (
          <div key={feature.id} className="settings-row plugin-row" data-state={feature.state}>
            <span className="settings-row-text">
              <span className="settings-row-title">
                <b>{feature.name}</b>
                {feature.state !== "available" && <small>{stateName[feature.state]}</small>}
              </span>
              <small>{feature.description}</small>
              {feature.reason && <small>{feature.reason}</small>}
            </span>
            <div className="plugin-actions" hidden={review?.feature.id === feature.id}>
              {review?.feature.id !== feature.id && feature.actions.map(action => (
                <button className="secondary" key={action} disabled={busy || !!review}
                  aria-label={actionName[action] + " " + feature.name}
                  onClick={() => choose(feature.id + "-" + action)}>{actionName[action]}{action !== "disable" && "…"}</button>
              ))}
            </div>
            {review?.feature.id === feature.id && (
              <section className="plugin-review" aria-label={"Review " + feature.name}
                onKeyDown={event => {
                  if (event.key === "Escape") { event.preventDefault(); choose("cancel"); }
                }}>
                <b><ShieldCheck size={16} aria-hidden="true"/>Allow {feature.name} on this Mac</b>
                <p>Plugins run without a sandbox. They can access your files, processes, credentials and network services.
                  Only allow code you trust.</p>
                {!current.enabled && <p>This also turns on plugin support for Kiteford’s local daemon.</p>}
                <div className="plugin-actions">
                  <button className="secondary" ref={first} onClick={() => choose("cancel")}>Cancel</button>
                  <button className="primary" onClick={() => choose("confirm")}>Allow and enable</button>
                </div>
              </section>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
