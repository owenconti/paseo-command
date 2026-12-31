import { pathMatches } from "../../.blood/engine";
import type { DiffFile } from "./types";

/**
 * Searching a diff (`DiffView.tsx`): the file list's filter, fuzzy on paths,
 * and Find in the diff, over every file's lines from the parsed diff (folded
 * and not-yet-drawn files too), never the page. Pure, so the tests run it.
 */

/** A path's fit for the filter: higher is better; `marks` are the matched characters' indexes. */
export type PathMatch = { score: number; marks: number[] };

type PathHit = PathMatch & { index: number; length: number };
type Matches = { hits: PathHit[]; best: number };

/** Return UTF-16 offsets for the browser, including both units of a non-BMP character. */
export function fuzzyPath(query: string, path: string): PathMatch | null {
  const [first] = pathMatches<Matches>({ text: query, paths: [path] }).hits;
  return first ? { score: first.score, marks: first.marks } : null;
}

/** Score one batch. The engine retains ties at the cutoff for local collation. */
export function rankFiles<T extends { path: string }>(files: T[], query: string, limit = 0): (T & { marks: number[] })[] {
  const { hits } = pathMatches<Matches>({ text: query, paths: files.map(f => f.path), ranked: true, limit });
  hits.sort((a, b) => b.score - a.score || a.length - b.length || files[a.index].path.localeCompare(files[b.index].path));
  return (limit ? hits.slice(0, limit) : hits).map(({ index, marks }) => ({ ...files[index], marks }));
}

/** A diff filter keeps the tree in directory order and highlights the best fit. */
export function filterFiles<T extends { path: string }>(files: T[], query: string): { files: (T & { marks: number[] })[]; best?: string } {
  const { hits, best } = pathMatches<Matches>({ text: query, paths: files.map(f => f.path) });
  return {
    files: hits.map(({ index, marks }) => ({ ...files[index], marks })),
    ...(best >= 0 ? { best: files[best].path } : {}),
  };
}

/**
 * A line as the diff draws it, keyed by its side and number: `L<old>` for a
 * removed line, `R<new>` for an added or unchanged one (an unchanged line is
 * also `L<old>`, its `alt`, the left side of a split). Each hunk's changes
 * show their removals first, then their additions, as @pierre/diffs draws them.
 */
export type ShownLine = { key: string; alt?: string; type: "context" | "add" | "remove"; content: string };

export function shownLines(file: DiffFile): ShownLine[] {
  const out: ShownLine[] = [];
  for (const hunk of file.hunks) {
    let old = hunk.oldStart;
    let neu = hunk.newStart;
    let removed: ShownLine[] = [];
    let added: ShownLine[] = [];
    const flush = () => {
      out.push(...removed, ...added);
      removed = [];
      added = [];
    };
    for (const line of hunk.lines) {
      if (line.type === "header") continue;
      if (line.type === "remove") removed.push({ key: `L${old++}`, type: "remove", content: line.content });
      else if (line.type === "add") added.push({ key: `R${neu++}`, type: "add", content: line.content });
      else {
        flush();
        out.push({ key: `R${neu++}`, alt: `L${old++}`, type: "context", content: line.content });
      }
    }
    flush();
  }
  return out;
}

export type FindOptions = { caseSensitive: boolean; regex: boolean };

/** One match: its file (index and path), its line (`ShownLine`'s keys, and its place among the file's shown lines) and its characters. */
export type FindMatch = { file: number; path: string; key: string; alt?: string; line: number; start: number; end: number };

/** At most this many matches are kept (the count says "N+"). */
export const FIND_LIMIT = 5000;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Every match of the query in the files' added, removed and unchanged lines,
 * in the order they show (file, line, column); case-insensitive unless asked,
 * a regular expression when asked (an invalid one answers `error`).
 */
export function findInDiff(files: DiffFile[], query: string, opts: FindOptions): { matches: FindMatch[]; capped: boolean; error?: string } {
  if (!query) return { matches: [], capped: false };
  let re: RegExp;
  try {
    re = new RegExp(opts.regex ? query : escape(query), opts.caseSensitive ? "g" : "gi");
  } catch {
    return { matches: [], capped: false, error: "Invalid pattern" };
  }
  const matches: FindMatch[] = [];
  for (const [index, file] of files.entries()) {
    for (const [line, shown] of shownLines(file).entries()) {
      re.lastIndex = 0;
      for (let hit = re.exec(shown.content); hit; hit = re.exec(shown.content)) {
        // A pattern that matches nothing (`a*`) moves on rather than marking nothing.
        if (!hit[0].length) {
          re.lastIndex++;
          continue;
        }
        if (matches.length >= FIND_LIMIT) return { matches, capped: true };
        matches.push({
          file: index,
          path: file.path,
          key: shown.key,
          ...(shown.alt ? { alt: shown.alt } : {}),
          line,
          start: hit.index,
          end: hit.index + hit[0].length,
        });
      }
    }
  }
  return { matches, capped: false };
}

/**
 * Every match of the query in a whole file's lines (the Files page's viewer),
 * as `findInDiff` finds them in a diff: each line keyed as @pierre/diffs draws
 * a file's, `R<n>`.
 */
export function findInText(path: string, text: string, query: string, opts: FindOptions): { matches: FindMatch[]; capped: boolean; error?: string } {
  if (!query) return { matches: [], capped: false };
  let re: RegExp;
  try {
    re = new RegExp(opts.regex ? query : escape(query), opts.caseSensitive ? "g" : "gi");
  } catch {
    return { matches: [], capped: false, error: "Invalid pattern" };
  }
  const matches: FindMatch[] = [];
  const lines = text.split("\n");
  for (const [line, content] of lines.entries()) {
    re.lastIndex = 0;
    for (let hit = re.exec(content); hit; hit = re.exec(content)) {
      if (!hit[0].length) {
        re.lastIndex++;
        continue;
      }
      if (matches.length >= FIND_LIMIT) return { matches, capped: true };
      matches.push({ file: 0, path, key: `R${line + 1}`, line, start: hit.index, end: hit.index + hit[0].length });
    }
  }
  return { matches, capped: false };
}

/** The same match (after the diff is read again): same file, line and characters. */
export const sameMatch = (a: FindMatch, b: FindMatch) => a.path === b.path && a.key === b.key && a.start === b.start && a.end === b.end;
