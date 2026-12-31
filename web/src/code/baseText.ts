import { baseText as reverse } from "../../.blood/engine";
import type { DiffFile } from "../github/types";

/**
 * A changed file's text before its changes (the diff's base: `HEAD` for uncommitted changes, the merge base for the
 * branch's), rebuilt from the file as it is now and the daemon's diff of it, by applying the diff backwards: each
 * hunk's context and added lines must be the current text's at their place, or the diff is of another version of the
 * file and null is returned (ask for the diff again). A new file was empty. A file whose hunks were left out (too large,
 * binary) can't be rebuilt.
 */
export function baseText(current: string, file: Pick<DiffFile, "isNew" | "isDeleted" | "hunks" | "status" | "additions" | "deletions">): string | null {
  // Intern by exact string identity. No source text goes into the model
  // and no hash comparison can confuse a stale hunk for a current one.
  const ids = new Map<string, number>();
  const values: string[] = [];
  const id = (text: string) => {
    const existing = ids.get(text);
    if (existing !== undefined) return existing;
    const next = values.push(text) - 1;
    ids.set(text, next);
    return next;
  };
  const restored = reverse<number[] | null>({
    current: current.split("\n").map(id),
    added: file.isNew,
    changed: !!(file.additions || file.deletions),
    unavailable: !!file.status && file.status !== "ok",
    hunks: file.hunks.map(h => ({
      start: h.newStart, count: h.newCount,
      lines: h.lines.map(line => ({ kind: line.type, id: id(line.content) })),
    })),
  });
  return restored && restored.map(i => values[i]).join("\n");
}
