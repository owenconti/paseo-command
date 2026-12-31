/** Standalone app helper. No Vite or globally installed Node is required. */
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { access, mkdir, readFile, realpath, stat } from "node:fs/promises";
import { constants, realpathSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { homedir } from "node:os";
import {
  resolve,
  sep,
  extname,
  isAbsolute,
  dirname,
  join,
  delimiter,
} from "node:path";
import { fileURLToPath } from "node:url";
import { attachApiServer } from "./api";
import { useBundledDaemon } from "./api/hosts";
import { bundledExtensions } from "./bundledExtensions";
import { BundledDaemon, bundledProcess } from "./runtime";
import { connector } from "./daemon";
import { forwarded, startTailnet, tailnetOrigin } from "./tailnet";
import { errorCode } from "./errors";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".woff2": "font/woff2",
  ".wav": "audio/wav",
  ".ico": "image/x-icon",
};
export function isNativeEntrypoint(moduleURL: string, entry = process.argv[1]) {
  try {
    return (
      !!entry &&
      realpathSync(fileURLToPath(moduleURL)) === realpathSync(resolve(entry))
    );
  } catch {
    return false;
  }
}
/** Finder does not inherit terminal PATH. Discover only executable CLI wrappers;
 * Paseo's installed wrapper supplies its own runtime and daemon discovery. */
export async function resolveNativeCli(
  options: {
    env?: NodeJS.ProcessEnv;
    home?: string;
    applicationDirs?: string[];
    bundledCli?: string;
    preferBundled?: boolean;
  } = {},
) {
  const env = options.env ?? process.env;
  if (env.PASEO_COMMAND_CLI) return env.PASEO_COMMAND_CLI;
  const home = options.home ?? homedir();
  const applications = options.applicationDirs ?? [
    join(home, "Applications"),
    "/Applications",
  ];
  const fallback = options.bundledCli ? [options.bundledCli] : [];
  const candidates = [
    ...(options.preferBundled ? fallback : []),
    ...applications.map((directory) =>
      join(directory, "Paseo.app/Contents/Resources/bin/paseo"),
    ),
    join(home, ".local/bin/paseo"),
    ...(env.PATH ?? "")
      .split(delimiter)
      .filter((directory) => isAbsolute(directory))
      .map((directory) => join(directory, "paseo")),
    ...fallback,
  ];
  for (const candidate of new Set(candidates)) {
    try {
      await access(candidate, constants.X_OK);
      if ((await stat(candidate)).isFile()) return candidate;
    } catch {
      /* Not installed here, or a dangling/non-executable wrapper. */
    }
  }
  throw new Error(
    "The bundled daemon is missing. Reinstall Kiteford or set PASEO_COMMAND_CLI to an existing Paseo executable.",
  );
}

/** A copyable shell command. The bundle folder can contain spaces and
 * apostrophes. The CLI itself resolves the private home for this flavour. */
export function localStatusCommand(path: string) {
  return "'" + path.replaceAll("'", "'\\''") + "' cli status --json";
}

export function validateNativeConfig(env = process.env) {
  // The checkout is optional: a packaged app has none.
  const checkout = env.PASEO_COMMAND_CHECKOUT || undefined;
  const data = env.PASEO_COMMAND_DATA;
  if (!data || !isAbsolute(data))
    throw new Error("Native helper requires an absolute PASEO_COMMAND_DATA path.");
  if (checkout && !isAbsolute(checkout))
    throw new Error("PASEO_COMMAND_CHECKOUT must be an absolute path.");
  const port = Number(env.PASEO_NATIVE_PORT ?? 4310);
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    throw new Error("Invalid native helper port.");
  // Headless (`paseo-command install`, server/headless.ts): a launchd service with no app to follow.
  const headless = env.PASEO_NATIVE_HEADLESS === "1";
  const ownerPid = headless ? 0 : Number(env.PASEO_NATIVE_OWNER_PID ?? process.ppid);
  if (
    !headless &&
    (!Number.isSafeInteger(ownerPid) || ownerPid <= 1 || ownerPid === process.pid)
  )
    throw new Error("Invalid owning app PID.");
  return {
    checkout,
    data,
    port,
    ownerPid,
    headless,
    ui: resolve(
      env.PASEO_NATIVE_UI ?? fileURLToPath(new URL("../ui", import.meta.url)),
    ),
    version: env.PASEO_COMMAND_VERSION || "dev",
  };
}
export async function startNativeHelper(
  config = validateNativeConfig(),
  options: {
    connect?: typeof connector.create;
    /** Tests use a fake CLI and daemon. */
    runtime?: BundledDaemon;
  } = {},
) {
  const bundledCli = fileURLToPath(new URL("../bin/paseo", import.meta.url));
  const explicit = !!(process.env.PASEO_COMMAND_CLI || process.env.PASEO_COMMAND_DAEMON ||
    process.env.PASEO_HOME || process.env.PASEO_HOST);
  // Keep an existing standalone installation attached to its conversations
  // if the desktop app is installed later. Explicit overrides always win.
  const preferBundled = !explicit && await stat(join(config.data, "daemon/config.json")).then(
    value => value.isFile(), () => false,
  );
  const cli = await resolveNativeCli({ bundledCli, preferBundled });
  const runtime = options.runtime ?? (!explicit && cli === bundledCli
    ? new BundledDaemon(config.data, bundledProcess(cli))
    : undefined);
  if (config.checkout) await stat(config.checkout);
  await mkdir(config.data, { recursive: true });
  if (!(await stat(join(config.ui, "index.html"))).isFile())
    throw new Error("Packaged UI index is missing.");
  process.chdir(config.data);
  process.env.PASEO_COMMAND_CLI = cli;
  if (config.checkout) process.env.PASEO_COMMAND_REPO = config.checkout;
  process.env.PASEO_COMMAND_DATA = config.data;
  process.env.PATH = `${dirname(process.execPath)}:${process.env.PATH ?? "/usr/bin:/bin"}`;
  let middleware: (
    req: IncomingMessage,
    res: ServerResponse,
    next: () => void,
  ) => void = (_req, _res, next) => next();
  let closing: Promise<void> | undefined;
  let watchdog: ReturnType<typeof setInterval> | undefined;
  const extensions = runtime && bundledExtensions(runtime, () => !!closing);
  const http = createServer((req, res) => {
    // Through Tailscale's proxy (your own login, while it's on: tailnet.ts), else this Mac's loopback only.
    const viaTailnet = forwarded(req.headers);
    const origin = viaTailnet ? tailnetOrigin(req.headers) : `http://${req.headers.host}`;
    if (
      !origin ||
      (!viaTailnet && !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host ?? "")) ||
      (req.headers.origin && req.headers.origin !== origin)
    ) {
      res.writeHead(403);
      res.end("Local same-origin access only");
      return;
    }
    if (req.url === "/__native/extensions") {
      if (extensions) void extensions(req, res);
      else { res.writeHead(404); res.end(); }
      return;
    }
    if (req.url === "/__native/runtime" && runtime) {
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Cache-Control", "no-store");
      const local = !viaTailnet && req.headers["sec-fetch-site"] !== "cross-site";
      if (req.method === "POST" && local && req.headers.origin === origin &&
          req.headers["content-type"] === "application/json" && !closing) {
        useBundledDaemon(runtime);
        void runtime.start().catch(() => {});
      } else if (req.method !== "GET") {
        res.writeHead(403);
        res.end();
        return;
      }
      const command = local && runtime.status.managed
        ? localStatusCommand(join(dirname(bundledCli), "kiteford")) : undefined;
      res.end(JSON.stringify({ ...runtime.status, retry: local, command }));
      return;
    }
    if (req.url === "/__native/health") {
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          ready: true,
          pid: process.pid,
          ownerPid: config.ownerPid,
          version: config.version,
          ...(config.headless ? { headless: true } : {}),
        }),
      );
      return;
    }
    middleware(req, res, () => {
      void serve(req, res).catch(() => {
        if (!res.headersSent) res.writeHead(404);
        res.end("Not found");
      });
    });
  });
  async function serve(req: IncomingMessage, res: ServerResponse) {
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405);
      res.end();
      return;
    }
    const path = decodeURIComponent(
      new URL(req.url ?? "/", "http://127.0.0.1").pathname,
    );
    const root = await realpath(config.ui);
    let file = resolve(root, `.${path}`);
    if (file !== root && !file.startsWith(root + sep))
      throw new Error("Traversal");
    if (path === "/landing/" || path === "/landing") file = resolve(root, "landing/index.html");
    else if (path.endsWith("/") || (!extname(path) && !path.startsWith("/api/")))
      file = resolve(root, "index.html");
    file = await realpath(file);
    if (!file.startsWith(root + sep)) throw new Error("Symlink escape");
    let bytes = await readFile(file);
    if (runtime && file === join(root, "index.html")) {
      bytes = Buffer.from(bytes.toString().replace("<head>", '<head><meta name="kiteford-runtime" content="bundled">'));
    }
    res.setHeader(
      "Content-Type",
      MIME[extname(file)] ?? "application/octet-stream",
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Cache-Control",
      extname(file) === ".html"
        ? "no-store"
        : "public, max-age=31536000, immutable",
    );
    res.end(req.method === "HEAD" ? undefined : bytes);
  }
  // Bind first: an origin conflict must not touch an incumbent.
  await new Promise<void>((yes, no) => {
    http.once("error", no);
    http.listen(config.port, "127.0.0.1", () => {
      http.off("error", no);
      yes();
    });
  });
  const originalConnector = connector.create;
  if (options.connect) connector.create = options.connect;
  const host = {
    httpServer: http,
    middlewares: {
      use: (fn: typeof middleware) => {
        middleware = fn;
      },
    },
  };
  if (runtime) {
    useBundledDaemon(runtime);
    void runtime.start().catch(() => {});
  }
  const cleanup = attachApiServer(host);
  const origin = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  void startTailnet((http.address() as AddressInfo).port);
  const close = () =>
    (closing ??= (async () => {
      if (watchdog) clearInterval(watchdog);
      if (runtime) {
        runtime.close();
        useBundledDaemon();
      }
      let cleanupFailure: unknown;
      try {
        await cleanup();
      } catch (error) {
        cleanupFailure = error;
      }
      http.closeIdleConnections();
      await new Promise<void>((done) => http.close(() => done()));
      if (options.connect && connector.create === options.connect)
        connector.create = originalConnector;
      if (cleanupFailure) throw cleanupFailure;
    })());
  const orphaned = () =>
    void close().then(
      () => process.exit(0),
      (error) => {
        console.error(
          JSON.stringify({ event: "shutdown-error", error: String(error) }),
        );
        process.exit(1);
      },
    );
  // Headless, launchd keeps it: there is no app to end with.
  if (config.headless) return { origin, close, http };
  const ownerWasParent = process.ppid === config.ownerPid;
  watchdog = setInterval(() => {
    if (ownerWasParent && process.ppid !== config.ownerPid) {
      orphaned();
      return;
    }
    try {
      process.kill(config.ownerPid, 0);
    } catch (error) {
      if (errorCode(error) === "ESRCH") orphaned();
    }
  }, 1000);
  watchdog.unref();
  return { origin, close, http };
}
if (isNativeEntrypoint(import.meta.url)) {
  startNativeHelper().then(
    (helper) => {
      console.log(
        JSON.stringify({
          event: "ready",
          origin: helper.origin,
          pid: process.pid,
          ownerPid: process.env.PASEO_NATIVE_HEADLESS === "1" ? 0 : Number(process.env.PASEO_NATIVE_OWNER_PID ?? process.ppid),
        }),
      );
      let exiting = false;
      for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"])
        process.on(signal, () => {
          if (exiting) return;
          exiting = true;
          const deadline = setTimeout(() => {
            console.error(JSON.stringify({ event: "shutdown-timeout" }));
            process.exit(1);
          }, 120000);
          deadline.unref();
          void helper.close().then(
            () => process.exit(0),
            (error) => {
              console.error(error);
              process.exit(1);
            },
          );
        });
    },
    (error) => {
      console.error(
        JSON.stringify({
          event: "startup-error",
          error:
            error?.code === "EADDRINUSE"
              ? "Origin already in use; close the existing app server before launching. No process was stopped."
              : String(error),
        }),
      );
      process.exitCode = 1;
    },
  );
}
