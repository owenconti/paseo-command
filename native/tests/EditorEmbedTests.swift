// Your editor's terminal: laid exactly over the page's pane and following it, the keys the app keeps
// while one has the keyboard (the rest go to the editor), and the question before closing tabs whose editors run.
_ = NSApplication.shared
enum Log { static func line(_ message: String) {} }

// ── The placement the page sends ──
let sent = EditorPlacement(["type": "editor", "terminal": "term-7", "host": "srv_far", "x": 300, "y": 80.5, "width": 600, "height": 400, "covered": false])
assert(sent.terminal == "term-7" && sent.host == "srv_far" && sent.rect == CGRect(x: 300, y: 80.5, width: 600, height: 400) && !sent.covered)
assert(EditorPlacement(["terminal": "", "width": 600, "height": 400]).terminal == nil, "an empty terminal is none")
assert(EditorPlacement(["terminal": "t", "width": -5]).rect.width == 0)
assert(sent.visible(showing: "command"))
assert(!sent.visible(showing: "github"), "only while Command shows")
var covered = sent; covered.covered = true
assert(!covered.visible(showing: "command"), "a dialog over it: it steps aside")
var tiny = sent; tiny.rect.size = CGSize(width: 20, height: 400)
assert(!tiny.visible(showing: "command"))
assert(!EditorPlacement.nothing.visible(showing: "command"))
// The files beside a conversation on Crew: their editor shows only while Command does.
let beside = EditorPlacement(["terminal": "term-8", "x": 0, "y": 40, "width": 600, "height": 400, "mode": "command"])
assert(beside.mode == "command" && beside.visible(showing: "command") && !beside.visible(showing: "activity"))
assert(EditorPlacement(["terminal": "t", "width": 600, "height": 400, "mode": "conquer"]).mode == "command", "an unknown mode is Command's")
assert(EditorPlacement(["terminal": "t", "width": 600, "height": 400, "mode": "files"]).mode == "command", "so is the old Files mode")

// ── Frame following, in a window laid out as the app's: the page (flipped, as WKWebView) under the bar, the stage in the page side ──
final class FlippedView: NSView { override var isFlipped: Bool { true } }
let window = AppWindow(contentRect: CGRect(x: 0, y: 0, width: 1200, height: 800), styleMask: [.titled, .resizable], backing: .buffered, defer: false)
let root = NSView(frame: CGRect(x: 0, y: 0, width: 1200, height: 800))
window.contentView = root
// The mode bar takes the top 38 points; the page and the page side (`content`) lie below it.
let command = NSView(frame: CGRect(x: 0, y: 0, width: 1200, height: 762))
let web = FlippedView(frame: command.bounds)
command.addSubview(web)
let content = NSView(frame: CGRect(x: 0, y: 0, width: 1200, height: 762))
root.addSubview(command)
root.addSubview(content)
let stage = EditorStage(frame: .zero)
stage.isHidden = true
content.addSubview(stage)
// The viewer at (300, 80) in the page, 600 × 400: the same place in the window, y running up.
assert(stage.follow(sent, showing: "command", web: web))
assert(!stage.isHidden)
assert(stage.frame == content.backingAlignedRect(CGRect(x: 300, y: 762 - 80.5 - 400, width: 600, height: 400), options: .alignAllEdgesNearest), "\(stage.frame)")
// Check the actual WebKit viewport, both stage orientations and mask coordinates.
do {
    let suite = "PageZoomTests-\(UUID().uuidString)"
    let defaults = UserDefaults(suiteName: suite)!
    defer { defaults.removePersistentDomain(forName: suite) }
    assert(PageZoom.saved(in: defaults) == 1)
    defaults.set(1.3, forKey: PageZoom.key)
    assert(PageZoom.saved(in: defaults) == 1.3)
    assert(PageZoom.next(1.3, step: 0) == 1)
    assert(PageZoom.next(0.7, step: -1) == 0.7)
    assert(PageZoom.next(1.7, step: 1) == 1.75 && PageZoom.next(1.75, step: -1) == 1.7)

    let config = WKWebViewConfiguration()
    config.websiteDataStore = .nonPersistent()
    let page = WKWebView(frame: command.bounds, configuration: config)
    command.addSubview(page)
    let browser = FlippedView(frame: .zero)
    content.addSubview(browser)
    defer { page.removeFromSuperview(); browser.removeFromSuperview() }
    page.loadHTMLString("<!doctype html><div style='position:absolute;left:100px;top:50px;width:400px;height:200px'></div>", baseURL: nil)
    let deadline = Date().addingTimeInterval(15)
    func waitUntil(_ done: () -> Bool) {
        while !done() && Date() < deadline { RunLoop.main.run(until: Date().addingTimeInterval(0.01)) }
        assert(done(), "WebKit timed out")
    }
    waitUntil { !page.isLoading }
    for zoom: CGFloat in [0.8, 1, 1.25, 1.3] {
        page.pageZoom = zoom
        var result: [CGFloat]?
        page.evaluateJavaScript("(() => { const r = document.querySelector('div').getBoundingClientRect(); return [innerWidth,r.x,r.y,r.width,r.height] })()") { value, error in
            assert(error == nil, "\(String(describing: error))")
            result = (value as? [NSNumber])?.map { CGFloat($0.doubleValue) }
        }
        waitUntil { result != nil }
        let r = result!
        assert(abs(r[0] * zoom - page.bounds.width) <= 1, "viewport \(r) at \(zoom)")
        var placement = sent
        placement.rect = CGRect(x: r[1], y: r[2], width: r[3], height: r[4])
        placement.holes = [CGRect(x: 120, y: 70, width: 40, height: 40)]
        stage.follow(placement, web: page)
        browser.frame = EditorStage.frame(of: placement.rect, in: page, to: content)
        let expected = CGRect(x: 100 * zoom, y: 762 - 250 * zoom, width: 400 * zoom, height: 200 * zoom)
        assert(stage.frame == content.backingAlignedRect(expected, options: .alignAllEdgesNearest), "\(stage.frame) at \(zoom)")
        assert(abs(browser.frame.minY - expected.minY) < 0.1)
        let hole = EditorStage.frame(of: placement.holes[0], in: page, to: browser)
        assert(abs(hole.minY - 20 * zoom) < 0.1 && hole.width == 40 * zoom)
        let mask = stage.holes[0]
        assert(abs(mask.minX - 20 * zoom) <= 0.5 && abs(mask.minY - 140 * zoom) <= 0.5)
        assert(mask.size == CGSize(width: 40 * zoom, height: 40 * zoom))
    }
}
// The sidebar hides: the viewer widens leftwards.
var wide = sent; wide.rect = CGRect(x: 0, y: 80, width: 900, height: 400)
stage.follow(wide, web: web)
assert(stage.frame == CGRect(x: 0, y: 282, width: 900, height: 400), "\(stage.frame)")
// The terminal panel opens at the bottom: the page side and the page shorten (the page reports its new frame).
command.frame.size.height = 500; web.frame.size.height = 500; content.frame.size.height = 500
var short = wide; short.rect = CGRect(x: 0, y: 80, width: 900, height: 300)
stage.follow(short, web: web)
assert(stage.frame == CGRect(x: 0, y: 120, width: 900, height: 300), "\(stage.frame)")
// The page side starts lower than the page (as when maximized panels move it): still over the page's rectangle.
content.frame.origin.y = 20
stage.follow(web: web)
assert(window.contentView!.convert(stage.frame, from: content) == CGRect(x: 0, y: 120, width: 900, height: 300))
content.frame.origin.y = 0
stage.follow(web: web)
// A web view that isn't flipped is read from its bottom.
let plain = NSView(frame: CGRect(x: 0, y: 0, width: 1200, height: 500))
command.addSubview(plain)
assert(EditorStage.frame(of: CGRect(x: 10, y: 0, width: 100, height: 50), in: plain, to: content) == CGRect(x: 10, y: 450, width: 100, height: 50))
// Another mode: hidden, where it was; back to Command: shown again.
assert(!stage.follow(showing: "github", web: web) && stage.isHidden)
assert(stage.follow(showing: "command", web: web) && !stage.isHidden)
// A menu of the page's over its top right (the page's coordinates): cut out, and its clicks go to the page.
let holed = EditorPlacement(["terminal": "t", "x": 0, "y": 80, "width": 900, "height": 300,
                             "holes": [["x": 600, "y": 80, "width": 300, "height": 100]]])
assert(holed.holes == [CGRect(x: 600, y: 80, width: 300, height: 100)])
stage.follow(holed, web: web)
assert(stage.holes == [CGRect(x: 600, y: 200, width: 300, height: 100)], "\(stage.holes)")
assert(stage.layer?.mask != nil)
let inHole = stage.superview!.convert(NSPoint(x: 700, y: 250), from: stage)
assert(stage.hitTest(inHole) == nil, "a click in the menu goes to the page")
assert(stage.hitTest(stage.superview!.convert(NSPoint(x: 100, y: 100), from: stage)) != nil)
stage.follow(short, web: web)
assert(stage.holes.isEmpty && stage.layer?.mask == nil, "the hole goes with the menu")
// A dialog over it, then gone; no editor (the tab shows the viewer); then another tab's.
var over = short; over.covered = true
assert(!stage.follow(over, web: web) && stage.isHidden)
assert(stage.follow(short, web: web) && !stage.isHidden)
assert(!stage.follow(.nothing, web: web) && stage.isHidden)
var other = short; other.terminal = "term-8"
assert(stage.follow(other, web: web) && stage.placement.terminal == "term-8")

// ── Keys while the editor has the keyboard ──
// The app's menus, as main.swift builds them, with what each would do.
final class Menus: NSObject, NSMenuItemValidation {
    var ran: [String] = []
    @objc func mode(_ sender: NSMenuItem) { ran.append("mode \(sender.keyEquivalent)") }
    @objc func branchChanges() { ran.append("branchChanges") }
    @objc func refreshPage() { ran.append("refreshPage") }
    @objc func nextMode() { ran.append("nextMode") }
    @objc func terminal() { ran.append("terminal") }
    @objc func close() { ran.append("closeWindow") }
    var refreshes = { false }
    func validateMenuItem(_ item: NSMenuItem) -> Bool {
        item.action == #selector(refreshPage) ? refreshes() : true
    }
}
let menus = Menus()
let bar = NSMenu()
let viewMenu = NSMenu(title: "View")
for i in 1...6 { viewMenu.addItem(withTitle: "Mode \(i)", action: #selector(Menus.mode(_:)), keyEquivalent: "\(i)").target = menus }
AppKeys.addBranchChanges(to: viewMenu, target: menus, action: #selector(Menus.branchChanges))
AppKeys.addRefreshPage(to: viewMenu, target: menus, action: #selector(Menus.refreshPage))
viewMenu.addItem(withTitle: "Next", action: #selector(Menus.nextMode), keyEquivalent: "`").target = menus
let terminalItem = viewMenu.addItem(withTitle: "Terminal", action: #selector(Menus.terminal), keyEquivalent: "`")
terminalItem.target = menus
terminalItem.keyEquivalentModifierMask = .control
let windowMenu = NSMenu(title: "Window")
windowMenu.addItem(withTitle: "Close", action: #selector(Menus.close), keyEquivalent: "w").target = menus
for menu in [viewMenu, windowMenu] {
    let item = NSMenuItem(title: menu.title, action: nil, keyEquivalent: "")
    item.submenu = menu
    bar.addItem(item)
}
NSApp.mainMenu = bar
// The editor: a terminal view with the keyboard, recording what reaches it.
final class Editor: NSView {
    var got: [String] = []
    override var acceptsFirstResponder: Bool { true }
    override func keyDown(with event: NSEvent) {
        let mods = event.modifierFlags.intersection([.command, .shift, .control, .option])
        got.append((mods.contains(.command) ? "cmd+" : "") + (mods.contains(.control) ? "ctrl+" : "") + (event.charactersIgnoringModifiers ?? ""))
    }
}
let editor = Editor(frame: stage.bounds)
stage.addSubview(editor)
assert(window.makeFirstResponder(editor))
var palettes = 0
window.terminalHasKeys = { (window.firstResponder as? NSView)?.isDescendant(of: stage) == true }
window.onPalette = { palettes += 1 }
// ⌘R is the page's refresh only while no terminal has the keyboard (`AppKeys.pageRefreshes`).
window.pageRefreshes = { AppKeys.pageRefreshes(.github, terminalHasKeys: window.terminalHasKeys()) }
menus.refreshes = window.pageRefreshes
func press(_ spec: String) -> String { CheckKeys.deliver(CheckKeys.event(spec, window: window)!, to: window) }
// ⌘K: the page's palette.
assert(EditorKeys.opensPalette(CheckKeys.event("cmd+k", window: window)!))
assert(!EditorKeys.opensPalette(CheckKeys.event("cmd+shift+k", window: window)!) && !EditorKeys.opensPalette(CheckKeys.event("ctrl+k", window: window)!))
assert(press("cmd+k") == "window" && palettes == 1)
// The window's own keys: the modes and Show Branch Changes (the workspace's changes, in this editor).
assert(press("cmd+3") == "window" && menus.ran.last == "mode 3")
assert(press("cmd+shift+g") == "window" && menus.ran.last == "branchChanges")
assert(!menus.ran.contains("closeWindow"))
// ⌘R stays the editor's: not offered ahead, and View → Refresh Page, disabled, refreshes nothing. (No ⌘ key reaches a
// terminal program, as in Terminal.app: SwiftTerm sends one only when asked to, `shouldSendCommandKeyToTerminal`.)
assert(press("cmd+r") == "menu" && menus.ran.last != "refreshPage", "\(menus.ran)")
// The menu's: ⌘` the next mode, ⌃` the terminal panel.
assert(press("cmd+`") == "menu" && menus.ran.last == "nextMode")
assert(press("ctrl+`") == "menu" && menus.ran.last == "terminal")
// Everything else is the editor's: Esc, ⌃ keys, arrows, letters, ⌘ keys no menu item has (⌘F, ⌘P, ⌘S, the page's elsewhere).
for spec in ["esc", "ctrl+c", "ctrl+w", "ctrl+r", "up", "down", "j", ":", "cmd+f", "cmd+p", "cmd+s", "cmd+t", "tab", "ctrl+tab"] {
    let before = editor.got.count
    assert(press(spec) == "responder", spec)
    assert(editor.got.count == before + 1, "\(spec) reached the editor")
}
assert(editor.got.first == "\u{1b}", "\(editor.got)")
assert(palettes == 1)
// Without the keyboard in a terminal, ⌘K is the page's own (it isn't taken ahead of it).
window.makeFirstResponder(nil)
assert(press("cmd+k") == "responder" && palettes == 1)
// And ⌘R is the page's refresh (View → Refresh Page), ahead of the page.
assert(press("cmd+r") == "window" && menus.ran.last == "refreshPage", "\(menus.ran)")

// ── Closing tabs whose editors still run ──
let request = EditorCloseRequest(["token": "c1", "items": [
    ["terminal": "term-1", "host": "", "name": "index.ts", "running": true],
    ["terminal": "term-2", "host": "srv_far", "name": "layout.ts", "running": true],
    ["terminal": "term-3", "name": "old.ts", "running": false],
    ["terminal": "", "name": "bad"],
]])!
assert(request.token == "c1" && request.items.map(\.terminal) == ["term-1", "term-2", "term-3"])
assert(request.items[1].host == "srv_far")
assert(EditorCloseRequest(["items": []]) == nil, "a request needs its token")
// This launch's sessions say first (term-1's editor quit); the page's word for the rest.
let running = request.running { ["term-1": true, "term-2": false][$0] }
assert(running.map(\.terminal) == ["term-2"], "\(running.map(\.terminal))")
let one = EditorCloseRequest.question(running)!
assert(one.message == "Close “layout.ts”?" && one.button == "Close" && one.detail.contains("still running") && one.detail.contains("unsaved"))
let several = EditorCloseRequest.question(request.running { _ in nil })!
assert(several.message == "Close 2 files?" && several.button == "Close 2 Files", several.message)
// None running (quit, or never started): closed at once, no question.
assert(EditorCloseRequest.question(request.running { _ in true }) == nil)
print("Editor embedding checks passed.")
