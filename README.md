# Paseo Command

A macOS command center for [Paseo](https://paseo.sh) coding agents. See your hosts,
projects, workspaces and agents on a painted map, then open a conversation to follow
the work or send a message.

## Requirements

- **An Apple silicon Mac** (M1 or later). Intel Macs are not supported.
- **macOS 14 or later.**
- **[Paseo](https://paseo.sh)** installed in Applications and opened at least once,
  with its daemon running.

You do not need to install Node.js: Paseo Command includes its own copy.
The integrations below are optional.

## Install

1. Download `Paseo-Command-<version>.dmg` from
   [the latest release](https://github.com/owenconti/paseo-command/releases/latest).
2. Open the disk image and drag **Paseo Command** onto the **Applications** shortcut.
3. Open **Paseo Command** from Applications.

The app is signed with a Developer ID and notarized by Apple. On first launch,
macOS may ask you to confirm that you want to open an app downloaded from the internet.

## Get started

Connect and authenticate your hosts in Paseo first. Paseo Command reads those
connections from Paseo's daemon.

- Pick an agent or bot in **Command**'s crew list, grouped by project, status or host.
- Open an agent to read its conversation and send messages.
- Use **New agent** to start work in a project or worktree.
- Press **⌘K** to find actions in the command palette, including navigation and settings.

Alongside the crew list and conversations, the app includes your own editor (nvim, say) and a
browser beside each agent's conversation, pull request status, an Activity feed of GitHub and
Linear notifications and a GitHub view. Other links open in your default browser.
The crew list, conversations and panels also work in a regular browser.

## Bots

A bot watches over one project. In **Command**, the crew list keeps your bots in a
**Bots** section above your sessions. Click its **+** (or ⌘K **Add bot…**), pick a
project and provider, then choose a model, name and instructions. Only projects you
set up get a bot. Clicking a bot's card opens its conversation right there, beside
its **Roster** of the project's sessions. Bots show as tiles that fill the list's width,
up to three across.

Discuss an idea, ask about other sessions, or say “Dispatch this plan to a new
agent.” With Paseo tools, a bot can start the work directly. **Dispatch reply…** lets
you edit the latest reply in New agent and choose the provider and workspace yourself.

The Roster opens each agent directly. When you message a bot, Paseo Command
includes up to 40 other session names and statuses from that project when available.
Bots run on demand. **Reset bot…** archives the conversation and starts a fresh one
with your choice of provider, model and additional instructions. **Remove bot…**
archives the bot and leaves other sessions alone. (Bots were called HQ agents before;
existing ones carry over as they are.)

## Optional integrations

**Linear and TypeSafe are off by default.** Open **Settings** from
⌘K to enable the features you want. Each integration's API-key field and settings
appear beneath its switch. Enter a key and choose **Save key**; saved keys show
**Saved**, with **Replace…** and **Remove** controls. Saved key values are never
shown again.

Integration choices are saved in the app's data folder, beside `secrets.json`
(`settings.json` in `~/Library/Application Support/Paseo Command/`, or `Paseo Command Dev/` for the dev build);
you can also edit the file directly:

```json
{
  "integrations": {
    "linear": false,
    "typesafe": false
  }
}
```

Set a feature to `true` to enable it. Keys entered in the app are saved in
`~/Library/Application Support/Paseo Command/secrets.json`:

```json
{
  "linearApiKey": "your-linear-api-key",
  "typesafeApiKey": "your-typesafe-api-key"
}
```

Keep credentials in `secrets.json` and preferences in `settings.json`. A saved key
alone does not enable a feature. After editing these files, return to the app or
choose **Restart app** in ⌘K to load your changes.

- **Linear:** Enable Linear and provide `linearApiKey` to see your Linear
  notifications in Activity and the issue chip's title and state in a session's
  header. The API key and Linear workspace fields are beneath the Linear switch
  in Settings. Linear links open in Linear's desktop app when it's installed.
- **TypeSafe:** Enable TypeSafe and provide `typesafeApiKey` to find questions in
  agent replies and suggest answers. Its key field is beneath the TypeSafe
  switch. This sends reply excerpts to TypeSafe.
  Helper summaries and drafted answers use the daemon's configured model provider.
- **GitHub:** Install the [GitHub CLI](https://cli.github.com) and sign in with
  `gh auth login` for pull request and review status. The CLI manages its own login;
  Paseo Command does not need a GitHub API key.

## Headless: a Mac you reach over SSH

Paseo Command can run without its window, on a Mac mini say, and be used from an iPad or
another computer on your tailnet. Everything is done over SSH (or by an agent), with no need
to open the app. On that Mac, signed in as you, with Paseo's daemon running and, for access
from other devices, Tailscale connected:

```sh
# Install (or replace) the app from the latest release.
url=$(curl -fsSL https://api.github.com/repos/owenconti/paseo-command/releases/latest \
  | grep -o 'https://github.com/owenconti/paseo-command/releases/download/[^"]*\.zip' | head -1)
curl -fsSL "$url" -o /tmp/paseo-command.zip && ditto -x -k /tmp/paseo-command.zip /Applications

# Run its server as a service, then serve it on your tailnet for your own login.
pc="/Applications/Paseo Command.app/Contents/Resources/bin/paseo-command"
"$pc" install
"$pc" tailscale on
```

`tailscale on` prints the address to open on the iPad, such as
`https://mac-mini.your-tailnet.ts.net:4310`. `paseo-command help` lists the rest: `status`,
`restart`, `logs -f`, `tailscale off`, `uninstall`, and `update` (installs the latest release, after
checking its signature and notarization, and restarts the server).

The service is a LaunchAgent: it starts when you log in and restarts if it stops, so turn on
automatic login on a Mac mini without a screen. It shares the app's data folder, settings and
keys. Opened on the same Mac, the app uses the running service (restarting it if the app is
newer) instead of starting its own server. In a browser the terminal and the agent's browser,
which the Mac app draws, aren't available.

## Updates

The app checks for updates about once an hour. To check immediately, choose
**Check for Updates…** in the app menu or **Check for updates** in the command palette.

When the mode bar shows **Update ready · Restart app**, choose **Restart app** in
the command palette to install the update. The app returns to the same page.
Choose **What's new** in the command palette to read release notes.

## Settings and local data

Presets, integration choices and your Linear workspace are edited in the app and saved in
the app's data folder's `settings.json`, beside `secrets.json`.

Logs, game progress, conversation forks and local credentials are stored in
`~/Library/Application Support/Paseo Command/`. The server log is
`logs/server.log` within that folder. The agents' browsers keep their cookies there too.

## Security

Paseo Command starts a local server at **http://127.0.0.1:4310** and stops it when
the app quits. It listens on this machine only and can read conversations and
control agents and terminals with your Paseo daemon's permissions.

The server has no network login. Do not expose it through shared hosting, port
forwarding, proxies or tunnels. The one exception is the app's own access over Tailscale
(Settings → Tailscale, or `paseo-command tailscale on`), off by default, which serves it
tailnet-only over HTTPS and lets in only your own Tailscale login. Keep API keys, daemon configuration, browser
profiles and private conversations out of Git. See [SECURITY.md](SECURITY.md).

## Troubleshooting

- **No hosts or “The local daemon isn't answering”:** Open Paseo and check
  `paseo status`. If `paseo` is not on your PATH, use
  `/Applications/Paseo.app/Contents/Resources/bin/paseo status`.
- **“Paseo CLI was not found”:** Install Paseo in `/Applications` or
  `~/Applications` and open it. For a custom location, set `PASEO_COMMAND_CLI` to
  the `paseo` executable in your shell profile, then restart Paseo Command.
- **Port 4310 is in use:** Quit the program using that port, then restart Paseo Command.
- **Blank page or server error:** Check
  `~/Library/Application Support/Paseo Command/logs/server.log`, then restart the app.
- **macOS cannot open the app:** Confirm that your Mac has Apple silicon, runs
  macOS 14 or later, and that you downloaded the app from this repository's releases.

## Building from source

Development requires Apple's Command Line Tools (`xcode-select --install`) and
Node.js 20.19+ or 22.12+ with npm.

```sh
git clone https://github.com/owenconti/paseo-command.git
cd paseo-command
npm run app:install
npm run app:update
npm run native:run
```

This builds **Paseo Command Dev** at `native/build/Paseo Command Dev.app`. It uses
port **4321** and stores its data in
`~/Library/Application Support/Paseo Command Dev/`. Rebuild with `npm run app:update`,
then choose **Restart app** in the Dev app's command palette to load your changes.

For a browser preview, run `npm run app:dev -- --port 4311`. The panels work in the
browser; SpriteKit draws the map in the macOS app.

Run `npm run check` for publication checks, a credential scan when Gitleaks is
installed, tests and builds. Run `npm run app:e2e` for browser tests. Tests use fake
daemons; never test mutations against a real fleet. Use `npm run public:hooks` to
install the local publication push guard.

See [RUNNING.md](RUNNING.md) for server commands and
[native/README.md](native/README.md) for native development and mock-fleet checks.
Maintainer release instructions are in [AGENTS.md](AGENTS.md#cutting-a-release).

## License

Original project code and artwork are provided under the [MIT license](LICENSE),
to the extent rights are held by the project. Dependencies and fonts retain their
own licenses; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and `licenses/`.
Artwork provenance is recorded in [rendering/ASSETS.md](rendering/ASSETS.md).
Provider names and marks identify integrations and do not imply endorsement.
