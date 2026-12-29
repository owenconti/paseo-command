/** Shared by Command's daemon client and the plugin. Never put the snapshot on a ticket. */
export function redact(text: string) {
  return text
    .replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/gi, "[redacted]")
    .replace(
      /\b(?:sk-[\w-]{16,}|gh[pousr]_\w{16,}|github_pat_\w{16,}|xox[baprs]-[\w-]{12,}|AKIA[A-Z0-9]{16})/g,
      "[redacted]",
    )
    .replace(/\b(?:Bearer\s+[\w.+/=-]+|Basic\s+[\w.+/=-]{12,})/gi, "[redacted]")
    .replace(
      /((?:api[_-]?key|token|secret|password|authorization)["']?\s*[:=]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s,}]+)/gi,
      "$1[redacted]",
    )
    .replace(/(https?:\/\/)[^\s/@]+@/gi, "$1[redacted]@");
}

export function clean(value: unknown, limit: number) {
  if (typeof value !== "string") return "";
  const text = redact(
    value
      .replace(/<paseo_hq_sessions\b[^>]*>[\s\S]*?(?:<\/paseo_hq_sessions>|$)/gi, "")
      .replace(/data:[^\s,]*;base64,[a-z0-9+/=]+/gi, "[attachment]"),
  ).trim();
  return text.length <= limit ? text : text.slice(0, limit - 1) + "…";
}

/** Count JSON escaping and delimiters too. Never truncate the serialized object. */
export function budget<T>(items: T[], limit: number) {
  const kept: T[] = [];
  let left = limit - 2;
  for (const item of items) {
    left -= JSON.stringify(item).length + 1;
    if (left < 0) break;
    kept.push(item);
  }
  return kept;
}

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];
const common = new Set(
  "and are can did for from has have how last our that the this was what when where which who why with you your".split(
    " ",
  ),
);

export function selectProfile(raw: unknown, botId: string, question: string, fallback?: (botId: string) => string) {
  const profile = raw as { botId?: unknown; sharing?: unknown; personality?: unknown; memories?: unknown } | null;
  if (!profile || profile.sharing === false || (profile.botId !== undefined && profile.botId !== botId)) return;
  const terms = new Set(words(question).filter((w) => !common.has(w)));
  const notes = Array.isArray(profile.memories) ? profile.memories.slice(0, 200) : [];
  const ranked = notes.flatMap((note) => {
    if (!note || typeof note.content !== "string") return [];
    const key = clean(note.key, 80);
    const title = clean(note.title, 160);
    const updatedAt = clean(note.updatedAt || note.createdAt, 40);
    const content = clean(note.content, 8000);
    if (!content) return [];
    const term = words(content).find((word) => terms.has(word));
    const match = !!term || words(key + " " + title).some((word) => terms.has(word));
    const start = term ? Math.max(0, content.toLowerCase().indexOf(term) - 400) : 0;
    return [{ match, key, title, updatedAt, content: clean((start ? "…" : "") + content.slice(start), 1100) }];
  });
  ranked.sort((a, b) => Number(b.match) - Number(a.match) || b.updatedAt.localeCompare(a.updatedAt));
  const personality = clean(profile.personality, 2000) || clean(fallback?.(botId), 2000);
  const memories = budget(
    ranked.map(({ match, ...note }) => note),
    4000,
  );
  return {
    botId,
    personality: JSON.stringify(personality).length <= 2100 ? personality : personality.slice(0, 350),
    memories,
  };
}

export type Profile = NonNullable<ReturnType<typeof selectProfile>>;

export async function readProfile(
  client: {
    invokePluginRpc?(plugin: string, method: string, input: unknown): Promise<unknown>;
    savedPersonality?(botId: string): string;
  },
  botId: string,
  question: string,
) {
  if (!client.invokePluginRpc) return;
  return selectProfile(
    await client.invokePluginRpc("bot-memory", "bot.get", { botId }),
    botId,
    question,
    client.savedPersonality,
  );
}
