/** Where a fork opens (the user's choice: its header's button, ⌘K): in its conversation's place, header and composer
 *  too (the default), or beside the conversation, resizable from its left edge, where the conversation is wide enough
 *  (`SPLIT_MIN`); narrower, it takes the place either way. Kept in localStorage (`forks:layout`). */
import { useSyncExternalStore } from "react";
import { readStore, writeStore } from "../api";

export type ForkLayoutSetting = "replace" | "beside";
const KEY = "forks:layout";
let value: ForkLayoutSetting = readStore<unknown>(KEY, "replace") === "beside" ? "beside" : "replace";
const listeners = new Set<() => void>();

export const forkLayoutSetting = () => value;
export function setForkLayout(next: ForkLayoutSetting) {
  if (next === value) return;
  value = next;
  writeStore(KEY, next);
  listeners.forEach((l) => l());
}
export function useForkLayout(): ForkLayoutSetting {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => value,
  );
}
