import { shortcut } from "../.blood/engine";

/** The key and modifiers shared by app shortcut matchers. */
export type ShortcutKey = Pick<
  KeyboardEvent,
  "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey"
>;

/** AppKit routes the same equivalents to its menu. Avoid crossing the
 * WebAssembly boundary while a user is typing normal text. */
export function shortcutCommand(event: ShortcutKey) {
  if (!event.metaKey) return "";
  return shortcut<string>({
    key: event.key.toLowerCase(), cmd: true,
    ctrl: event.ctrlKey, option: event.altKey, shift: event.shiftKey,
  });
}
