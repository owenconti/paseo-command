import { pages } from "../.blood/engine";
import { useEffect, useState } from "react";
import { closeSettings } from "./settingsStore";
import { openAppLink } from "./appLinks";
import { askAppMode, configureAppIntegrations, macApp, postAppMenu } from "./worldBridge";
import { useIntegrations } from "./integrationSettings";
import { type Integrations } from "./integrations";

/** What stands in the map's place in the macOS app (its mode bar's tabs):
 * Command (its crew list with the Bots above the sessions, and the open conversation), or what the page draws itself: GitHub (pull requests), Activity (GitHub and
 * Linear notifications together) and Settings (the bar's gear, not a tab). (The Linear tab was
 * removed: an old `linear` mode shows Command; so were Files, Terminal and Conquer, your editor and the agent's browser
 * beside its conversation having their places; so was the Crew map: an old `crew` mode is Command.) */
export type AppMode = "command" | "activity" | "github" | "settings";

/** The tabs in the mode bar's order (`Mode.tabs` in `native/…/ModeBar.swift`). */
const TABS = ["command", "github", "activity"] as const;
/** Every side the app reports, Settings (the gear's) among them. */
const MODES: AppMode[] = [...TABS, "settings"];

/** The page's tabs whose integration is on. */
function applicationPages(i: Integrations, requested: AppMode = "command") {
  return pages<{ tabs: AppMode[]; current: AppMode }>({ github: !!i.github, linear: !!i.linear, requested });
}

export const appTabs = (i: Integrations) => {
  const { tabs } = applicationPages(i);
  return { github: tabs.includes("github"), activity: tabs.includes("activity") };
};

export function shownModes(i: Integrations): AppMode[] {
  return applicationPages(i).tabs;
}

/** A tab's ⌘ key, by its place among those shown (macOS app only). */
export const modeKey = (i: Integrations, mode: AppMode): string[] => ["⌘", String(shownModes(i).indexOf(mode) + 1)];

/** Browser tabs use the same mode event as the native bar. */
export function showMode(mode: (typeof TABS)[number]) {
  if (macApp()) postAppMenu(mode);
  else {
    closeSettings();
    window.dispatchEvent(new CustomEvent("paseo:mode", { detail: { mode } }));
  }
}

export function useAppMode(): AppMode {
  const { integrations, loaded } = useIntegrations();
  useEffect(() => {
    configureAppIntegrations(appTabs(integrations));
    if (loaded) askAppMode();
  }, [integrations, loaded]);
  // The native app restores its last tab (it says so as it loads). A browser starts on Command.
  const [mode, setMode] = useState<AppMode>("command");
  useEffect(() => {
    const receive = (event: Event) => {
      const raw = (event as CustomEvent).detail?.mode;
      // HQ was blended into Command (its leads are the crew list's Bots), and the Crew map removed: an old app's or
      // page's `hq` or `crew` is Command.
      const next = raw === "hq" || raw === "crew" ? "command" : raw;
      if (MODES.includes(next)) setMode(next);
    };
    window.addEventListener("paseo:mode", receive);
    const link = (event: Event) => {
      const url = (event as CustomEvent).detail?.url;
      if (typeof url === "string") openAppLink(url);
    };
    window.addEventListener("paseo:link", link);
    // Ask once listening: a page that (re)loads in GitHub or Activity shows it at once.
    askAppMode();
    return () => {
      window.removeEventListener("paseo:mode", receive);
      window.removeEventListener("paseo:link", link);
    };
  }, []);
  return applicationPages(integrations, mode).current;
}
