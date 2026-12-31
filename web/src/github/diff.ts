import { diff } from "../../.blood/engine";
/**
 * Unified diffs (`git diff`, GitHub's pull request diffs) as the daemon's parsed shape
 * (`DiffFile`), and the line numbers the views need. Pure: the server parses
 * PR diffs with it; the page numbers both kinds.
 */
import type { DiffFile, DiffHunk, DiffLine } from "./types";

export const DIFF_LIMITS = {
  /** A file with more lines than this is `too_large`, its hunks left out. */
  fileLines: 5_000,
  /** Past this many lines in all, later files are left out and the diff is `tooLarge`. */
  totalLines: 40_000,
  /** At most this many files. */
  files: 3_000,
};
export type DiffLimits = typeof DIFF_LIMITS;

type FilePlan = Omit<DiffFile, "hunks"> & {
  hunks: (Omit<DiffHunk, "lines"> & { lines: number[] })[];
};

/** GitHub and local Git diffs share one parser. Preserve the original line
 * contents here. Only file metadata, possible headers and change markers
 * enter Blood, which returns source indices for each retained hunk. */
export function parseUnifiedDiff(text: string, limits: Partial<DiffLimits> = {}): { files: DiffFile[]; tooLarge: boolean } {
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  const markers = lines.map((raw, i) => {
    const line = raw.endsWith("\r") ? (lines[i] = raw.slice(0, -1)) : raw;
    if (line.startsWith("--- ") || line.startsWith("+++ ")) return line;
    if (line.startsWith("@@ -")) {
      const end = line.indexOf(" @@", 4);
      return end < 0 ? "@" : line.slice(0, end + 3);
    }
    if (line.startsWith("diff --git ") || line.startsWith("rename ") ||
        line.startsWith("new file mode") || line.startsWith("deleted file mode") ||
        line.startsWith("Binary files ") || line === "GIT binary patch") return line;
    return line.length ? (line[0] === "+" || line[0] === "-" || line[0] === " " || line[0] === "\\" ? line[0] : "?") : "";
  });
  const result = diff<{ files: FilePlan[]; tooLarge: boolean }>({ ...DIFF_LIMITS, ...limits, lines: markers });
  const files = result.files.map((file): DiffFile => ({
    ...file,
    hunks: file.hunks.map(hunk => ({
      ...hunk,
      lines: hunk.lines.map((index, offset): DiffLine => {
        const line = lines[index];
        if (offset === 0) return { type: "header", content: line };
        return { type: line[0] === "+" ? "add" : line[0] === "-" ? "remove" : "context", content: line.slice(1) };
      }),
    })),
  }));
  return { files, tooLarge: result.tooLarge };
}

/** A hunk's line with its numbers: `oldLine` in the old file (not for additions), `newLine` in the new (not for removals). */
export type NumberedLine = DiffLine & { oldLine?: number; newLine?: number };

/** The hunk's lines with their old and new line numbers (the header has neither). */
export function numberLines(hunk: DiffHunk): NumberedLine[] {
  let oldLine = hunk.oldStart;
  let newLine = hunk.newStart;
  return hunk.lines.map((l) => {
    if (l.type === "header") return { ...l };
    if (l.type === "add") return { ...l, newLine: newLine++ };
    if (l.type === "remove") return { ...l, oldLine: oldLine++ };
    return { ...l, oldLine: oldLine++, newLine: newLine++ };
  });
}

/** Files' additions and deletions in all. */
export function diffStats(files: DiffFile[]): { files: number; additions: number; deletions: number } {
  let additions = 0;
  let deletions = 0;
  for (const f of files) {
    additions += f.additions;
    deletions += f.deletions;
  }
  return { files: files.length, additions, deletions };
}
