import { language } from "../../.blood/engine";
/**
 * The Files tab's names for files: a workspace path (relative, `/`-separated, as `/api/files` takes it) and the
 * `file://` URI a language server knows it by, and which language and server group a file is.
 */

/** A server group of the `language-servers` plugin (its `SERVER_GROUPS`). */
export type ServerGroup = "typescript" | "php" | "python" | "go" | "rust" | "css" | "html" | "json" | "yaml" | "lua" | "ruby" | "swift" | "vue" | "blood";

/** A file's language: CodeMirror's name for it (`@codemirror/language-data`), and the LSP id and server group, when one serves it. */
export type FileLanguage = { name: string; lsp?: { id: string; group: ServerGroup } };

/** Identify the filename, without disclosing the workspace path. */
export function languageOf(path: string): FileLanguage | null {
  const { name, id, group } = language<{ name: string; id?: string; group?: ServerGroup }>(
    path.slice(path.lastIndexOf("/") + 1),
  );
  return name ? { name, ...(id && group ? { lsp: { id, group } } : {}) } : null;
}

/** A path segment as a URI encodes it (as `vscode-uri` does, which most servers use: `@` too). */
const encodeSegment = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** `file://` URI of an absolute folder or file path. */
export function fileUri(absolute: string): string {
  return `file://${absolute.split("/").map(encodeSegment).join("/")}`;
}

/** The absolute path a `file://` URI names, or null for another scheme. */
export function uriPath(uri: string): string | null {
  if (!uri.startsWith("file://")) return null;
  let rest = uri.slice(7);
  // file://host/path: only a local (empty or localhost) host.
  if (!rest.startsWith("/")) {
    if (!rest.startsWith("localhost/")) return null;
    rest = rest.slice(9);
  }
  try {
    return rest.split("/").map(decodeURIComponent).join("/");
  } catch {
    return null;
  }
}

/** Where a URI is: a path in the workspace (its root an absolute path), or outside it (its absolute path). */
export function placeOf(root: string, uri: string): { path: string } | { outside: string } | null {
  const abs = uriPath(uri);
  if (abs === null) return null;
  const base = root.replace(/\/+$/, "");
  if (abs.startsWith(`${base}/`)) {
    const path = abs.slice(base.length + 1);
    if (path && !path.split("/").some((s) => s === "" || s === "." || s === "..")) return { path };
  }
  return { outside: abs };
}

/** The URI of a workspace path. */
export const workspaceUri = (root: string, path: string) => fileUri(`${root.replace(/\/+$/, "")}/${path}`);
