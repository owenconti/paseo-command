import { overlayHoles as intersect } from "../.blood/engine";
/**
 * The page's own things that lie over the native views the macOS app lays on the page (your editor's terminal, the
 * agent's browser): tooltips, menus (the glance's, row menus) and the top bar's popovers (usage, What's new).
 * Those views are above the web view, so the page sends where these are (`holes`) and the app cuts them out.
 */
import type { Rect } from "./browser/browserBridge";

export const OVERLAYS = ".tooltip.shown, .popover-menu, .usage-card, .usage-popover, .releases-popover";

/** The overlays on screen that meet `box` (a client rect), a little wider than each for its shadow's nearest edge. */
export function overlayHoles(box: DOMRect, selector = OVERLAYS): Rect[] {
  const rect = (r: DOMRect) => ({ x: r.left, y: r.top, width: r.width, height: r.height });
  const overlays = Array.from(document.querySelectorAll<HTMLElement>(selector), el => rect(el.getBoundingClientRect()));
  return overlays.length ? intersect<Rect[]>({ pane: rect(box), overlays }) : [];
}
