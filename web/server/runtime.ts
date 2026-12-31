import { mkdir, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { runtimePlan } from "../.blood/engine";
import { cliEnv } from "./api/cli";
import { errorCode } from "./errors";
import { run } from "./proc";

type Phase = "checking" | "starting" | "running" | "failed";
type Decision = "prepare" | "start" | "connect" | "unavailable";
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

async function privateHome(path: string) {
  await mkdir(path, { recursive: true, mode: 0o700 });
  // Port zero lets the daemon choose an unused loopback port. Never edit an
  // existing configuration, including one the user has since customized.
  try {
    await writeFile(join(path, "config.json"),
      JSON.stringify({ daemon: { listen: "127.0.0.1:0", relay: { enabled: false } } }) + "\n",
      { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (errorCode(error) !== "EEXIST") throw error;
  }
}

/** Only installed when the app's own CLI is the fallback. The app never stops
 * a daemon: terminals and in-flight work survive window and app restarts. */
export class BundledDaemon {
  private pending?: Promise<string>;
  private phase: Phase = "checking";
  private managed = false;
  private closed = false;
  private readonly home: string;
  constructor(data: string, private invoke: Invoke) {
    this.home = join(data, "daemon");
  }

  get status() {
    return { phase: this.phase, managed: this.managed };
  }
  close() { this.closed = true; }

  /** Called once at app launch and on explicit Retry. Concurrent requests
   * join the same attempt. Read-only probes never trigger a new launch. */
  start(): Promise<string> {
    return this.pending ??= this.discover().then(
      target => { this.phase = "running"; return target; },
      () => {
        this.phase = "failed";
        throw new Error("Could not start the local daemon. Check the daemon log, then retry.");
      },
    ).finally(() => { this.pending = undefined; });
  }

  async target() {
    if (this.pending) return this.pending;
    const probe = await this.probe(true);
    if (probe.plan !== "connect") {
      this.phase = "failed";
      throw new Error("The local daemon is offline.");
    }
    this.phase = "running";
    return probe.listen;
  }

  private async probe(verifying: boolean) {
    if (this.closed) throw new Error("Shutting down");
    const raw = await this.invoke(["status", "--json"], this.managed ? this.home : undefined);
    const result = JSON.parse(raw);
    const listen = typeof result.listen === "string" ? result.listen : "";
    const plan = runtimePlan<Decision>({
      managed: this.managed, verifying,
      state: typeof result.localDaemon === "string" ? result.localDaemon : "",
      listen,
      configured: typeof result.configuredListen === "string" ? result.configuredListen : "",
      stopped: result.pid === null && result.listen === null,
      desktop: result.desktopManaged !== false,
    });
    return { plan, listen };
  }

  private async discover() {
    this.phase = "checking";
    // Reopen this app's daemon if set up before. Otherwise give a running
    // standard installation first refusal, even without a CLI on PATH.
    this.managed = await stat(join(this.home, "config.json")).then(s => s.isFile(), error => {
      if (errorCode(error) === "ENOENT") return false;
      throw error;
    });
    let probe = await this.probe(false);
    if (probe.plan === "prepare" && !this.closed) {
      await privateHome(this.home);
      this.managed = true;
      probe = await this.probe(false);
    }
    if (probe.plan === "start" && this.managed && !this.closed) {
      this.phase = "starting";
      await this.invoke(["daemon", "start", "--timeout", "45"], this.home);
      // Startup's own text isn't a connection. Rediscover the actual bound port.
      probe = await this.probe(true);
    }
    if (probe.plan !== "connect" || this.closed) throw new Error("Daemon unavailable");
    return probe.listen;
  }
}
