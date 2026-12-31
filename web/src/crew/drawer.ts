import { useSyncExternalStore } from "react";
import { layoutPixels } from "../appZoom";
import { macApp } from "../worldBridge";

// A phone sees one surface at a time. Opening a drawer never overwrites
// the desktop's saved visibility or resize preferences.
type Drawer = "list" | "roster" | "closed";
let drawer: Drawer = "closed";
const listeners = new Set<() => void>();
export const compact = () => typeof window !== "undefined" && !macApp() && layoutPixels(window.innerWidth) < 700;
export const currentDrawer = () => compact() ? drawer : "wide";
const emit = () => listeners.forEach(listener => listener());
const resize = () => {
  if (!compact()) drawer = "closed";
  emit();
};
const subscribe = (listener: () => void) => {
  if (!listeners.size) window.addEventListener("resize", resize);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) window.removeEventListener("resize", resize);
  };
};
export function setDrawer(next: Drawer) {
  if (next === drawer) return;
  drawer = next;
  emit();
}
export const closeDrawer = () => setDrawer("closed");
export const useDrawer = () => useSyncExternalStore(subscribe, currentDrawer, currentDrawer);
