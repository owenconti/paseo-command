import { readStore, writeStore } from "./api";
import type { ShortcutKey } from "./shortcutKey";
import { macApp, postAppMenu } from "./worldBridge";

type ZoomAction = "zoom-in" | "zoom-out" | "zoom-reset";

export function zoomKey(e: ShortcutKey): ZoomAction | null {
  if (!e.metaKey || e.ctrlKey || e.altKey) return null;
  if (e.key === "+" || e.key === "=") return "zoom-in";
  if (e.key === "-") return "zoom-out";
  if (e.key === "0") return "zoom-reset";
  return null;
}

// Same steps as PageZoom in the macOS app. Keep the upper stop reversible.
export function nextZoom(percent: number, action: ZoomAction) {
  if (action === "zoom-reset") return 100;
  if (action === "zoom-in") return Math.min(175, percent + 10);
  return percent === 175 ? 170 : Math.max(70, percent - 10);
}

const STORE = "app:zoom";
let percent = 100;

/** CSS zoom scales client rects and pointer coordinates, but styles, scrollTop
 * and clientWidth are layout pixels. WKWebView handles this conversion itself. */
export const layoutPixels = (screen: number) => screen / (percent / 100);
export function layoutRect(target: Element | Range): DOMRect {
  const r = target.getBoundingClientRect();
  return percent === 100 ? r : new DOMRect(layoutPixels(r.x), layoutPixels(r.y), layoutPixels(r.width), layoutPixels(r.height));
}

function apply() {
  document.documentElement.style.setProperty("--app-zoom", String(percent / 100));
}

export function zoomApp(action: ZoomAction) {
  if (macApp()) return postAppMenu(action);
  percent = nextZoom(percent, action);
  writeStore(STORE, percent);
  apply();
  window.dispatchEvent(new Event("resize"));
}

/** WebKit's View menu owns the shortcuts and persisted zoom in the app. */
export function installBrowserZoom() {
  if (macApp()) return;
  const saved = readStore<number>(STORE, 100);
  if (Number.isInteger(saved) && saved >= 70 && saved <= 175) percent = saved;
  apply();
  const key = (event: KeyboardEvent) => {
    const action = zoomKey(event);
    if (!action || event.defaultPrevented || !event.cancelable) return;
    event.preventDefault();
    zoomApp(action);
  };
  window.addEventListener("keydown", key, true);
  return () => window.removeEventListener("keydown", key, true);
}
