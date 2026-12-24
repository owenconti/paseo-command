/** Short-lived helpers run in an existing workspace on its owning daemon. */
import { randomUUID } from "node:crypto";
import type { DaemonClient } from "./api/hosts";
import type { AgentRecord } from "./api/agents";
import { SUMMARY_LABEL } from "./agentPrompt";

export { SUMMARY_LABEL };

type Candidate = {
  provider: string;
  model?: string;
  thinkingOptionId?: string;
};
type Catalog = Awaited<
  ReturnType<DaemonClient["getProvidersSnapshot"]>
>["entries"];

/** Match Paseo's Manual ordering and Automatic defaults; never escape a manual list. */
export function summaryCandidates(
  configured: Candidate[],
  catalog: Catalog,
  source: AgentRecord,
): Candidate[] {
  const enabled = catalog.filter((p) => p.enabled);
  const normalize = (c: Candidate): Candidate => {
    const entry = enabled.find((p) => p.provider === c.provider);
    const nested =
      !entry && c.model
        ? enabled
            .flatMap((p) => (p.models ?? []).map((m) => ({ p, m })))
            .find(
              ({ m }) =>
                m.metadata?.providerId === c.provider &&
                (m.metadata?.modelId === c.model ||
                  m.id === c.model ||
                  m.id === `${c.provider}/${c.model}`),
            )
        : undefined;
    const model =
      nested?.m ??
      (c.model
        ? entry?.models?.find((m) => m.id === c.model)
        : (entry?.models?.find((m) => m.isDefault) ?? entry?.models?.[0]));
    return {
      provider: nested?.p.provider ?? c.provider,
      ...(model || c.model ? { model: model?.id ?? c.model } : {}),
      ...(c.thinkingOptionId || model?.defaultThinkingOptionId
        ? {
            thinkingOptionId:
              c.thinkingOptionId ?? model?.defaultThinkingOptionId,
          }
        : {}),
    };
  };
  const candidates: Candidate[] = configured.length
    ? configured.map(normalize)
    : [];
  if (!configured.length) {
    for (const name of [
      "haiku",
      "gpt-5.4-mini",
      "minimax-m3",
      "nemotron-3-super",
    ]) {
      const hit = enabled
        .flatMap((p) => (p.models ?? []).map((m) => ({ p, m })))
        .find(({ m }) =>
          [m.id, m.label].some((s) => s.toLowerCase().includes(name)),
        );
      if (hit)
        candidates.push(
          normalize({
            provider: hit.p.provider,
            model: hit.m.id,
            ...(name === "gpt-5.4-mini" ? { thinkingOptionId: "low" } : {}),
          }),
        );
    }
    if (source.provider)
      candidates.push(
        normalize({
          provider: source.provider,
          ...(source.model || source.runtimeInfo?.model
            ? { model: source.model ?? source.runtimeInfo?.model ?? undefined }
            : {}),
          ...(source.thinkingOptionId
            ? { thinkingOptionId: source.thinkingOptionId }
            : {}),
        }),
      );
  }
  return candidates.filter(
    (c, i) =>
      candidates.findIndex((p) => JSON.stringify(p) === JSON.stringify(c)) ===
      i,
  );
}

/** Run one short-lived helper agent in `source`'s workspace on the first
 *  candidate model whose reply parses, and return what it read. Helpers carry the
 *  summary label, so they are never named or judged themselves. */
export async function runHelper<T>(
  client: DaemonClient,
  source: AgentRecord,
  candidates: Candidate[],
  helpers: Set<string>,
  task: {
    title: string;
    systemPrompt: string;
    prompt: string;
    /** Reads the reply; throwing tries the next candidate. */
    parse: (reply: string | null) => T;
  },
): Promise<T> {
  let failure: unknown;
  for (const candidate of candidates) {
    let helperId: string | undefined;
    let finished = false;
    try {
      // This is the low-level SDK equivalent of workspace.agents.create():
      // explicit workspace identity prevents implicit workspace/worktree creation.
      const helper = await client.createAgent({
        idempotencyKey: randomUUID(),
        onEvent: (snapshot) => {
          if (snapshot.agentId) {
            helperId = snapshot.agentId;
            helpers.add(helperId);
          }
        },
        workspaceId: source.workspaceId!,
        callerAgentId: source.id,
        labels: { [SUMMARY_LABEL]: "true" },
        config: {
          ...candidate,
          cwd: source.cwd!,
          title: task.title,
          mcpServers: {},
          systemPrompt: task.systemPrompt,
        },
        initialPrompt: task.prompt,
      });
      helperId = helper.id;
      helpers.add(helperId);
      const result = await client.waitForFinish(helperId, 45000);
      finished = result.status === "idle" || result.status === "error";
      if (result.status !== "idle") throw new Error(`${task.title} helper did not finish`);
      return task.parse(result.lastMessage);
    } catch (error) {
      failure = error;
      // Only explicitly configured candidates are tried in Manual mode.
    } finally {
      if (helperId) {
        if (!finished) await client.cancelAgent(helperId).catch(() => {});
        // Stop rather than create more helpers when cleanup cannot be confirmed.
        await client.archiveAgent(helperId);
        helpers.delete(helperId);
      }
    }
  }
  throw failure ?? new Error(`No metadata model could write the ${task.title.toLowerCase()}`);
}

/** The daemon's metadata models for helpers of `source` (Paseo's Manual
 *  list, else its Automatic defaults). */
export async function helperCandidates(client: DaemonClient, source: AgentRecord) {
  const { config } = await client.getDaemonConfig();
  const configured = config.metadataGeneration.providers;
  // Catalog is optional for explicit manual models, but required for Automatic.
  const catalog = await client
    .getProvidersSnapshot({ cwd: source.cwd })
    .then((r) => r.entries)
    .catch((e) => {
      if (!configured.length) throw e;
      return [];
    });
  return summaryCandidates(configured, catalog, source);
}
