import { lstat, mkdir, realpath, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { runtimePlan } from "../.blood/engine";
import { cliEnv } from "./api/cli";
import { errorCode } from "./errors";
import { run } from "./proc";

type Phase = "checking" | "starting" | "running" | "failed";
type Stage = "discover" | "private" | "observe" | "verify";
type Decision =
  | { action: "prepare" | "connect"; target: string }
  | { action: "socket" }
  | { action: "start"; args: string[] }
  | { action: "wait"; delay: number }
  | { action: "refuse"; message: string };
type Invoke = (args: string[], home?: string) => Promise<string>;

export function bundledProcess(cli: string, env = process.env): Invoke {
  return async (args, home) => {
    const child = cliEnv(env);
    // A managed invocation always names its own local home. Never inherit
    // the identity, host or launch overrides of an agent that built the app.
    for (const key of ["PASEO_HOST", "PASEO_HOME", "PASEO_LISTEN", "PASEO_RELAY_ENABLED",
      "PASEO_DESKTOP_MANAGED", "PASEO_COMMAND_DAEMON", "NODE_OPTIONS", "NODE_PATH"])
      delete child[key];
    if (home) child.PASEO_HOME = home;
    const result = await run(cli, args, {
      timeout: args[0] === "status" ? 8000 : 50000,
      maxBuffer: 512 * 1024,
      env: child,
    }).result;
    return result.stdout;
  };
}

async function privateHome(path: string, listen: string) {
  await mkdir(path, { recursive: true, mode: 0o700 });
  // Port zero lets the daemon choose an unused loopback port. Never edit an
  // existing configuration, including one the user has since customized.
  try {
    await writeFile(join(path, "config.json"),
      JSON.stringify({ daemon: { listen, relay: { enabled: false } } }) + "\n",
      { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (errorCode(error) !== "EEXIST") throw error;
  }
}

/** Only a status response for the app's own home can name the local IPC
 * socket. The directory and endpoint must be private to the current user.
 * An invalid published endpoint is never silently downgraded to TCP. */
async function privateSocket(home: string, reported: unknown, endpoint: unknown) {
  if (typeof endpoint !== "string" || !isAbsolute(endpoint) || endpoint !== resolve(endpoint) ||
      /[\0\r\n#?]/.test(endpoint) || typeof reported !== "string" || !isAbsolute(reported) ||
      await realpath(home) !== await realpath(reported)) throw new Error("Invalid private endpoint");
  const [folder, socket] = await Promise.all([lstat(dirname(endpoint)), lstat(endpoint)]);
  const uid = process.getuid?.();
  if (!folder.isDirectory() || folder.uid !== uid || (folder.mode & 0o777) !== 0o700 ||
      !socket.isSocket() || socket.uid !== uid || (socket.mode & 0o777) !== 0o600)
    throw new Error("Invalid private endpoint");
  return endpoint;
}

class Unavailable extends Error {}

/** Only installed when the app's own CLI is the fallback. The app never stops
 * a daemon: terminals and in-flight work survive window and app restarts. */
export class BundledDaemon {
  private pending?: Promise<string>;
  private phase: Phase = "checking";
  private managed = false;
  private readonly lifetime = new AbortController();
  private readonly home: string;
  private message?: string;
  private generation = 0;
  constructor(data: string, private invoke: Invoke) {
    this.home = join(data, "daemon");
  }

  get status() {
    return { phase: this.phase, managed: this.managed, ...(this.message ? { message: this.message } : {}) };
  }
  close() { this.lifetime.abort(); }

  /** Called once at app launch and on explicit Retry. Concurrent requests
   * join the same attempt. Read-only probes never trigger a new launch. */
  start(): Promise<string> {
    if (this.pending) return this.pending;
    this.message = undefined;
    this.phase = "checking";
    this.generation++;
    return this.pending = this.attempt(true).finally(() => { this.pending = undefined; });
  }

  target() {
    return this.pending ?? this.attempt(false);
  }

  private async attempt(launch: boolean) {
    const revision = this.generation;
    try {
      const target = await this.discover(launch, revision);
      this.lifetime.signal.throwIfAborted();
      if (revision !== this.generation) throw new Error("Superseded");
      this.phase = "running";
      this.message = undefined;
      return target;
    } catch (error) {
      if (revision === this.generation) {
        this.phase = "failed";
        // Never pass a CLI error, filesystem path or server log to the UI.
        this.message = error instanceof Unavailable ? error.message : undefined;
      }
      throw new Error(launch ? "Could not start the local daemon. Check the daemon log, then retry." : "The local daemon is offline.");
    }
  }

  private async discover(launch: boolean, revision: number): Promise<string> {
    const { signal } = this.lifetime;
    signal.throwIfAborted();
    if (launch) {
      this.managed = await stat(join(this.home, "config.json")).then(s => s.isFile(), error => {
        if (errorCode(error) === "ENOENT") return false;
        throw error;
      });
    }
    let stage: Stage = !launch ? "observe" : this.managed ? "private" : "discover";
    let waits = 0;
    for (;;) {
      signal.throwIfAborted();
      const raw = await this.invoke(["status", "--json"], this.managed ? this.home : undefined);
      signal.throwIfAborted();
      if (revision !== this.generation) throw new Error("Superseded");
      const result = JSON.parse(raw);
      const decision = runtimePlan<Decision>({
        stage, managed: this.managed, waits,
        state: typeof result.localDaemon === "string" ? result.localDaemon : "",
        listen: typeof result.listen === "string" ? result.listen : "",
        configured: typeof result.configuredListen === "string" ? result.configuredListen : "",
        stopped: result.pid === null && result.listen === null,
        desktop: result.desktopManaged !== false,
        hasPid: Number.isSafeInteger(result.pid) && result.pid > 1,
        hasEndpoint: result.ownerEndpoint != null,
      });
      switch (decision.action) {
        case "refuse": throw new Unavailable(decision.message);
        case "connect": return decision.target;
        case "socket": return privateSocket(this.home, result.home, result.ownerEndpoint);
        case "prepare":
          await privateHome(this.home, decision.target);
          this.managed = true;
          stage = "private";
          break;
        case "start":
          this.phase = "starting";
          await this.invoke(decision.args, this.home);
          stage = "verify";
          break;
        case "wait":
          stage = "verify";
          this.phase = "starting";
          waits++;
          await pause(decision.delay, undefined, { signal });
          break;
      }
    }
  }
}
