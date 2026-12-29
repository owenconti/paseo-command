import type { PluginServerContext } from "@getpaseo/plugin/server";
import type { Address } from "../shared/mail";
import { BOT, HQ, MAIL } from "./delivery";
import { budget, clean, readProfile, type Profile } from "./profile";

type Api = PluginServerContext["paseo"] & Parameters<typeof readProfile>[0];
type Server = Pick<PluginServerContext, "paseo" | "host">;
type Host = { api: Api; id: string; label: string };
const HANDOFF = "paseo-command.handoff";

// Some SDK calls have no cancellation option. Bound each source independently.
async function optional<T>(ms: number, read: () => Promise<T>): Promise<T | undefined> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      read(),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), ms);
      }),
    ]);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

async function turns(api: Api, id: string, excerpt = false) {
  const timeline = api.agents.ref(id).timeline;
  const recent: { role: string; text: string }[] = [];
  let cursor: { epoch: string; seq: number } | undefined;
  for (let page = 0; page < (excerpt ? 1 : 3); page++) {
    const result = await timeline
      .refetch({
        direction: cursor ? "before" : "tail",
        cursor,
        projection: "projected",
        limit: excerpt ? 50 : 150,
        timeoutMs: excerpt ? 350 : 600,
      })
      .catch(() => undefined);
    if (!result || result.error || result.staleCursor) break;
    for (const { item } of [...result.entries].reverse()) {
      if (item.type !== "assistant_message" && (excerpt || item.type !== "user_message")) continue;
      const text = clean(item.text, excerpt ? 320 : 2600);
      if (!text) continue;
      recent.push({ role: item.type === "assistant_message" ? "assistant" : "user", text });
      if (excerpt || recent.length === 20) return recent;
    }
    if (!result.hasOlder || !result.startCursor) break;
    cursor = result.startCursor;
  }
  return recent;
}

function repo(url?: string | null) {
  // Compare the whole owner/repository, never just a project name or machine-local path.
  return url
    ?.match(/^(?:https?:\/\/(?:[^/@]+@)?|ssh:\/\/(?:git@)?|git@)github\.com[/:]([\w.-]+\/[\w.-]+?)\/?(?:\.git)?$/i)?.[1]
    .toLowerCase();
}

async function directory(host: Host) {
  const { api } = host;
  const [agents, active, archived] = await Promise.all([
    optional(750, () =>
      api.agents.list({
        // Dispatched workers can have a parent. Filter ordinary subagents below.
        filter: { includeArchived: true },
        sort: [{ key: "updated_at", direction: "desc" }],
        page: { limit: 200 },
        timeout: 750,
      }),
    ),
    optional(650, () => api.workspaces.list({ page: { limit: 200 } })),
    optional(650, () => api.workspaces.listArchived({ limit: 100, timeoutMs: 650 })),
  ]);
  const workspaces = new Map(
    (archived?.workspaces ?? []).map((w) => [w.workspaceId, { projectId: w.projectId, branch: w.branch }]),
  );
  for (const w of active?.entries ?? []) workspaces.set(w.id, { projectId: w.projectId, branch: w.branch ?? null });
  return { host, entries: agents?.entries ?? [], workspaces };
}

async function peers(server: Server, address: Address, owned: Api[]) {
  const list = await optional(300, () => server.paseo.hosts.list());
  const ids = new Set([address.host, server.host.id]);
  const reads = [];
  for (const h of list?.hosts ?? []) {
    if (!h.serverId || ids.has(h.serverId) || !h.enabled || h.status !== "online") continue;
    ids.add(h.serverId);
    if (ids.size > 8) break;
    const id = h.serverId;
    reads.push(
      (async () => {
        const opening = server.paseo.hosts.client(id);
        const api = await optional(450, () => opening);
        if (!api) {
          // A late connection still belongs to this read.
          void opening.then((late) => late.dispose()).catch(() => {});
          return;
        }
        owned.push(api);
        return directory({ api, id, label: h.label || id });
      })().catch(() => undefined),
    );
  }
  return Promise.all(reads);
}

async function sessions(server: Server, api: Api, address: Address, source: Address, remoteUrl?: string | null) {
  const owned: Api[] = [];
  try {
    const [local, broker, others] = await Promise.all([
      directory({ api, id: address.host, label: address.host }),
      address.host !== server.host.id ? directory({ api: server.paseo, ...server.host }) : undefined,
      peers(server, address, owned),
    ]);
    const repository = repo(
      remoteUrl ?? local.entries.find((e) => e.agent.id === address.thread)?.project?.checkout?.remoteUrl,
    );
    const candidates = [local, broker, ...others].flatMap((d) => {
      if (!d) return [];
      const { host, entries, workspaces } = d;
      const remote = host.id !== address.host;
      return entries.flatMap(({ agent, project }) => {
        const labels = agent.labels ?? {};
        if (
          agent.id === address.thread ||
          (host.id === source.host && agent.id === source.thread) ||
          (labels["paseo.parent-agent-id"] && !labels[HANDOFF]) ||
          labels[MAIL] ||
          labels["paseo-command-summary"] ||
          labels[HQ] ||
          labels[BOT] ||
          agent.internal ||
          agent.background
        )
          return [];
        const workspace = workspaces.get(agent.workspaceId ?? "");
        // Legacy bot identities are project IDs, local to their daemon.
        const dispatched = labels[HANDOFF] === address.bot && (!remote || address.bot?.startsWith("bot_"));
        const sameProject = remote
          ? repository && repository === repo(project?.checkout?.remoteUrl)
          : (workspace?.projectId ?? project?.projectKey) === address.project;
        if (!dispatched && !sameProject) return [];
        const summary = {
          kind: dispatched ? "dispatched worker" : "other project session",
          title: clean(agent.title, 100) || "Untitled",
          status: agent.archivedAt ? "archived" : agent.status,
          branch: clean(workspace?.branch || project?.checkout?.currentBranch, 70) || undefined,
          host: remote ? clean(host.label || host.id, 80) : undefined,
          updatedAt: clean(agent.updatedAt, 40),
        };
        return [{ summary, api: host.api, id: agent.id }];
      });
    });
    const latest = candidates.sort((a, b) => b.summary.updatedAt.localeCompare(a.summary.updatedAt)).slice(0, 12);
    const rows = latest.map(({ summary }) => ({ ...summary, lastAssistant: undefined as string | undefined }));
    let next = 0;
    // One shared queue, even when several hosts contributed sessions.
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        while (next < latest.length) {
          const i = next++;
          const { api, id } = latest[i];
          const messages = await optional(400, () => turns(api, id, true));
          rows[i].lastAssistant = messages?.[0]?.text;
        }
      }),
    );
    return budget(rows, 6500);
  } finally {
    for (const peer of owned) void peer.dispose().catch(() => {});
  }
}

export async function context(
  server: Server,
  api: Api,
  address: Address,
  question: string,
  source: Address,
  snapshot?: Profile,
  remoteUrl?: string | null,
) {
  if (!address.bot || !address.project)
    return { recentTurns: [], sessions: [], personality: undefined, memories: undefined };
  const botId = address.bot;
  // Paseo 0.23 exposes invokePluginRpc on the daemon client, not its scoped
  // PaseoApi. Prefer a direct read where available, else use Command's snapshot.
  const [profile, recent, work] = await Promise.all([
    api.invokePluginRpc ? optional(1500, () => readProfile(api, botId, question)) : snapshot,
    optional(1800, () => turns(api, address.thread)),
    sessions(server, api, address, source, remoteUrl).catch(() => []),
  ]);
  return {
    ...(profile?.botId === botId ? { personality: profile.personality, memories: profile.memories } : {}),
    recentTurns: budget(recent ?? [], 12000).reverse(),
    sessions: work,
  };
}
