# Kiteford

Kiteford is a macOS workspace for coding agents. Open a project, give an agent a task and review its work in the same window. You can work across local folders, Git worktrees and other machines.

[Blood](https://blood-lang.org/) runs the application logic. [Paseo daemons](https://paseo.sh/docs/server/running-the-daemon) run the agents. Kiteford includes the CLI, daemon and Node runtime, so you can start on a Mac without installing Paseo separately.

![Kiteford showing requests, unread replies and recent conversations across three projects](web/landing/shots/overview.jpg)

## Get started

1. Use an **Apple silicon Mac running macOS 14 or later**. When a [GitHub release](https://github.com/owenconti/paseo-command/releases) contains `Kiteford-<version>.dmg`, open it and drag **Kiteford** to **Applications**. If the latest release still says Paseo Command, [build this version from source](#build-from-source).
2. Open Kiteford. **Overview** shows the local connection and the coding providers the daemon found. Install and sign in to a provider such as [Codex](https://developers.openai.com/codex/cli/) or [Claude Code](https://code.claude.com/docs/en/quickstart) if needed. Use **Check again** on the welcome screen or **Check local providers** in ⌘K.
3. Choose **Add project** to open a folder or clone a repository. Choose **New agent** to work in the checkout or create a separate worktree. Pick the provider, model and permissions before sending the first message. Kiteford starts with the provider’s default permissions and remembers your last choice for that provider.
4. Give the agent a concrete task. For example, “Trace how the app saves a draft and show me the tests that cover it.” Use **Files** to inspect the code and changes beside the conversation.

If you already use Paseo Command, your settings, conversations and linked hosts stay in place. A copy installed under the old filename can keep that filename after updating.

## Find your work

**Overview** puts failures, approvals and questions first, followed by unread replies and recently active conversations. Looking at the list leaves the replies unread. Open one to read it. Choose **Overview** in the sidebar to return.

| Action | Shortcut |
| --- | --- |
| Search commands, agents, hosts and projects | ⌘K |
| Start a conversation | ⌘N |
| Move through visible sessions | J / K |
| Jump to the next request | N |
| Switch tabs in a workspace | ⌘E / ⇧⌘E |
| Open Files or inspect branch changes | ⇧⌘F / ⇧⌘G |
| Show the workspace terminal or the agent’s browser | ⇧⌘T / ⇧⌘B |
| Focus the message box | ⇧⌘D |
| Open Settings | ⌘, |
| See all shortcuts | ? |

Drag a tab onto an edge to split a pane or into the middle to stack tabs. Each workspace keeps its layout. You can open a workspace’s files even after its last agent finishes.

![A conversation with the project, Files and agent controls in the same workspace](web/landing/shots/session.jpg)

- Type `@` to mention a file or bot, and `/` to find commands, skills and presets. Attach images or a screen capture. Messages sent while the agent is working can wait in its queue.
- Use **Thread** to follow up on a reply separately. Collect related pieces there or choose **Answer** in the main conversation.
- In **Files**, switch between the tree, uncommitted changes and branch changes. Compare changes side by side or inline. Configure wrapping, Vim keys and type size in Settings.
- In the Mac app, **Terminal** connects to the workspace’s shell. **Browser** keeps a separate browsing space beside the conversation. Browser tools are configurable in Settings.

## Bots and other hosts

Choose **Add bot** in ⌘K, then pick a project and provider. A bot can have its own avatar, instructions and multiple conversations. Its roster keeps the bot in view as you open a worker’s conversation, files, terminal or browser.

Bots see a summary of up to 40 related sessions when you send a message. A bot can dispatch work through Paseo tools. **Dispatch reply** opens an editable brief. Workers start on the bot’s host and project by default. Link other projects in the bot’s Settings tab or ask for a matching checkout on another host.

Kiteford uses the host connections saved on the local daemon. **Move to another host** previews eligible checkouts, the branch and files before you confirm. Both daemons need the thread-move plugin. The source conversation is archived only after the destination is verified.

## The included daemon

Kiteford respects an existing Paseo installation and explicit CLI, home or endpoint settings. Without a separate CLI, it checks for a running standard daemon first. On a fresh Mac it creates a private daemon in the app’s data folder. The daemon chooses a free loopback port with relay access off. Kiteford uses its private local socket when the bundled CLI reports one. Kiteford reuses this home on future launches, even if you install a separate CLI later.

The app leaves your shell profile and system PATH alone. Closing the window stops the app’s own web server, while the private daemon can keep terminals and work running. Use **Settings → Local daemon → Copy status command** to inspect the private daemon. A standard installation in Applications uses this command.

```sh
"/Applications/Kiteford.app/Contents/Resources/bin/kiteford" cli status --json
```

Replace `status --json` with `--help` to explore the included CLI. If Kiteford is using an external daemon, use that installation’s CLI.

### Optional local plugins

**Settings → Local daemon** appears on the Mac that owns the private daemon. Choose each plugin you want and review its access before enabling it. Plugins run with your account’s access to files, processes, credentials and network services. Only enable code you trust. Existing external plugins stay under your control.

| Plugin | What it adds |
| --- | --- |
| Bot memory | Local personality and memories, with a per-bot switch for sharing with workers |
| Visual replies | Interactive pages in chat and links that open the workspace’s files and changes |
| Code navigation | Definitions, references and diagnostics using language servers installed on this Mac |
| Bot inbox | Questions and replies between bots, including across linked hosts |
| Move conversations | Reviewed moves of Git changes and recent conversation history |
| Host load | CPU and memory usage when choosing a destination |

The included memory store is local to this Mac. A separate Paseo installation can continue to use its own shared-memory plugin. Code navigation uses tools on your PATH, such as `typescript-language-server`, `pyright-langserver`, `gopls` and `rust-analyzer`. If you have Blood installed, it uses `blood lsp` for hover and go to definition in `.blood` files. Open trusted projects when running language servers.

## Optional integrations

Open **Settings → Integrations** to turn each feature on. Keys are kept in the app’s local `secrets.json`. The page shows whether a key is saved and lets you replace or remove it.

- **GitHub** uses a GitHub token configured in Settings. Review pull requests, follow checks, compare diffs and manage reviews and merges. **Activity** includes GitHub notifications.
- **Linear** uses your API key and workspace to show notifications and open linked issues.
- **TypeSafe** can send excerpts from replies to detect questions and suggest answers. Helper agents use the provider configured on the daemon.
- **Diagonal health** adds the service’s health to the top bar.

## Use a browser or another device

The release app serves the interface at `http://127.0.0.1:4310`. The browser supports conversations, Files, GitHub, Activity and Settings. The native terminal, browser pane and screen capture require the Mac app.

For another device on your tailnet, connect Tailscale and enable **Settings → Tailscale** on the Mac. Use the HTTPS address shown there. This access is off by default and restricted to your own Tailscale login. The loopback server has no separate login. Keep it off public networks, tunnels and third-party proxies. See [Security](SECURITY.md).

### Headless mode

To run Kiteford on a Mac without opening its window, install the app in Applications and run the following commands as the logged-in user. Quit the desktop app before installing the service.

```sh
kite="/Applications/Kiteford.app/Contents/Resources/bin/kiteford"
"$kite" install
"$kite" status
"$kite" tailscale on
```

The per-user LaunchAgent starts at login. The desktop app and service use the same data folder. Run `"$kite" help` to see how to check logs, restart the service, turn off tailnet access, update the app or remove the service. An older installation can use `/Applications/Paseo Command.app/Contents/Resources/bin/paseo-command`.

## Updates and local data

Published builds use Sparkle. Choose **Check for updates** in ⌘K to check now. When the top bar says **Update ready**, choose **Restart app** in ⌘K. **What’s new** shows the release notes.

The original bundle identifiers, updater ZIP name and data folders are retained for upgrades. Release data lives in `~/Library/Application Support/Paseo Command/`. The development build uses `~/Library/Application Support/Paseo Command Dev/`. Each has its own settings, credentials, local browser storage and logs. The optional private daemon uses the `daemon/` subfolder.

If the connection fails, try **Retry**. Check `logs/server.log` and `logs/native.log` in the data folder. For an external installation, check `paseo status --json` and start that daemon if necessary. A custom CLI can be selected with `PASEO_COMMAND_CLI` in your shell profile.

## Build from source

The build tools require Apple silicon, macOS 15 or newer, Apple’s Command Line Tools, Node 22.16+ or 24+ with npm, [Blood 0.0.25](https://github.com/anomalyco/blood/releases/tag/v0.0.25), LLVM and LLD. Install Blood with its matching standard library. See the [engine guide](blood/README.md) for compiler paths and targets.

```sh
git clone https://github.com/owenconti/paseo-command.git
cd paseo-command
brew install llvm lld
npm --prefix web ci
npm run app:update
```

The build produces **Kiteford Dev** at `native/build/Paseo Command Dev.app`. It uses port 4321. Run `npm run native:run` in the main checkout to open it. Rebuild with `npm run app:update`, then choose **Restart app** in the Dev app’s command palette.

Run `npm run check` for the local checks and `npm run app:e2e` for the browser suite. Test daemon mutations against fake daemons only. [Native development](native/README.md) covers isolated Mac checks. [Browser development](RUNNING.md) covers previews. See the [maintainer guide](AGENTS.md#cutting-a-release) for release instructions.

## License

Original project code and artwork are provided under the [MIT license](LICENSE) to the extent rights are held by the project. Dependencies and fonts retain their own licenses. See [third-party notices](THIRD_PARTY_NOTICES.md), [licenses](licenses/) and [art provenance](rendering/ASSETS.md). Provider names and marks identify integrations.
