import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { extensionPlan, type ExtensionAction, type ExtensionSettings } from "../src/engine/extensions";
import { timed, type DaemonClient } from "./api/hosts";
import { allowedOrigin, bodyOf, replier } from "./api/http";
import { daemon, loopbackTarget } from "./daemon";
import { forwarded } from "./tailnet";
import type { BundledDaemon } from "./runtime";

// Only the fixed catalog in the application bundle is addressable. In
// particular a browser cannot supply a path, package, Git URL or host.
const root = fileURLToPath(new URL("../daemon/extensions/", import.meta.url));
export type ExtensionClient = Pick<DaemonClient,
  "listPlugins" | "installDirectoryPlugin" |
  "enablePlugin" | "disablePlugin" | "reloadPlugin"
> & {
  getDaemonConfig(): Promise<{ config: { pluginsEnabled?: boolean } }>;
  patchDaemonConfig(patch: { pluginsEnabled: boolean }): Promise<{ config: { pluginsEnabled?: boolean } }>;
};
const timeout = 15000;
class Conflict extends Error {}
const changed = () => new Conflict("Plugin settings changed. Refresh and review the current settings.");

export async function inspect(client: ExtensionClient): Promise<ExtensionSettings> {
  const [host, entries] = await Promise.all([
    timed(client.getDaemonConfig(), timeout, client),
    timed(client.listPlugins(), timeout, client),
  ]);
  return extensionPlan({
    enabled: host.config.pluginsEnabled === true,
    entries: entries.map(p => ({
      id: p.id,
      bundled: p.source !== "git" && !p.npm && p.path === join(root, p.id) &&
        (!p.installation || p.installation.identity.kind === "directory" && p.installation.identity.path === p.path),
      enabled: p.enabled, required: p.required === true, status: p.status,
    })),
  });
}

export async function applyExtension(client: ExtensionClient, request: Record<string, unknown>) {
  const { id, action, allowHost, confirmed } = request;
  if (confirmed !== true || typeof id !== "string" || typeof allowHost !== "boolean" ||
      typeof action !== "string" || Object.keys(request).length !== 4)
    throw new Conflict("Confirm the change in Local daemon settings.");
  const before = await inspect(client);
  if (action === "turn-off") {
    if (!before.canDisable || id !== "" || allowHost) throw changed();
    await client.patchDaemonConfig({ pluginsEnabled: false });
    const state = await inspect(client);
    if (state.enabled) throw changed();
    return state;
  }
  const item = before.items.find(row => row.id === id);
  if (!item?.actions.includes(action as ExtensionAction)) throw changed();
  const first = action !== "disable" && !before.enabled;
  if (first !== allowHost) throw changed();
  if (first) {
    const host = await client.patchDaemonConfig({ pluginsEnabled: true });
    if (host.config.pluginsEnabled !== true) throw changed();
  }
  // The SDK serializes starts with any preceding global switch. Recheck
  // everything against the daemon after changing it, including a failed start.
  switch (action) {
    case "install": await client.installDirectoryPlugin(join(root, item.id), item.id); break;
    case "enable": await client.enablePlugin(item.id); break;
    case "disable": await client.disablePlugin(item.id); break;
    case "reload": await client.reloadPlugin(item.id); break;
    case "resume": await client.enablePlugin(item.id); break;
    default: throw changed();
  }
  const after = await inspect(client);
  const expected = action === "disable" ? "disabled" : "running";
  if (after.items.find(i => i.id === item.id)?.state !== expected)
    throw new Conflict("The daemon did not complete the change. Refresh to check its status.");
  return after;
}

export function bundledExtensions(runtime: BundledDaemon, shuttingDown: () => boolean) {
  let busy = false;
  return async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    const respond = replier(res);
    const write = req.method === "POST";
    const origin = allowedOrigin(req);
    if (forwarded(req.headers) || !origin || (req.method !== "GET" && !write) ||
        (write && (req.headers.origin !== origin || req.headers["content-type"] !== "application/json")))
      return respond(403, { error: "Use the app on this Mac to manage plugins." });
    const authorized = () => !shuttingDown() && runtime.status.managed && runtime.status.phase === "running";
    if (!authorized()) return respond(409, { error: "Only Kiteford’s private daemon can be managed here." });
    if (busy) return respond(409, { error: "A change is already in progress." });
    let locked = false;
    try {
      const change = write ? await bodyOf(req, 1024) : undefined;
      if (busy || !authorized()) throw changed();
      if (write) locked = busy = true;
      const target = loopbackTarget(await runtime.target());
      const client = await daemon(target, authorized);
      if (!authorized()) throw changed();
      respond(200, change ? await applyExtension(client, change) : await inspect(client));
    } catch (error) {
      // SDK failures can contain paths, exception stacks and process output.
      respond(error instanceof Conflict ? 409 : 503, {
        error: error instanceof Conflict ? error.message :
          write ? "The change could not be verified. Refresh to see which plugins are running." :
          "The local daemon isn’t answering. Try again when it’s online.",
      });
    } finally {
      if (locked) busy = false;
    }
  };
}
