/** Addresses are pinned at selection. A reset can retire a thread, never redirect its mail. */
export type Address = {
  host: string;
  thread: string;
  name: string;
  bot?: string;
  project?: string;
};

export type Request = {
  root: string;
  source: Address;
  targets: Address[];
  question: string;
  /** Last human-visible message when the question was asked. */
  after?: string;
};

export type Stage =
  | "review"
  | "queued"
  | "offline"
  | "busy"
  | "paused"
  | "starting"
  | "running"
  | "stopping"
  | "answered"
  | "declined"
  | "cancelled"
  | "expired"
  | "unknown"
  | "failed";

export type Ticket = Omit<Request, "targets"> & {
  id: string;
  target: Address;
  fromBot: boolean;
  state: Stage;
  created: number;
  expires: number;
  revision: number;
  trace: { at: number; state: Stage }[];
  worker?: string;
  started?: number;
  answer?: string;
  manual?: boolean;
  reason?: string;
};

export type Action = "approve" | "decline" | "pause" | "resume" | "answer" | "cancel" | "dismiss";
export type Change = { id: string; revision: number; action: Action; answer?: string };

export function actions(state: Stage): Action[] {
  switch (state) {
    case "review":
      return ["approve", "decline", "answer"];
    case "queued":
    case "offline":
    case "busy":
      return ["pause", "answer", "cancel"];
    case "paused":
      return ["resume", "answer", "cancel"];
    case "starting":
    case "running":
      return ["cancel"];
    case "stopping":
      return [];
    case "unknown":
    case "failed":
    case "expired":
      return ["answer", "dismiss"];
    default:
      return ["dismiss"];
  }
}

export const pending = (s: Stage) => s === "queued" || s === "offline" || s === "busy";
export const running = (s: Stage) => s === "starting" || s === "running" || s === "stopping";
export const terminal = (s: Stage) => !pending(s) && !running(s) && s !== "review" && s !== "paused";

function text(value: unknown, limit: number) {
  if (typeof value !== "string" || !value.trim() || value.includes("\0") || value.length > limit)
    throw Error("Invalid bot mail field");
  return value.trim();
}

function key(value: unknown) {
  const id = text(value, 128);
  if (!/^[\w][\w.:-]*$/.test(id)) throw Error("Invalid bot mail address");
  return id;
}

export function address(a: Address): Address {
  return {
    host: key(a.host),
    thread: key(a.thread),
    name: text(a.name, 200),
    ...(a.bot ? { bot: key(a.bot), project: key(a.project) } : {}),
  };
}

export const botKey = (a: Address) => (a.bot?.startsWith("bot_") ? a.bot : JSON.stringify([a.host, a.bot ?? a.thread]));

export function request(input: Request): Request {
  if (!Array.isArray(input.targets) || !input.targets.length || input.targets.length > 4)
    throw Error("Choose one to four bots");
  const source = address(input.source);
  const targets = input.targets.map(address);
  const seen = new Set([botKey(source)]);
  for (const target of targets) {
    if (!target.bot || !target.project || seen.has(botKey(target))) throw Error("Choose different bots");
    seen.add(botKey(target));
  }
  return {
    root: key(input.root),
    source,
    targets,
    question: text(input.question, 4000),
    ...(input.after ? { after: text(input.after, 256) } : {}),
  };
}

export const replyText = (answer: unknown) => text(answer, 12000);
