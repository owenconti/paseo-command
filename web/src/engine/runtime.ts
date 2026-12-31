import { useCallback, useEffect, useState } from "react";

export const bundled = typeof document !== "undefined" &&
  !!document.querySelector('meta[name="kiteford-runtime"][content="bundled"]');

type Status = {
  phase: "checking" | "starting" | "running" | "failed";
  managed: boolean;
  retry: boolean;
  command?: string;
  message?: string;
};

/** Discovery progress belongs to the app server. Only the live SDK connection
 * can mark a host online or enable actions on it. */
export function useRuntime(online: boolean, refresh: () => Promise<void>) {
  const [status, setStatus] = useState<Status>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!bundled) return;
    const controller = new AbortController();
    let timer: number | undefined;
    async function poll() {
      try {
        const response = await fetch("/__native/runtime", { signal: controller.signal, cache: "no-store" });
        if (!response.ok) return;
        const state = await response.json() as Status;
        if (controller.signal.aborted) return;
        setStatus(state);
        if (state.phase === "checking" || state.phase === "starting") {
          timer = window.setTimeout(poll, 650);
        } else if (!online && state.phase === "running") {
          void refresh();
        }
      } catch { /* The normal connection error takes over if the server is gone. */ }
    }
    void poll();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [online, attempt, refresh]);

  const retry = useCallback(async () => {
    if (!bundled || !status?.retry || online) return refresh();
    setStatus({ ...status, phase: "checking" });
    try {
      const response = await fetch("/__native/runtime", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
      });
      if (!response.ok) throw new Error("Unavailable");
      setAttempt(i => i + 1);
    } catch {
      setStatus({ ...status, phase: "failed" });
    }
  }, [online, status, refresh]);
  return {
    pending: !online && (status?.phase === "checking" || status?.phase === "starting"),
    failed: !online && status?.phase === "failed",
    message: status?.message,
    managed: status?.managed === true && status.retry,
    command: status?.managed && status.retry ? status.command : undefined,
    retry,
  };
}
