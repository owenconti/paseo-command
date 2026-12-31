import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { terminateProcess } from "@getpaseo/plugin/server";

const maxMessage = 8 * 1024 * 1024;
const maxQueue = 4 * maxMessage;
type Event = { seq: number; text: string };

// Content-Length counts bytes. Split multibyte characters and multiple
// notifications in one chunk are both routine for language servers.
export class Frames {
  private buffer = Buffer.alloc(0);
  private start = 0;
  private end = 0;
  private length?: number;

  accept(chunk: Buffer, publish: (text: string) => void) {
    const size = this.end - this.start + chunk.length;
    if (size > 2 * maxMessage) throw new Error("Message is too large.");
    if (this.end + chunk.length > this.buffer.length) {
      const next = Buffer.alloc(Math.max(size, Math.min(this.buffer.length * 2, 2 * maxMessage)));
      this.end = this.buffer.copy(next, 0, this.start, this.end);
      this.buffer = next;
      this.start = 0;
    }
    this.end += chunk.copy(this.buffer, this.end);
    while (this.start < this.end) {
      if (this.length === undefined) {
        const header = this.buffer.subarray(this.start, this.end);
        const split = header.indexOf("\r\n\r\n");
        if (split === -1 && header.length < 8192) return;
        if (split === -1 || split > 8192) throw new Error("Invalid language server header.");
        const field = /^Content-Length:\s*(\d+)\s*$/im.exec(header.toString("ascii", 0, split));
        const length = Number(field?.[1]);
        if (!Number.isSafeInteger(length) || length < 1 || length > maxMessage) throw new Error("Invalid message length.");
        this.length = length;
        this.start += split + 4;
      }
      if (this.end - this.start < this.length) return;
      const message = this.buffer.toString("utf8", this.start, this.start + this.length);
      this.start += this.length;
      this.length = undefined;
      publish(message);
    }
    this.start = this.end = 0;
  }
}

export class Session {
  private readonly frames = new Frames();
  private seq = 0;
  private pending: Event[] = [];
  private bytes = 0;
  private exit?: { reason: string };
  private wake?: () => void;
  private readonly reads = new Set<string>();
  private readonly lookups = new Set<string | number>();
  lastUse = Date.now();
  constructor(readonly owner: string, private readonly child: ChildProcessWithoutNullStreams) {
    child.stderr.resume();
    child.on("error", () => this.close("Could not start the language server."));
    child.on("close", code => this.close("The language server quit" + (code ? " (" + code + ")" : "") + "."));
    child.stdin.on("error", () => this.close("The language server stopped reading."));
    child.stdout.on("error", () => this.close("The language server stopped responding."));
    child.stdout.on("data", (chunk: Buffer) => {
      if (this.exit) return;
      try {
        this.frames.accept(chunk, text => this.receive(text));
      } catch { this.close("Invalid or oversized language server response."); }
    });
  }

  private receive(text: string) {
    const msg = JSON.parse(text);
    if (msg?.jsonrpc !== "2.0") throw new Error("Expected JSON-RPC.");
    // Only actual definition and reference replies can authorize a subsequent
    // read, never paths supplied in editor messages or in server logs.
    if (!msg.method && this.lookups.delete(msg.id) && msg.result) {
      for (const location of Array.isArray(msg.result) ? msg.result : [msg.result]) {
        const uri = location?.targetUri ?? location?.uri;
        if (typeof uri !== "string" || !uri.startsWith("file:///") || uri.length > 8192) continue;
        this.reads.add(uri);
        if (this.reads.size > 8192) this.reads.delete(this.reads.values().next().value!);
      }
    }
    this.bytes += Buffer.byteLength(text);
    if (this.bytes > maxQueue || this.pending.length >= 4096) throw new Error("Too many messages.");
    this.pending.push({ seq: ++this.seq, text });
    this.wake?.();
  }

  async send(messages: string[]) {
    for (const text of messages) {
      if (this.exit) throw new Error(this.exit.reason);
      const msg = JSON.parse(text);
      const bytes = Buffer.byteLength(text);
      if (msg?.jsonrpc !== "2.0" || bytes > maxMessage || msg.method === "workspace/executeCommand")
        throw new Error("Unsupported language server request.");
      if (msg.id != null && /^textDocument\/(definition|references|implementation|typeDefinition|declaration)$/.test(msg.method))
        this.lookups.add(msg.id);
      await new Promise<void>((done, fail) => {
        this.child.stdin.write("Content-Length: " + bytes + "\r\n\r\n" + text, error => error ? fail(error) : done());
      });
    }
    return { sent: messages.length };
  }

  async poll(after: number, waitMs: number) {
    if (after > this.seq || this.wake) throw new Error("Invalid poll.");
    while (this.pending.length && this.pending[0].seq <= after) this.bytes -= Buffer.byteLength(this.pending.shift()!.text);
    if (!this.exit && !this.pending.length && waitMs > 0) {
      await new Promise<void>(resolve => {
        const done = () => { clearTimeout(timer); this.wake = undefined; resolve(); };
        const timer = setTimeout(done, waitMs);
        this.wake = done;
      });
    }
    const messages: Event[] = [];
    let size = 0;
    for (const event of this.pending) {
      size += Buffer.byteLength(event.text);
      if (messages.length && (size > 1024 * 1024 || messages.length >= 200)) break;
      messages.push(event);
    }
    if (this.exit && messages.length === this.pending.length) return { messages, alive: false, exit: this.exit };
    return { messages, alive: true };
  }

  async read(uri: string) {
    if (!this.reads.has(uri)) throw new Error("Choose a result from this language server.");
    const path = fileURLToPath(uri);
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const info = await file.stat();
      if (!info.isFile() || info.size > 1024 * 1024) throw new Error("Choose a source file under 1 MB.");
      const bytes = Buffer.alloc(info.size);
      const { bytesRead } = await file.read(bytes);
      if (bytesRead !== info.size || bytes.includes(0)) throw new Error("Unable to read this source file.");
      return { text: bytes.toString("utf8") };
    } finally { await file.close(); }
  }

  close(reason = "The editor closed.") {
    if (this.exit) return;
    this.exit = { reason };
    this.wake?.();
    this.child.stdin.destroy();
    void terminateProcess(this.child).catch(() => {});
  }
}
