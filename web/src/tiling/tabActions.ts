import { closeTab, dropTab, findPaneWithTab, isDraftTab, type TabId, type WorkspaceLayout } from "./layout";

export type TabAction = {
  id: string;
  label: string;
  enabled: boolean;
  apply: () => WorkspaceLayout;
};

/** Right-click targets the tab under the pointer. The palette targets the focused tab. */
export function tabActions(layout: WorkspaceLayout, tab: TabId): TabAction[] {
  const pane = findPaneWithTab(layout.root, tab);
  if (!pane) return [];
  const index = pane.tabs.indexOf(tab);
  const multiple = pane.tabs.length > 1;
  const lastClosed = layout.closed?.at(-1);

  // A new-agent draft can't be reopened. Only discard it when closed individually.
  const closeGroup = (id: string, label: string, tabs: TabId[]): TabAction => {
    const targets = tabs.filter((t) => !isDraftTab(t));
    return {
      id,
      label,
      enabled: targets.length > 0,
      apply: () => targets.reduce(closeTab, layout),
    };
  };

  return [
    {
      id: "close",
      label: "Close tab",
      enabled: multiple || layout.root.type === "split",
      apply: () => closeTab(layout, tab),
    },
    closeGroup("close-others", "Close other tabs", pane.tabs.filter((t) => t !== tab)),
    closeGroup("close-left", "Close tabs to the left", pane.tabs.slice(0, index)),
    closeGroup("close-right", "Close tabs to the right", pane.tabs.slice(index + 1)),
    {
      id: "reopen",
      label: "Reopen closed tab",
      enabled: !!lastClosed,
      apply: () => lastClosed ? dropTab(layout, lastClosed, pane.id, "center", index + 1) : layout,
    },
    {
      id: "split-right",
      label: "Split right",
      enabled: multiple,
      apply: () => dropTab(layout, tab, pane.id, "right"),
    },
    {
      id: "split-down",
      label: "Split down",
      enabled: multiple,
      apply: () => dropTab(layout, tab, pane.id, "bottom"),
    },
  ];
}
