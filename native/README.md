# Kiteford for macOS

The Mac app hosts Kiteford’s Blood program, a React interface in WKWebView, SwiftTerm and a browser beside the conversation. The app builds with Apple’s Command Line Tools and the [Blood build prerequisites](../blood/README.md). See [Build from source](../README.md#build-from-source).

```sh
npm --prefix web ci
npm run app:update
```

The Dev build is `native/build/Paseo Command Dev.app`, shown as **Kiteford Dev**. It listens on port 4321, has no updater and uses `~/Library/Application Support/Paseo Command Dev/`. The release build keeps the identifier `io.github.owenconti.paseo-command`, port 4310 and data folder `~/Library/Application Support/Paseo Command/`. The disk image installs `Kiteford.app`. Existing Sparkle and headless clients expect the updater ZIP to contain `Paseo Command.app`.

## Application bundle

- `Contents/Resources/blood/engine.wasm` runs in a private JavaScriptCore context. `DesktopLaunch.swift` asks it for launch and restart options before opening a window. AppKit sends it menu equivalents, server health and binary terminal frames. The page and server contain the same module.
- `node/node` runs `server/server.mjs` beside `ui/`, and `server/headless.mjs` for the `bin/kiteford` command. `bin/paseo-command` remains available for older installations.
- `bin/paseo` launches the official CLI from `daemon/node_modules/` using the bundled Apple silicon Node. The signed app contains optional server plugins in `daemon/extensions/`. They need no install-time network downloads. Local daemon settings control whether they run.
- `native/runtime/package-lock.json` pins the standalone runtime. `scripts/bundle-daemon.mjs` stages its dependencies, platform-specific libraries, plugin sources and notices. A release starts with a fresh integrity-checked install. `native/scripts/test-bundle.mjs` uses a disposable home for read-only CLI checks. The separate first-run check in `native/scripts/test-standalone.ts` copies the packaged CLI to a temporary folder, omits the real supervisor and daemon worker, and starts only a test fixture. The SDK connects to that fixture over a private socket and verifies a second launch reuses it. The packaged server must also read the test project with and without the daemon’s background-workspace and directory-sync capabilities.

The runtime, web app and plugin manifests override older transitive dependencies pinned by Paseo 0.23.2. When upgrading the SDK, revisit those overrides and regenerate the lockfiles and notices. The bundle tests exercise the server’s actual Markdown search, form reader, message IDs, pseudoterminal, CLI and SDK connection with the installed packages.

**Updating.** The dev copy has no updater: `npm run app:update` (web app, bundled server, this app) replaces
the executable inside the bundle while a copy runs, and Restart app (⌘K) relaunches it at the same
window position and page. The released app updates through Sparkle: its mode bar shows "Update ready ·
Restart app" when a newer release is downloaded, and Restart app installs it and relaunches
(`Updater.swift`). Restart app has no keyboard shortcut or native menu item.

**It runs its own server.** When the page it shows is on this machine (the default
`http://127.0.0.1:<port>/`: 4310 for the released app, 4321 for the dev copy), the app
runs the server it carries, wherever it is installed: `Contents/Resources/node/node
Contents/Resources/server/server.mjs` (`ServerManager.swift`), with the environment of your shell
as an interactive login shell, read once at launch so provider executables are found
(`ShellEnvironment.swift`). Its data, `logs/server.log` and the app's own `logs/native.log` (what it
notes, also on standard error) are in
the applicable data folder above. The server is tied to the app: it is started
again if the page later finds it gone, and stops when the app quits (and exits by itself if the
app dies). `scripts/app-server.mjs` is for browser-only work from a checkout and is not used by the
app. Anything else on the port is reported, never stopped. `--no-server` turns this off; check
runs against the mock fleet use it.

On the released app's first launch, `LegacyState.swift` migrates the old app's (`local.paseo.command.native`)
preferences and WebKit data once (if the old app is open it first offers to quit it, and skips the
migration this launch if you decline; a folder that fails to copy is retried next launch). Only if an old checkout server is still running on the app's port does
`OldInstall.swift` offer to stop it, then copy its `secrets.json`, `games.json`, `forks.json` and
`archived-subagents.json` from `<checkout>/.paseo-command/` once (and only if none of them exists yet in the data
folder). Otherwise copy them by hand while the app is closed.

The app can connect to a separate Kiteford server (`--url`, or `PASEO_COMMAND_URL`;
default its own server, above).

## Check a workspace build

Use a separate Paseo worktree. `npm run native:smoke` refuses to open the main checkout’s app. It starts a disposable server on an ephemeral loopback port with fake daemon and provider responses. It opens only the worktree’s **Kiteford Dev** in the background, exercises the overview, an agent conversation, the Files editor, terminal responses and Settings, then closes that test instance.

```sh
npm run app:update
npm run native:test
npm run native:smoke
```

For an interactive development fixture, start the mock server in one terminal. The example below uses the app’s separate check environment.

```sh
npm run native:mock -- --fleet dungeon --talk --port 4331
```

In another terminal in the same worktree, launch the isolated copy.

```sh
open -g -n "$PWD/native/build/Paseo Command Dev.app" --args \
  --info /tmp/kiteford-check.json --background --ignore-occlusion \
  --no-server --url http://127.0.0.1:4331/
```

Use `notifyutil -p com.paseo.command.native.quit.kiteford-check` for that instance only. Stop the mock server with Control-C. Additional options are `--size <w>x<h>` and `--front`. Never use the installed app or the main checkout’s copy for checks.

## Window, Files and terminal

The page draws the crew list, working panes, GitHub, Activity and Settings. Native views sit over the rectangles supplied by the page and leave holes for menus. ⇧⌘F opens Files, ⇧⌘G opens branch changes, ⇧⌘T opens Terminal, ⇧⌘B opens Browser and ⇧⌘D focuses the composer.

The Files editor is CodeMirror. SwiftTerm draws daemon terminals through the app’s `/api/terminal` relay. The Blood terminal filter suppresses queries answered by the daemon, historical queries and replies that became stale at a shell prompt. A partial query can cross binary frame boundaries.

For a fake shell with replay and prompt marks, use the server below in place of `native:mock`, then launch the isolated copy with `--url 'http://127.0.0.1:4332/?agent=a-1'`.

```sh
web/node_modules/.bin/tsx --import ./web/server/test-setup.ts native/scripts/fake-server.ts --port 4332
```

In the fake terminal, `queries` sends live terminal requests. `nvim` followed by `:q` models the return to the shell. The `--info` JSON reports how many queries the app removed, answered or dropped.

## Native controls

Regenerate the app icon from `web/src/brand/kite.svg` with `swift native/scripts/app-icon.swift` from the repository root.

The native controls use shared flat primitives (`ChromeControls.swift`) matching the React panel. Their colors and control
metrics are generated from `web/src/styles/tokens.css` (Light) and `web/src/themes.css` (Galaxy), and the app bundles the
same Inter and Source Sans body fonts. After changing those CSS tokens, run `node native/scripts/theme.mjs` and commit
`NativeTheme.swift`; `native:build` checks it for drift. `….key.<run>` presses `<info>.key`'s key (a character, `tab`, `→`
or `←`, after any of ⌃ ⌥ ⇧; with ⌘ unless it starts with ⌃) as a key press would (key equivalents to the views, then the
menu, else a key press to the focused view); `….mode.<run>` steps to the next tab; `….appopen.<run>` opens `<info>.url` as a
link clicked in the chat would (a check run notes it in `--info`'s `openedOutside` rather than opening your browser).

## Checks without screen recording

`--info /tmp/x.json` names files for hooks posted with `notifyutil -p <name>.x` (only a copy
launched with `--info` listens, under names ending in its info file's name, so the user's own copy
ignores them; such a copy keeps its page storage in memory, apart from the user's copy):
`com.paseo.command.native.eval` runs `/tmp/x.js` in the page and writes `/tmp/x.out`;
`.snapshot` writes `/tmp/x.png` (the page's snapshot with the native views over it; it shows views that aren't on screen); `.windowshot` writes `/tmp/x-window.png`, the window as the screen shows it (with `--ignore-occlusion`, or WebKit throttles while covered); `.info` rewrites
`/tmp/x.json` (with your editor's and the browser's state); `.resize` alternates
the window size; `.reload` runs the palette’s Restart app command; `.zoom` enlarges your editor's text; `.editortype` types
`/tmp/x.type` into your editor; `.command`, `.github`, `.activity` show those tabs; `.quit`.
The robot's browser (`BoardBrowser.swift`; `--info`'s `browser`: each robot's tabs and where their pages are, the stage's
frame and holes, hosting): `.browser` runs `/tmp/x.browser`'s requests (a JSON list, each as the server relays an agent's
browser tool call: `{"host": "local", "request": {"requestId", "agentId", "workspaceId", "command": {"command", "args"}}}`) one
after another and writes their answers to `/tmp/x.browser.out`; `.browserfocus` gives the shown page the keyboard. With
`--ignore-occlusion` its pages draw while the window is covered, as the app's page does. The fake server serves a page at
`/__page` and takes `POST /__browser {"command": "new_tab", "args": {"url": …}}` as an agent's call through its fake daemon
(the app registers with it once the page has `world:browserTools` on).
