import { highlight } from "../../.blood/engine";

export type BloodStyle = "" | "number" | "comment" | "keyword" | "meta" | "string" | "type";
type Line = { continued: string; runs: { end: number; kind: BloodStyle }[] };

/** Only offsets and token kinds come back. Both renderers always use the
 * original source, including partially typed characters and line endings. */
export function bloodLine(line: string, continued = ""): Line {
  return highlight<Line>({ line: line.replace(/\p{Cs}/gu, "�"), continued });
}
