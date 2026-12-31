# Kiteford’s Blood engine

Kiteford runs one [Blood](https://github.com/anomalyco/blood) program in four places. The target is freestanding WebAssembly, `wasm32-unknown-unknown`. This lets the same compiled logic run in a browser, on the desktop and inside the local server and CLI. The Mac app can run on macOS 14 without installing the newer compiler toolchain.

## Build

Use [Blood 0.0.25](https://github.com/anomalyco/blood/releases/tag/v0.0.25) with the standard library shipped with that release. On an Apple silicon build machine, use macOS 15 or newer, the Apple Command Line Tools and Homebrew LLVM and LLD.

```sh
brew install llvm lld
npm run blood:check
npm run blood:test
npm run blood:build
```

These commands run from the root of the checkout. `scripts/blood.mjs` looks for `~/.blood/bin/blood` and then checks PATH. `BLOOD_BIN`, `BLOOD_CC` and `BLOOD_WASM_LD` allow custom locations. Xcode’s Clang alone cannot build this WebAssembly target. On a Mac with Homebrew’s default paths, the tool chooses the compiler and linker automatically.

The normal app build compiles Blood first. The output in `blood/target/` and `web/.blood/` is generated locally and ignored by Git. The compiler is only needed to build from source.

## Where behavior lives

| Area | Blood source |
| --- | --- |
| Startup arguments, restarts, server ownership and menu keys | [desktop](src/desktop.blood), [cli](src/cli.blood) |
| Private daemon discovery, provider readiness and opt-in plugins | [runtime](src/runtime.blood), [providers](src/providers.blood), [extensions](src/extensions.blood) |
| HTTP request routing, command policy and invalidation | [router](src/router.blood), [commands](src/commands.blood) |
| Selection, navigation and the active page | [application](src/application.blood), [navigation](src/navigation.blood), [palette](src/palette.blood) |
| Agent state, crew grouping, the inbox, unread replies and notifications | [fleet](src/fleet.blood), [crew](src/crew.blood), [attention](src/attention.blood) |
| Bots, workers, subagents and project scope | [bots](src/bots.blood), [ancestry](src/ancestry.blood), [archive](src/archive.blood), [projects](src/projects.blood), [workspaces](src/workspaces.blood) |
| Host order, thread moves, new agents and queued delivery | [hosts](src/hosts.blood), [dispatch](src/dispatch.blood), [delivery](src/delivery.blood) |
| Question cards, inline answers and approval decisions | [questions](src/questions.blood) |
| Live updates, revision tracking and history | [live](src/live.blood), [history](src/history.blood) |
| Streamed text, reports and legacy agent logs | [transcript](src/transcript.blood), [logs](src/logs.blood) |
| Pane layout, stored layouts, tab actions and geometry | [layout](src/layout.blood), [workbench](src/workbench.blood) |
| File conflicts, reverse patches, diffs, Quick Open and Blood highlighting | [files](src/files.blood), [diff](src/diff.blood), [search](src/search.blood), [highlight](src/highlight.blood) |
| Terminal replay, font controls, prompt recognition, query filtering and overlays | [terminal](src/terminal.blood), [vt](src/vt.blood) |
| Pull request matching, merge eligibility, checks and notifications | [associations](src/associations.blood), [review](src/review.blood), [checks](src/checks.blood), [activity](src/activity.blood) |

## Host boundaries

The browser uses React for the interface, CodeMirror for editing and the browser’s own APIs for input, storage and accessibility. The Node host owns the HTTP server, sockets, filesystem, credential files and official Paseo SDK. Swift owns AppKit, WKWebView, SwiftTerm, window focus, screen recording and Sparkle. Plugins run through the public Paseo plugin SDK on their daemon.

- The native launch path goes through [DesktopLaunch.swift](../native/Sources/PaseoCommandNative/DesktopLaunch.swift). [BloodEngine.swift](../native/Sources/PaseoCommandNative/BloodEngine.swift) runs the signed resource `Contents/Resources/blood/engine.wasm` in a private JavaScriptCore context. It has no page object or application bridge.
- [bridge.ts](../web/src/engine/bridge.ts) loads the module in the UI and server. It is included in both compiled distributions. There is no runtime download or compiler dependency. The build rejects a module with any host imports.
- The host passes values into a function and receives a new value. Inputs and outputs occupy distinct regions in linear memory. The bytes are copied out before release. A call can grow memory, so the host reacquires its view after allocation and execution. A trap retires that instance.
- The engine returns positions or IDs when the host needs to preserve object identity. For example, a split keeps the editor’s DOM nodes, native surface and scroll position intact. Message delivery decisions use state and message IDs. The actual send runs in the SDK host.

## Add an operation

1. Define the input in Blood with `@derive(std.Json, std.JsonSchema)`. Add a pure function and tests in the same namespace.
2. Export a `kf_…` function using the signatures in [bridge.blood](src/bridge.blood). For a structured call, register the same input type in [contracts.blood](src/contracts.blood).
3. Run `npm run blood:build`. The build-time native executable emits JSON Schema. The generated C header supplies scalar signatures. The build checks both against the WebAssembly exports and generates typed request bindings in `web/.blood/engine.ts`.
4. Adapt the returned value to the host UI or SDK operation. Check both the pure decision and the integration. The native-only `kn_vt_…` calls use the binary frame format documented in [vt.blood](src/vt.blood).

For a structured function, a positive result is the number of UTF-8 bytes written. Zero rejects a request. A negative result asks the caller for the absolute number of bytes and a retry. Structured operations are safe to repeat.

## Verify the app

Run `npm run check` and `npm run app:e2e` in a built checkout. In a separate Paseo worktree, run `npm run app:update` followed by `npm run native:smoke`. The smoke test uses disposable storage, a loopback port of its own, a real web view and SwiftTerm, and an in-memory fake network. It refuses to launch the main checkout’s app. Test daemon mutations only on fakes.
