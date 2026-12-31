# Kiteford directories

The main checkout is `/Users/example/development/paseo-command` on local `main`. The GitHub repository and checkout keep their original names.

- `blood/` contains the application logic and build-time contracts.
- `web/` holds the React interface, the official Paseo SDK adapters, the local server and bundled plugin sources.
- `native/` holds the Mac host, the pinned daemon dependency manifest and packaging scripts.
- `plugins/` holds the standalone bot-mail and thread-move packages.
- `rendering/` holds art from retired maps. The cached prototype and its engine remain removed.

## Linked worktrees

Use Paseo's default allocation under `~/.paseo/worktrees/<project-hash>/<slug>/`.
There is no custom worktree command, root override or placement plugin for this app.
Create new worktree workspaces through Paseo, using local `main` as the base for
this repository.

The existing current-app checkouts were moved into
`~/.paseo/worktrees/280r21aw/`, using the installed Paseo allocator's hash:

- `add-project/` — branch `add-project`.
- `agent-a0f87fc4c43b16ea1/` — branch `worktree-agent-a0f87fc4c43b16ea1`.
- `dom-atlas/` — branch `dom-atlas` (older renderer experiment).

Git's worktree registrations were updated and each checkout's commit and
uncommitted changes verified after moving. These existing checkouts were created
outside Paseo; relocating them does not register new Paseo workspaces.
Use `git worktree list` to inspect them. Do not remove unfinished work.

## Preserved history and assets

Everything previously spread across sibling app folders is retained in ignored
`archive/`, without deleting files or discarding branches:

- `legacy-app/` — original React/Unity-era repository, retained read only.
- `legacy-app/worktrees/themes/` — former `paseo-command-themes` checkout.
- `legacy-app/worktrees/theme-preview/` — former `paseo-command-theme-preview`.
- `legacy-app/worktrees/req-multihost-checks/` — former `paseo-command-req/req-multihost-checks`, including its uncommitted work.
- `art/` — former `paseo-command-art`, including its asset mapping and provenance.
- `git-backup-2026-10-25/` — untouched historical Git backup; its old worktree metadata is a snapshot, not the live registry.
- `pre-rewrite-2026-10-25.bundle` — original Git bundle backup.

Both live repositories' Git worktree links were repaired after the move.
`archive/` and local `.paseo-command/` state are ignored by Git.
Historical worktrees in `archive/legacy-app/worktrees/` remain with their archived repository.

## Compatibility and running app

`/Users/example/development/paseo-cc-phaser-ae`, the former compatibility symlink,
was removed at the user’s request. Use the canonical `paseo-command` path.
The old app's files are in `archive/legacy-app`. The active checkout builds Kiteford. Historical documents may still describe the original paths.

Build from the main checkout with `npm run app:update`. It updates **Kiteford Dev** at the compatible path `native/build/Paseo Command Dev.app`. The installed app is updated separately through GitHub Releases and Sparkle.

Ignored build outputs include `blood/target/`, `web/.blood/`, `web/dist/`, `web/dist-server/`, `native/build/`, `native/.cache/` (Node and daemon packages) and `native/release/` (release build, disk image, ZIP and appcast). The private daemon uses the app data folder, outside this checkout.
