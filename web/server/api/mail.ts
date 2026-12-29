import { existsSync } from "node:fs";
import { join } from "node:path";
import type { IncomingMessage } from "node:http";
import { Mailbox } from "../../../plugins/bot-mail/server/mailbox";
import { context, type ContextApi } from "../../../plugins/bot-mail/server/context";
import { readProfile } from "../../../plugins/bot-mail/server/profile";
import { Delivery, matches, type Connect } from "../../../plugins/bot-mail/server/delivery";
import { request, type Address, type Change, type Request, type Ticket } from "../../../plugins/bot-mail/shared/mail";
import { dataDir } from "../subagentArchive";
import { readSettings, writeSettings } from "../settings";
import { savedPersonality } from "../botMemory";
import { bodyOf, type Reply } from "./http";
import { hostRegistry, resolveHost, sdk, timed, type DaemonClient } from "./hosts";
import { errorText } from "../wire";

// The app owns these pooled clients. The shared reader only disposes clients
// opened by the daemon plugin. Archived agents come from fetchAgents on both.
function mailApi(client: DaemonClient, host?: string): ContextApi {
  return {
    invokePluginRpc: (plugin, method, input) => client.invokePluginRpc(plugin, method, input),
    savedPersonality: (botId) => savedPersonality(botId, host),
    agents: {
      list: (options) => client.fetchAgents(options),
      ref: (id) => ({
        timeline: {
          refetch: ({ timeoutMs, ...options }) => client.fetchAgentTimeline(id, { ...options, timeout: timeoutMs }),
        },
      }),
    },
    workspaces: { list: (options) => client.fetchWorkspaces(options) },
  };
}

const hosts = {
  async list() {
    // Command's registry includes the local daemon and omits disabled registrations.
    const registry = await hostRegistry();
    return { hosts: registry.hosts.map((h) => ({ ...h, enabled: true })) };
  },
  async client(id: string) {
    const remote = await resolveHost(id);
    return mailApi(await sdk(remote), remote?.serverId);
  },
};

/** Fallback for installations without the standalone daemon plugin. The same
 * queue and worker run in the app server, and resume on its next start. */
const connect: Connect = async (serverId, ticket) => {
  const remote = await resolveHost(serverId, "write");
  const client = await sdk(remote);
  const api = mailApi(client, remote?.serverId);
  let remoteUrl: string | null | undefined;
  return {
    fetch: async (id) => {
      const row = await timed(client.fetchAgent(id));
      if (id === ticket.target.thread) remoteUrl = row?.project?.checkout?.remoteUrl;
      return row?.agent;
    },
    start: async (input) => {
      const agent = await timed(
        client.createAgent({
          workspaceId: input.workspaceId,
          cwd: input.cwd,
          provider: input.provider,
          model: input.model,
          modeId: input.modeId,
          providerOptions: input.options,
          systemPrompt: input.systemPrompt,
          initialPrompt: input.prompt,
          title: "Bot inbox question",
          background: true,
          idempotencyKey: input.idempotencyKey,
          labels: input.labels,
          mcpServers: {},
          toolPolicy: { preapproved: [] },
        }),
        30000,
      );
      return agent.id;
    },
    result: (id) => timed(client.waitForFinish(id, 1000), 5000),
    cancel: (id) => timed(client.cancelAgent(id)),
    archive: (id) => timed(client.archiveAgent(id)),
    context: (address, question) =>
      context(
        { host: { id: serverId, label: remote?.label ?? serverId }, paseo: { ...api, hosts } },
        api,
        address,
        question,
        ticket.source,
        undefined,
        remoteUrl,
      ),
  };
};

let current: Promise<{ box: Mailbox; delivery: Delivery; timer: ReturnType<typeof setInterval> }> | undefined;
function embedded() {
  if (!current)
    current = import("node:sqlite")
      .then(({ DatabaseSync }) => {
        const box = new Mailbox(DatabaseSync, dataDir());
        const delivery = new Delivery(box, connect);
        const timer = setInterval(
          () => void delivery.tick().catch(() => console.error("Could not process bot mail.")),
          2000,
        );
        timer.unref();
        return { box, delivery, timer };
      })
      .catch((error) => {
        current = undefined;
        throw error;
      });
  return current;
}
export function startMail() {
  if (existsSync(join(dataDir(), "bot-mail.sqlite")))
    void embedded().catch(() => console.error("Bot inbox is unavailable."));
}
export async function stopMail() {
  const active = current;
  current = undefined;
  if (!active) return;
  const { timer, box, delivery } = await active;
  clearInterval(timer);
  delivery.stop();
  box.close();
}

export async function deliverMail() {
  await (await embedded()).delivery.tick();
}

async function plugin(host: string, body: unknown) {
  const client = await sdk(await resolveHost(host, "write"));
  const response = (await timed(client.invokePluginRpc("bot-mail", "mail.v1", body), 8000)) as {
    version?: number;
    tickets?: Ticket[];
  };
  if (response?.version !== 1 || !Array.isArray(response.tickets)) throw Error("Bot inbox plugin unavailable");
  // A missing or newer plugin must never substitute arbitrary control data
  // for a real ticket or take down the conversation rendering its answer.
  for (const t of response.tickets) {
    if (
      !t ||
      typeof t.id !== "string" ||
      typeof t.state !== "string" ||
      !Number.isInteger(t.revision) ||
      !Array.isArray(t.trace) ||
      !t.trace.every((step) => step && Number.isFinite(step.at) && typeof step.state === "string") ||
      (t.answer !== undefined && typeof t.answer !== "string") ||
      (t.reason !== undefined && typeof t.reason !== "string") ||
      !Number.isFinite(t.created) ||
      !Number.isFinite(t.expires)
    )
      throw Error("Invalid bot inbox reply");
    request({ root: t.root, source: t.source, targets: [t.target], question: t.question, after: t.after });
  }
  return response.tickets;
}

// The 0.23 plugin API has no cross-plugin RPC. Read on the recipient's daemon
// via Command's authenticated client and pass only the selected, redacted notes
// to the configured broker. A slow or missing plugin must not block admission.
async function profiles(targets: Address[], question: string) {
  async function forTarget(target: Address) {
    const remote = await resolveHost(target.host);
    const client = await sdk(remote);
    if (!target.bot || !matches(target, (await client.fetchAgent(target.thread))?.agent)) return;
    const profile = await readProfile(mailApi(client, remote?.serverId), target.bot, question);
    if (profile) return { host: target.host, thread: target.thread, profile };
  }
  const rows = await Promise.all(targets.map((target) => timed(forTarget(target), 3000).catch(() => undefined)));
  return rows.filter((row) => !!row);
}

async function approvalProfiles(broker: string, change: Change) {
  if (change.action !== "approve" && change.action !== "resume") return;
  const tickets = await timed(plugin(broker, { op: "list" }), 2500).catch(() => []);
  const ticket = tickets.find((t) => t.id === change.id && t.revision === change.revision);
  return ticket && profiles([ticket.target], ticket.question);
}

/** The configured broker is sticky. Never replay an uncertain write at a
 * different broker. Existing on-device mail remains readable after opt-in. */
export async function mailRoute(req: IncomingMessage, url: URL, reply: Reply) {
  try {
    if (url.search) throw Error("Unexpected parameters");
    if (req.method !== "GET" && req.method !== "POST") return reply(405, { error: "Method not allowed" });
    const settings = readSettings();
    if (!settings) throw Error("Cannot read inbox settings");
    const configured = typeof settings.botMailHost === "string" ? settings.botMailHost : "";
    const body = req.method === "POST" ? await bodyOf(req, 52000) : undefined;
    if (body && !req.headers["content-type"]?.startsWith("application/json"))
      return reply(415, { error: "JSON required" });
    const { box, delivery } = await embedded();
    let remote: Ticket[] = [];
    const broker = configured;
    let unavailable = false;
    if (body) {
      const op = body.op;
      if (op === "configure") {
        if (body.broker !== configured || typeof body.next !== "string")
          throw Error("Refresh the inbox before changing hosts.");
        if (body.next) {
          try {
            await plugin(body.next, { op: "list" });
          } catch {
            throw Error("This host needs the Bot inbox plugin running on Paseo 0.23 or newer. No settings changed.");
          }
        }
        if ((readSettings()?.botMailHost ?? "") !== configured) throw Error("Inbox host changed. Please try again.");
        writeSettings({ botMailHost: body.next });
        return reply(200, { ok: true });
      }
      if (op !== "ask" && op !== "change") throw Error("Invalid inbox operation");
      if (typeof body.broker !== "string" || (body.broker !== configured && (body.broker !== "" || op !== "change")))
        throw Error("The inbox host changed. Refresh before sending.");
      if (op === "ask") {
        const ask = request(body.request as Request);
        const registry = await hostRegistry();
        for (const a of [ask.source, ...ask.targets]) {
          if (!registry.hosts.some((h) => h.serverId === a.host)) throw Error("Unknown bot host");
        }
        if (broker) await plugin(broker, { op, request: ask, profiles: await profiles(ask.targets, ask.question) });
        else box.ask(ask);
      } else {
        const change = body.change as Change;
        if (!change || typeof change.id !== "string" || !Number.isInteger(change.revision))
          throw Error("Invalid inbox action");
        if (body.broker)
          await plugin(body.broker, { op, change, profiles: await approvalProfiles(body.broker, change) });
        else box.change(change);
      }
      if (!body.broker) delivery.wake();
      return reply(200, { ok: true });
    }
    if (broker) {
      try {
        remote = await plugin(broker, { op: "list" });
      } catch {
        unavailable = true;
      }
    }
    return reply(200, {
      broker,
      unavailable,
      tickets: [...box.list().map((t) => ({ ...t, broker: "" })), ...remote.map((t) => ({ ...t, broker }))].sort(
        (a, b) => b.created - a.created,
      ),
    });
  } catch (error) {
    return reply(400, { error: errorText(error) });
  }
}
