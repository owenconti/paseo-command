import AppKit

/// The app-wide keys the window offers the main menu ahead of its views (`AppWindow.performKeyEquivalent`):
/// ⌘1…⌘3, the mode bar's tabs; ⇧⌘G, View → Show Branch Changes (the selected workspace's branch against its base,
/// the Files tab's Branch view beside its conversation); View → Show Files ⇧⌘F, Show Terminal ⇧⌘T, Show
/// Browser ⇧⌘B and Focus Message Box ⇧⌘D, the open agent's tools beside its conversation and its message box,
/// Show or Hide Tools ⌥⌘B, and Next/Previous Workspace Tab ⌘E/⇧⌘E, from anywhere (the terminal and its browser's
/// pages included). (Conquer's keys went with Conquer.)
/// And ⌘R while a page with a refresh of its own shows (`pageRefreshes`): View → Refresh Page, which asks the
/// page's shown view to refresh (`page-refresh`), never a reload of the web view.
enum AppKeys {
    static func offeredToMenu(_ event: NSEvent, pageRefreshes: Bool = false) -> Bool {
        guard event.type == .keyDown, let key = event.charactersIgnoringModifiers?.lowercased() else { return false }
        let flags = event.modifierFlags
        guard flags.contains(.command) else { return false }
        struct Key: Encodable {
            let key: String
            let cmd, shift, option, ctrl, plus, refresh: Bool
        }
        let input = Key(key: key, cmd: true, shift: flags.contains(.shift), option: flags.contains(.option),
                        ctrl: flags.contains(.control), plus: event.characters == "+", refresh: pageRefreshes)
        let action = (try? BloodEngine.query("kf_shortcut", input, as: String.self)) ?? ""
        // The page owns its palette. All other matches have native View menu items.
        return !action.isEmpty && action != "command-palette"
    }

    /// Offer zoom to View before WebKit or SwiftTerm can consume it. ⌘= is the unshifted alias.
    static func addZoom(to menu: NSMenu, target: AnyObject, action: Selector) {
        for (title, key, step) in [("Zoom In", "+", 1), ("Zoom In", "=", 1),
                                   ("Zoom Out", "-", -1), ("Actual Size", "0", 0)] {
            let item = menu.addItem(withTitle: title, action: action, keyEquivalent: key)
            item.target = target
            item.tag = step
            item.isHidden = key == "="
            item.allowsKeyEquivalentWhenHidden = true
        }
    }

    /// View's tool items: their titles, ⇧⌘ keys and the page command each asks (`web/src/main.tsx`).
    static let tools: [(title: String, key: String, command: String)] = [
        ("Show Files", "f", "tools-files"),
        ("Show Terminal", "t", "tools-terminal"),
        ("Show Browser", "b", "tools-browser"),
        ("Focus Message Box", "d", "focus-composer"),
    ]

    /// View → Show or Hide Tools, ⌥⌘B: the panel of tools beside the conversation, hidden (the conversation taking the
    /// width) or shown again with the tool last shown (the page's `tools-toggle`).
    static let toggleTools = (title: "Show or Hide Tools", key: "b", command: "tools-toggle")

    /// View → Next / Previous Workspace Tab, ⌘E and ⇧⌘E: rotate through the focused workspace pane's tabs
    /// (from anywhere on Command, including the terminal and the agent's browser).
    static let nextWorkspaceTab = (title: "Next Workspace Tab", key: "e", command: "workspace-next-tab")
    static let prevWorkspaceTab = (title: "Previous Workspace Tab", key: "E", command: "workspace-prev-tab")

    /// View → Show Files, Show Terminal, Show Browser, Focus Message Box, each naming its page command,
    /// then Show or Hide Tools and Next/Previous Workspace Tab.
    static func addTools(to menu: NSMenu, target: AnyObject, action: Selector) {
        for tool in tools {
            let item = menu.addItem(withTitle: tool.title, action: action, keyEquivalent: tool.key)
            item.keyEquivalentModifierMask = [.command, .shift]
            item.representedObject = tool.command
            item.target = target
        }
        let item = menu.addItem(withTitle: toggleTools.title, action: action, keyEquivalent: toggleTools.key)
        item.keyEquivalentModifierMask = [.command, .option]
        item.representedObject = toggleTools.command
        item.target = target
        let nextTab = menu.addItem(withTitle: nextWorkspaceTab.title, action: action, keyEquivalent: nextWorkspaceTab.key)
        nextTab.keyEquivalentModifierMask = .command
        nextTab.representedObject = nextWorkspaceTab.command
        nextTab.target = target
        let prevTab = menu.addItem(withTitle: prevWorkspaceTab.title, action: action, keyEquivalent: prevWorkspaceTab.key)
        prevTab.keyEquivalentModifierMask = [.command, .shift]
        prevTab.representedObject = prevWorkspaceTab.command
        prevTab.target = target
    }

    /// What View → Refresh Page asks of the page: its shown view's own refresh (`pageRefresh.ts`).
    static let refreshPageCommand = "page-refresh"

    /// Whether ⌘R is the page's refresh: while GitHub or Activity shows (Settings has none) and no terminal has the
    /// keyboard. The terminal keeps ⌘R, as a terminal app does (it types no ⌘ keys); on the map it does nothing (the fleet
    /// is live).
    static func pageRefreshes(_ mode: Mode, terminalHasKeys: Bool) -> Bool {
        [.github, .activity].contains(mode) && !terminalHasKeys
    }

    /// View → Refresh Page, ⌘R. Enabled only while `pageRefreshes`.
    @discardableResult
    static func addRefreshPage(to menu: NSMenu, target: AnyObject, action: Selector) -> NSMenuItem {
        let item = menu.addItem(withTitle: "Refresh Page", action: action, keyEquivalent: "r")
        item.keyEquivalentModifierMask = .command
        item.target = target
        return item
    }

    /// What View → Show Branch Changes asks of the page: the selected workspace’s branch changes, in the Files tab,
    /// which the page shows (or says why not).
    static let branchChangesCommand = "branch-changes"

    /// View → Show Branch Changes, ⇧⌘G.
    @discardableResult
    static func addBranchChanges(to menu: NSMenu, target: AnyObject, action: Selector) -> NSMenuItem {
        let item = menu.addItem(withTitle: "Show Branch Changes", action: action, keyEquivalent: "g")
        item.keyEquivalentModifierMask = [.command, .shift]
        item.target = target
        return item
    }
}

/// The app's window.
final class AppWindow: NSWindow {
    /// ⌘1…⌘3 pick the mode bar's tabs (the View menu's) from anywhere in the window, ahead of its
    /// views: the page, the terminal and the agent's browser. ⇧⌘G and View's tools (⇧⌘F, ⇧⌘T, ⇧⌘B, ⇧⌘D) likewise (`AppKeys`).
    /// ⌘R too while a page with a refresh shows (`AppKeys.pageRefreshes`): View → Refresh Page.
    var pageRefreshes: () -> Bool = { false }
    /// ⌘K while the terminal or the agent's browser has the keyboard: the page's palette (`EditorKeys`).
    var terminalHasKeys: () -> Bool = { false }
    var onPalette: () -> Void = {}
    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        if EditorKeys.opensPalette(event), terminalHasKeys() { onPalette(); return true }
        if AppKeys.offeredToMenu(event, pageRefreshes: pageRefreshes()), NSApp.mainMenu?.performKeyEquivalent(with: event) == true { return true }
        return super.performKeyEquivalent(with: event)
    }
}
