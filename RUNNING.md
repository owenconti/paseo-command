# Run Kiteford in a browser

The Mac app includes a server. If you have the release app running on this Mac, open [the local interface](http://127.0.0.1:4310/). The Dev app uses [port 4321](http://127.0.0.1:4321/). Native terminal, browser and capture controls belong to the Mac app.

## Preview a checkout

A browser preview needs the [build tools](README.md#build-from-source). The checkout uses a running Paseo daemon selected by your CLI or an explicit `PASEO_COMMAND_DAEMON` loopback address. The app-private daemon belongs to the packaged Mac build.

For a sample fleet that cannot reach a daemon, use the mock server.

```sh
npm --prefix web ci
npm run app:build
npm run native:mock -- --fleet dungeon --talk --port 4331
```

Open [the sample workspace](http://127.0.0.1:4331/). Stop it with Control-C. For a Vite development server with the local API, run `npm run app:dev -- --port 4311`. Changes to Blood source require `npm run blood:build`.

## Detached preview

From a terminal in this checkout, run the following commands to keep serving the compiled UI after closing the terminal.

```sh
npm run app:build
npm run app:start -- --port 4311
npm run app:status
```

The preview prints its URL, process ID and log path. Open [port 4311](http://127.0.0.1:4311/). It only binds to loopback. It has no network login. Keep it off shared hosting, proxies, tunnels and port forwards. To access the release app from another device, use its own **Settings → Tailscale** controls.

`npm run app:build` replaces the browser assets without restarting the server. Reload the browser to see the new interface. Run `npm run app:refresh` to pick up changes to server code, the Blood engine, the Vite configuration or dependencies. The launcher keeps its saved port and leaves unrelated processes alone. `npm run app:stop` stops its own preview.

A detached preview does not start again after reboot. For the packaged per-user service on a Mac, see [Headless mode](README.md#headless-mode).
