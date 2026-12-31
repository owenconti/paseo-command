import { blocks as projectBlocks, eventBody as event, logEntries, report, transcript } from "../.blood/engine";

/**
 * `paseo logs` emits a plain-text timeline: tagged lines such as `[User] …`,
 * `[Thought] …` or `[Shell] …`, and untagged lines for assistant prose.
 */
export type Entry =
  | { kind: "user"; text: string; from?: string; messageId?: string }
  | { kind: "assistant"; text: string; messageId?: string; seq?: number }
  | { kind: "thought"; text: string }
  | {
      kind: "tool";
      tool: string;
      text: string;
      detail?: string;
      status?: string;
      /** A page this call published (a visual reply), drawn in the tool row's place. */
      visual?: { page: string; title: string };
      /** A place it showed in the Files tab (show_in_files), with its call's id: drawn as a file link, opened as it arrives. */
      files?: FilesPlace & { call: string };
    }
  | { kind: "todo"; text: string; items: { text: string; done: boolean }[] }
  | { kind: "event"; label: string; text: string };

/** Where a `show_in_files` call opened the Files tab (server/visual.ts `shownInFiles`). */
export type FilesPlace = { path: string; relative: string; line?: number; endLine?: number; view: "file" | "changes" };

/** Items from the daemon's structured timeline (see server/daemon.ts shapeTimeline). */
export type TimelineItem =
  | {
      kind: "user" | "assistant" | "reasoning";
      id: string;
      text: string;
      messageId?: string;
      /** The row's daemon position and version (history rows carry them). */
      seq?: number;
      last?: number;
    }
  | {
      kind: "tool";
      id: string;
      name: string;
      status: string;
      summary: string;
      detail: string;
      visual?: { page: string; title: string };
      files?: FilesPlace;
    }
  | { kind: "todo"; id: string; items: { text: string; done: boolean }[] }
  | { kind: "notice"; id: string; level: string; text: string };

/**
 * The daemon merges a reply's streamed chunks only while their sequence
 * numbers are contiguous: an update to an earlier row (a background tool or
 * subagent) landing mid-reply leaves the rest in rows of its own, split
 * anywhere, even mid-word. As Paseo's own client does, a reply row directly
 * after another joins it (unless it names a different message), so the
 * reply renders, and its Markdown parses, as one text. A tool call, thought
 * or prompt in between still separates replies.
 */
export function fromTimeline(items: TimelineItem[]): Entry[] {
  const spans = transcript<{ start: number; end: number; seq?: number }[]>(items.map(item =>
    item.kind === "assistant" ? { reply: true, id: item.messageId, seq: item.seq } : { reply: false },
  ));
  return spans.map(({ start, end, seq }) => {
    const first = items[start];
    if (first.kind !== "assistant") return entryOf(first);
    let text = first.text;
    for (let i = start + 1; i < end; i++) text += (items[i] as { text: string }).text;
    return {
      kind: "assistant", text, ...(first.messageId ? { messageId: first.messageId } : {}),
      ...(seq !== undefined ? { seq } : {}),
    };
  });
}

function entryOf(item: TimelineItem): Entry {
  switch (item.kind) {
    case "user":
      return { kind: "user", text: item.text, messageId: item.messageId };
    case "assistant":
      return { kind: "assistant", text: item.text };
    case "reasoning":
      return { kind: "thought", text: item.text };
    case "tool":
      return {
        kind: "tool",
        tool: item.name,
        text: item.summary,
        detail: item.detail,
        status: item.status,
        ...(item.visual ? { visual: item.visual } : {}),
        ...(item.files ? { files: { ...item.files, call: item.id } } : {}),
      };
    case "todo":
      return { kind: "todo", text: "", items: item.items };
    default:
      return { kind: "event", label: item.level, text: item.text };
  }
}

/** Old log sources include an assistant-only view to distinguish Markdown
 * like [package] from a tagged tool. The engine reconciles both views. */
export function parseTranscript(lines: string[], assistant: string[] = []): Entry[] {
  return logEntries<Entry[]>({ lines, assistant });
}

export type Block =
  | {
      kind: "user";
      text: string;
      from?: string;
      messageId?: string;
      key: string;
    }
  | {
      kind: "assistant";
      text: string;
      messageId?: string;
      seq?: number;
      key: string;
    }
  | { kind: "event"; label: string; text: string; key: string }
  | ({ kind: "agent"; key: string } & AgentReport)
  | { kind: "todo"; items: { text: string; done: boolean }[]; key: string }
  | { kind: "visual"; page: string; title: string; key: string }
  | { kind: "files"; place: FilesPlace & { call: string }; key: string }
  | { kind: "activity"; steps: Entry[]; key: string };

/** Fold consecutive tool calls and thoughts into one activity block. */
export function toBlocks(entries: Entry[]): Block[] {
  // Intern signatures locally. A streamed answer may contain megabytes of
  // Markdown or images, but the engine only needs identity and row kind.
  const signatures: string[] = [];
  const indices = new Map<string, number>();
  const source = entries.map((entry, i) => {
    const sig = entry.kind + ":" + (entry.kind === "tool" ? entry.tool : "") + ":" + entry.text.slice(0, 80);
    signatures.push(sig);
    const signature = indices.get(sig) ?? i;
    indices.set(sig, signature);
    const base = { kind: entry.kind, signature };
    if (entry.kind === "tool") return {
      ...base, visual: !!entry.visual, file: !!entry.files,
      notice: /(^|__)agent_message$/i.test(entry.tool) ? entry.detail || entry.text : undefined,
    };
    if (entry.kind === "event" && entry.label === "Agent finished") return { ...base, notice: entry.text };
    return base;
  });
  type Span = { start: number; end: number; occurrence: number; kind: Block["kind"]; agent?: AgentReport };
  return projectBlocks<Span[]>(source).map(({ start, end, occurrence, kind, agent }): Block => {
    const entry = entries[start];
    const key = signatures[start] + "#" + occurrence;
    if (agent) return { kind: "agent", ...agent, key };
    if (kind === "activity") return { kind, steps: entries.slice(start, end), key };
    if (kind === "visual" && entry.kind === "tool" && entry.visual)
      return { kind, ...entry.visual, key: "visual:" + entry.visual.page };
    if (kind === "files" && entry.kind === "tool" && entry.files)
      return { kind, place: entry.files, key: "files:" + entry.files.call };
    if (entry.kind === "event") return { kind: "event", label: entry.label, text: entry.text, key };
    if (entry.kind === "todo") return { kind: "todo", items: entry.items, key };
    if (entry.kind === "user") return { kind: "user", text: entry.text, from: entry.from, messageId: entry.messageId, key };
    if (entry.kind === "assistant") return {
      kind: "assistant", text: entry.text, ...(entry.messageId ? { messageId: entry.messageId } : {}),
      ...(entry.seq !== undefined ? { seq: entry.seq } : {}), key,
    };
    throw new Error("Unknown conversation block");
  });
}

/** The conversation alone: the blocks without the agent's thinking and tool calls (`activity`), for the
 *  conversation-only view (`chatView.ts`). Its replies, your messages, reports, pages, todos and notices stay. */
export const conversationBlocks = (blocks: Block[]) => blocks.filter((b) => b.kind !== "activity");

export function toolSummary(tool: string, _text: string) {
  const mcp = /^mcp__([^_]+(?:_[^_]+)*)__(.+)$/.exec(tool);
  if (mcp) return { name: mcp[2].replaceAll("_", " "), source: mcp[1] };
  return { name: tool, source: "" };
}

/** Another agent reporting in: `agent_message` results and "Agent finished" notices. */
export type AgentReport = {
  agentId: string;
  title: string;
  /** What happened, e.g. "finished". */
  verb: string;
  server?: string;
  text: string;
};

/**
 * `Agent <id> (<title>) finished.`, an optional `Server: <id>` line, then the
 * reply inside `<agent-response>`. Null when the text isn't one.
 */
export function agentReport(text: string): AgentReport | null {
  return report<AgentReport | null>(text);
}

/** Pull the inner text out of an `<agent-response>` notification body. */
export function eventBody(text: string) {
  return event<{ head: string; body: string }>(text);
}
