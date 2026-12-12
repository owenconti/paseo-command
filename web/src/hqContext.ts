import { shownStatus, type Agent } from "./types";

const marker = "\n\n<paseo_hq_sessions>";
const end = "</paseo_hq_sessions>";

/** A bounded snapshot for HQ, including providers without Paseo tools.
 * Never send other agents' messages, paths, permissions or tool output. */
export function withProjectStatus(
  prompt: string,
  agents: Agent[],
  permissions: { agentId: string; kind?: string }[],
  id: string,
  projectId: string,
) {
  if (!agents.some((a) => a.id === id && a.hq && a.projectId === projectId)) return prompt;
  const others = agents.filter((a) => a.id !== id && a.projectId === projectId);
  const sessions = others.slice(0, 40).map((a) => {
    const pending = permissions.find((p) => p.agentId === a.id);
    const status = pending
      ? pending.kind === "question"
        ? "question"
        : "awaiting approval"
      : a.unread
        ? "unread"
        : shownStatus(a);
    return { name: (a.title || a.name).slice(0, 100), status };
  });
  const data = JSON.stringify({ total: others.length, sessions }).replaceAll("<", "\\u003c");
  return prompt + marker + data + end;
}

/** The conversation and prompt history show the person's own message. */
export function withoutProjectStatus(text: string) {
  const at = text.lastIndexOf(marker);
  return at >= 0 && text.endsWith(end) ? text.slice(0, at) : text;
}
