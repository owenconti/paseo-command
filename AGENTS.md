# Paseo Command — development

## User requirements

- `main` tracks `origin/main` at `github.com/owenconti/paseo-command`. Push only `main`, there.
  Do not publish elsewhere, stream build-room events, or send this project to phaser.io.
- Do not sign in to Phaser AE, reconnect an online project, reinstall its skill, or start its room streamer.
- The Phaser AE account was disconnected and its installed skill removed at the user’s request.
- The cached Phaser prototype and engine were removed at the user’s request. Do not restore them.
- The current SpriteKit app lives in this checkout. The original app is preserved read only in ignored `archive/legacy-app/` where available. Preserve the inherited React UI.
- Public history was sanitized. Never merge or push branches or tags from the old private repository (`paseo-cc-ui`); review and cherry-pick needed changes onto current `main`. Keep all recovery bundles and local archives private. Use a GitHub noreply commit email and run `npm run public:check -- --history` before pushing.
- When you need to ask the user a question, use the ask-question tool (`AskUserQuestion`) rather than asking in plain text.
- Anything you ask the user to review, such as a plan, description or summary, must be in your visible reply,
  never only in your reasoning: the user does not see your thoughts.

## Checkout and worktrees

- `paseo-command/` is the main checkout on local `main`.
- Use Paseo’s default worktree location: `~/.paseo/worktrees/<project-hash>/<slug>/`.
  Create workspaces through Paseo; do not add a custom worktree folder, helper command,
  placement plugin or root override for this app. Use local `main` as the base.
- `archive/` and `.paseo-command/` contain preserved history/assets and runtime data;
  do not stage them into the app repository.
- `archive/legacy-app/` owns its own historical worktrees in its `worktrees/` folder.
- The old `paseo-cc-phaser-ae` compatibility symlink was removed at the user’s request.
  Use `paseo-command` for all work.
- See `DIRECTORIES.md` for the folder inventory and relocation notes.

## Product and references

Paseo Command visualizes hosts, projects, workspaces and agents from the Paseo daemon.
The React app and official SDK API are in `web/`; the macOS app (`native/`, the React app in a WKWebView) adds the
top bar, the workspace's terminal beside an agent's conversation and the agent's browser. In the map's place is Crew (below): Command's
crew list and the open conversation, which the page draws itself, in a plain browser too (the Crew map, its full-width map of robots, was
removed at the user's request); the other maps (Islands, Overworld, the Dungeon Board) were removed at the user's
request, their art kept in `rendering/` (no code). Do not add further worlds unless asked.
Robots keep model colours, but a Bot's, which has an avatar of its own (Bots, below) (Claude orange, ChatGPT/Codex white, Gemini (and Antigravity) blue; other providers keep a stable colour
of their own, never blue: `modelColor`, `robotColor` in `web/src/model/fleet.ts`).
Real state must remain truthful: distinguish running, idle, completed/unread, approval,
question, failure and offline. Test daemon mutations against fake daemons only.

## Command palette

The command palette (⌘K, `web/src/CommandPalette.tsx`) lists what the app can do. Its entries are
`paletteCommands` in `web/src/main.tsx` (the open agent's own in `agentCommands`), ranked by `web/src/palette.ts`.
Every entry has a `page`, the part of Paseo Command it belongs to (`PAGES`): Command (the crew list, the Bots and their settings, agents, workspaces,
projects, hosts, dispatch, the tools beside a conversation and the agent's browser), Activity, GitHub, Settings (its toggles and editors too),
else App (the window, updates, zoom, text size, ⌘` stepping, what's new). A "Show …" entry for a tab names that tab's page.
The palette shows it on the row's right before any keys; found things add their `kind` ("Command · Agent"). Among equal
matches the page on screen (`shown`) ranks first. Write it `page: "GitHub" as const` (spreads widen strings).
Whenever you add, rename, remove or change a user-facing action (a button, a key, a menu item, a native
View menu command), update its palette entry in the same change: label, `page`, `keys`, `keywords`, and the
condition it shows under (only when it would work). Actions owned by a component reach it through
`runAppCommand`/`onAppCommand` (`web/src/appCommands.ts`); native menu items go through
`postAppMenu(action)` on the `paseoWorld` channel, handled in `WorldWindow.swift`'s `"menu"` case. Keep the keyboard
shortcuts dialog (`web/src/ShortcutsButton.tsx`) in step with any keys you add.

## Completing a feature

Once the requested feature or fix is implemented and validated, commit it (one commit per fix) and merge it into
local `main`. If working directly on `main`, commit the completed feature there. Then push `main` to
`origin` (`git push origin main`; no force push unless the user asks). Do not push other branches.
Preserve unrelated work in the checkout.

Then, from the main checkout on `main`, run the build check:

```sh
npm run app:update   # app:build && app:bundle-server && native:build
```

This builds the web app (`web/dist/`, which a browser preview serves without a restart), bundles the server and
rebuilds the dev flavour `native/build/Paseo Command Dev.app` in place. The user tests changes in that Dev app before
releasing: once a newer build is on disk its mode bar shows "Update ready · Restart app", and the user chooses
**Restart app** in its command palette (⌘K) to load it. Tell the user the Dev app is ready to restart. The installed
release app updates only through Sparkle releases. Never quit, relaunch or open either of the user's apps (the main
checkout's `native/build/Paseo Command Dev.app` is the user's own copy), and do not run `app:restart`. Your check runs
use a build in your own workspace, launched with `--info <file>` (which gives the copy a throwaway data folder) and
either `--no-server` or a `--url` on a port of its own (e.g. `http://127.0.0.1:4322/`), never 4310 or 4321. Run `npm run release` only when the user explicitly asks to cut or publish a release; `npm run release:setup` remains the user's. After pushing, tell the
user a release is pending (ask an agent to cut it, or `npm run release`), naming the user-visible changes since the last one.
If you made a Paseo workspace (worktree) for the work, archive it once its branch is merged into `main` and pushed
(remove any `node_modules` symlinks you added to it first), so finished work leaves no workspace behind in the crew list.
Report the commit, whether the push succeeded, whether the build succeeded, and that the workspace was archived.

## Commands

- `npm run app:install`: installs `web/`'s dependencies.
- `npm run app:dev`: React UI (Crew and the pages) and SDK API on port 4310, bound to `127.0.0.1`.
- `npm run app:start`: detached preview of the built app and API, bound to `127.0.0.1`;
  run from a human terminal. Access it on this machine at port 4310. Do not expose this unauthenticated API through a proxy or tunnel,
  other than the release app's opt-in access over Tailscale (Settings → Tailscale, your own Tailscale login only; below).
- Port 4310 is the user's installed app's. Agents' browser checks use another port:
  `npm run app:dev -- --port 4311` or `npm run app:start -- --port 4311`.
- `npm run app:stop`, `app:restart`, `app:refresh`, `app:status`: manage that detached preview.
  Restart preserves its port; refresh restarts it only when the server's own code changed. See `RUNNING.md`.
- `npm run app:build`: layout tests, then type-checks and bundles the app to `web/dist/`.
- `npm run app:bundle-server`: esbuild-bundles `web/server/native.ts` into `web/dist-server/server.mjs` and `web/server/headless.ts`
  (headless mode's `paseo-command`) into `headless.mjs` (both ignored) for the app bundle.
- `npm run app:update`: `app:build`, `app:bundle-server` and `native:build`, after merging to `main` (see above), as a build check.
- `npm run native:test`: the native and bundle checks (`native/scripts/test-native.mjs`, `test-bundle.mjs`).
  Tests of code using SwiftTerm (`TerminalFontTests.swift`) are compiled with `swiftc` against `native/.build/release`'s SwiftTerm (built first if missing).
- `npm run release:setup`: once, by the user: checks for a "Developer ID Application" certificate in the login keychain (explains
  making one; installs Apple's intermediate), saves a notarytool login as `paseo-command-notary`, and makes Sparkle EdDSA keys
  (`SUPublicEDKey` goes into `native/Info.plist`). `scripts/signing.mjs` picks the identity (`PASEO_COMMAND_SIGN_IDENTITY` when there are several). `npm run release -- [--bump patch|minor|major] [--notes <file>] [--dry-run]`
  (`scripts/release.mjs`): checks, tests, builds the release app to `native/release/`, signs it with the Developer ID under the hardened
  runtime (entitlements in `native/entitlements/`: JIT for Node), notarizes and staples it, zips it (Sparkle downloads the zip), makes a drag-to-Applications `.dmg`
  (`scripts/dmg.mjs`; signed, notarized and stapled too), writes the Sparkle appcast, commits
  `Release v<version>`, pushes `main` and runs `gh release create`. Releases are notarized, so they open normally. `--unsigned` (with `release:setup -- --unsigned`) makes an
  ad hoc signed, non-notarized release while no Developer ID is available; its notes explain Open Anyway.
- `npm run app:typecheck`: checks the React app's and the API's TypeScript.
- `npm run app:e2e`: browser tests of the app against a mocked fleet (no daemon is reached).
- `npm run native:build`, `native:run [-- --url …]`: the macOS app (`native/`), the React app in a WKWebView, built as the dev flavour "Paseo Command Dev" (`io.github.owenconti.paseo-command.dev`;
  signed with the Developer ID when the keychain has one, else ad hoc, so macOS's permissions survive rebuilds;
  port 4321, no updates, data in `~/Library/Application Support/Paseo Command Dev/`); `sh native/scripts/bundle.sh --release` (done by
  `npm run release`) builds "Paseo Command" (`io.github.owenconti.paseo-command`, port 4310, Sparkle). `native:mock` serves web/dist
  with a mocked fleet. See `native/README.md`. The app is self-contained: `Contents/Resources/node/node`, `server/server.mjs` and `ui/`
  (web/dist). It runs that server itself and the server ends with the app (`ServerManager.swift`). Check runs pass `--no-server`.
  Launch it with `open -g` and `--background` for checks; it must never take the user's focus.
- `npm run check`: every check, run locally (the repository has no GitHub Actions; do not add any): `public:check -- --history`,
  `secrets:scan` (Gitleaks over all history, skipped with a note when `gitleaks` isn't installed), `app:test`, `app:build`, `native:test`.

The earlier cached Phaser AE prototype, engine, generated build and prototype-only npm commands
were removed at the user’s request.
Local assets belong in the repository and are included through local build tooling.

## Cutting a release

When the user explicitly asks to cut or publish a release, do it without asking them for a version.
Review the commits and diff since the latest published GitHub release and choose the bump:
patch for fixes and maintenance, minor for compatible new features, major for incompatible changes
at 1.0 or later (minor for incompatible changes while at 0.x). Run `npm run release -- --bump <kind> --notes <file>`
with user-facing notes for those changes. The script computes the version from the newer of
`package.json` and the highest published version, and prints it before building. Bare `npm run release`
defaults to the next patch, or keeps a newer version already prepared in `package.json`; with no
published releases it uses the package version. An exact version remains an optional override.
Changing release tooling or completing a feature does not itself authorize publishing a release.
After an explicit release request, the release script handles signing, notarization, commit, push
and GitHub publication; report the published version and release link.

## Structure

- `web/src/model/`: the fleet's vocabulary (`fleet.ts`: states, models and robot colours, `AtlasData`), PR flags
  (`prStatus.ts`) and Probe's verdicts (`probe.ts`), shared by Crew, the hover tips and the server.
- `web/src/crew/`: Crew, Command's crew list and conversation (below). `rendering/`: the old maps' art only (`src/assets/`, `artifacts/`, `ASSETS.md`).
- `web/server/`: inherited official Paseo SDK API, served with the app on loopback only. `native.ts` is the entry the app
  bundle runs (`server.mjs`, env `PASEO_COMMAND_DATA`, `PASEO_NATIVE_OWNER_PID`); `scripts/app-server.mjs` (`app:start`) instead serves a checkout's `web/dist` and API through Vite preview for browser-only work.
- `web/server/releases.ts`: `GET /api/releases`, the GitHub releases and their notes; `web/src/ReleasesButton.tsx` (top bar,
  "What's new" in ⌘K) shows them in place of the old commit list.
- `native/Sources/PaseoCommandNative/ServerManager.swift`: starts the bundled Node server with the user's shell environment
  (`ShellEnvironment.swift`), keeps its log in `<data>/logs/server.log` (the app's own notes in `logs/native.log`), restarts it if the page finds it gone and stops only a
  recognised old Paseo Command checkout server on the port, after the user confirms. `OldInstall.swift` (release flavour, only when ServerManager finds an old checkout server on the port): offers to stop it
  (and its `com.paseo-command.serve` launch agent) and, if none exists yet in the data folder, copies `secrets.json`, `games.json`, `forks.json`, `archived-subagents.json` once from the checkout's
  `.paseo-command/`. `LegacyState.swift` migrates the old app's (`local.paseo.command.native`) preferences, WebKit data and HTTPStorages once,
  after offering to quit the old app if it is open (declined or failed copies retry next launch).
  `Updater.swift`: Sparkle (feed `https://github.com/owenconti/paseo-command/releases/latest/download/appcast.xml`); the mode bar shows
  "Update ready · Restart app", and Restart app (⌘K) installs and relaunches at the same page. Check for Updates… (app menu; "Check for
  updates" in ⌘K, shown only when the app's `paseo:update` says `canCheck`) asks Sparkle now; the page asks for that event with an `update` message.
- `web/e2e/`: browser tests with every `/api` request answered in the browser.
- `web/src/Dispatch.tsx` `NewAgent`: a new agent opens in the panel as an empty conversation (host, where and
  branch in a small form) with the usual composer; its first message creates the agent. Leaving it loses nothing: its
  message is the composer's `draft:dispatch` (images kept in memory), and the form (host, where, Local/Worktree, branch,
  base, pull request, provider, model, thinking, mode or profile) is kept as it changes (`dispatch-form` in localStorage,
  `keptForm`), brought back when New agent next opens without a place of its own (a workspace's or project's Dispatch,
  and a cleared agent's settings start where they say), and cleared once it starts an agent. Its /skills and @files
  come from `GET /api/drafts/commands|files` (`web/server/api/drafts.ts`), as no agent exists yet.
  Its provider picker also lists the host's Paseo agent profiles (`GET /api/profiles`, the daemon config's `agentProfiles`):
  one sets provider, model, thinking and mode, and sends its feature values (`features` in `POST /api/dispatch`) while unchanged.
  The profiles are managed in the app (`web/src/ProfilesEditor.tsx`: the picker's Edit profiles…, Settings, ⌘K "Edit agent profiles…"):
  per host, each one's name, provider, model, thinking, mode, provider features and notes, in order (`web/server/api/profiles.ts`:
  `GET /api/profiles/editor|features`, `POST /api/profiles`, written with the daemon's `patchDaemonConfig`, keeping fields the editor
  doesn't show and profiles added elsewhere meanwhile; read only on a daemon without the `agentProfiles` feature).
  In Worktree mode a pull request can be chosen instead of a new branch (`web/src/PrPicker.tsx`: paste a number or URL,
  or search via `GET /api/drafts/prs`); the worktree checks out its branch as the Paseo app does (`pr` in `POST /api/dispatch`).
  Preset prompts from the data directory's `settings.json`, beside `secrets.json`, so the Dev and release apps keep their own
  (`{"presets":[{"name","prompt"}]}`, `GET /api/presets`, `web/server/presets.ts`, `web/server/settings.ts`; `PASEO_COMMAND_SETTINGS`
  overrides the path) show as buttons that launch the agent at once; `{{pr}}` names the chosen pull request.
  In a conversation already started (the user's ask) they're in the message box's / menu (`useAutocomplete`, kind `preset`,
  after the commands and skills, labelled "preset") and ⌘K ("Use the preset “…”", the open agent's, page Command, while it's
  online and not archived; `agent-preset` with the prompt, answered by its `Composer`): either puts the prompt in the message box
  (in the /name's place, or the whole of an empty box, else after what's there) to edit and send, never sending it at once;
  `{{pr}}` is the workspace's pull request (`pullRequest` on `Composer`), left as written when it has none.
  They're also buttons: a bar joined to the top of the message box, always shown (the user's call; it began as a tab that
  slid it out), `composer/PresetTray.tsx`, `.preset-dock`, each button sending its prompt at once (the user's call), as the
  send button would (queued while the agent works, by default; `sendPreset`), the draft left alone; one naming `{{pr}}` is
  disabled while the workspace has none; Edit opens the editor. ⌘K also has "Send the preset “…”" (`agent-preset`
  `{prompt, send: true}`). The old tab's `composer:presetsOpen` in localStorage is ignored. Tests: `e2e/presets.e2e.ts`.
  They are edited in the app (`web/src/PresetsEditor.tsx`, from Settings or New agent; `POST /api/presets` keeps the file's
  other keys and never overwrites an unreadable file); `web/src/presetsStore.ts` shares them across the page.
  Optional integrations (`integrations.linear`, `integrations.typesafe`) default off in that file.
  Integration keys are read only from the data directory's `secrets.json` (`web/server/secrets.ts`), never from environment variables.
  Settings is a page in the map's place (`web/src/SettingsPage.tsx`, opened through `settingsStore.ts`), its text the pages': in the macOS app
  the mode bar's gear (`Mode.settings`, no tab: a `BarButton` beside the usage meters, lit while Settings shows; it, Esc and the app menu's Settings… ⌘, go
  back to the side before, the gear and ⌘, opening it again; ⌘` steps on from that side; the palette's Settings asks with `menu` `settings`; a saved
  `settings` mode still shows it), in a browser the page's own state (its bar's gear; Esc or its × closes it). Laid out as the other pages (a resizable sidebar of its
  sections, the chosen one beside it under its heading, kept in localStorage; ↑/↓ step through them; Manage … key opens Integrations): sound and music (a
  volume only while its sound is on), notifications, integrations, New agent (presets, profiles), Files (the Files tab's text size, line height, vim keys and wrapping),
  Terminal (the macOS app's terminal font: family from a searchable `Picker`, size, line height (a typed number: any value above 0 up to 100,
  applied as it parses, ↑/↓ stepping 0.05; what can't work is said beside it and the last good value stays), letter spacing, a preview and Restore defaults; ⌘K
  "Terminal settings…", `openSettings("terminal")`; in a browser it says it's the app's). Rows put what a setting is on the left and
  its switch or button on the right; a switched-on integration shows its state (Ready, needs a key, Live) and its keys and settings in a well beneath it.
  `GET /api/secrets` returns presence flags only; `POST /api/secrets` saves/replaces/removes a named key,
  preserving other credentials in an atomic owner-only file. Saved values never return to the page.
  The same `settings.json` keeps the Linear workspace (`linearWorkspace`; `GET`/`POST /api/settings`,
  `web/server/settings.ts`), which the page once kept in localStorage and moves into the file on load.
- **Move to another host…** (conversation header and ⌘K, Command) moves an idle, independent conversation,
  including a bot’s worker. Pinned bots stay in the project checkout. The `thread-move` plugin on both daemons
  (Paseo 0.23+, `plugins/thread-move/OVERVIEW.md`) exposes `move_thread` only as a proposal for the calling agent.
  `GET /api/move-context` reads proposals and destination history. Review and Dismiss are also in ⌘K.
  `POST /api/move-preview` checks matching GitHub checkouts and provider availability, ranking by running agents
  then optional host-stats CPU and RAM. Only `POST /api/move-thread` with confirmation copies the approved Git
  snapshot through owner-only plugin RPC, verifies it in a fresh worktree, saves recent text history on that host,
  and starts the replacement agent. Keep the source checkout and archive its agent only after verifying the new one.
  `paseo-command.move` links the new agent to the saved history. Session shows the move between the prior turns
  and new replies. Tests in `web/server/api/threadMove.test.ts`, `web/e2e/crew.e2e.ts` and `plugins/thread-move/tests`
  use fake daemons and temporary Git repositories. Run `npm ci`, `npm run typecheck` and `npm test` in the plugin folder.
- Bots (the user's ask: the old HQ tab blended into Command; called "Bots" in the UI, "HQ" under the hood: the daemon label
  `paseo-command.hq`, `settings.json`'s `hq`, `POST /api/hq`, `web/src/ProjectHQ.tsx`, `web/server/api/hq.ts` and the `hq-*` palette
  ids and CSS stay, so existing leads, prompts and linked projects carry over). There is no HQ tab (`Mode.hq` is gone; a saved
  `hq` mode or an `hq` menu action or `paseo:mode` is Command). Every active bot thread is a card in a **Bots** section pinned
  at the top of Command's crew list (`CrewSide.tsx` `bots`, built in CrewCommand's `botItems`: by project, then bot, then age), above the
  sessions whatever the Display menu says; its head folds it (`bots` in `crew:sideCollapsed`) and its + adds a bot (the
  `HQDialog`; disabled with why on hover while offline or no project's host is online; ⌘K "Add bot…"). The bots are compact tiles in a
  grid (the user's ask, after Grok's macOS sidebar) that fills the list's width, up to two across (the user's ask), in columns of at least
  ~150 px (the user's ask: `.crew-side-bots-grid`, `repeat(var(--bot-cols, 2), minmax(0, 1fr))`, `--bot-cols` (and `data-cols`)
  set by `CrewSide` from `botColumns` in `web/src/crew/botGrid.ts` (pure, `botGrid.test.ts`): as many `BOT_COL_WIDTH` 150 px columns
  (2 px gap) as fit the list's measured content width (a ResizeObserver, else its width less 17 px of padding and border), at most
  `BOT_COLS` 2 and never more than the tiles shown, so 2 → 1 as the list narrows: one column under ~319 px (the default 300 px
  too), two from there up (`SIDE.max` 480); one bot takes the whole row, two half each when two columns fit;
  the arrow keys move by the tiles' places, so they follow whatever columns show): each only its `Portrait` (44 px: glow, mark, drones; an unread reply's gold dot on its corner) over its
  one-line title (`hqThreadLabel`, among its own bot's threads: the project for the first unnamed thread, "Project · Bot 2" for
  others, an unnamed thread of a named bot after it ("Scout 2"), else the thread's own name), the selected one a soft raised card. Everything else is the tile's tooltip (`data-tip`): its title; "Ready" while idle
  (never Idle or Closed), else its state, and its model; its project (a named thread's), host and last activity. No forks or
  subagents rows (they're in the bot's tabs and header once open). Hidden bots (the user's ask: tuck rarely used ones away, never
  archiving them; `web/src/crew/hiddenBots.ts`, `crew:hiddenBots` in localStorage, by `Agent.id`: `SideCard.ids.client`,
  `HQSession.botId`): a tile's right-click menu, Bot options (`HQMenu`) and ⌘K ("Hide bot from sidebar" / "Show bot in sidebar",
  the open bot's, `hq-hide`) hide or show one. A hidden bot still shows while it's running, has an unread reply, or needs you
  (approval, question, asking, failed; `SURFACES`) or is open, and tucks away again once idle (`shownBots`, pure, `hiddenBots.test.ts`).
  While any are tucked away the head says "N hidden", which shows them in the grid dimmed until "Hide" (right-click → Show in Bots
  unhides one). The list's search finds every bot, hidden ones too, and filters bots and sessions together; ↑/↓ and J/K walk the
  tiles shown, then the sessions, as shown (←/→ and ↑/↓ move across and down the grid). Command keeps one selection (`selection` in main): a bot opens in place (`openLead`) with its tiling
  (`tiledHQ` is a tiled agent whose `agent.hq` is set): its sibling threads, the Memory and Settings tabs (below), `HQTools` and `HQMenu`
  (Bot options: Bot settings, Customize avatar, New bot thread, Clear, Personality & memories, Show or hide the
  roster, Reset bot, Remove bot, Dispatch reply).
  The bot's roster (the user's ask: it was a Roster tab) is a sidebar attached between the crew list and the working panel
  whenever a bot is selected (`HQRoster`, CrewCommand's `botRoster`, `.crew-bot-roster` in `crew.css`, sidebar styles in `hq.css`):
  its 44 px head lined up with the crew list's (Roster, the count, and icon buttons Dispatch worker, Link projects (the Settings tab), its tooltip
  naming the linked projects and hosts, and Hide roster), the bot pinned on top (its robot, name and state, "Ready" while idle;
  `aria-current` while its own conversation shows), then its workers by state, each two lines (name; host, project, PR and
  model), its branch and the rest in its tooltip, a status word only under Needs you (Approval, Question, Failed), the one shown marked. Picking a worker keeps the bot the selection (its tile lit) and the roster open, and swaps
  only the working panel to the worker's own workspace (its conversation, tabs, Files, Terminal, Browser, forks,
  subagents, ⌘E and its ⌘K entries): main's `rosterWorker` (`{id, subagent?}`), `botAgent` (the selection: roster, `hqProject`,
  `hqScope`, `hqLead`) and `agent`/`viewSelection` (the panel: the worker, else the selection; `viewing` marks the worker read).
  Navigation inside a worker's panel (a subagent, a tab of its workspace) goes through `chooseView`, staying in the bot's view.
  The bot's row, or its tile again, returns the panel to the bot; any other selection, or the worker archived or gone,
  clears it. Dispatch worker (the roster, the pane's +) and Dispatch reply… open a New agent tab in the working panel
  (`hqDraftTabs`); once dispatched the panel shows the new worker. The roster is resized on its right edge (220–440 px,
  280 by default, `crew:botRosterWidth`) and tucked away by its header's button, the bot header's sessions pill (a toggle)
  or ⌘K "Show bot roster" / "Hide bot roster" (`hq-roster`), kept as `crew:botRosterHidden` (`crew/botRosterStore.ts`);
  its width adds to `--crew-side`, so the panel and the native terminal and browser step right of it (`notifyTileLayout`).
  ⌘K "Show the bot’s conversation" (`hq-roster-bot`) while a worker shows. A saved layout's old `roster` tab is pruned. Add bot requires an explicit project and provider, with optional name, model and instructions.
  The daemon label `paseo-command.hq` holds the project ID on that host. Ordinary archive protects a bot's conversation and its
  workspace. Reset bot replaces it and Remove bot archives it, both after confirmation. ⌘K's bot entries (page Command) keep
  `hq` among their keywords. Only bots get `hqPrompt` and a current project roster on sends (`src/hqContext.ts`, up to 40 names and statuses).
  A bot dispatches on its own host and project by default, including from Dispatch worker and Dispatch reply.
  The message snapshot (`<paseo_hq_sessions>` in `src/hqContext.ts`, assembled in `server/api/commands.ts`) includes
  `dispatchTargets` for the bot's project (`default: true`), matching Git checkouts and linked projects on online hosts,
  with labels, routable server IDs, project IDs and host-wide running agent counts. Only switch when asked for another host,
  a free host or a linked project. Use the chosen project ID for `create_workspace` and the destination server ID for both
  workspace and agent creation on another host. Switching Host in a bot draft prefers the same repository, then a linked project.
  A handoff names its bot (the user's ask): the label `paseo-command.handoff` holds the bot's id (`HANDOFF_LABEL`; "true" on those made
  before, whose bot isn't known), set by the bot's own `create_agent` (its `hqPrompt`, and `createAgentLabels` in the snapshot each
  message carries, so bots made earlier learn it) and by Dispatch worker, the bot's pane's + and Dispatch reply (`bot` in
  `POST /api/dispatch`); the fleet's rows carry it as `Agent.handoffBot` (`hostRows.ts`). Handoffs count as independent conversations even when the
  daemon records a parent. Dispatch reply opens an editable New agent brief with its own draft.
  Several bots per project folder (the user's ask): each bot has its own identity, the daemon label `paseo-command.bot`
  (`BOT_LABEL` in `agentPrompt.ts`, `bot_` and 12 hex characters), beside `paseo-command.hq` (its project); the fleet's rows carry it as
  `Agent.botId` (`hostRows.ts`), else, for a bot made before bots had one, its project id (`botIdOf` in `src/hqConfig.ts`). Add bot
  offers every online project, even one with bots, and always makes a new bot (`openHQ`: a fresh id; the dialog's `clientKey` makes
  a repeated request the same bot; an unnamed new bot in a folder with others is titled "Bot 2", "Bot 3"…). New bot thread inherits
  its source's id, Clear and Reset keep it (and so its settings, personality and memories), and Remove deletes the bot's settings and
  calls the plugin's `bot.delete` only with the bot's last thread. Each bot's settings are `settings.json`'s `hq[botConfigKey]`:
  `botId` across hosts for `bot_…` identities. `botConfigOf` falls back to the old `host|botId` entry until saved, when
  `saveHQConfig` retires the old keys. Older bots named by their project keep the host-specific `projectKey`. Its tiling key (`botTilingKey`): `bot:<host>:<botId>`, legacy `hq:<projectKey>`, so each bot's threads share a tab bar
  apart from other bots in the folder; the crew list, the tab bar, ⌘K and the roster's linked projects group by it (`botKeyOf` in main).
  Each bot has an avatar of its own (the user's ask: `@diagonal-hq/bot-studio`, their npm package, robots drawn in code, no
  images; its repository is github.com/Diagonal-HQ/bot-studio) where an agent has its robot: `web/src/crew/BotAvatar.tsx`
  (`<bot-avatar>`, decorative, its pose from the bot's state; `Portrait` and `Stage` take `avatar`), in its tile, its roster row,
  beside its replies, in its working row, above its message box and on its reports; the glow, mark, drones and unread dot stay
  the app's, and only bots have one (`useBotAvatars` in `hqConfigStore.ts`: undefined for other agents, null, a blank, until
  the settings are read). It is drawn from the bot's id (`botAvatarOf` in `hqConfig.ts`), so its threads match and a rename
  changes nothing, until the user changes it: the recipe is kept as `avatar` in `hq[botConfigKey]` (`cleanAvatar`: checked and
  bounded, parts this version doesn't know kept; `POST /api/hq` `{edit, avatar}`, null for the first look again), through edits,
  clears and resets, and goes with the bot. Customize avatar… (the tile's right-click menu, Bot options, ⌘K "Customize the bot’s
  avatar…", `hq-avatar`) opens the package's editor (`<bot-studio>`, `web/src/BotLook.tsx`) in the bot dialog; Add bot and the
  Settings tab have an Avatar row beneath the name (Shuffle, or the editor in place). A new bot's look is seeded by its name (the user's
  ask), redrawn as it's typed (unnamed, "<project> bot"; rolled again when another bot looks like that, `botLooks.ts`), until one is
  shuffled or customized, which a new name then keeps; saved with the bot, so a later rename changes nothing. Its `download` buttons are left off (WKWebView ignores blob downloads). Tests: `src/botLooks.test.ts`,
  `src/hqConfig.test.ts`, `server/api/hq.test.ts`, `e2e/crew.e2e.ts`.
  Bot inbox (`web/src/BotMail.tsx`, `web/server/api/mail.ts`, `plugins/bot-mail/`): choose up to four @bots alongside @files
  in an existing conversation. Recipients are explicit draft chips, pinned to a host, bot and active thread. Send only the
  text question, never the user's ordinary send, roster, attachments or transcript. Inline answers are keyed by source
  thread and message. The Bots heading and ⌘K open the inbox and delivery settings. A standalone @Name: question line
  in a bot reply is a proposal needing a click, never a command. A shared SQLite queue and single-turn responder
  run on the app server (headless too), or on an explicitly chosen daemon (`settings.json`'s `botMailHost`, owner-only
  `mail.v1` RPC). On Paseo 0.23+ the optional plugin adds bot_mail_ask and bot_mail_status to project bots.
  Test on fakes only. See `plugins/bot-mail/OVERVIEW.md`, `web/server/api/mail.test.ts` and `web/e2e/crew.e2e.ts`.
  The Memory tab (`memoryTabId()`, `web/src/BotMemory.tsx`, `botMemoryStore.ts`, `.hq-memory` in `hq.css`; ⌘K "Show bot memory",
  `hq-memory`; the tab bar counts its memories once read): the bot's personality (role, voice, standing rules; Save or ⌘S, an
  "Unsaved" mark) and its memories (category pills All/Preference/Decision/Project/Fact/Note, search, Add memory, edit and delete
  with a confirm on each card), kept by the bot-memory Paseo plugin on the bot's host (github.com/owenconti/paseo-cc-plugins,
  `plugins/bot-memory`, installed per daemon as `visual-replies` is; it names a bot by `paseo-command.bot`, else
  `paseo-command.hq`, and gives its agents tools to save memories and update their personality). `web/server/botMemory.ts` bridges
  it over `invokePluginRpc("bot-memory", …)` (`bot.get`, `bot.set-personality`, `bot.save-memory`, `bot.delete-memory`, `bot.delete`;
  10 s; answers checked): `GET /api/bots/:botId/memory?host=` (`{available, personality, memories, sharing?, remote?, error?}`), `POST
  /api/bots/:botId/personality|memories` and `…/memories/delete` (`{host, …}`; `DELETE /api/bots/:botId/memories/:key` too). A
  host without the plugin answers `available: false` with `settings.json`'s instructions as the personality: the tab says so calmly
  and still saves the personality there. Every personality save and a new bot's instructions go to the plugin (best effort) and are mirrored into
  `hq[botConfigKey].instructions` (up to 16,000 characters); one only the mirror has is given to the plugin as it's read. The tab reads again as a thread of the bot, or a session it dispatched, finishes a turn (what it
  saved shows), as the window comes back, and with its refresh button.
  Sessions a bot dispatches work as the bot itself (the user's ask: as if it talked about several things at once): the plugin (0.2+)
  gives an agent whose `paseo-command.handoff` names a bot the bot's own tools, personality and memory index, told it is that bot in
  another conversation doing the work itself; on unless switched off per bot (`bot.set-sharing`, `POST /api/bots/:botId/sharing`,
  `sharing` in the memory answer, absent from an older plugin), read as each session opens.
  With bot-memory 0.3+ and `remote: true`, sessions on any host connected to the same shared store can share the bot's
  personality and memories. With `remote` false or absent, sharing is local to the bot's host. The Memory tab queries the
  bot's own host and refreshes after its handoffs finish on any host for `bot_…` identities.
  The Settings tab (the user's ask; `botSettingsTabId()`, `web/src/BotSettings.tsx`, `.hq-settings` in `hq.css`; Bot options' Bot settings,
  the roster's Link projects, ⌘K "Show bot settings", `hq-settings`) replaced the Edit bot dialog: the open thread's name, the avatar and the
  linked projects (`LinkedProjects.tsx`, shared with Add and Reset bot), saved together with Save or ⌘S (only what changed, `POST /api/hq` `{edit}`;
  unsaved changes kept while another tab shows, Discard drops them), Share with the sessions it dispatches (saved at once; disabled with
  what's missing when the host's plugin is old or absent), Show in Bots, its model, Reset bot…, and Archive thread or Remove bot….
  Add and Reset bot are a wide two-column dialog (`.hq-dialog-wide`), their linked projects (the tab's too) searched by name and host, those
  linked first. Reset (the user's ask) fills in the personality the bot has now, read again as it opens (sent only when the plugin gave it or it was
  typed, so a host that didn't answer never has it overwritten), and Keep its memories, ticked by default: unticked, `forgetMemories` deletes them all
  (`forgetBotMemories`). Both reach the plugin before the fresh conversation opens, whose prompt carries them, and are put back if it can't open.
  Tests include `server/api/hq.test.ts`, `server/botMemory.test.ts`, `src/hqConfig.test.ts` and `e2e/crew.e2e.ts`.
- The last user message stays above the input in conversations, bots and reply forks (`web/src/composer/LastMessage.tsx`).
  Click the row or use ⌘K to expand or collapse it. The focused pane owns that command. The preview follows sent messages,
  including pending sends, and leaves drafts and queued messages alone. When the latest turn fills the whole timeline window,
  `useAgentSession` reads earlier pages for the prompt without inserting them into the transcript. Tests in `e2e/last-message.e2e.ts`.
- Archive agent (including /archive and ⌘K) requests cleanup only for the agent's own workspace on that host.
  After archiving the agent and its reply fork helpers, `web/server/api/workspaceArchive.ts` checks the current workspace
  ID and path and reads the daemon's unarchived sessions. Even idle sessions and pinned bots keep a workspace open.
  Paseo archives an empty workspace and its terminals, handling worktree removal itself. Worktrees with uncommitted
  changes, known unpushed commits or unverifiable checkout status stay open. The agent archive still succeeds if cleanup
  fails. /new and /clear keep the workspace for the next session. Tests in `server/api/workspaceArchive.test.ts` and
  `e2e/archive-agent.e2e.ts`.
- Workspace tiling (`web/src/tiling/layout.ts`, `store.ts`, `WorkspaceBar.tsx`, `TilingWorkspace.tsx`, `tiling.css`):
  On Command, every open agent (a bot too) renders inside its workspace's customizable binary-split tiling canvas (`tiling:workspaces`
  in localStorage, per workspace, LRU 200). All available workspace tabs — every workspace agent, their reply forks
  (`TiledForkPane`), plus `Files`, `Terminal` and `Browser` — live directly in each tile's single unified
  tab bar. Subagents open inside their parent's tab from the crew list or conversation and never get tabs of their own.
  Clicking switches tabs in a pane (`⌥`-click splits right; tool shortcuts and fork markers
  split beside a single pane); pointer-dragging any tab splits left/right/top/bottom, stacks in a pane's center, or reorders
  in a pane's tab bar. Right-click a tab or use ⌘K on the focused tab (`tiling/tabActions.ts`) to close it, close other
  tabs or tabs to either side in that pane, reopen the last closed tab, or split right or down. Bulk closes leave New agent
  drafts open. Closed tabs (`layout.closed`) can also be reopened or dragged from any pane's `+` menu alongside New agent
  and Reset layout. Panes render flat from `computeGeometry` sorted by `pane.id` so splits/collapses never unmount surviving
  panes (preserving scroll, CodeMirror/LSP and overlays). `TILING_DRAG_EVENT` covers native `WorkspaceTerminal`/`BoardBrowser`
  overlays while dragging; `TILE_LAYOUT_EVENT` re-measures them on split resizes. Only the focused tile owns `#composer`
  and `⌘K` agent actions; `⇧⌘D` falls back to any visible tiled conversation. Tests: `tiling/layout.test.ts`, `e2e/tiling.e2e.ts`.
- Subagent label (`paseo-command.subagent`, `ORCHESTRATED_LABEL` in `web/server/agentPrompt.ts`): `rootAgent`
  (`web/server/live/hostRows.ts`) never lists a child agent carrying `paseo-command.subagent=true`, even when it works
  in a worktree of its own: it nests in its nearest listed ancestor's subagents (the crew list's tree, `parent` naming
  an intermediate subagent), and a workspace holding only such agents isn't a card. Unlabelled children in another
  workspace (a handoff's) still list as before. The forced orchestrate system prompt previously added to dispatched
  agents was removed at the user's request (`dispatchPlan` uses `AGENT_SYSTEM_PROMPT` only). Tests:
  `server/agentPrompt.test.ts`, `server/live/hostRows.test.ts`.
- Terminals: the mode bar's Terminal tab (`TerminalDrawer.swift`: its tabs, splits and panes) was removed at the user's
  request, as the side and bottom terminal panels were before it; don't add it back unless asked. The app's terminals are
  the workspace's Terminal tab beside a conversation (see Focus, below; `TerminalSession.swift`, laid over
  its pane by `EditorOverlay`). The old tab's and panel's
  saved state (`terminalOpen`, `terminalDock`, `terminalWidth|Height`, a saved `terminal` mode) is ignored.
  The terminals' font (`TerminalFont.swift`): `TerminalFontSettings` (family, "" the system monospace; size, the ⌘+/⌘− value;
  line height above 0 up to 100, SwiftTerm's `lineSpacing`, which takes any positive value but keeps a cell within 1…8,192 pt (100× at 32 pt
  stays under it); the app refuses others, and an unusable kept one reads as 1; letter spacing −1…4 pt, a fixed advance on the font, as SwiftTerm sizes cells by "W"),
  kept in the app's preferences (`terminalFontFamily|Size|LineHeight|LetterSpacing`; workspace builds share the Dev app's, so checks restore
  them). `TerminalFonts.font` gives the family a Core Text cascade (`kCTFontCascadeListAttribute`): the bundled Symbols Nerd Font Mono
  (`native/fonts`, Nerd Fonts v3.5.1, MIT, `licenses/nerd-fonts-symbols.txt`; copied to Resources/fonts and registered for the process only),
  then Apple Symbols and Apple Color Emoji, so Nerd Font icons draw whatever the family; SwiftTerm's own glyph fallback
  (`glyphFallbackProvider`, `NerdSymbols`: the symbols font's private-use code points, when the family lacks them) fits them to their cells,
  one for a narrow cell, two for a wide one (SwiftTerm's slot is the cell's width: it can't spill a one-cell icon into a following space as Ghostty does).
  Settings → Terminal sets them through `terminalFont` (`set`), and the app answers it, and ⌘+/⌘−/⌘0, with `paseo:terminal-font`
  (the values, defaults, ranges and, when asked, the installed monospaced families; `web/src/terminalFont.ts`); the editor follows at once
  (`WorldWindow.terminalFont`, `setTerminalFont`). A `TerminalSession` talks to `web/server/api/terminals.ts`: `GET /api/terminals`, `POST /api/terminals/create|kill`, and the
  `/api/terminal` socket relaying a terminal's bytes (screen replay first, between `{type:"replay"}` and `{type:"live"}` text frames) and its keys and size.
  Terminal queries (`TerminalQueries.swift`, the Terminal tab's `TerminalSession`): the daemon's own headless terminal
  already answers DA1, `CSI 5n`/`6n`/`?6n`, `OSC 10/11/12;?` and kitty's `CSI ?u` at the pty, so `TerminalQueryFilter` takes those out
  of the bytes before SwiftTerm sees them (its second answer arrived a round trip late: nvim asks DA1 as it quits and leaves on the
  daemon's, and SwiftTerm's `?65;…c` was typed at the shell's prompt); in a replay it takes out every query (DA2/DA3, DSRs, DECRQM,
  XTVERSION, window reports, OSC 4/10–19/52, XTGETTCAP, DECRQSS too). SwiftTerm answers the rest live, each answer sent as
  `{type:"input", data, reply: <frame>}` (`TerminalAnswers`, matched to the oldest query waiting); it, or the relay, drops one whose
  query came before a shell-integration prompt mark (`OSC 633;A|D`, `133;A|D`: the program finished). `PASEO_TERMINAL_TRACE=<file>`
  makes the relay log each frame both ways, timed, as JSON lines. Tests: `native/tests/TerminalQueriesTests.swift`, `terminals.test.ts`.
  `native/scripts/fake-server.ts` runs the real server against a fake daemon (with terminals) for checks: its terminal replays queries,
  `queries` asks them live, and `nvim` then `:q` asks DA1 and XTVERSION as it quits (the fake echoes ESC as `^[`, so a leaked answer shows).
- `web/src/AddProject.tsx`: the Projects tab's Add project panel. On a chosen host, browse its folders
  (`GET /api/folders`, folder names only) and register the open folder, make a new folder in it, or clone a
  pasted GitHub repo into it (`web/server/api/projects.ts`); New agent then opens on the new project.
  A project is renamed in place (its title, `POST /api/projects/:id/rename`; the pencil on its row or view) and removed
  after confirming (`web/src/RemoveProjectDialog.tsx`, `POST /api/projects/:id/remove`: Paseo archives its workspaces and
  unregisters it; the folder stays). Moving a project's folder isn't offered: the daemon has no call for it.
- Automatic names (`web/server/automaticNames.ts`, observed from live feeds and fallback fleet reads): Linear-linked workspaces
  use `KEY · Issue title`, verified through the enabled Linear integration. `workspace-names.json` in the app's data folder remembers
  assignments per host/workspace so later custom names survive. Agents with no title or a copied opening message get a stable short
  task title from the host's metadata model, written back with `paseo-command.auto-title`; custom titles, helpers and subagents stay alone.
  An unnamed sole-agent worktree gets that task title too. `PASEO_COMMAND_AUTOMATIC_NAMES=off` disables the observer (other test fixtures
  use it; `automaticNames.test.ts` exercises the service with fake clients). Naming never sends a task to a real daemon during tests.
- `web/server/asks.ts`: what an idle agent's last reply asks of you, judged once per reply by TypeSafe's Jev
  (opt-in `integrations.typesafe` in `settings.json`, with `typesafeApiKey` in the data directory's `secrets.json`): code splits the reply into
  sentences and keeps only questions and requests (`web/src/asks/sentences.ts`, `mayAsk`), Jev judges which ask you, their kind, a pick's options, and whether
  the reply waits on you. `POST /api/agents/:id/asks`, `GET /api/asks` (status). The composer offers the questions
  (`web/src/composer/AskStrip.tsx`) with quick replies; a reply that waits on you is the map's `asking` state
  and counts as needing you.
  In the same request Jev picks an obvious next reply, if one clearly fits (≥ 0.85), from fixed templates in
  `web/src/asks/suggestions.ts` (`{pr}` filled from the reply when it names one PR); never when the reply asks a pick or open
  question. The composer shows it as "You might say" (`web/src/composer/SuggestStrip.tsx`); one click sends it.
  A clear "A, or B?" question ("Should I push the branch, or do you want the fixtures deleted first?") is a pick whatever kind
  Jev gives it, its two options phrased as replies by code (`pickOptions` in `sentences.ts`: "Push the branch", "Delete the fixtures
  first"); other picks' options are Jev's choice among code's readings (`optionReadings`), falling back to those. A pick's options show at once.
  Open questions then get two or three answers drafted by a helper agent on the daemon's metadata model, as automatic
  titles are (`web/server/askAnswers.ts`, `runHelper` in `web/server/helpers.ts`); the strip shows them as quick replies.
  The "Current work summary" (`workingOn`: a helper summarizing each running agent, polled by the page through
  `POST /api/agents/:id/working-on`) was removed at the user's request; don't add it back unless asked. Running agents
  say "Working…". Old "Current work summary" helper sessions on daemons stay hidden and are archived as before
  (`BACKGROUND_HELPER_TITLES` in `web/src/model/fleet.ts`).
  "Drafting answers…" ends within `ANSWERS_MS` (90 s): a helper that fails or doesn't finish leaves the question without answers;
  the page (`web/src/useAsks.ts`) keeps polling while `answering`.
  Hovering the strip marks the questions' sentences in the transcript (`web/src/asks/highlight.ts`, CSS Highlight API).
- Crashes (`web/src/CrashBoundary.tsx`, `crashReport.ts`): React removes the whole page when nothing catches an error, so
  every lazily loaded pane in main (the Files tab, the terminal, the browser, GitHub, Activity) and the app itself
  sit in a `CrashBoundary`: what failed shows a word in its place with Try again and Reload, the rest standing. A pane whose
  module is gone (`isChunkLoadError`: the Dev app rebuilt under a page still running the old build, whose hashed chunks it
  loads only when first shown) says the app was updated, with Reload. Each crash, and errors nothing caught
  (`installCrashReports`: `error`, `unhandledrejection`), goes to the console and the macOS app's `logs/native.log` as
  "page: crash in …" with its stack and components (`postAppLog`, the `log` message; at most 20 a minute). Dev builds keep
  earlier builds' `ui/assets` (`bundle.sh`; those unchanged for 14 days go), so such a page still finds its chunks; the
  release ships only its own. Tests: `src/crashReport.test.ts`, `e2e/files-tab.e2e.ts`.
- `web/src/urlState.ts`: what is open (the selection and any subagent) kept in the page's query, so a refresh returns
  there; a new selection pushes history, a subagent's opening or closing replaces it.
- Screen captures for agents (the user's ask, after Kit Langton's Scrawl, MIT; no code copied): the macOS app's global hotkey
  (⌃⌥⇧S; ⌃⌥⇧D in the Dev app, so both can run; Carbon `RegisterEventHotKey`, `HotKey.swift`, no permission), its menu bar icon
  (`NSStatusItem`: Start / Finish / Cancel, Send the Last Capture…, Show Captures in Finder), the app menu and ⌘K ("Start a screen
  capture for an agent", "Send the last screen capture to an agent…", `menu` `capture-start|capture-last`) record the display
  under the pointer (`Capture.swift` `CaptureController`; `CaptureRecorder.swift`: ScreenCaptureKit straight to an H.264
  `recording.mp4` through `AVAssetWriter`, long edge ≤ 2560 px, 30 fps; needs Screen & System Audio Recording, asked on first use;
  the Dev app is signed with the Developer ID when there is one (`bundle.sh`, no hardened runtime or timestamp), so a rebuild keeps
  the grant; an ad hoc build's grant is its hash's, gone with the next build, and a missing permission asks macOS every time (`CGRequestScreenCaptureAccess`, which prompts
  only while undecided) and a refusal (`SCStreamError.userDeclined`) offers Reset and Ask Again (`tccutil reset ScreenCapture <bundle id>`,
  this app's entry only, then macOS's prompt), `permissionHelp`). While it records, holding ⇧ and dragging draws red ink
  on a non-activating overlay (`CaptureOverlay.swift` `InkOverlay`, in the recording; ⇧ read from `NSEvent.modifierFlags`, no
  event tap), clicks elsewhere are noted (a global mouse monitor, no permission), and a capsule (`CaptureHUD`, left out of the
  recording; always dark, laid out with constraints and sized to fit, `CaptureHUDTests`) has a pulsing dot and the time, the hint, and
  `PillButton`s Clear (once there's ink), Cancel and Done (the accent: its panel is never key, so system buttons drew gray), and the mic (`MicButton`).
  Your voice (the user's ask; `CaptureVoice.swift`): the microphone is an AAC track of `recording.mp4` (`CaptureMicrophone.swift`: an
  `AVCaptureSession` asking for 48 kHz mono float whatever the device gives, its buffers on the host clock as the frames are, written from
  the first frame; not ScreenCaptureKit's `captureMicrophone`, which went silent a second in on AirPods as they changed profile;
  `CaptureRecorder` `voice`, `muted`, `voiced`), from the menu bar's Microphone menu's device (`captureMicrophone` in the app's preferences,
  its unique id; System Default otherwise), while the menu bar's Record Your Voice (`captureVoice`, on by default) is on and the Microphone permission given (asked as a capture
  starts while undecided; `NSMicrophoneUsageDescription`, and the release's hardened runtime has `entitlements/app.plist`'s audio-input). The capsule's
  mic pill shows its level (`onLevel`, four bars) and mutes this capture (the menu too); off, it says why and a click opens System Settings
  or turns the preference on. After Done the capsule says "Hearing what you said…": the recording's sound is transcribed on this Mac (macOS 26's
  `SpeechAnalyzer` with a `SpeechTranscriber` for the Mac's language, no Speech Recognition permission, its model fetched as the capture starts,
  `prepare`; 90 s at most), in sentences (`CaptureTranscript`: punctuation or a 1.2 s pause) into the manifest's `transcript` (`transcriptNote`
  says why there's none, naming the microphone when it sent only silence or stopped partway, `CaptureRecorder.quiet`; the panel's "No
  transcript: …"; each capture's microphone, buffers and loudness are in `native.log`), each sentence a keyframe ("said": its first "this/that/these/those/here/there" 0.3 s on, else its end). The hotkey or Done finishes: `CaptureBundle.swift` picks keyframes
  (`CaptureKeyframes.choose`: each stroke's end, each click, each sentence said, the last frame, moments under 0.75 s merged, at most 12), decodes them
  from the video (click rings drawn), draws the numbered `contact-sheet.png` and writes `capture.json`, then `capture.gif` in the
  background, all in the data folder's `captures/<cap-yyyymmdd-hhmmss>/`. Then the send panel (`CaptureSend.swift`, a key but
  non-activating panel at the top of the screen, over the app you were in) shows `capture.html?id=` (`web/src/capture/`:
  `CapturePanel.tsx`, `targets.ts`; 1,060 px wide, two columns, the left 420 px; on the right the sheet takes the height the message box, 150 px, leaves, in a column at least 620 px tall; the user's asks): on the left, in two levels (the user's ask; `groupTargets`, `filterGroups`
  in `targets.ts`): "Workspaces" (each not stale, its agents' latest activity first, with its agents and how many work; agents in
  no listed workspace under "Other sessions") then "New workspace in" each project (New agent in Worktree mode, `newAgent {projectId,
  isolation: "worktree"}`, `DispatchTarget.isolation`); a workspace opens (click, Enter) to its agents and "New agent in this
  workspace" (`newAgent {workspaceId}`), its back button (a chevron beside the workspace's name) or Backspace in the empty search going back; the panel's head has Copy and ×
  only (Show in Finder is the menu bar's). It opens on what is open in the app's
  window (the user's ask; `rememberOpenPlace` in main, `capture:open` in the pages' shared storage, `openPlace`): its agent chosen in its
  workspace, or a workspace's latest agent; else the most recently active workspace's latest agent. The search filters the level shown (a workspace by its own words or its agents'),
  as tall as the right column; on the right the sheet, your message in the app's own `Composer` (draft mode, its draft the panel's,
  `capture:<id>`, so it stays as the target changes; its /skills and @files the chosen target's folder's, as New agent's, asked with a model, without which the daemon
  lists none: an agent's own, a project's provider's first; images pasted or
  dropped go with the sheet, `images`/`attachments` in the send, and into New agent), and a searchable list of agents (most recently active first; not
  archived or subagents) then "New agent in <project>"; Enter in the composer sends, Send or ⌘↩ elsewhere sends what it holds (an empty message
  too), Copy (⇧⌘C) puts the whole message on the clipboard instead (the draft's `copy=1`, as an agent on this Mac reads it, the
  contact sheet named by its file; the panel's `copy` message, `NSPasteboard`), Esc closes. What you said goes into the composer, once (`insertText` on `Composer`: an empty box's whole text, else after it;
  `capture-tidied:<id>` in localStorage), tidied first into the message you meant: by the Mac's on-device model as the capture is made (the user's ask, for
  speed: macOS 26's Apple Intelligence through `FoundationModels`, `CaptureVoice.tidy`, about a second, the model prewarmed as
  recording starts; told with an example to drop fillers, false starts, greetings and asides; after the panel opens, which says
  "Generating transcript…" meanwhile: the manifest's `tidying`, written again with `tidied`, which the panel reads every 300 ms for
  up to 20 s and uses as it is), else, without Apple Intelligence
  or when it fails, by a helper ("Generating transcript…" meanwhile;
  `POST /api/captures/:id/tidy {agent}`, `tidyCapture` in `captures.ts`: a `runHelper` helper on the host's metadata model, as automatic
  titles are, in the chosen agent's workspace, else the first agent's, the transcript quoted as JSON data; it drops fillers, false starts
  and "hello?", keeping your words and "this"/"here"; once per capture), else as heard when that fails (saying why). The message carries
  it, so the capture's timed transcript stays out of what's sent (`transcript: false`, the draft's `transcript=0`). No footer: the
  composer's placeholder names who gets it, its Enter (or ⌘↩ elsewhere) sends, and Copy is in the header. An agent gets it through `POST
  /api/captures/:id/send` (`web/server/captures.ts`, the composer's own `agentCommand("send")`; a working agent's as `steer`): your
  message, a `[Screen capture …]` block with what you said (`> [0:02] …`, transcribed, so it may mishear) and each keyframe (a "spoke" one
  quoting its sentence), the contact sheet as an image, and, for an agent on this Mac only,
  the bundle's paths (video, frames, GIF) with an ffmpeg line for cutting frames around a moment (`captureMessage`; agents
  elsewhere can't read this Mac's files). A project opens the app's window on New agent there (`paseo:capture` →
  `capture/appCapture.ts`: `GET /api/captures/:id/draft` into `draft:dispatch` and the composer's attachments); a send that
  works closes the panel at once (the user's ask; Copy says "Copied to the clipboard." a moment first). `GET /api/captures`, `/:id`, `/:id/sheet`. Check runs never register the hotkey or the
  icon; the `capturepanel` hook opens the panel (not key) for `<info>.capture`'s id, and `--info` reports `capture`. Tests:
  `native/tests/CaptureBundleTests.swift` (a generated recording through the whole bundle), `CaptureVoiceTests.swift` (sentences,
  moments, and `say`'s speech heard, when the language's model is on the Mac), `server/captures.test.ts`,
  `src/capture/targets.test.ts`, `e2e/capture.e2e.ts`.
- Mini games (`web/src/games/`, `web/server/games.ts`, `/api/games`, top bar gamepad button, ⌘K "Open the mini games") were removed at the user's request; don't add them back unless asked. Any existing `games.json` in the data directory is ignored.
- `web/server/probe.ts`: Probe's verdict (Diagonal's `diagonalprobe` review bot) on each workspace's open PR, from one
  read-only GitHub GraphQL query per PR (`githubApi.ts`, the GitHub token) (`GET /api/probe`, polled by `web/src/useProbe.ts`): reviewing, approved,
  findings open (with their count), stale (new commits since, or deferred) or failed. Crew shows it as a medallion on the
  workspace's agents' cards and in the conversation's header (`web/src/model/probe.ts`, `medalsOf` in `crew/sheets.ts`), its tooltip saying the verdict (`probeLine`). While Probe
  reviews (the user's ask: more visible), a ring turns around the medallion (`.crew-probe-reviewing`, `Medals` in `crew/parts.tsx`;
  reduced motion keeps it still; the Crew map's card edge and sweep went with it).
  `native:mock -- --probe` shows each.
- Pool boxes (warm-pool Sprites on Fly claimed and released through the user's paseo-boxes scripts: New agent's "New pool
  box", Crew's Pool boxes section and Release, archiving a box's last workspace releasing it, `/api/pool`, Settings →
  Integrations → Pool boxes) were removed at the user's request, as the boxes were taken down; don't add them back unless
  asked. The user's data stays as it is, ignored: `settings.json`'s `integrations.pool` and `pool`, the data folder's
  `pool-jobs.json`, and localStorage's `dispatch-pool-job`, `dispatch-pool-failed` and `pool:boxes` in `crew:collapsed`.
- Auto-merge: a PR's `autoMerge` comes from Paseo's GitHub facts (`autoMergeRequest`), else GitHub's API (`web/server/links.ts`, the GitHub token).
  While it's on, Crew's workspace head carries the auto-merge seal (`AUTO_MERGE` in `web/src/model/prStatus.ts`), its tooltip saying how
  it merges and who turned it on.
- Top bar: native, all of it, in the macOS app (`ModeBar` in `ModeBar.swift`, its height an empty unified-compact toolbar's, which centres the traffic
  lights): the traffic lights, "Paseo Command" (clean system sans), floating obsidian pill mode tabs (Command, GitHub, Activity, those enabled; `litTab`, none for Settings;
  ⌘1…⌘3 pick the one in that place among those shown, from anywhere in the window: `AppWindow.performKeyEquivalent` offers them to the View menu,
  whose items `numberModes` keys, ahead of the page, the terminal and the agent's browser, as ⇧⌘G Show Branch Changes (the workspace's branch changes in the Files tab, the web view taking the keyboard first) and View's tools are (⇧⌘F Show Files, ⇧⌘T Show
  Terminal, ⇧⌘B Show Browser, ⇧⌘D Focus Message Box: `AppKeys.tools`, asking the page's `tools-files|terminal|browser` and
  `focus-composer`, the web view taking the keyboard first for the first and last), `AppKeys.swift`), Update ready, and the tools: need you, usage meters, the Settings gear,
  What's new, keyboard shortcuts and the session panel's side, layout and show/hide (`BarButton`, `UsageMeters`;
  the glance, `GlanceBar`, between the usage meters and the gear). The page lies below the bar
  (`--app-bar` 0) and draws no bar of its own there (`.app-bar-hosted` in `FloatingPanel.tsx` keeps what the tools open). The page says what the tools show
  (`postAppBarState` → `barState`: attention, usage meters, What's new unseen, the radio connecting, panel side, layout and visibility), and a tool's click
  comes to the page as `paseo:bar` (`onAppBar`) with the button's rectangle in page coordinates, so usage, What's new, and shortcuts open beneath it.
  In a browser the page keeps its own `.app-bar` (name, tools, gear). The palette switches between Command, GitHub and Activity
  through `showMode` in `web/src/appMode.ts`, which closes browser Settings and sends the same mode event as the native bar. The page's other content keeps to `content`, the window below the bar (`--workspace-width`/
  `--workspace-height`, `layoutWorkspace`). The map and page are `command`'s; `content` (the terminal and the agent's browser) is the window root's, over `command` and
  below the bar, passing other events through (`PassThroughView`): a view after the web view in its own parent stays off screen until the web view is
  hidden and shown again. Check such layout with `.windowshot` (the screen's pixels), not `.snapshot`. Bar controls must be `NSButton`s: the title bar's
  toolbar passes clicks through only to controls. The panel has no header of its own and, hidden (⌘B), takes no width.
- Conquer (the macOS app's own browser tab, its pinned tabs, folders, history, Zen cookie import and menu) was removed at
  the user's request; don't add it back unless asked. Web links go to your default browser (`openOutside` in `WorldWindow.swift`;
  a check run, `--info`, only notes them in `openedOutside`), but those the agent's browser takes while it shows beside a
  conversation, a GitHub pull request's (the GitHub tab) and a Linear issue's (Linear's app). Its saved data stays, ignored:
  `conquerState`, its cookie store and `conquer-history.json` in the data folder. ⌘W is no app key now (Window → Close has
  none: closing the one window quits); the agent's browser keeps it.
- Pages: GitHub, Activity and Settings, which the page draws in the map's place, share one look (`web/src/styles/pages.css`): one type scale (the
  app's sizes plus `--page-text`, 2 px by default), one width scale (`--lz`, from `--page-scale`, for columns, rows, controls and icons) and, in dark, one
  neutral near-black palette; each is a sidebar headed by its name beside its content, the same rows and heads. A content head is a
  `.page-head` (`pages.css`) and never overlaps: its title (`.page-crumb` parts, then `.page-head-name`, then `.page-head-count`)
  clips and cuts short earlier parts first, showing whole on hover (`usePageTitleTip`, `web/src/pageHead.ts`); by the head's
  width (container queries) tools drop their `.page-tool-label` words for icons, then `.page-head-aside`s and the count go,
  and the tools wrap under the title only when it would have less than 7em. The palette alone adjusts their shared
  text preference (`web/src/pageText.ts`, kept in localStorage) with Bigger page text, Smaller page text and Reset page text size.
- App zoom in Command, GitHub, Activity and Settings uses ⌘+ or ⌘= (Zoom In), ⌘− (Zoom Out) and ⌘0 (Actual Size).
  View in macOS routes these to terminal text when SwiftTerm has focus, otherwise to the main `WKWebView.pageZoom`
  (UserDefaults). The palette's App commands always zoom the UI. Browser shortcuts and palette commands share
  root CSS zoom (`web/src/appZoom.ts`, localStorage). The range is 70–175%, default 100%. Keep DOM placements and
  mask holes in CSS pixels. `EditorStage.frame` scales both native panes to points before conversion, and
  `WorldWindow` divides workspace dimensions and bar anchors by the same zoom.
- ⌘R refreshes what the shown page shows, as its head's refresh button does, never reloading the web page (`web/src/pageRefresh.ts`:
  the view on screen registers its refresh with `usePageRefresh`; one runs at a time, ⌘R in flight ignored; the button spins): a GitHub PR
  (its read with `fresh=1`, and the diff while Files changed shows) or list (that list only), Activity (the feed). Settings has none, nor the map (its fleet is live: ⌘R
  does nothing there). In the macOS app it's View → Refresh Page (`AppKeys.addRefreshPage`), offered the menu ahead of the views while
  GitHub or Activity shows and no terminal has the keyboard (`AppKeys.pageRefreshes`), asking the page's `page-refresh`; your
  editor keeps ⌘R (no ⌘ key reaches a terminal program, as in Terminal.app, so it does nothing there) and the agent's browser
  takes it for its page while it has the keyboard. In a browser the page takes ⌘R only while a refresh is registered, else the browser
  reloads. ⌘K: "Refresh the pull request(s)", "Refresh activity" (`page-refresh`, ⌘R); "Refresh
  GitHub" still asks again for everything the tab has read. Their shared controls (toolbar buttons, filter chips, the searchable
  `web/src/Picker.tsx`, row menus; `menuKeys.ts`) are styled in `web/src/styles/pickers.css` (class names `linear-*`, from the removed Linear tab).
- Linear tab: removed at the user's request (the page: lists, board, issue detail and editing, comments, attachments,
  relations, Create issue, views, the Inbox page, search, cycles, projects and initiatives; its mode, mode bar tab, View menu item and
  ⌘K entries, shortcuts group and CSS; its server reads, writes and upload, file and image routes; launching an agent from an issue
  and presets' `{{issue}}`). Don't add it back unless asked. What stays of Linear: Activity's Linear source (below), Settings' Linear
  switch, `linearApiKey` and Linear workspace, the session header's issue chip (`HeaderLinks.tsx`, `GET /api/linear-issue`,
  `linearIssue` in `web/server/links.ts`), and Linear links opening in Linear's desktop app (see links, below). The user's data stays
  as it is, ignored: the old tab's localStorage (`linear:*` places, display, history) and any saved `linear` mode (the map shows).
  Server (`web/server/linear/`; the page never gets the key): Linear is opt-in, so `client.ts` takes the key only through
  `integrationKey("linear")` (`integrations.linear` in `settings.json`, then `linearApiKey` in the data directory's `secrets.json`; the
  environment is never read). Off, every read and write refuses with "Enable Linear in Settings to see your issues."; on without a key,
  "Add linearApiKey to secrets.json to use Linear." (`LinearError` kind `no-key`). `reads.ts`: the workspace's address (`urlKey`), people
  and teams (kept five minutes) and your Inbox (`readNotifications`); `writes.ts` `linearWrite`: only Activity's
  `notificationMarkReadAll|MarkUnreadAll|ArchiveAll`, each input checked field by field (no passthrough GraphQL, no `@linear/sdk`);
  `client.ts` keeps to the key's hourly budget (2,500 requests, 3,000,000 complexity; reads stand down when it runs low, writes still
  go). `route.ts`: only `GET /api/linear/teams` (the workspace's `urlKey` and team keys, for the chat's autolinks; empty while Linear is off, keyless or not answering) and `GET /api/linear/avatar?user=<id>`, a member's avatar (only the address Linear gives for that member: Linear's
  own uploads with the key, other hosts without it; kept an hour, `avatar.ts`). Tests never reach Linear (`web/server/test-setup.ts`
  points the data directory and settings file at a temporary folder): they run over the fake Linear (`web/server/linear/fake.ts`:
  the workspace, the Inbox and its writes; `installFakeLinear` enables Linear in the test settings file and writes a fake key to the
  test `secrets.json`, and `restore()` puts both files back).
- Activity (the mode bar's last tab, after GitHub, while GitHub or Linear is enabled; its tab shows the unread count, the page's
  `activity` message): GitHub and Linear notifications in one feed the page draws, only those that need you (the user's call;
  `web/server/activity/needsYou.ts`: GitHub's mention, team_mention, author, comment, security_alert, approval_requested and
  invitation; Linear's mentions, new comments, due dates, reminders and project update prompts, filtered before the Inbox's
  grouping, so a row says and is unread for its newest such notification; review requests and assignments are the GitHub tab's
  lists', and watching, state changes, CI, reactions and Linear's pull request notifications are left out). Each row says
  who did what (`headline` in `web/src/activity/rows.ts`: Linear's own sentence, `what`, unless it's only the comment's words
  again, as a comment notification's subtitle often is (`repeats`; then the actor and `LINEAR_VERB`); GitHub's from the comment;
  it shortens with an ellipsis, the subtitle kept whole up to half the line) and two lines
  of what they said (`said`; the preview beside the feed all of it): GitHub's from the thread (`web/server/activity/said.ts`: its
  latest comment when that fits the reason, else the newest comment, line comment or review since you last read it that
  mentions you (or your team), or for activity on your threads, isn't yours; a mention in the description too; plain text,
  1,000 characters; kept per thread until its `updated_at` changes, the newest 40, six at a time), Linear's the notification's
  comment. A GitHub issue opens at that comment (`openUrl`); a pull request still opens in the GitHub tab (`web/src/activity/ActivityView.tsx`), newest
  first, grouped by day, filtered by source or unread, with the selected one's preview beside it from 1,100 px; the sidebar's and the preview's edges resize them (`web/src/ResizeEdge.tsx`; arrow keys too, double-click restores the default; kept in localStorage). Opening one
  (`open.ts`, by its address) goes where it lives: pull requests in the GitHub tab ("Review in GitHub", through the app's link routing), Linear issues and projects in Linear's desktop app ("Open in Linear"; your browser without it), other GitHub in your default browser ("Open in browser"), in a browser a new tab; it's read from then. Keys: J/K move, Enter/O open, U read/unread, ⇧U all shown read, E/⌫ done, ⇧E all shown done (Mark all done; asks first), 1–3 all and the sources; each with
  its ⌘K entry and the shortcuts dialog's Activity group. Server (`web/server/activity/`, `GET /api/activity`, `POST
  /api/activity/m/read|unread|done` with `{keys}`): `github.ts` (opt-in `integrations.github`: `GET /notifications` with the GitHub
  token, unread and the past 14 days, cached a minute; read and done through the API; GitHub can't mark unread, and its list still has threads marked done, as read ones, moving their `updated_at` for activity that doesn't notify you, so those done here are kept in the data directory's `github-activity.json` with GitHub's time for them and when they were marked, and left out across launches until a genuinely newer event), `linear.ts` (the
  Inbox's notifications, one per issue or project, as Linear's Inbox groups them (`web/server/linear/inbox.ts`), not the snoozed, through
  Linear's whitelisted writes; an issue's links to the issue on linear.app, and a pull request notification, which Linear gives no issue,
  to the issue its branch or title names, of the workspace's teams (`issueKeysIn` in `normalize.ts`, `pullRequestIssueKey` in
  `inbox.ts`; the address from the workspace's `urlKey`, else `linearWorkspace`, else another notification's), `feed.ts` (a source that fails says why without hiding the rest),
  `marks.ts` (what's marked, for both sources, since their lists lag behind writes: a write marks its items before it's sent, undoing that if
  refused, and forgets the source's cached list; a done item stays out until it's unread again and changed after both the source's time for it
  and when it was marked (and after GitHub's `last_read_at`), never within `ACTIVITY_MARKS.settleMs` (2 min); read and unread show as marked
  while the lists settle). The page's store
  (`store.ts`) polls every 30 s while the view shows, else every minute in the macOS app for the tab's count; writes show at once, an
  answer to an ask begun before a write settled is dropped, and a refused write puts the item back with a notice.
- Slack: removed at the user's request (the tab, its server, Activity's Slack source, Slack link routing, launching
  agents from Slack, Settings → Slack). Don't add it back unless asked. The user's data stays as it is, ignored: `settings.json`'s
  `integrations.slack` and `slackSections`, `secrets.json`'s `slackUserToken`/`slackAppToken` (saving either file keeps them) and
  `slack-activity.json`.
- GitHub (the mode bar's tab after Terminal; View menu; palette "Show GitHub"; all only while `integrations.github` is on): pull
  requests the page draws (`web/src/github/GitHubView.tsx`) over the map's frame while the app reports `paseo:mode`
  `github`, as Activity is (a workspace's changes are the Files tab's: ⇧⌘G, below). Its sidebar:
  Pull requests (Review requests, Your pull requests, Involving you, each counted), then Repositories (`RepoNav.tsx`, `GET /api/github/q/repos`:
  one GraphQL query for your, your organizations' and collaborations' repositories, those of PRs involving you and of your favourites, each
  counting its open PRs): only Favourites (starred repositories, and those of starred organizations, whose heads show even with none open),
  and the repository open now (its PRs or one of them) under Open while it isn't one. A search field heads the section (⌘K "Find a GitHub
  repository…", which shows the sidebar first): it finds any repository you can see by name, `owner/name`, an owner's login or a github.com
  address (`GET /api/github/q/repoSearch?q=`, `readRepoSearch` in `reads.ts`: those the tab knows first, involving you then yours as last pushed,
  then GitHub's repository search, asked once typing pauses (300 ms), from two characters, one search taken from the minute's budget and kept a
  minute; over the budget, those known answer with a note), and names the owner typed when GitHub has it; ↓/↑ move through what's found, Enter
  opens the first, Esc clears it. A star on a repository's row, an owner's head or an owner found (S, ⌘K) stars it; stars are the app's own, kept in the data
  directory's `settings.json` as `githubStars` (`web/server/github/stars.ts`, `POST /api/github/m/star`; the file's other keys kept, an
  unreadable file never overwritten). The sidebar's inner edge resizes it and ⌘S hides or shows it (`github:sidebarHidden`
  in localStorage; ⌘K "Show or hide the GitHub sidebar"; the page takes the key while GitHub shows), whatever shows beside it.
  A repository's PRs (the `repo` place; `GET /api/github/q/prs?repo=&state=&author=&reviewer=&assignee=&review=&draft=&checks=`,
  50 newest) show with filters (`RepoFilters.tsx`, `filters.ts`: Filter (F) and chips under the head): state
  (open by default, closed, merged), author, reviewer and assignee (any of several people, `@me` being you, comma-joined; each offers you first, then
  the repository's recent PR authors, then its assignable users, with avatars, searchable by login or name: `GET /api/github/q/people?repo=`,
  `readPeople`, one GraphQL query of `assignableUsers` and recent PRs' authors, kept five minutes), review (required, approved, changes requested),
  draft or ready, and CI (passing, failing, pending), kept per repository in localStorage (`readRepoFilters` in `place.ts`; the old one-value author
  filter becomes `["@me"]`); ⌘K opens each repository, sets each filter and opens each people filter's picker. GitHub's search can't OR people, so
  each person (and a reviewer's two qualifiers, `review-requested:` and `reviewed-by:`) is one more search (`filterQueries`), asked in one GraphQL
  request and merged, at most 6 together (the picker says so past it; the server refuses more).
  Searches keep under GitHub's 30 a minute (`searchSlot` in `client.ts`, 25 for the tab; over it a cached list answers again).
  A PR (`PrView.tsx`): Conversation (its description always first, then a "Comments · N" head holding the Newest first / Oldest
  first toggle, then the comment box and the comments and reviews newest first, or oldest first as GitHub lists them with the box at
  the foot: the toggle and ⌘K, one setting for every PR, `github:conversationOrder` in localStorage; only the comments move, a review's
  own comments keeping their order; a posted comment shows in its place and scrolls into view), Files changed (the review), Commits, Checks.
  Line comments show in the Conversation as GitHub's do (`conversation.ts`, `conversationOf`; `ThreadView.tsx`): each review holds the threads
  it started (its threads' first comments' `reviewId`), with a Fold / Show N conversations toggle on its head (unfolded by default); a review of
  single comments only (no summary) gives way to its threads, each at its own place ("commented on a line"), as do threads whose review isn't
  among those read; a review of replies only isn't an entry (its replies are in their threads); "Comments · N" counts the entries. A thread:
  its path (a click, or View in Files changed, opens Files changed scrolled to it, its file unfolded and the thread opened and marked:
  `DiffViewHandle.showThread`), its line(s) (`threadLines`: an outdated one's where it was left), Outdated and Resolved badges, a few lines of
  its comment's `diffHunk` drawn by @pierre/diffs unified (`threadHunk`: its range's, else the last 4; `hunk.ts` `tailHunk` counts the header
  again), its comments, Reply (shown at once, taken back with a notice if GitHub refuses) and Resolve / Unresolve (`ThreadBody`, shared with
  the diff's threads). Resolved threads fold ("Show resolved"); ⌘K "Show resolved conversations" / "Fold resolved conversations" and "Fold every
  review's line comments" / "Show every review's line comments" (`github-threads`), only while they apply. The `q/pr` read asks each thread's
  `originalLine`, `originalStartLine`, `subjectType` (on the file), its first comment's `diffHunk` (the server keeps its last 40 lines,
  `HUNK_KEEP`) and each comment's `pullRequestReview { id }`, in the same query; threads are paged by 100 (`THREADS_QUERY`) to `MAX_THREADS`
  (300), `threadsTotal` and a banner saying when there are more, and a thread's 50 comments say how many more GitHub has (`totalComments`).
  Bodies (the description, comments, reviews, line comments and replies) show as GitHub renders them: the `q/pr` read asks each one's
  `bodyHTML` in the same query (images through camo; the Markdown kept beside it as `body`, for editing and the fallback), and
  `Body` (`bits.tsx`) draws it after `sanitizeGithubHtml` (`web/src/github/html.ts`) cleans it again: a DOM-free allowlist, so the
  server's tests run it too (GFM's HTML: tables in a scrolling frame, images only from GitHub's hosts, lazy and fitting the column,
  `<details>`, `<kbd>`, `<sub>`/`<sup>`, task lists, alerts with their icons, highlighting's `pl-*` classes; never scripts, styles,
  handlers, frames, forms, non-web URLs or the app's classes; ids only GitHub's `user-content-`; comments dropped). Its links open as
  others do (a PR in the tab, a Linear issue in Linear's desktop app, others in your default browser; footnotes scroll). Without HTML (over 400 KB, a draft,
  Preview) the Markdown is drawn, hidden comments on lines of their own left out. Styled in `github.css` (`.gh-html`).
  @-mentions (the user's ask): typing `@` in any of a PR's comment boxes (`CommentBox` in `bits.tsx`: comments, replies,
  line comments, the review summary, the close comment) or the merge's description (`MergeBox.tsx`) lists the repository's
  organization's members beneath the caret (`web/src/github/MentionTextarea.tsx`, the repository from `PrView`'s
  `MentionRepo`; pure `mentions.ts`: `mentionAt` (a word's start, never an address or code), `rankMentions` (login prefix,
  a name's word, then the login holding it; 8), `insertMention`), read only once a mention starts (`GET
  /api/github/q/mentions?repo=`, `readMentions` in `reads.ts`: `membersWithRole`, 100 a page to `MENTIONS_MAX` 500, by login,
  kept as the people are; a personal repository's `readPeople` instead, `org: false`). ↑/↓ pick, Enter or Tab put `@login `
  in, a click too, Esc closes only the list. A workspace's Changes comments have no repository, so no list. Tests:
  `src/github/mentions.test.ts`, `server/github/github.test.ts`, `e2e/github.e2e.ts`.
  Every PR list (`PrList.tsx`) marks rows with an existing Paseo session beside the checks. Hovering shows the matching
  hosts, projects and workspaces. A crossed-out cloud means all matches are offline. Empty workspaces, archived agents
  and subagents don't count. The list query includes the head repository so fork branches match without a PR detail read.
  The PR header shows Open Paseo agent while a Paseo workspace, on any host, has the PR's branch checked out (`paseo.ts`, `paseoMatches`,
  over the page's fleet: the PR Paseo names for the workspace, else the workspace's branch and remote against the PR's head ref and
  head repository, `headRepo` in `q/prs` and `q/pr`, a fork's for a PR from one, never the base's; a workspace Paseo names another PR for doesn't
  match by branch). It selects the workspace's most recent agent (a working one counts as now; listed subagents and archived ones
  aside; the workspace itself without one) and switches to Command (`postAppMenu("command")`); with several, a menu chooses
  (host · project · workspace, `OpenPaseo.tsx`). Without a match nothing shows. ⌘K "Open the Paseo agent for this pull request"
  (one entry per match, each naming its place when there are several), only while one exists.
  Open in agent (beside it, open and draft PRs; ⌘K "Open the pull request in a new agent…", `github-open-in-agent`) opens New agent
  for the PR (`DispatchTarget.pr`, main's `openPrInAgent`, showing Command): Worktree on the PR's head branch (`pr`, `prHead` in the
  dispatch), on the first host with a checkout of its repository (a project's repository is its workspaces' `repo`); the
  host is chosen there. A checkout known to be another repository is refused ("… is X, not Y").
  The Conversation's side panel (`PrSide.tsx`): Reviewers (people and teams asked, and who reviewed with their latest verdict, avatars;
  never the author) and Assignees, each with a gear opening a picker (the `q/people` read, you first, searchable; reviewers also the
  repository's teams, `GET /api/github/q/teams?repo=`, `readTeams`, REST `repos/:repo/teams`, none when the token can't list them) to
  request or remove reviews and assign or unassign; a row re-requests a reviewer's review or removes a request or an assignee
  (`POST /api/github/m/reviewers` over REST `requested_reviewers`, `m/assignees` over `issues/:n/assignees`, `action` add or remove,
  each login and team slug checked); shown at once, put back with a notice if GitHub refuses (`withReviewers`, `withAssignees`);
  ⌘K "Request review…" (open PRs) and "Assign…". Then Labels (the user's ask): the PR's labels (all of them, `allLabels` in the
  `q/pr` read; list rows read 10), each with a × on hover, and a gear opening a picker of the repository's labels (`GET
  /api/github/q/labels?repo=`, `readLabels`, REST `repos/:repo/labels`, by name, with colour and description, to `LABELS_MAX` 300, kept as
  the people are) to add or remove them (`POST /api/github/m/labels`, `action` add (REST `issues/:n/labels`) or remove (a `DELETE` per
  label; one already gone counts as removed), each name checked by `LABEL_NAME`); shown at once, put back with a notice if GitHub refuses
  (`withLabels`); the gear, the × and ⌘K "Edit labels…" only where the token may label (`canLabel`: triage or above, the base
  repository's `viewerPermission`). Merge (`MergeBox.tsx`, `merge.ts`), GitHub's merge box: merged by whom, closed, or each
  thing blocking it (draft, conflicts, behind, changes requested, review required, checks failing or pending, else the base branch's rules;
  failing checks that aren't required only warn), auto-merge (its method, who turned it on, when) and the merge queue (position, state), then
  a button for each action that applies (`mergeActions`): only where it applies and the token may, from the `q/pr` read's `merge`
  (`PrMerge`, `mergeOf` in `reads.ts`: `mergeStateStatus`, the allowed methods, `viewerCan…`, `autoMergeRequest`, the queue,
  `deleteBranchOnMerge`, GitHub's default commit text per method). The allowed methods are the repository's (`mergeCommitAllowed`…) that
  the base branch's rules allow too (`readBranchRules`, REST `rules/branches/:base`, one request in the PR read and its cache;
  `ruleMethodsOf`: each `pull_request` rule's `allowed_merge_methods`, intersected, and no merge commit under `required_linear_history`),
  as GitHub's own merge box offers them; when none is allowed, or the rules can't be read, `methodsNote` says so (a blocker, or a warning
  beside the repository's methods), never a default merge. `m/merge` and `m/autoMerge` refuse any other method. The header has the main one
  beside Review (a split button named by its method, "Squash and merge", whose ▾ picks among several, else Merge when ready, Auto-merge,
  Remove from queue, Disable auto-merge, Ready for review, a disabled one saying why, Reopen, Delete branch) and ⋯ listing them
  all, on the tabs' row with Open Paseo agent and the diff stat. Its controls are the pages' `.page-btn` set (`pages.css`: one compact
  height, quiet outlines, `.solid` for the one primary): Merge is filled only once it can merge (`mergeLeads` in `merge.ts`), else Review
  is, and an administrator's merge past unmet requirements says "(bypass)". The Merge section lists the actions as small quiet buttons
  with short labels (`shortActionLabel`; ⋯ and ⌘K keep `actionLabel`'s). On a merge-queue branch, Merge when ready, ⋯ and ⌘K
  enqueue a ready PR immediately. While requirements are pending they enable auto-merge in one click (`auto-queue`, no method
  or commit text), then offer Disable auto-merge where permitted. If unavailable, the header shows the disabled button with
  the blocker and the menus omit the action. Outside the queue, merge and auto-merge confirm in a panel beneath with the allowed methods (the last used per repository while still allowed, else the
  first; `github:mergeMethod` in localStorage), the commit title and message for merge and squash (GitHub's,
  editable), delete the branch after merging (offered where the token may and the repository doesn't already; remembered,
  `github:deleteBranchAfterMerge`), and for an administrator past unmet requirements the reasons and a bypass box; ⌘↩ confirms. Close
  confirms in a panel with an optional comment, posted first. Update branch merges or rebases when behind. Writes (`POST /api/github/m/merge|autoMerge|queue|ready|updateBranch|state|deleteBranch`,
  GraphQL mutations by the PR's node id at the head read, `expectedHeadOid`; `deleteBranch` reads the PR itself and deletes only its head
  branch once merged or closed, where `viewerCanDeleteHeadRef`): ready/draft, auto-merge off, queue actions including auto-merge, reopen shown at once and put back
  with a notice if GitHub refuses; a merge, close and update branch wait for GitHub's answer. Afterwards the PR, the lists and counts are
  asked again, and the server forgets its lookups of the PR (`forgetPullRequest` in `links.ts`) and the page its (`resetLinkCache`), so
  the header chip, the map's medallions and auto-merge seal follow as soon as Paseo's or GitHub's facts do. ⌘K has each (`github-merge`,
  one queue action or direct merge and auto-merge per allowed method), only when it applies. Then Checks: the count, then each check run and status, failing, then pending,
  then passing and skipped (folded behind "Show N passing" past five), with its workflow or app, how long it took (or "running for …")
  and its details opening as links do (your default browser). The diff
  (`DiffView.tsx`): files by directory beside it (its inner edge resizes the list, `ResizeEdge`: drag, ←/→, double-click for the default;
  `github:diffListWidth` in localStorage, one width for every diff; the diff keeps 420 px, the list hiding when there's no room for both;
  full paths on hover; "Filter files…" at its head, T or ⌘K, fuzzy on paths (`fuzzyPath`, `filterFiles` in `diffSearch.ts`), narrows the
  tree to what fits, its directories kept, the matched characters marked and "12 of 49"; ↑/↓ pick (the best fit first), Enter shows it, Esc clears),
  each row counting its file's comments; above it a Files / Comments switch (⇧C, ⌘K "Show the diff’s comments" / "…files", `github-diff-sidebar`,
  `files-diff-sidebar`; kept per diff kind, `github:diffSidebar:pr|changes`, `useDiffSidebar` in `DiffComments.tsx`): Comments (`DiffComments.tsx`,
  pure model `commentList.ts`: `noteGroups`, `shownGroups`, `stepNote`, `plainSnippet`) lists every thread by file in the diff's order, by line (on a PR
  GitHub's threads and your review's drafts, marked Draft; on Changes the pending comments, outdated ones included), each with its line(s), avatar and
  name, the first comment's opening as plain text (two lines), its reply count and state; resolved and outdated ones dimmed behind "Show resolved (N)",
  outdated labelled; with none, "No comments yet" and the gutter's + as the hint. A click shows it in the diff (`showNote`, as the Conversation's
  View in Files changed: the file unfolded, the line drawn through the virtualizer, a resolved thread opened, marked a moment, `gd-flash`); the list
  marks the one in view (`noteInViewOf`: nearest a third down the view; the one just shown kept until the diff is scrolled away) and follows it.
  N / ⇧N step through the shown ones, wrapping (`DiffViewHandle.stepComment`; ⌘K "Next/Previous comment in the diff", `github-next|prev-comment`,
  `files-diff-next|prev-comment`, only while there are some: the views' `comments` count),
  Find in the diff (⌘F while a diff shows, the page taking the key ahead of the browser's; ⌘K "Find in the diff"; `DiffFind.tsx`): a strip over the
  diff searching every file's added, removed and unchanged lines from the parsed diff (`findInDiff`, `shownLines`: folded and not-yet-drawn files
  too; case-insensitive unless Aa, a regular expression with .*; at most 5,000), "3 of 27", Enter / ⇧Enter and its arrows step (wrapping; a new
  search starts at the file in view, a refresh keeps the match), stepping unfolds the file and scrolls the virtualizer until the line is drawn
  (`revealMatch`); the drawn matches are marked in each file's shadow root with the CSS Custom Highlight API (`gd-find`, the current one
  `gd-find-current`, styled through FileDiff's `unsafeCSS`), in a split on their side (an unchanged line on both); Esc closes it and clears them.
  Each file drawn by @pierre/diffs (`FileDiff`, from the parsed file as patch text,
  `patchOf` in `rows.ts`; Shiki highlighting, word-level changes, unified or split, its pierre-dark/-light theme by the app's; highlighted in a pool of web workers, `diffWorkers.tsx`, with `worker: { format: "es" }`
  in `vite.config.ts`, and drawn only where in view, its `Virtualizer` being the diff's scroller; a refresh keeps unchanged files'
  objects (`useStableFiles`) and each diff's `cacheKey` is its text, so nothing is drawn or measured again, and `useDiffAnchor`
  (`diffAnchor.ts`, `overflow-anchor: none`) keeps the first line in view in place while what's above it changes height), big and
  viewed files folded; in a review its gutter utility's + takes a comment (drag across lines for a range):
  into your pending review (`drafts.ts`, localStorage per PR until sent or discarded) or at once (Add single comment); threads sit under
  their lines (its line annotations, slotted, so our components and CSS draw them) with Reply and Resolve; Viewed per file. Review opens Finish your review: a summary and Comment, Approve or Request changes
  (only Comment on your own PR), sent with the drafted comments at the head read.
  Places (`place.ts`, kept in localStorage; `openGithubPlace`
  opens one from elsewhere; a remembered or asked-for `{kind: "changes"}` place, the old Changes', is dropped for the default place,
  `redirectChanges`) and PR links: `github.com/<owner>/<name>/pull/<n>` opens in the tab wherever clicked (`prPlaceOf`;
  `WorldWindow.pageMode` matches it). Keys (`GitHubView.tsx`): J/K move (a diff's files), Enter/O open, Esc back, 1–4 PR tabs, R review,
  C comment, V viewed, U unified/split, F file list (a repository's filters), T filter the diff's files, ⌘F find in the diff, ⇧C the diff's Files / Comments, N / ⇧N its next / previous comment, S star the repository; each with its ⌘K entry and the shortcuts dialog's GitHub group.
  ⇧⌘C (`GitHubView.tsx`, a window listener, as ⌘S) copies the shown place's github.com address (`placeLink` in `place.ts`: a PR's
  `…/pull/<n>` on any of its tabs, a repository's list its `…/pulls`; the scope lists have none and leave the key) with the
  "Link copied" notice, through `copyText` (the app's clipboard in the macOS app); not while typing in a field or under a dialog.
  ⌘K "Copy the pull request’s link" / "Copy the repository’s pull requests link" (`github-copy-link`). No app key or menu item
  has ⇧⌘C (Edit → Copy is ⌘C only), so the web view hands it to the page; `AppKeysTests` checks it stays free.
  Credential (GitHub's, for the tab, Activity and every PR lookup; the app never runs gh): a classic personal access token,
  `githubToken` in the data directory's `secrets.json` through `integrationKey("github")` (only while GitHub is on; never the
  environment), with the scopes `repo`, `notifications` and `read:org` (`web/src/githubToken.ts`). Settings → GitHub has its editor and
  "Create a classic token on GitHub" (`GithubTokenSetup.tsx`; ⌘K "Create a classic GitHub token"), which opens GitHub's New token page
  with those scopes ticked; the tab's sidebar names any the token lacks (`missingScopes`, from `X-OAuth-Scopes`). `web/server/githubApi.ts`
  (`githubRest`, `githubText`, `githubPaged`, `githubGraphql`; `GITHUB_API.fetch`, faked by `githubFake.ts`'s `installGithubApi`) makes
  every GitHub call; with GitHub off or no token, PR lookups (`links.ts`, `probe.ts`, `prLabels.ts`) quietly answer unknown.
  Server (`web/server/github/`, over `web/server/githubApi.ts`): named reads (`reads.ts`, `GET
  /api/github/q/viewer|prs|repos|repoSearch|people|teams|pr|diff`, cached 15 s, `fresh=1` past it; `GithubUnavailable` when off, without a token, refused or rate limited) and
  whitelisted writes (`writes.ts`, `POST /api/github/m/comment|review|reply|resolve|viewed|reviewers|assignees|merge|autoMerge|queue|ready|updateBranch|state|deleteBranch|star`, each field checked), over `client.ts`. Tests never reach GitHub: `fake.ts` under server tests (`test-setup.ts` makes `GITHUB_API.fetch` refuse
  otherwise) and `web/e2e/github.e2e.ts` in the browser.
- Files: the old Files page (its own mode bar tab: tree, file tabs, viewer, Markdown preview, Changes and its pending diff
  comments) was removed at the user's request; don't add that page back unless asked. The Files *tool tab* beside a conversation
  ("The Files tab", below) is its successor, at the user's later ask. A GitHub pull request's diff still renders read only in the
  GitHub tab (`DiffView`). What stays: `web/server/api/files.ts` (`GET /api/files/tree|read|all|changed|version|image`, `POST
  /api/files/write`; the chat's autolinks read `files/all` through `web/src/files/api.ts`), and `web/server/api/changes.ts`. The user's old
  data stays as it is, ignored: `settings.json`'s `files` (`openIn`, and the removed Editor tab's `editorCommand` and `changesCommand`), `diff-comments.json`, the old page's `files:*` and `github:changesMode` localStorage keys.
- Chat Markdown renders fenced `mermaid` blocks (`web/src/mermaid/`), in every conversation (Crew's drawer and the
  session panel). The engine loads near the viewport, with serialized strict-mode renders and each view's
  palette; its SVG is shown as an isolated image. Source/copy, zoom/reset and an expanded focus-trapped view have
  matching context-sensitive palette entries (`mermaidCommands.ts`, `mermaid-diagram` in `appCommands.ts`). An
  incomplete streamed fence waits, and invalid/oversized diagrams keep their source.
  Mermaid stays on the 11.x line for the app's older WebKit support; its KaTeX override keeps the patched trust checks.
  Tests: `web/e2e/mermaid.e2e.ts`.
- Visual replies (`web/src/visual/`, after T3 Code's): an agent answers with a page (a chart, table, diagram, collage, mockup) by
  writing a fenced `html-render` block holding a whole HTML document, first in its reply; the chat (the session panel, both map
  conversation views, a Markdown file's preview) draws it in a sandboxed frame instead of code (`CodeBlock` in `Markdown.tsx` →
  `VisualBlock.tsx`; a plain `html` block stays code). Agents know to because the app's standing system prompt says how
  (`web/server/agentPrompt.ts`, `<paseo_command_visual_replies>`: new agents and forks; agents made elsewhere draw one when asked for an
  `html-render` block). The app has no MCP server of its own to publish through, so the page lives in the reply's text and needs no storage.
  `page.ts` (pure, `page.test.ts`) builds the frame's document (`visualDocument`): first in it, ahead of anything the agent wrote, a
  Content-Security-Policy (`VISUAL_CSP`: inline code and https resources only, so never the loopback API; no frames, forms or `<base>`),
  the theme and a bootstrap script. The frame is `sandbox="allow-scripts"` without `allow-same-origin` (an opaque origin: no parent,
  cookies or storage; in a browser also `allow-popups` so links open a tab). The page gets the app's tokens, as they read where the block
  is drawn, under T3's variable names (`visualTheme`: `--background`, `--foreground`, `--card`, `--border`, `--primary`, `--accent`,
  `--destructive`, `--warning`, `--success`, `--chart-1…6`, `--radius`, `--font-sans|mono`…), posted again when the theme changes, so it
  follows light and dark without reloading. The bootstrap reports the page's height (the frame fits it, 60–4,000 px; a page sized in `vh`
  gets a fixed 480 px and scrolls, `usesViewportHeight`), hands web link clicks to the app (`postAppLink`: your default browser, a PR in the GitHub
  tab) and hands back ⌘K, ⌘B and Esc the page didn't use. Messages are taken only from the frame's own window and read strictly
  (`readSize`, `readLink`, `readKey`). Local images named by absolute path (PNG, JPEG, GIF, WebP) are embedded as data: URLs through the
  chat's bounded image loader (`embedImages`; on another host they can't be read, and the block says which). A page that navigates
  itself away (a second load) is stopped, with Show it again. It has no banner or title bar over the page (the user's call: the page
  is its own heading; the block is named by the page's `<title>` only for assistive tech): two quiet buttons show over its upper-right
  corner on hover or focus (`.visual-tools`: Show HTML / Show the page, and full screen: a second frame of the page filling a
  focus-trapped dialog, which keeps a bar for its title, zoom and close; Esc closes). Zoom (the page laid out narrower and drawn
  larger) and copying the HTML are in ⌘K, through the registry shared with Mermaid (`mermaidCommands.ts`, `page: true`); ⌘K "Show the visual reply's HTML" / "…page",
  "Expand the visual reply", "Zoom in on / out of the visual reply", "Reset the visual reply's zoom", "Copy the visual reply's HTML"
  (page Command), only while one is in view. A block still streaming shows its source until its fence closes; over 512 KB it stays
  source. Not done, unlike T3's: no headless-browser preview for the agent, and no MCP apps. Tests: `src/visual/page.test.ts`,
  `e2e/visual.e2e.ts`, `server/agentPrompt.test.ts`.
  Published with a tool, where the host's daemon has the `visual-replies` plugin (github.com/owenconti/paseo-cc-plugins, installed per
  daemon as `host-stats` is; `paseo plugin install github:owenconti/paseo-cc-plugins:plugins/visual-replies`): its `agent.open.before`
  hook gives every agent there an `html_render` tool (title, and `html` or the absolute `path` of an `.html` file), whoever created the
  agent; the tool's description carries the page rules, and the standing prompt tells an agent that has it to use it rather than the
  fence. The plugin checks the page on the agent's host (a real `.html` document, no `vh`, local images embedded by their bytes, so a
  remote host's images work), keeps it in `<paseo home>/plugin-data/visual-replies` (the newest 500) and answers with its id
  (`structuredContent.visualReply`). `web/server/visual.ts`: `shapeTimeline` marks a completed call (`publishedPage`: a tool named
  `…html_render`, the id from the call's output wherever the provider put it, else from its text) as `visual: {page, title}` on the tool
  row, without its HTML; `GET /api/visual?id=&host=` reads the page from that host's plugin (`invokePluginRpc` `page.read`, the id
  checked, 15 s, 25 MB). The page draws it in the call's place as a block of its own (`toBlocks` kind `visual`, `PublishedPage.tsx`:
  read once and kept, Try again if the host can't answer; then the same `VisualBlock`, `prepared`, named by the call's title). A running
  or refused call stays an ordinary tool row.
  Tests: `server/visual.test.ts` (over the row a real daemon gave), `e2e/visual.e2e.ts`; the plugin's own in its repository.
  In the macOS app the window's navigation policy (`WorldWindow.swift` `decidePolicyFor`) cancels everything off the app's origin, so it
  allows a frame's inline document by name (`WebOrigin.inlineFrame`: `about:srcdoc`, never in the main frame; `WebOriginTests`): without
  it the frame stays blank (0.31.0 shipped so; Chrome's tests can't see it). A page's frame going anywhere else is still cancelled there.
  Check a page in a copy of the app (`--info`, `.eval`, `.windowshot`), not only in the browser tests.
- Mentions in the chat link themselves (`web/src/autolink.ts`): in an agent's conversation (`Timeline` provides `Autolinks` from
  `useAutolinks` in `web/src/autolinkStore.ts`), its replies (`Markdown.tsx` adds `remarkAutolink`, a remark step over text nodes) and
  your messages (`autolinkRuns`), but not tool output. Linear keys only of the Linear workspace's teams (`GET /api/linear/teams`, asked
  once per five minutes while Linear is on; never a bare `[A-Z]+-\d+` guess) link to `https://linear.app/<urlKey>/issue/<KEY>`;
  `#123`, "PR #123", "pull request (#)123" to the workspace's repository (`repoOf` its remote, else its PR's), `owner/repo#123` to that
  one, as `https://github.com/<owner>/<repo>/pull/<n>`; without a repository they stay plain. Never in code, links, URLs or paths,
  nor "step #3", hex colours or leading zeros (`NOT_PR`). Paths to the workspace's files link too (`docs/report.md`, `src/a.ts:12`,
  `:12:3`, `:12-20`, `#L12`, `#L12-L20`; absolute ones inside the workspace's `cwd` made relative; inline code that is exactly a path,
  keeping its code look): only those in its `GET /api/files/all` list (`useWorkspaceFiles` in `autolinkStore.ts`, through the Files
  page's reads in `files/api.ts`, so one list per workspace, asked again five minutes on; `workspaceFiles`: a Set, and each file name
  only one file has), a bare name only when unique, in prose only with an extension; never in code blocks, URLs, `..` or `~`.
  Absolute paths outside that list link without waiting for it, including folders and inline code with spaces. Explicit Markdown
  file links (absolute, `file://`, `sandbox:/`, indexed relative paths and reference links) are resolved before URL filtering, so their
  labels remain clickable. Paths outside the index carry `data-file-reveal="true"` and "Show in Finder": `postAppReveal` sends
  `revealFile` to `WorldWindow.swift`, which reveals the local path with `NSWorkspace.activateFileViewerSelecting`. Remote-host paths
  carry `data-file-host` and show a notice instead of revealing this Mac's same-named file; plain browsers explain the app requirement.
  A file link is `#files:<path>` with `data-file-path`/`-line`/`-end` and the title "Open in Files"; the session's click
  (`openFileLink` in `Session.tsx`) asks main, which shows the Files tab beside the conversation (on the Command tab) and opens the
  file there as a tab, at its line (`askFilesTab` in `code/filesAsks.ts`, see The Files tab); in a browser a notice says the tab is the macOS app's. Tests: `src/autolink.test.ts`, `e2e/autolink-files.e2e.ts`, `e2e/world-chat.e2e.ts`.
  Only text is wrapped (it copies as written); other clicks take the link path below.
- Images in the chat named by absolute path (a screenshot an agent took, a file it read; `![…](/tmp/…png)`) load through
  `GET /api/attachments/image?path=` (`resolveImage` in `web/src/imageSource.ts`, the bounded loader in `imageLoad.ts`). A local
  agent's are read from this Mac (`server/attachment.ts`: prompt attachments and paths a local transcript gave, one descriptor,
  no symlinks or hard links); a remote agent's add `&host=<server id>` and are read through that host's daemon
  (`server/remoteImage.ts`: `readFile` with the file's folder as the root and its name as the path, so the daemon keeps the read
  in that folder; only paths that host's own transcript gave, `rememberTimelineImages(items, <server id>)`, or its prompt
  attachments; PNG, JPEG, GIF or WebP by their header, 20 MB at most; never this Mac's same-named file). Tests:
  `server/remoteImage.test.ts`, `src/imageSource.test.ts`.
- A conversation's context window (`web/src/ContextMeter.tsx`, pure `contextUsage.ts`): the composer shows just
  a small ring filling with the window, amber from 70% and red
  from 90%, from the daemon's `lastUsage.contextWindowUsedTokens` / `contextWindowMaxTokens` (`ContextUsedTokens`,
  `ContextMaxTokens` in `LastUsage`: `agentDetail` in `server/api/agents.ts`, `inspectOf` in `server/rows.ts`; live as the
  feed pushes the record). Hover or focus the ring for exact token counts, percentage and last-turn usage and cost.
  If only last-turn usage is known, a chart icon offers those details without a fill level. Tests: `src/contextUsage.test.ts`,
  `e2e/crew.e2e.ts`.
- A conversation's settings (`web/src/composer/AgentControls.tsx`, beside the composer's +): before its first turn the model,
  thinking, mode and features are controls; once it has started the model, thinking and features are a muted line (kept fixed,
  a deliberate choice), but the permission mode stays a picker (the user's ask), `POST /api/agents/:id/mode` (`setAgentMode`).
  ⌘K (the open agent's, page Command): "Set the permission mode: <mode>" for each mode but the one it's in (`agent-mode`, from
  what the open `Session` publishes in `web/src/agentModeStore.ts`), while it's online and not archived. Tests: `e2e/crew.e2e.ts`.
- Headless mode (the user's ask: Paseo Command on a Mac mini, set up entirely over SSH or by an agent, used from an
  iPad; README's "Headless"): `paseo-command`, the bundle's command-line tool (`native/bin/paseo-command`, copied to
  `Contents/Resources/bin/` by `bundle.sh`, running `web/server/headless.ts`, bundled beside the server as
  `Resources/server/headless.mjs` by `bundle-server.mjs`, with the bundle's Node): `install` (a per-user LaunchAgent,
  `<bundle id>.headless` in `~/Library/LaunchAgents`, bootstrapped into `gui/<uid>`, else `user/<uid>`: the bundle's
  `server.mjs` through your login shell (`-i -l`, as the app reads your environment, so no tokens in the plist), RunAtLoad,
  KeepAlive, in the app's own data folder and port, `PASEO_NATIVE_HEADLESS=1` and the bundle's flavour; refused while the
  app's own server holds the port), `uninstall` (data kept), `status`, `restart` (`launchctl kickstart -k`), `logs [-f]`,
  `tailscale on|off|status` (`/api/tailnet` from this Mac) and `update` (the release only: GitHub's latest release's
  `Paseo-Command-<v>.zip`, from this repository's downloads only, unpacked and checked (bundle id, version, `codesign
  --verify --deep --strict`, `spctl --assess`, the same signing team) before it replaces the app (the old one kept until
  the new one is in place), then the service restarted; refused while the app is open, which Sparkle updates). Headless,
  `native.ts` needs no owning app (`ownerPid` 0, no watchdog) and its health says `headless: true`; the Mac app opened on
  that Mac uses it (`ServerManager` `.headless`), kickstarting the service when its version differs (the plist names the
  bundle's path, so it then runs the app's new server). Tests: `server/headless.test.ts` (launchctl, the network and home
  faked), `server/native.test.ts`, `ServerManagerTests`, `test-bundle.mjs` (the tool's there and answers `help`); checked once
  for real with a throwaway bundle on its own port (install, the page and API, a `kill -9` brought back, restart, uninstall).
- Access over Tailscale (the user's ask; the release app only and only the Mac owner's own Tailscale login, the user's calls;
  `web/server/tailnet.ts`): Settings → Tailscale (`TailscaleSettings` in `SettingsPage.tsx`, shown only where the server offers
  it: `PASEO_COMMAND_FLAVOR=release`, set by `ServerManager.serverEnvironment`) and ⌘K ("Open Paseo Command on your tailnet
  (Tailscale)" / "Stop serving…", "Copy Paseo Command’s Tailscale address", "Tailscale settings…", page Settings) switch
  `tailnet.enabled` in settings.json, off by default (`GET`/`POST /api/tailnet`; switching refused through the tailnet itself).
  On, the Tailscale CLI serves the app tailnet-only over HTTPS (`tailscale serve --bg --yes --https=4310 http://127.0.0.1:<port>`,
  `https://<mac>.<tailnet>.ts.net:4310`; a port 4310 someone else serves is left alone and said); off, `… --https=4310 off`;
  left on, it's served again as the server starts (`startTailnet` in `native.ts`). The server still listens on 127.0.0.1 only.
  Tailscale's proxy keeps the Host asked for and sets `Tailscale-User-Login` (replacing any a client sent: checked against a real
  serve); a request carrying it or any `X-Forwarded-*`/`Forwarded` header (`forwarded`) is never taken for a local one, and is let
  in (`tailnetOrigin`, in `allowedOrigin` and `native.ts`'s front door) only while on, for this Mac's Tailscale name and port, from
  the login this Mac's Tailscale uses (`tailscale status --self --json`, read again every minute; a tagged Mac or a
  disconnected Tailscale lets nobody in). In a browser over the tailnet the page works as in any browser (no terminal or agent's
  browser); `remotePage` disables the switch there. Tests: `server/tailnet.test.ts` (a fake CLI), `server/native.test.ts`,
  `e2e/settings.e2e.ts`; `ServerManagerTests` (the flavour).
- Skill usage (the user's ask: insight into skills invoked by hand; recorded only, nothing shown yet, the user's call):
  the data folder's `skill-usage.json` (`web/server/skillUsage.ts`; `GET`/`POST /api/skill-usage`). Only skills sent from
  this app's message box (the user's call), as `Composer` sends or queues a message starting `/name` (`noteSkillRun` in
  `web/src/skillUsage.ts`): recorded when the agent lists the name as a skill or command (the / menu's list, else the server
  asks the agent's `commands`), never Claude Code's own commands (`BUILTIN`), with when, kind, agent, host, provider and
  folder. Your past runs were imported once from this Mac's Claude Code transcripts (`~/.claude/projects` or
  `CLAUDE_CONFIG_DIR`, each session's `.jsonl`, not subagents', your `<command-name>` tags, a copied message once by its
  uuid; about 30 s in the background on the first API request; `imports["claude-code"]` marks it done). Tests point
  `CLAUDE_CONFIG_DIR` at an empty folder. Tests: `server/skillUsage.test.ts`.
- Conversation only (the user's ask: just the conversation, not the agent's thinking and tool calls): the conversation
  header's button (`ConversationOnlyButton` in `web/src/Session.tsx`, lit while on) and ⌘K ("Show only the conversation (hide
  thinking and tool calls)" / "Show thinking and tool calls in conversations", page Command, the open agent's) switch one setting
  for every conversation (`web/src/chatView.ts`, `chat:conversationOnly` in localStorage, off by default). On, the timeline leaves
  out its activity blocks (`conversationBlocks` in `transcript.ts`); your messages, replies, agents' reports, visual replies,
  Files links, todos and notices stay, as does "Working…". Tests: `e2e/conversation-only.e2e.ts`.
- Web links clicked in the chat (`.session`, `openInAppBrowser` in `web/src/Session.tsx`, `postAppLink` → the `openLink` message)
  open in your default browser, unless the agent's browser shows beside the conversation (it takes them) or they're a pull
  request's or a Linear issue's (below).
  A tool row's web addresses (its summary and what it returned: a dev server's, a task notification's; `ToolText` in
  `Session.tsx`, over `urlRuns`) are links that always open in the agent's browser (`openInAgentBrowser` in `chatLinks.ts`):
  hidden, it's shown first (`tools-browser`) and takes the link as it mounts (`setBoardLinkOpener`, within a few seconds);
  a pull request's and a Linear issue's keep their own places; in a browser, a new tab.
- Main commits: in the GitHub page, choose a repository and Main commits (`web/src/github/MainHistory.tsx`,
  `GithubPlace` kind `commits`, optional `sha`). The repository picker stays in main history while switching repositories.
  It polls the selected repository's `main` every 15 s while visible. Arrivals offer Show latest commits without moving
  the reader; Load older commits uses a cursor pinned to the original head, so newer commits cannot shift pagination.
  Every history page is reachable. A commit opens its full message, author, date, parents and the shared read-only diff
  viewer; Back and Escape return to the retained list, then the repository's PRs. Place and last-seen head are kept.
  `GET /api/github/q/commits?repo=&head=&after=` and `commit?repo=&sha=` (`web/server/github/commits.ts`), under the existing
  GitHub integration and token, are named, validated read-only calls: GraphQL history (50 per page), REST commit metadata
  and diff. A missing main branch says why; an oversized diff is labelled partial. No daemon mutation or git checkout.
  Palette entries include repository histories, commit rows, older/latest pages, Back and external/copy links.
  Tests: `web/server/github/commits.test.ts`, `web/e2e/github.e2e.ts`.

- Links to a GitHub pull request (see GitHub, above) open in the GitHub tab while it's on, wherever they're clicked: the chat,
  a PR's body, Activity. The app matches them (`pageMode`, `routeLink` in `WorldWindow.swift`) and sends
  the page `paseo:link`; `web/src/appLinks.ts` (`parseAppLink`, the same shape) opens it. Links to a Linear issue or project
  (`linear.app/<workspace>/issue/<KEY>…`, `…/project/<slug>…`; the chat, a PR's body, the header's issue chip and L,
  Activity's Linear items) open in Linear's desktop app when it's installed, else as other links do (your default browser; in a browser, a new
  tab): `LinearLink` (`native/Sources/PaseoCommandNative/LinearLink.swift`, tested by `native/tests/LinearLinkTests.swift`) maps
  the address to Linear's documented deep link, `linear://` and the rest of it (`linear://<workspace>/issue/<KEY>…`), and opens it
  only when Launch Services names an app for it (`NSWorkspace.urlForApplication(toOpen:)`); nothing is installed and no other app
  launched. Slack links are ordinary links (your default browser).

## Crew

Crew (`web/src/crew/`) is what stands in the map's place on Command (the user's call: the Islands, Overworld and Dungeon
Board maps were removed, below, and then the Crew map itself, the full-width map of hosts, projects, workspaces and robots:
`Mode.crew`, the crew list's map button, ⌘K "Show the crew map", the drawer beside the map, the
browser's focus strip and ← Crew, host dragging and folding, tallies, `CrewMap.tsx` and its CSS; don't add it back unless asked).
It is the fleet as a chat app, drawn by the page itself, in a plain browser as in the macOS app (main's `crewShown`: the
Command tab, Settings not showing; `CrewCommand.tsx`). The macOS app opens on Command (⌘1) unless a saved mode says
otherwise; a saved `crew` mode, a `crew` menu action or `paseo:mode` is Command (`appMode.ts`, `WorldWindow.swift`).
Command shows the crew list (Bots above the sessions) and the open conversation, workspace, project, New agent or Add
project beside it, in a browser as in the app; with nothing open, a word in its place (`.crew-command-empty`).
Esc in Command returns from a subagent or leaves New agent or Add project unstarted; the conversation stays open.
The palette includes Show Command. It began as the user's ask for a simpler, more traditional chat/AI interface that keeps
the robots, their progress animations and the status medallions; then the robot's strip above the message box; then that
the session panel beside the other tabs be exactly the component Crew's drawer is; then the crew list; then no map.

- The macOS app draws nothing in the map's place (its SpriteKit world is gone): `useMapBridge` (`web/src/mapBridge.ts`,
  always mounted) sets the Galaxy theme while dark (the pages' near-black palette keys on it) and tells the app `loaded`
  (the splash lifts) and `viewport`, the map's place in CSS px (`.native-world-frame`, posted as it resizes or moves: the
  panel opening, resizing or changing sides), on which the app lays the terminal and the agent's browser over their boxes again.
- The roster (`buildRoster` in `roster.ts`, pure): each host › project (by name) › workspace (oldest first) › agent (oldest
  first), projects and hosts without workspaces left out, agents without a workspace with their project or host; the crew
  list's cards are built from it (CrewCommand's `sideItems`, `botItems`). Hosts go in the user's order (the user's ask;
  `web/src/crew/hostOrder.ts`, `crew:hostOrder` in localStorage, `orderHosts`/`moveHost`, pure): ⌘K "Move host “…”
  earlier/later" and "Reset the host order" (page Command, while Command shows; the map's head dragging went with it);
  hosts the order doesn't name follow in the fleet's order. The crew list's host groups and J/K follow it
  (`conversationOrder`'s `hostRank`). Tests: `src/crew/roster.test.ts`, `src/crew/hostOrder.test.ts`,
  `src/conversationOrder.test.ts`, `e2e/crew.e2e.ts`.
- At a glance (`crew/Glance.tsx` `GlanceBar`, `crew/glance.css`, pure `src/glance.ts`; the user's ask: what's on their plate):
  on the app's top bar, left of the Settings gear (the user's call; it began as a readout panel on the crew's head). Each
  group's name, then its counts (`glanceItems`): your Linear issues by state (a dot in the state's colour and the count;
  started states by position, In Progress, In Review, then unstarted, Todo; `readMyIssues` in `server/linear/reads.ts`,
  `MY_ISSUES_QUERY`, kept 50 s), the pull requests asking your review and assigned to you (the GitHub tab's `readPrs`, its
  cache and search budget), and Diagonal's health (`GET app.go-diagonal.com/health/status`, no credentials, kept 50 s,
  `server/glance.ts` `HEALTH`): a light for each database service in its answer (every number but `iterations`, in ms;
  under 1 ms green, under 3 ms yellow, else red, `healthTone`, `TONE_COLOR`) and the slowest's time, "Down" when it doesn't
  answer. In the macOS app the bar is native: the page sends the counts in `barState` (`glance`) and
  `native/Sources/PaseoCommandNative/GlanceBar.swift` draws them (`GlanceChip`); a count's click is the bar action
  `glance:<id>` (`paseo:bar`, with its rectangle), and the page opens its menu beneath it (`HostedMenu`, in
  `.app-bar-hosted`); ⌘K's entries ask the app to click the count (`glanceClick`, `postAppGlanceClick`). In a browser the
  page's own `.app-bar` draws them. `GET /api/glance` (`?fresh=1`), each part only while its integration is on (`linear`,
  `github`, `health`: Settings → Integrations → Diagonal health, off by default); a part that fails says "Unavailable" (its
  why on hover) without hiding the rest. The page asks every minute while it shows, and as the window comes back. Each count
  opens a menu (`menuKeys`): an issue opens in Linear (its app in the macOS app), a PR as PR links do (the GitHub tab),
  "Show them in the GitHub tab" its scope; the health menu lists each service's time, Check again now. ⌘K (page App):
  "Show your Linear issues: <state>", "Show pull requests asking your review / assigned to you", "Show Diagonal’s health"
  (`crew-glance`), "Check Diagonal’s health now" (`crew-glance-refresh`). Tests: `server/glance.test.ts`,
  `src/glance.test.ts`, `e2e/crew.e2e.ts`.
- What is open (`CrewDetail.tsx`: main's `detailView`, the agent's `Session`, a subagent's, New agent, a workspace, a
  project, Add project, with `ChatDecorContext` putting the robot beside each reply and in the working row, and
  `ChatFooterContext` the strip above the message box, `Stage` in `parts.tsx`: its robot, glow, mark and drones, its
  state, model and subagents, "Working…" with a progress bar while it runs and its workspace's medallions; no buttons: the workspace chip, Browser and
  Editor buttons were removed at the user's ask, the tools' tabs and keys having them) shows beside the crew list, an agent in
  its workspace's tiling, else in Crew's drawer (`.crew-drawer`, the width the crew list leaves). Esc in a field (its message
  box, the filter, New agent's form) only leaves the field; Esc then leaves a subagent, New agent or Add project (main's key
  handler: after menus, pickers, previews and confirmations).
- Focus (the user's pick of three layouts, "map home, focus mode": the first stage of a new layout; since then the
  Files, Terminal and Conquer tabs went, and the map (the user's calls)): an open agent has what the crew list leaves of the
  window: the conversation on the left and its tools on the right (the Files tab, `FilesPane`, below;
  the workspace's terminal, `WorkspaceTerminal`; and the browser, `BoardBrowser`; main's, CrewCommand's siblings) under one tab bar
  (`.crew-tool-tabs`: Files, Terminal, Browser; the Editor tab was removed, above; × hides them and the conversation
  takes the width; F (Files) and B still toggle; ⇧⌘F, ⇧⌘T and ⇧⌘B show each from anywhere with the keyboard, ⇧⌘D gives the
  message box the keyboard again; ⌥⌘B, View → Show or Hide Tools (`AppKeys.toggleTools`, offered the menu ahead of the views;
  the page's `tools-toggle`, ⌘K "Show / Hide the tools beside the conversation"), hides the panel (the conversation taking the
  width, the keyboard back to the page) or shows it again with the agent's tool last shown, else `world:lastTool`, Files the first time). One shows at a time (main's `showTool`), and
  which (or none) is each agent's own (the user's ask: `web/src/crew/agentTools.ts`, `world:agentTools` in localStorage, keyed by the
  agent's id, the 200 most recently used; an agent never shown one shows none; the old app-wide `world:codeOpen|terminalOpen|browserOpen`
  are ignored). Tests: `e2e/crew.e2e.ts` ("each agent keeps its own tool").
  The Terminal tab is one shell per workspace (`POST /api/terminals/create` in the workspace's folder, kept as
  `terminal:workspaces` and found again while the daemon lists it; Start again once it ends), laid over its pane as the
  editor is (`EditorOverlay`). It is named "Paseo Command terminal" (`WORKSPACE_TERMINAL` in `web/server/agentPrompt.ts`),
  and the standing prompt's `<paseo_command_terminal>` tells new agents to find it with Paseo's `list_terminals` and run
  commands in it with `send_terminal_keys` / `capture_terminal` when the user asks (a shell started before keeps its old name). The mini games lost ⇧⌘B to the browser (⌘K and the top bar's gamepad open them). The conversation's width beside its tools is dragged on its right edge (`crew:focusChatWidth`, `--crew-chat`
  on the frame, which the tools read; at least 380 px, the tools 360). The panes' own close, fill and title
  rows and the conversation's "← Fleet" are hidden (the tab bar has them). Under 900 px the tools lie over
  the conversation. Tests: `e2e/crew.e2e.ts`, `e2e/files-editor.e2e.ts`.
- The crew list (the user's ask: the crew as a persistent left sidebar on the Command tab, the Bots pinned
  above its sessions (see Bots, above); then,
  after Paseo's app and T3 Code, no host level, bigger cards in the look of the strip above the message box, and more colour):
  `web/src/crew/CrewSide.tsx`, on Command in the macOS app and a browser alike. Its agents (CrewCommand's `sideItems`: each with its project, workspace, host, `created`, `prompted`
  (`lastUserMessageAt`) and `active` (the later of `updatedAt` and that)) are grouped and sorted by `web/src/crew/sideList.ts`
  (pure, `sideList.test.ts`): by project (the default: one group per project name across hosts, by name, "Without a project"
  last), by status (Needs you, Replied, Working, Idle, Offline), by host (the hosts' order, above) or not at all; by last prompt (the
  default, Paseo's: your last message, so working agents don't reshuffle) or as created (the roster's order). A second level
  (the user's ask: Host then Project, or any pair): Then by, None by default (the list as before) or a grouping other than
  Group by's, never the same (`validThen`: choosing Group by equal to it, or None, resets it to None; checked on load too),
  each group's inner groups ordered by their own rules and the agents sorted inside them (`groupItems(…, then)`: `groups`,
  keyed `<outer>|<inner>`, so a project folds under one host only; one-level keys unchanged), their heads a step in
  (`.crew-side-subgroup`, 6 px). Its head's Display preferences menu (Group by, Then by while grouped, Sort by: labelled
  `role="group"`s) and ⌘K ("Group the crew list by …", "Don't group the crew list", "Group the crew list by host, then by
  project", "… by host only", "Sort the crew list by …"; each only while it would change something) set them, kept as
  `crew:sideGroup`, `crew:sideThen` and `crew:sideSort` (`sideStore.ts`). A group's head (at either level) folds it
  (`crew:sideCollapsed`), counting its agents and those needing you (not under a Status heading); a search shows folded
  groups' matches. Cards leave out the host and project either level's heading says. Each agent is a card (`.crew-side-card`): its `Portrait` (40 px: robot, glow,
  mark, drones), name (two lines) with its unread dot and its workspace's medallions (18 px), a dot and its state in its colour
  and its model, "Working…" with the sliding bar while it runs, then its host (always, the user's ask, unless grouped by
  host), its workspace (only when not the agent's own name) and project (when not grouped by it), and how long ago it was
  active; on a wash of its state's colour (stronger, with a coloured edge, for those needing you), the open one
  edged in the accent and kept in view. A click opens it; ↑/↓, Home and End move through cards and heads (in the Bots grid ←/→ step tile by tile and ↑/↓ go to
  the tile above or below by its place, whatever the column count, moving only the keyboard: `inGrid` stops J/K's stepping).
  Its right edge resizes it (240–480 px, 300 by default, `crew:sideWidth`); its width is `--crew-side` on the frame
  (0 hidden), which `.crew-map`'s padding and the tools' and their tabs' `left` add, the default chat width 42%
  of what's left. ⌘S hides or shows it anywhere on the Command tab but the Files tab (where ⌘S saves: FilesPane takes it only
  with the keyboard in the pane) and dialogs; its head's button hides it; ⌘K "Show / Hide the crew list beside the
  conversation" (`crew-sidebar`); kept as `crew:sideHidden`. While the terminal or the agent's browser has the
  keyboard the app keeps ⌘ keys, so ⌘S doesn't reach it there. Tests: `e2e/crew.e2e.ts`, `src/crew/sideList.test.ts`.
- In settled assistant replies, hover over a block for Thread and Answer at its right edge, or click the block
  or select text for the labelled pill (`forks/ForkPill.tsx`). Thread collects each piece in the same draft side thread.
  Closing the draft leaves its pieces above the main composer. Start thread (⌘K “New thread”) reopens it.
  Answer quotes the text in the main composer.
  Keep the existing fork IDs, labels and storage for these threads. Tests in `web/e2e/forks.e2e.ts`.
- Reply forks and subagents in the crew list (the user's pick, Dec 2026, of four prototypes of moving between forks: the
  fork pane's tabs were hard to reason about; the others, threads under replies, a fork inbox and a switcher menu, are
  archived with screenshots and what to borrow from each on the local branch `archive/fork-navigation-prototype`, its
  `web/src/prototype/forks/README.md`, never pushed: it holds real conversations): under each card (`crew/SideTree.tsx`)
  its forks (open first, newest first, each its colour, question, state from `forkState` in `forks/store.ts`: Answering…,
  Waiting for you, Sent back, Closed; closed ones behind "N closed") and its subagents (`Agent.subagents`, running first,
  finished past three behind "N more finished"; each row's icon a 20 px `Robot` in its model's colour, working while it runs:
  `subagentColor` in `crew/sheets.ts`, its own model, else a daemon child's provider, else its agent's). A tree folds to one summary row ("3 forks · 1 subagent", "N waiting" /
  "N working"), folded by default and kept per card (`crew:sideTreeOpen`); ⌥-click or ⌘K ("Show every agent’s forks and
  subagents in the crew list", "Fold every …") folds or unfolds them all; what is open shows even folded. A fork opens in
  the conversation's place (`ForkPane`, `.fork-pane` over the whole `.session`, header and composer too; the tabs are
  gone), or beside it (the user's ask: the fork header's button, ⌘K "Open forks beside the conversation" / "…in the
  conversation’s place", `forks/layoutSetting.ts`, `forks:layout` in localStorage, in place by default; beside only where
  the conversation is at least `SPLIT_MIN` wide, its left edge resizing it, `forks:paneWidth`), a subagent its own conversation (`openSubagent`, the
  selection's `subagent`); the open row is marked and the card dimmed, and the card (a click) goes back to the main
  conversation (`clearShownFork`). The fork shown is shared page state (`forks/store.ts` `showFork`/`useShownFork`, by
  `Agent.id`), so the tree and a conversation's markers agree; a conversation's own fork changes are patched into the
  tree at once (`patchFork`). Every agent's forks: `GET /api/forks` (`allForks` in `server/forks.ts`; the open ones with
  their helpers' state, per reachable host), polled every 10 s while the list shows. The fork's header: "← Main
  conversation / ● Fork · state", Send back, Close. A fork is renamed in its heading (the user's ask: `InlineName`, kind
  `fork`: the pencil, a double-click, or ⌘K "Rename the fork…" while one shows); `POST /api/forks/:id/rename {title}`
  (`renameFork`: spaces collapsed, at most 200; empty, or its question, goes back to the question) keeps `title` on the
  record, and `forkName` (`forks/types.ts`) shows it in the tree, the markers and the heading, the question beneath once
  named. Tests: `e2e/crew.e2e.ts`, `e2e/forks.e2e.ts`, `server/api/forks.test.ts`.
- The session panel (`FloatingPanel`, one column; what is open as the same `CrewDetail`) no longer shows anywhere: in the
  macOS app what is open is the Command tab's (above), and a browser's Command shows it beside the crew list (main's `panelAbsent` =
  `crewShown || detailEmpty || macApp()`: the panel takes no width, the bar's panel buttons go, and ⌘B does nothing). It keeps its side, width and ⌘B; choosing something (J/K, ⌘K, a
  notification, the GitHub tab's Open in agent) opens it. There are no lists (the Agents, Workspaces, Projects and Hosts
  tabs, their filters and the host filter were removed: Crew is the list). The bar's "need you" opens the next agent
  that needs you.
- J/K (and → / ←, ↓ / ↑, ‹ › in the conversation's header) and N walk a stable roster (`conversationOrder.ts`: host, project,
  workspace, age); while the crew list shows (Command), its order as shown instead: its grouping and sort,
  folded groups (at either level) left out (the user's ask: ↓ went to an agent elsewhere in the list; `crew/sideOrder.ts`, published by
  `CrewSide`'s `onOrder`, `inSideOrder` in main; the header's "n / m" counts it too). The shortcuts dialog's "The crew" group lists Crew's keys.
- The robots, drones, glows, marks and medallions are `parts.tsx`'s, from the art in `rendering/src/assets/dungeon/`
  (`sheets.ts`, sizes checked against the PNGs in `roster.test.ts`); an agent's report in the chat shows its robot
  (`Robot`). Motion stops with reduced motion. Kept cheap (the user's ask: 12 working agents had the page at ~20% CPU in
  WebKit, now ~5%): a robot or drone is one element whose frames `crew/frameClock.ts`'s single page-wide timer plays
  by writing its `background-position` only when a frame is due (not CSS: WebKit restyles every display frame while any
  `steps()` animation runs); the rest is transform or opacity only: the working text fades (no moving gradient clipped to
  text, which repainted it every frame), drones counter-turn with their own `crew-unspin` keyframes (not `… reverse`).
  `frameClock.test.ts` checks `crew.css` keeps none of the three. The fleet's vocabulary (states, models and robot colours,
  `AtlasData`) is `web/src/model/fleet.ts`; PR flags and Probe's verdicts `model/prStatus.ts` and `model/probe.ts`.
- Tests: `web/src/crew/roster.test.ts`, `web/e2e/crew.e2e.ts`.
  `npm run native:mock -- --dungeon --probe --pr-flags` serves a fleet for it (the `dungeon` fleet is a test fixture).

### The terminal beside its conversation (and the removed Editor tab)

The Editor tab (your own editor, nvim, in a daemon terminal beside the conversation: `WorkspaceEditor`, `POST
/api/terminals/workspace-editor|editor-send|editor`, Settings → Files' editor and changes commands, ⇧⌘E, ⌘K "Show …’s
workspace in your editor") was removed at the user's request; don't add it back unless asked. Its keys went to the Files tab:
F shows or hides it, ⇧⌘G (View → Show Branch Changes) shows its Branch view, and a chat's file link opens there
(`code/filesAsks.ts`, below). The user's data stays, ignored: `settings.json`'s `files` (kept on save), `editor:workspaces`
and `world:filesOpen` in localStorage (a `world:lastTool` of `editor` brings back Files); editors still running on a daemon
(named `paseo editor · …`, `WORKSPACE_EDITOR`) stay listed with `editor: true`, so terminal lists leave them out.
The Terminal tab's shell (`web/src/crew/WorkspaceTerminal.tsx`, `crew-files.css`) is laid over its pane as the editor was:
the page keeps its id per workspace (`terminal:workspaces`) and finds it again while the daemon lists it, else starts another
(a module-level `starting` map, so React's double effects start one); if it ends, Start again. Its size goes to the daemon as
the socket opens and again once the screen replay is in (`TerminalSession.sendSize`), and again as it shows, takes the
keyboard, as you type and every 2 s while it shows (`reclaimSize`, `EditorOverlay`'s `reclaim` timer): the daemon sizes a
terminal as whichever client last asked. The relay closes the socket, never the server, when the daemon's connection has gone
under it (`toDaemon` in `terminals.ts`), and the page reattaches. The macOS app lays it over the pane's `.crew-editor-slot`
(`EditorOverlay.swift`, placements with `mode: "command"`; shown only while its placement's mode shows, `EditorPlacement.mode`,
`visible(showing:)`). The page's own things over the pane (tooltips, menus, the bar's popovers: `OVERLAYS` in
`web/src/overlays.ts`, shared with the agent's browser) go with each placement as `holes`, which `EditorStage` cuts out of
the terminal (a layer mask; clicks there reach the page), as `BrowserStage` does. Tests: `e2e/crew.e2e.ts`,
`server/api/terminals.test.ts`, `native/tests/EditorEmbedTests.swift`.

### The Files tab

The first of the tools beside an agent's conversation (the user's ask: a native Files tab with the branch's diff, the
uncommitted changes and the full source, going straight to any file, a language server's go to definition and usages, and
editing with vim keys), drawn by the page (`web/src/code/`), unlike the terminal. Main's `codeShown`
(`crewBrowsing` and `world:codeOpen`): its tab, ⇧⌘F (View → Show Files; the web view takes the keyboard first), ⌘K "Show
…’s files and changes" (`crew-code-files`, page Command; while it shows, "Go to file…" and the sidebar's three views).
`FilesPane.tsx`: a sidebar (resizable, `files:sidebarWidth`; ⌘B hides or shows it, the file bar's button and ⌘K "Show or
hide the Files sidebar" too, `files-sidebar`, kept as `files:sidebarHidden`; ⌃B stays vim's) of Uncommitted (`GET /api/changes?mode=uncommitted`), Branch
(`mode=all`: everything the branch changes against its base, committed or not; the default, `files:side`) or All files
(`files/tree`, folder by folder, `files:tree:<host>|<workspace>`); a changed file opens with its diff against that base.
Its text size and line height are Settings → Files' (the user's ask: `code/lookSetting.ts`, `files:fontSize`
and `files:lineHeight` in localStorage, set on the page as `--files-font-size` and `--files-line-height`, which the editor's
look reads; unset, the size follows the pages' text, 12 px and 1.5× their step, and lines are 1.55; every open view measures
again as they change; sliders, a preview and Restore defaults; ⌘K "Files tab settings…", `openSettings("files")`), and the
cursor's row is a band in the accent with its number bright (`.cm-activeLine`, `.cm-activeLineGutter`).
One file shows at a time (the user's call: no tabs; `store.ts`, per workspace for the page's life): those left stay open
behind it, their edits and undo kept (at most 24, the oldest unchanged one going first), the file bar naming those with
unsaved edits ("N unsaved elsewhere", a click shows the first; `UnsavedElsewhere`); `:q` closes the one shown (the next
takes the keyboard only once `:q`'s Enter is done, which had gone on into it as a new line), each a CodeMirror 6 view (`editor.ts`: the app's tokens, `oneDarkHighlightStyle` in
dark, the file's language from `@codemirror/language-data` by name, search, folding, brackets, lint gutter). ⌘P (⌃P and
`:e` in vim) goes to any file, fuzzy over `files/all`, best fits first (`rankFiles` in `github/diffSearch.ts`: the fuzzy score,
then a match starting the file's name and covering more of it, then the shorter path; 200 shown), each row the name as one
piece with its matched letters marked in runs, then its folder, `name:line` to a line. Vim keys
(`@replit/codemirror-vim`; Settings → Files "Vim keys in the Files tab", `files:vim`, on by default, `vimSetting.ts`):
`:w` `:wa` `:x` `:q` `:e` `:diff` and `gd` `gy` `gr` `K` ⌃O ⌃I `]d` `[d` `<space>rn` are the tab's (`setUpVim`); long lines
wrap or stay whole (the user's ask: Settings → Files "Wrap long lines in the Files tab", `files:wrap`, off by default,
`wrapSetting.ts`; ⌥Z in the pane, caught in the capture phase before the editor (vim takes its Ω in normal mode, and a keymap
ahead of vim's stopped its Ex commands); vim's `:set wrap` /
`:set nowrap`, `Vim.defineOption`; ⌘K "Wrap / Don't wrap long lines in Files"), every buffer's `wrap` compartment at once,
but a split diff's, whose sides line up line by line (`applyDiff`); the
editor's keydowns without ⌘ stop at it, so Esc is vim's, never the page's. Saving (⌘S, `:w`) is `POST /api/files/write`
(`filesWrite`: the daemon's `writeFile` with the read's `modifiedAt`/`revision`, never over another version: `conflict`);
the shown file's version (`GET /api/files/version`, one daemon `subscribeFile` per file held while asked,
`FILES.watchMs`, else its folder's listing) is asked every 2 s: a clean buffer reloads an agent's edit, one with unsaved
edits says so (Reload theirs / Keep mine, which saves over the version noticed). The diff is stacked (`@codemirror/merge`'s
unified view: deletions inline, unchanged stretches folded, Revert per change) or split (`split.ts`: the base, read only,
beside the buffer's own editor, not `MergeView`, which makes editors of its own: both sides marked from `Chunk.build`,
spacers keeping chunks level, scrolling shared, Revert per change), chosen on the file bar or ⌘K ("Show diffs side by
side / stacked in Files"), kept as `files:diffLayout`; its base is rebuilt from the file and the
daemon's diff (`baseText.ts`: the diff applied backwards, checked line by line; a diff of another version is asked again).
Language servers (`lsp.ts`, `@codemirror/lsp-client`): one `LspConnection` per workspace and server group, started with
its first open file of the group and stopped with its last (`dropBuffer`; closing the socket stops the process) (`paths.ts`
`languageOf`: TypeScript/JS, PHP, Python, Go, Rust, CSS, HTML, JSON, YAML, Lua, Ruby, Swift, Vue) over `GET /api/lsp`
(upgrade; `web/server/lsp.ts`), which relays to the workspace host's `language-servers` Paseo plugin
(github.com/owenconti/paseo-cc-plugins, `plugins/language-servers`, installed per daemon as `visual-replies` is):
`lsp.start` runs the server in the workspace's folder there (found in the folder's `node_modules/.bin`, Mason's bin, the
login shell's PATH…), `lsp.send` writes the editor's messages, `lsp.poll` long-polls the server's (20 s), `lsp.read`
reads a file outside the workspace that the server named (a library's types; read only, `outside:` tabs); closing the
socket stops it. A host without the plugin or the server says so on the file's bar (click to try again). The client's
workspace is the tab's (`PaneWorkspace`: a definition in another file opens its tab, `displayFile`); requests the client
doesn't answer (`workspace/configuration`, `client/registerCapability`, progress) are answered in the transport; the
server's Markdown is sanitized. Usages (`gr`, ⇧F12) and rename (F2, `<space>rn`: every file edited, left unsaved) are the
tab's own (the client's skip files not open); usages open in a picker over the editor (`UsagesPicker` in `FilesPane.tsx`,
Telescope's way, the user's ask: no panel to close from vim): the field narrows them by path, line or text (`filterUsages`),
↑/↓ ⌃N/⌃P ⌃J/⌃K and PageUp/PageDown step, three lines either side of the one picked show beneath (`before`/`after` on each
`Usage`), Enter or a click opens it and closes the picker (`pickUsage`), Esc or a click outside closes it where you were; it
holds the keyboard while open. Go to file and it are as tall as what they list (`align-self: flex-start`). Hover on the pointer is the
client's; `K` asks for the cursor's. ⌘-click and F12 go to a definition. ⌃O/⌃I (⌥←/⌥→) walk one history across files (`step`): files opened, definitions
and usages, and vim's own jumps inside a file (G, gg, n, N, *, #, %, {, }, H, M, L, marks, searches: `onVimJump` in
`editor.ts` hears the vim core's `jumpList.add`); each place keeps its line and column, so a closed file opens again there
(a closed library file outside the workspace is skipped), and the spot you're on is skipped, as vim does. ⌃^ and `:e#` are
the alternate file (`alternate`). A
chat's file link opens there, and ⇧⌘G (View → Show Branch Changes, ⌘K "Show …’s branch changes in Files", a workspace's Show changes) its Branch view with the sidebar shown, the tab shown for either (`code/filesAsks.ts`: `askFilesTab`, main's `FILES_ASK_EVENT` handler, `takeFilesAsk` in `FilesPane`); in a browser it says the tab is the macOS app's. Tests: `server/lsp.test.ts` (a fake plugin), `server/api/files.test.ts`
(write, conflict, version), `src/code/code.test.ts`, `e2e/files-tab.e2e.ts` (a fake `/api/lsp` socket).

### Agents showing a place in the Files tab

An agent opens a file of its workspace, at a line or a range, or its changes on the branch, in the Files tab beside its
conversation (the user's ask: "show me the changes in our file editor"), with the `show_in_files` tool of the
`visual-replies` plugin (github.com/owenconti/paseo-cc-plugins, beside `html_render`; a host needs
`paseo plugin update visual-replies`): `path` (relative to the agent's folder, or absolute inside it), `line`, `endLine`,
`view` `file` or `changes`. The plugin checks the file exists inside the agent's folder by real path and answers with the
place (`structuredContent.showInFiles`). `shownInFiles` (`web/server/visual.ts`, in `shapeTimeline`) marks the completed
call's tool row with `files`; the chat draws it as a file link chip ("src/app.ts:3–9 · changes", `files` blocks in
`transcript.ts`, `.msg.files-shown`), which opens it again (`openFileLink`: `data-file-abs`, `-end`, `-view`), and Session
opens the newest call as it arrives (`filesSeen`: calls in the history when it loaded, and earlier pages loading in, never
open anything) through `askFilesTab` (`endLine`, `changes`). The Files tab opens the file (`changes`: the Branch view and its
diff), the cursor on the line, and marks a range (`showLines` in `code/editor.ts`, `.cm-shownLine`, until the file is
edited or another range shows). The standing prompt's `<paseo_command_files>` tells new agents to use it when asked to
see code or changes (without it, a `path:line` they can click). Tests: `server/visual.test.ts`,
`server/agentPrompt.test.ts`, `e2e/files-tab.e2e.ts`; the plugin's in its repository (`scripts/files.test.ts`).

### The agent's browser

Each agent has a browser of its own, tracked to it (host and daemon id): its tabs, shown on Crew in the map's place left
of its conversation (the user's ask: an integrated browser attached to the agent, which the agent can open tabs in; it
began on the Dungeon Board). Main's `crewBrowsing` (Crew shows, the macOS app, an agent open, not a subagent): B (outside a
text field; main's `boardKeys`), ⇧⌘B (shows it), the tools' Browser tab (which counts its tabs) and ⌘K "Show …’s browser" show or hide
it (for that agent only, `crew/agentTools.ts`, kept across launches). ⇧⌘W hides it from anywhere (the user's
ask: a key that closes it): the page takes it, in a field too (`BoardBrowser.tsx`), and while a web page has the keyboard
the app does and tells the page (`key` `hide`), which gives the keyboard back to the page. The page draws the panel
(`web/src/browser/BoardBrowser.tsx`, `board-browser.css`, `.board-browser.crew` in `crew.css`: the app's tokens, a tab strip
with +, back / forward / reload or stop, an address field that takes `localhost:5173` or `example.com`
(`BrowserPolicy.destination`: local names and addresses over http, the rest https; never a search), Open in your browser (the default one), Fill
the view (over the conversation too) and ×) and leaves a box (`.bb-view`) for the web page, which the macOS
app draws: `native/Sources/PaseoCommandNative/BoardBrowser.swift` owns the web views, as `EditorOverlay` owns the Files
editors' terminals. The page reports the box's frame and whose browser shows (`browser`, `postBrowserPlacement` in
`web/src/browser/browserBridge.ts`; sent as it changes, on mutations and a 250 ms poll), `covered` while a dialog of the
page's is open (⌘K: the web page steps aside), and `holes`: the page's own things lying over the box (a tooltip, a menu),
which `BrowserStage` cuts out of the web page with a layer mask and passes clicks
through. What the strip and bar do goes as `browserDo` (open, navigate, back, forward, reload, stop, close, select, focus);
the app answers on `paseo:browser`: every browser's tabs (`state`: id, address, title, loading, back, forward, a load's
error), `opened` when an agent opened a tab, `refused` (an address it won't open) and `key`. The box shows its own words only
while no page does: no tab yet (and how agents' tools stand), or a page that didn't load, with Try again. Tabs not on show
keep their pages in `parking`, a transparent view under everything in the window, so they draw and can be read and
photographed; the shown one is in `stage`, in the window's `content`. While a web page has the keyboard the app keeps the
window's keys and takes ⌘R, ⌘[, ⌘], ⌘W (the tab) and ⌘L, ⌘T (told to the page, which owns the address field) in
`BrowserStage.performKeyEquivalent`; ⌘K opens the page's palette (`AppWindow`, as for the terminals). ⌘R reloads the shown tab from the app's page
too (its tab strip, address or the conversation; `BoardBrowser.tsx`'s window key handler, `browserDo` `reload`; ⌘K's Reload
entry says ⌘R). Tabs (addresses and
titles, at most 12 an agent, the 40 most recently used agents') come back on launch, unloaded, in the app's preferences
(`boardBrowserState`; check runs keep none). Its pages have a cookie store of their own, apart from the app's and your
default browser's: an agent never acts with your logins. Nothing is downloaded (the context menu's download items are hidden).
Links open in new tabs as browsers do (the user's ask): ⌘-click and a middle click open one behind, ⇧⌘-click shows it
(`BrowserPolicy.newTab`, in `decidePolicyFor`); the context menu's Open Link in New Tab (WebKit's "…New Window", retitled
by `TabWebView`) opens one behind; a link asking for a window of its own (`target=_blank`, `window.open`) becomes a tab
that shows, as before (`createWebViewWith`), at most `maxTabs` an agent.
Agents open and drive its tabs with Paseo's own browser tools, not a tool of this app's: the daemon gives agents
`browser_new_tab`, `browser_list_tabs`, `browser_navigate`, `browser_snapshot`, `browser_click`, `browser_fill`,
`browser_type`, `browser_keypress`, `browser_select`, `browser_hover`, `browser_drag`, `browser_scroll`, `browser_wait`,
`browser_evaluate`, `browser_screenshot`, `browser_upload`, `browser_logs`, `browser_resize`, `browser_back|forward|reload`
and `browser_close_tab` while its `browserTools.enabled` is on, and sends each call, with the calling agent's id and
workspace, to a connected client registered as a browser host (the newest registered gets new tabs; the Paseo app is one).
Settings → Browser "Agents’ browser tools open tabs here" (`world:browserTools`, off by default, since on it takes those calls
from the Paseo app's browser; ⌘K "Let / Stop agents’ browser tools…"; the page tells the app with `browserHost`) makes the
app one: it holds a socket to its own server (`/api/browser-host`, `web/server/browserHost.ts`, same origin rules as the
other sockets; one app socket at a time), and while that is open the server registers on every followed host's daemon
(`registerBrowserHost` on each live feed's client, `attached` in `live/feed.ts`, again as a daemon reconnects), relays each
`browser.automation.execute.request` to the app with its host key and the app's answer back to that daemon
(`sendBrowserAutomationExecuteResponse`), and tells the app how each daemon answered (`hosts`: registered, refused), which
Settings and the empty browser say. A browser tab of the page, or the setting off, registers nothing. The app runs the
commands (`BoardBrowser.execute`, `BrowserAutomation.swift`): a tab an agent opens joins that agent's browser, in the
background; a tab is its host's and workspace's only (another's id is "not found"). `BrowserScript` is the page script
(installed in the page on first use, its element refs ending with the document): `snapshot` writes the page's
accessibility outline as Paseo's own browser does (`- role "name" [attributes ref=@e12]`, text as `- text: "…"`, links'
addresses beneath them; at most 1,500 nodes, 500 refs, 80,000 characters, then `truncated`), and the actions find a ref's
element (a stale one is `browser_stale_ref`) and dispatch what a person's click, typing or key would: pointer and mouse
events with the click itself (so links, buttons, checkboxes and forms do what they do), values set past a framework's own
setter with `input` and `change`, keys with their codes and the defaults a page expects (Enter submits a field's form, Tab
moves on, Backspace erases, ⌘A selects). They are synthetic events, not the system's: `:hover` styles and things a browser
only lets a real gesture do won't follow. A screenshot is the page's own picture at one pixel a point (`fullPage`: the view
as tall as the page for a moment, to 12,000 px); `browser_resize` sizes a tab's page while it isn't on show (shown, it has
the box's size); a dialog a page raises while an agent's call runs is accepted for it and reported in the answer's
`dialogs` (a tab on show that no agent is using asks the user in a sheet; otherwise a confirm or prompt is dismissed).
Addresses (`BrowserPolicy`, checked before any load): only http and https. A tab of an agent on another host never loads
this Mac's own addresses (localhost, `*.localhost`, 127.0.0.0/8 however written, ::1, 0.0.0.0): to that agent localhost is
its own machine, and the Mac's local services (this app's unauthenticated API among them) aren't its to read. The tool is
refused with why, a page that sends itself there is stopped, and its pages carry content rules (`loopbackRules`, a
`WKContentRuleList`) that block frames, images, scripts and requests to them; such a tab is not made until those rules
compile. `browser_upload` reads files only for this Mac's own agents (the paths are the agent's machine's).
While an agent's conversation is open, a tab it opens shows at once (Settings → Browser "Show the browser when its agent
opens a tab", `world:browserFollows`, on by default), else the tools' Browser tab counts it; another agent's is said in a
notice, at most every 30 s an agent. While the browser shows, a web link clicked in the conversation (a visual reply's page
too) opens in it, not in your default browser (the user's call; `web/src/chatLinks.ts`: `openChatLink`, which `BoardBrowser` takes over
with `setBoardLinkOpener` while mounted, for links inside `.crew-detail` only): in a tab already at that address, else a
blank tab on show, else a new tab. A pull
request's link (the GitHub tab, while GitHub is on) and a Linear issue's or project's (Linear's app) keep the app's own
places; hidden, links go to the app as before. New agents are told what a tab is for (`agentPrompt.ts`,
`<paseo_command_browser>`). ⌘K (page Command, only while they apply): Show / Hide the browser (B; ⇧⌘W hides), and, while it shows,
Open a new tab, Type an address, Reload, Go back / forward, Close the tab, Make the browser fill the view, Open the page in
your default browser (`board-browser-*` in `appCommands.ts`). Limits: with the Dev and the release app both hosting, the daemon knows
them as one client (`clientId` "paseo-command") and sends calls to whichever registered last; a remote host's agent sees
only what the user's Mac can reach. `--info`'s `browser` is its state; hooks `browser` (run `<info>.browser`'s relayed
requests, answers to `<info>.browser.out`) and `browserfocus`; `native/scripts/fake-server.ts` serves `/__page` and takes
`POST /__browser {command, args}` as an agent's call through its fake daemon. Tests: `web/server/browserHost.test.ts`
(the fake daemon's `browserExecute`), `web/e2e/crew.e2e.ts`, `native/tests/BrowserAutomationTests.swift` (the
policy, keys, and the page script on a page in a web view).

A Diagonal workspace's own app opens by itself in its agents' browsers (the user's ask): for a workspace whose remote is
on GitHub under `Diagonal-HQ` (`isDiagonalRepo`, `web/src/worktree.ts`), `GET /api/workspace-url?workspace=&host=`
(`web/server/worktreeUrl.ts`) runs the repository's `bin/worktree status` in the workspace's folder on its host (a short
daemon terminal, `paseo · worktree status`, under the host's login shell, listed as an editor so terminal lists leave it out;
it only reads: `status` never claims a slot), reads its `URL:` line (https only; `Slot:` and `Setup:` too), ends the terminal
and keeps the answer 10 minutes (a miss one). A checkout without the script answers `no-script`, other repositories
`not-diagonal` without running anything. The page (`web/src/browser/workspaceUrl.ts`, main's `worktreeUrl`) asks while an
agent is open beside its tools (`crewBrowsing`) and, once the app has said its browsers and that agent's has no tab, opens the
address there (`browserDo` `open`, in the background: the Browser tab counts it), once an agent and address
(`browser:worktreeOpened`), so a tab you close stays closed. Tests: `server/worktreeUrl.test.ts` (the fake daemon's
`worktreeStatus` and `captureTerminal`), `e2e/worktree-url.e2e.ts`.

### The maps (removed)

The Islands (the hex Atlas), Overworld and Dungeon Board map styles were removed at the user's request, with everything
only they used: the layout and painting code in `rendering/` (now only its art: `rendering/src/assets/`, the board's interface
art in `rendering/src/assets/board/`, `artifacts/`, `ASSETS.md`, kept at the user's request), the macOS app's SpriteKit world (`AtlasView`, `AtlasScene`, `DungeonScene`,
`MapScene`, `SpriteGlow`, `Geometry`, the watchdog and its stall hooks, View → Map Style), `NativeWorld.tsx`, map styles
(`atlas:style`, `?map=`, Settings → Map, ⌘K "Use the … map"), the Atlas legend and minimap, map hover cards, the Dungeon
Board's dialogue box (talking to robots), command belt and trays, board menu, board place panels and board Dispatch, the
host load banners (`host-stats`, `GET /api/hoststats`) and the board's PR and issue counts (`GET /api/github/q/prCounts`,
`GET /api/linear/issue-counts`). The Village had been removed before. Don't add any back unless asked. The user's saved
data stays as it is, ignored (`atlas:style`, `world:talkOnPick`, the lists' URL parameters).
