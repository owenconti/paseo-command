# Security

Kiteford is a desktop application for a trusted single-user Mac. The interface can read conversations and direct agents and terminals with the permissions of its local Paseo daemon. Review provider modes before sending work.

## Connections

The app server binds to loopback. The API checks Host and Origin, and the terminal and browser connections have their own checks. The local server has no separate user login. Another local process with access to your account can reach it. Keep the server off shared hosting, port forwards, tunnels and third-party proxies.

The installed app optionally serves its interface over Tailscale for your own Tailscale login. You turn this on from the Mac. Private daemon plugin management and startup retry stay local to the Mac.

## Local runtime and data

On a fresh Mac the bundled CLI starts a daemon under the app’s data folder, on an automatically allocated loopback port with relay access disabled. The app reuses the private home on later launches. For this home only, Kiteford accepts a local socket reported by its bundled CLI when the socket and its directory are owned by the current user and have modes 0600 and 0700. A failed socket check stops the connection. Existing external services and explicit overrides keep their own settings. The app does not stop a daemon when its window closes.

The local installation includes the official CLI and its runtime dependencies. The build uses a pinned npm lockfile, verifies package integrity, skips installation scripts and signs the native components with the app. The Blood module is built from this repository. It imports no host functions. The platform adapters handle files, network connections, the terminal and browser storage.

Keep settings, private conversations, captures, browser profiles, logs and all daemon data out of Git. Integration keys belong in the app’s local `secrets.json`, managed through Settings. The UI receives presence flags after saving. Enabling TypeSafe can send reply excerpts to that service. Provider requests and optional helpers share their inputs with the configured model provider.

## Extensions and generated content

[Paseo plugins](https://paseo.sh/docs/reference/plugins) run unsandboxed. A plugin can access files, processes, credentials and network services as the user running the daemon. The included plugins are optional. Review their access on the Mac before enabling them. The in-app installer accepts only catalog entries from the bundle, and leaves separately managed plugins alone.

The local memory plugin stores notes in the daemon’s plugin data folder. Turn off worker sharing in the bot’s Memory tab when appropriate. Do not put credentials in memory. Code navigation starts installed language servers, which can run project tools. Use it only in projects you trust.

Treat generated HTML, attachments, terminal output and links as untrusted. Visual replies use a sandboxed frame with a separate origin. HTML can still load HTTPS resources. Give an agent browser access only when it is appropriate for the current task.

## Reporting

Use GitHub's private vulnerability reporting on this repository when available.
If it is unavailable, contact the maintainer privately before publishing details.
Never post credentials, personal data or exploit details in a public issue.

## Preventing publication leaks

Run `npm run public:check` before committing. It inspects tracked files, not your
ignored local archives or browser data. `npm run public:check -- --history` also
checks the history reachable from HEAD. `npm run secrets:scan` runs Gitleaks for credential
patterns (also part of `npm run check` and `npm run release`; there is no CI);
neither check guarantees that all private information has been found. Review
screenshots, fixtures and new integrations for privacy and ownership as well.

The public repository was prepared from sanitized history. Old local branches and
worktrees may still contain private data. Never merge their original history into
the publication branch, push old tags, or use `git push --all` or `--mirror`.
Move needed changes by reviewing and cherry-picking individual commits onto the
new main, or rebase a verified range onto it. Scan the resulting history again.
Keep recovery bundles and the original repository private.

Install the local shared Git push guard with `npm run public:hooks`. It checks the
exact commit being pushed, including pushes from linked worktrees. It refuses
other branches and tags, and commits whose ancestry contains excluded private
files or personal home paths. This supplements, rather than replaces, secret
scanning and review.
