import type { HistoryPage } from "./history";
import type { Entry } from "./transcript";

export type UserMessage = { text: string; messageId?: string; images?: string[] };
export type PromptCursor = { epoch: string; before: number };

/** Older log transcripts also label messages received from another agent as user rows. */
export function lastUserMessage(entries: Entry[]): UserMessage | undefined {
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (entry.kind === "user" && !entry.from) return entry;
  }
}

/** A long turn may fill the entire initial window. Read backwards just for the prompt,
 * without adding potentially thousands of tool calls to the visible conversation. */
export async function earlierUserMessage(
  { epoch, before }: PromptCursor,
  read: (cursor: PromptCursor) => Promise<HistoryPage>,
): Promise<UserMessage | undefined> {
  while (before > 0) {
    const page = await read({ epoch, before });
    if (page.epoch !== epoch || page.unavailable || page.staleCursor) return;
    const from = page.from ?? 0;
    if (from >= before) return;
    const rows = page.items ?? [];
    for (let i = rows.length - 1; i >= 0; i--) {
      const row = rows[i];
      // A page can also carry updates to rows before its complete range.
      if (row.kind !== "user" || typeof row.text !== "string" || (row.seq ?? from) < from) continue;
      return { text: row.text, messageId: typeof row.messageId === "string" ? row.messageId : undefined };
    }
    if (!page.hasOlder) return;
    before = from;
  }
}
