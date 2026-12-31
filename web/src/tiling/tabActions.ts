import { tabMenu } from "../../.blood/engine";
import { findPaneWithTab, runTabAction, type TabId, type WorkspaceLayout } from "./layout";

export type TabAction = {
  id: string;
  label: string;
  enabled: boolean;
  apply: () => WorkspaceLayout;
};

/** Right-click targets the tab under the pointer. The palette targets the focused tab. */
export function tabActions(layout: WorkspaceLayout, tab: TabId, compact = false): TabAction[] {
  const pane = findPaneWithTab(layout.root, tab);
  if (!pane) return [];
  const entries = tabMenu<Omit<TabAction, "apply">[]>({
    tabs: pane.tabs, tab, compact, divided: layout.root.type === "split", reopen: !!layout.closed?.length,
  });
  return entries.map(entry => ({ ...entry, apply: () => runTabAction(layout, tab, entry.id) }));
}
