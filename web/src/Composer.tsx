import { noteSkillRun } from "./skillUsage";
import { soundEvent } from "./soundCues";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { useBotMail, type Recipient } from "./BotMail";
import { botKey } from "../../plugins/bot-mail/shared/mail";
import { GitPullRequest, ImagePlus, Plus, Upload, X } from "lucide-react";
import { errorMessage, readStore, removeStore, writeStore } from "./api";
import type { Usage } from "./contextUsage";
import type { Agent, Mode } from "./types";
import { pastedText } from "./paste";
import { enqueue, newMessageId, toOutgoing, type Queued } from "./queue";
import { Lightbox } from "./Images";
import { modalOpen } from "./focus";
import { onOwnedAppCommand } from "./appCommands";
import { fillPreset, presetNeedsPr } from "./presets";
import { AgentControls } from "./composer/AgentControls";
import { AnswerList } from "./composer/AnswerList";
import { AskStrip } from "./composer/AskStrip";
import { SuggestStrip } from "./composer/SuggestStrip";
import { answersMessage, quickReplies, type Answer } from "./composer/answers";
import type { Asks } from "./asks/types";
import { AttachmentTray } from "./composer/AttachmentTray";
import { Autocomplete } from "./composer/Autocomplete";
import { GitHubPicker } from "./composer/GitHubPicker";
import { Menu } from "./composer/Menu";
import { PresetTray } from "./composer/PresetTray";
import { QueueList } from "./composer/QueueList";
import { SendControls } from "./composer/SendControls";
import type {
  Attachment,
  Behavior,
  ImageAttachment,
  Outgoing,
} from "./composer/types";
import { useAddFiles, useAttachmentDraft } from "./composer/useAttachments";
import { useAutocomplete, type DraftSource } from "./composer/useAutocomplete";
import { insertAtCaret, uid } from "./composer/util";
import "./composer.css";
import { plainText } from "./ui";

// The composer's pieces live in src/composer/; importers keep using this module.
export type {
  Attachment,
  Behavior,
  ImageAttachment,
  Outgoing,
} from "./composer/types";
export {
  MAX_IMAGE,
  MOD,
  RASTER,
  insertAtCaret,
  readDataUrl,
} from "./composer/util";

/** The composer of an agent not yet started (the New agent view): its first
 * message goes to `onSend`, which creates the agent. */
export type ComposerDraft = {
  /** Where /skills and @files come from, once a folder is chosen. */
  source?: DraftSource;
  host?: string;
  /** Provider, model, thinking and mode pickers, in place of the agent's. */
  controls: ReactNode;
};

// ── Composer ─────────────────────────────────────────────────────────────────
export function Composer({
  activity,
  agent,
  draft,
  running,
  disabled,
  disabledReason,
  started,
  modes,
  mode,
  onSetMode,
  onSend,
  onCancel,
  onNotice,
  onArchive,
  onFreshDraft,
  promptHistory,
  dropFiles,
  answerQuote,
  insertText,
  replyAsks,
  inputId = "composer",
  label = "Message agent...",
  placeholder: hint,
  draftOwner = "dispatch",
  initialText = "",
  mailAfter,
  mailEnabled = false,
  draftScope = "",
  onQueued,
  pullRequest,
  usage,
  active: isActive = true,
  canArchivePinned = false,
}: {
  /** Current-work summary, kept with the sticky input. */
  activity?: ReactNode;
  /** The agent written to; absent for a `draft`. */
  agent?: Agent;
  draft?: ComposerDraft;
  running: boolean;
  disabled: boolean;
  disabledReason?: string;
  /** The conversation has a turn: its settings are shown, not offered. */
  started: boolean;
  modes: Mode[];
  mode?: string;
  onSetMode: (id: string) => void;
  onSend: (message: Outgoing) => Promise<boolean>;
  onCancel: () => Promise<void>;
  onNotice: (message: string) => void;
  onArchive: () => void;
  /** Archive and start a new draft; `keepSettings` carries over the
   *  agent's provider, model, thinking and mode (/clear). */
  onFreshDraft: (keepSettings?: boolean) => void;
  promptHistory: string[];
  /** Files dropped anywhere on the session panel. */
  dropFiles: { files: File[]; at: number } | null;
  /** A question quoted from the agent's reply, to answer in this message. */
  answerQuote?: { text: string; at: number } | null;
  /** Text to put in the message box (a screen capture's tidied transcript): the whole of an empty one, else after what's there. */
  insertText?: { text: string; at: number } | null;
  /** What the agent's last reply asks, as a decision model judged it. */
  replyAsks?: Asks;
  /** The input's id: `composer` is the one the shortcuts focus. */
  inputId?: string;
  label?: string;
  placeholder?: string;
  /** Whose draft a `draft` composer keeps (a new agent's by default). */
  draftOwner?: string;
  initialText?: string;
  /** Kept apart from the agent's own draft (the Dungeon Board's dialogue box: ":world"), so two composers never
   * overwrite each other's text, attachments or answers. */
  draftScope?: string;
  mailAfter?: string;
  mailEnabled?: boolean;
  /** A message was queued (sent once the agent finishes). */
  onQueued?: () => void;
  /** The workspace's pull request, which a preset's `{{pr}}` names. */
  pullRequest?: { number: number; url?: string };
  /** The conversation's context usage, shown beside the model selector in the composer. */
  usage?: Usage;
  /** Whether this composer is in the active/focused tile and owns ⌘L and ⌘K presets. */
  active?: boolean;
  /** Whether /archive is available on a pinned (HQ) agent (true when sibling HQ threads exist). */
  canArchivePinned?: boolean;
}) {
  // A new agent's draft is kept as the dispatch draft always was.
  const owner = agent ? `${agent.id}${draftScope}` : draftOwner;
  const draftKey = `draft:${owner}`;
  const host = agent ? agent.host : draft?.host;
  const [text, setText] = useState(() => readStore(draftKey, initialText));
  const mail = useBotMail();
  const mailKey = "mail-recipients:" + owner;
  const [recipients, setRecipients] = useState<Recipient[]>(() => mailEnabled ? readStore(mailKey, []) : []);
  const retryKey = mailKey + ":attempt";
  const [savedAttempt] = useState(() => readStore<{signature:string;root:string;after?:string} | null>(retryKey,null));
  const retry = useRef(savedAttempt);
  const selectRecipients = (next: Recipient[]) => {
    if (next.length) writeStore(mailKey, next);
    else removeStore(mailKey);
    setRecipients(next);
    removeStore(retryKey);
    retry.current = null;
  };
  const [attachments, setAttachments] = useAttachmentDraft(owner);
  const answersKey = `answers:${owner}`;
  const [answers, setAnswers] = useState<Answer[]>(() =>
    readStore<Answer[]>(answersKey, []),
  );
  const [focusAnswer, setFocusAnswer] = useState<string | null>(null);
  // The reply whose detected questions were dismissed.
  const dismissKey = `asks-dismissed:${owner}`;
  const [dismissed, setDismissed] = useState(() => readStore(dismissKey, ""));
  const askedIn =
    replyAsks?.messageId ??
    replyAsks?.questions.map((q) => q.text).join("\n") ??
    "";
  const offered =
    !replyAsks || dismissed === askedIn
      ? []
      : replyAsks.questions.filter(
          (q) => !answers.some((a) => a.question === q.text),
        );
  // The reply whose suggested reply was sent or dismissed.
  const suggestKey = `suggest-dismissed:${owner}`;
  const [suggestDone, setSuggestDone] = useState(() => readStore(suggestKey, ""));
  const suggestedIn = `${askedIn}|${replyAsks?.suggestion ?? ""}`;
  // Never while the turn is read again: it may be the last reply's.
  const suggestion =
    replyAsks && !replyAsks.pending && !running && suggestDone !== suggestedIn
      ? replyAsks.suggestion
      : undefined;
  const settleSuggestion = () => {
    setSuggestDone(suggestedIn);
    writeStore(suggestKey, suggestedIn);
  };
  const addAnswer = (question: string, options?: string[], answer = "") => {
    const id = uid();
    setAnswers((all) => [...all, { id, question, answer, options }]);
    setFocusAnswer(id);
  };
  const [defaultBehavior, setDefaultBehavior] = useState<Behavior>(() =>
    readStore<Behavior>("send-behavior", "queue"),
  );
  const [sending, setSending] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [focused, setFocused] = useState(false);
  const [menu, setMenu] = useState<"attach" | "send" | "github" | null>(null);
  const [preview, setPreview] = useState<ImageAttachment | null>(null);
  const [caret, setCaret] = useState(0);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const area = useRef<HTMLTextAreaElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  // Empty drafts and queues are removed, not stored, for every agent ever opened.
  // Debounce non-empty draft writes so fast typing never stalls on synchronous localStorage IPC,
  // flushing synchronously on blur, unmount, key change, or pagehide.
  const pendingDraft = useRef<{ key: string; value: string } | null>(null);
  const flushDraft = useCallback(() => {
    const p = pendingDraft.current;
    if (!p) return;
    pendingDraft.current = null;
    if (p.value) writeStore(p.key, p.value);
    else removeStore(p.key);
  }, []);
  useEffect(() => {
    if (!text) {
      pendingDraft.current = null;
      removeStore(draftKey);
      return;
    }
    pendingDraft.current = { key: draftKey, value: text };
    const timer = window.setTimeout(flushDraft, 250);
    return () => {
      window.clearTimeout(timer);
    };
  }, [draftKey, text, flushDraft]);
  useEffect(() => {
    window.addEventListener("pagehide", flushDraft);
    return () => {
      window.removeEventListener("pagehide", flushDraft);
      flushDraft();
    };
  }, [draftKey, flushDraft]);
  useEffect(() => {
    if (answers.length) writeStore(answersKey, answers);
    else removeStore(answersKey);
  }, [answersKey, answers]);
  useEffect(() => {
    const inserted = insertText?.text.trim();
    if (inserted) setText((t) => (t.trim() ? `${t.trimEnd()}\n\n${inserted}` : inserted));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [insertText]);
  useEffect(() => {
    const question = answerQuote?.text.trim();
    if (!question) return;
    const id = uid();
    setAnswers((all) => [...all, { id, question, answer: "" }]);
    setFocusAnswer(id);
  }, [answerQuote]);
  // Where the caret goes once new text is in (a preset), before any further key can land elsewhere.
  const caretAfter = useRef<number | null>(null);
  useLayoutEffect(() => {
    const at = caretAfter.current;
    caretAfter.current = null;
    if (at !== null) placeCaret(at);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  // Avoid setting height="auto" on every keystroke: single-line typing and forward
  // multi-line typing that doesn't wrap need zero DOM style mutations or flex reflows.
  const grown = useRef(false);
  const prevSizedText = useRef("");
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    const prev = prevSizedText.current;
    prevSizedText.current = text;
    if (!text) {
      if (grown.current || el.style.height) {
        el.style.height = "";
        grown.current = false;
      }
      return;
    }
    if (!grown.current) {
      if (el.scrollHeight > el.clientHeight + 1) {
        el.style.height = `${Math.min(el.scrollHeight, 260)}px`;
        grown.current = true;
      }
      return;
    }
    // Forward append on an already-grown textarea can only stay the same height or grow.
    if (text.length >= prev.length && text.startsWith(prev)) {
      if (el.scrollHeight > el.clientHeight + 1) {
        el.style.height = `${Math.min(el.scrollHeight, 260)}px`;
      }
      return;
    }
    el.style.height = "auto";
    if (el.scrollHeight <= el.clientHeight + 1) {
      el.style.height = "";
      grown.current = false;
    } else {
      el.style.height = `${Math.min(el.scrollHeight, 260)}px`;
    }
  }, [text]);

  // ── Attachments ──
  const addFiles = useAddFiles(agent?.id, host, onNotice, setAttachments);
  useEffect(() => {
    if (dropFiles?.files.length) void addFiles(dropFiles.files);
  }, [dropFiles, addFiles]);
  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = [...e.clipboardData.files];
    if (!files.length) return;
    e.preventDefault();
    // Attach the files; keep any text unless it only names those files.
    const extra = pastedText(
      files.map((f) => f.name),
      e.clipboardData.getData("text/plain"),
      e.clipboardData.getData("text/uri-list"),
    );
    if (extra) insertAtCaret(e.currentTarget, extra);
    void addFiles(
      files.map((f, i) =>
        f.name ? f : new File([f], `pasted-${i + 1}.png`, { type: f.type }),
      ),
    );
  };
  const removeAttachment = useCallback(
    (id: string) => setAttachments((all) => all.filter((x) => x.id !== id)),
    [setAttachments],
  );

  // ── Autocomplete: /commands and @files at the start of any word ──
  const suggestions = useAutocomplete({
    bots: mailEnabled && agent && mail && recipients.length < 4
      ? mail.people.filter(b => botKey(b.address) !== botKey(mail.source(agent)) && !recipients.some(p => botKey(p.address) === botKey(b.address)))
      : undefined,
    pinned: agent?.hq,
    canArchivePinned,
    agentId: agent?.id,
    draft: draft?.source,
    host,
    before: text.slice(0, caret),
    focused,
  });
  const { trigger, open, matches, active, setActive } = suggestions;
  /** A preset's prompt with `{{pr}}` filled in when the workspace has one; else left for you to fill. */
  const presetText = (prompt: string) =>
    pullRequest || !presetNeedsPr({ name: "", prompt }) ? fillPreset(prompt, pullRequest) : prompt;
  const choose = (index: number) => {
    const m = matches[index];
    if (!m || !trigger) return;
    if ("bot" in m) {
      selectRecipients([...recipients, m.bot]);
      setText(text.slice(0, trigger.start) + text.slice(caret));
      caretAfter.current = trigger.start;
      return;
    }
    if ("command" in m && m.command?.kind === "preset") {
      // The prompt takes the /name's place.
      const insert = presetText(m.command.prompt ?? "");
      caretAfter.current = trigger.start + insert.length;
      setText(text.slice(0, trigger.start) + insert + text.slice(caret));
      return;
    }
    if ("command" in m && m.command?.kind === "client") {
      setText("");
      if (m.command.name === "archive") onArchive();
      else onFreshDraft(m.command.name === "clear");
      return;
    }
    const insert =
      "command" in m && m.command
        ? `/${m.command.name} `
        : "file" in m && m.file
          ? `@${m.file.path}${m.file.kind === "directory" ? "/" : " "}`
          : "";
    setText(text.slice(0, trigger.start) + insert + text.slice(caret));
    requestAnimationFrame(() => placeCaret(trigger.start + insert.length));
  };
  const placeCaret = (pos: number) => {
    const el = area.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(pos, pos);
    setCaret(pos);
  };

  // ── Sending ──
  const ready = attachments.every(
    (a) => a.kind !== "file" || a.status === "ready",
  );
  const hasContent =
    Boolean(answersMessage(answers, text)) || attachments.length > 0;
  /** A /skill you sent, for the app's skill usage record (src/skillUsage.ts). */
  const noteSkill = (value: string) =>
    noteSkillRun(value, {
      commands: suggestions.commands,
      agent: agent?.id,
      host,
      provider: agent?.provider ?? draft?.source?.provider,
      cwd: agent?.cwd ?? draft?.source?.cwd,
    });
  /** Send the draft; `only`, in place of its answers, for a quick reply. */
  const submit = async (how: Behavior = defaultBehavior, only?: Answer[]) => {
    const asked = only ?? answers;
    const value = answersMessage(asked, text);
    if (!(value || attachments.length) || sending || disabled || !ready) return;
    if (recipients.length) {
      if (!mailEnabled || !agent || !mail) return onNotice("This conversation cannot send bot questions.");
      if (asked.length || attachments.length || only) return onNotice("Bot questions are text only. Remove attachments and quick replies first.");
      if (value.length > 4000) return onNotice("Keep bot questions under 4,000 characters.");
      if (mail.broker === undefined || mail.unavailable || mail.error) return onNotice("The bot inbox is unavailable. Your draft is still here.");
      const source = mail.source(agent);
      const targets = recipients.map(p => p.address);
      const signature = JSON.stringify([source, targets, value, mail.broker]);
      if (retry.current?.signature !== signature) retry.current = {signature, root: newMessageId(), after: mailAfter};
      writeStore(retryKey, retry.current);
      const {root, after} = retry.current;
      setSending(true);
      try {
        await mail.ask({root, source, targets, question:value, after}, mail.broker);
        pendingDraft.current = null;
        removeStore(draftKey);
        setText("");
        selectRecipients([]);
        setHistoryIndex(-1);
        soundEvent("sent");
      } catch(e) { onNotice(errorMessage(e) || "Check the inbox before resending."); }
      finally { setSending(false); }
      return;
    }
    const draftText = text;
    const items = attachments;
    if (running && how === "queue" && agent) {
      // The draft stays until the queue has it saved.
      setSending(true);
      try {
        await enqueue(agent.id, value, items);
        noteSkill(value);
        // Cleared in storage now, as well as below: a composer that closes as it queues (the dialogue box's) can be
        // gone before its own effects would.
        pendingDraft.current = null;
        removeStore(draftKey);
        removeStore(answersKey);
        soundEvent("sent");
        setText("");
        setAnswers([]);
        setAttachments([]);
        setHistoryIndex(-1);
        onQueued?.();
      } catch (e) {
        soundEvent("actionFailed");
        onNotice(
          `${errorMessage(e) || "Couldn't queue the message."} Your message is still here.`,
        );
      } finally {
        setSending(false);
      }
      return;
    }
    setSending(true);
    pendingDraft.current = null;
    removeStore(draftKey);
    setText("");
    setAnswers([]);
    setAttachments([]);
    setHistoryIndex(-1);
    const ok = await onSend(
      toOutgoing(
        value,
        items,
        running ? (how === "queue" ? "steer" : how) : undefined,
      ),
    );
    if (ok) noteSkill(value);
    if (!ok) {
      setText(draftText);
      setAnswers(asked);
      setAttachments(items);
      if (draftText) writeStore(draftKey, draftText);
    }
    setSending(false);
    area.current?.focus();
  };

  /** A quick reply sends at once when it answers the reply's only question
   *  and nothing else is drafted; otherwise it fills that answer. */
  const quick = (question: string, options: string[] | undefined, value: string) => {
    const only =
      replyAsks?.questions.length === 1 &&
      !text.trim() &&
      !attachments.length &&
      answers.every((a) => a.question === question);
    if (only) {
      void submit(defaultBehavior, [{ id: uid(), question, answer: value }]);
      return;
    }
    if (answers.some((a) => a.question === question))
      setAnswers((all) =>
        all.map((a) => (a.question === question ? { ...a, answer: value } : a)),
      );
    else setAnswers((all) => [...all, { id: uid(), question, answer: value, options }]);
  };

  /** A preset button sends its prompt now, as the send button would (queued while the agent works, by
   *  default); the draft stays. One whose `{{pr}}` has no pull request to name isn't sent. */
  const sendPreset = async (prompt: string) => {
    const value = presetText(prompt).trim();
    if (!value || sending || disabled || (presetNeedsPr({ name: "", prompt }) && !pullRequest)) return;
    setSending(true);
    try {
      if (running && defaultBehavior === "queue" && agent) {
        await enqueue(agent.id, value, []);
        soundEvent("sent");
        onQueued?.();
      } else
        await onSend(
          toOutgoing(value, [], running ? (defaultBehavior === "queue" ? "steer" : defaultBehavior) : undefined),
        );
    } catch (e) {
      soundEvent("actionFailed");
      onNotice(errorMessage(e) || "Couldn't send the preset.");
    } finally {
      setSending(false);
    }
  };

  /** Send the suggested reply as it is; the draft stays. */
  const sendSuggestion = async (value: string) => {
    if (sending || disabled) return;
    setSending(true);
    settleSuggestion();
    if (!(await onSend(toOutgoing(value, [])))) setSuggestDone("");
    setSending(false);
  };

  const editQueued = (taken: { item: Queued; attachments: Attachment[] }) => {
    setText((t) => (t.trim() ? `${t}\n${taken.item.text}` : taken.item.text));
    setAttachments((a) => [...a, ...taken.attachments]);
    requestAnimationFrame(() => placeCaret(area.current?.value.length || 0));
  };
  const cancelAgent = async () => {
    setCancelling(true);
    await onCancel();
    setCancelling(false);
  };

  // ── ⌘K's presets: the prompt goes in the message box, the whole of an empty one, else after what's there ──
  const presetRef = useRef({ text, presetText, sendPreset });
  presetRef.current = { text, presetText, sendPreset };
  useEffect(() => {
    if (!agent || draftScope || !isActive) return;
    return onOwnedAppCommand("agent-preset", (arg) => {
      if (disabled) return;
      const { text: now, presetText: fill, sendPreset: send } = presetRef.current;
      if (arg && typeof arg === "object" && "send" in arg && "prompt" in arg && typeof arg.prompt === "string") {
        void send(arg.prompt);
        return;
      }
      if (typeof arg !== "string") return;
      const inserted = fill(arg).trim();
      if (!inserted) return;
      const next = now.trim() ? `${now.trimEnd()}\n\n${inserted}` : inserted;
      caretAfter.current = next.length;
      setText(next);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agent?.id, draftScope, disabled, isActive]);

  useEffect(() => {
    if (!mailEnabled || !isActive || disabled || sending) return;
    return onOwnedAppCommand("mention-bot", () => {
      const next = text.trimEnd() + (text.trim() ? " @" : "@");
      setText(next);
      requestAnimationFrame(() => placeCaret(next.length));
    });
  }, [mailEnabled, isActive, disabled, sending, text]);

  // ── Global shortcut: ⌘L focuses the composer ──
  // Not from behind a dialog: it would type into a field the dialog hides
  // (Dispatch gives ⌘L its own meaning).
  // A scoped composer (the dialogue box's) leaves ⌘L to the page's own.
  useEffect(() => {
    if (draftScope || !isActive) return;
    const handler = (e: globalThis.KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      if (e.key.toLowerCase() === "l" && !modalOpen() && !e.defaultPrevented) {
        e.preventDefault();
        area.current?.focus();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [draftScope, isActive]);

  /** Escape and the send keys, in the message box or an answer field. */
  const sendKeys = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return true;
    if (e.key === "Escape") {
      (e.target as HTMLElement).blur();
      return true;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      // A held Enter sends once.
      if (e.repeat) return true;
      if (e.metaKey || e.ctrlKey)
        void submit(running ? "interrupt" : defaultBehavior);
      else if (e.altKey) void submit(running ? "steer" : defaultBehavior);
      else void submit();
      return true;
    }
    return false;
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (open && matches.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setActive(
          (i) =>
            (i + (e.key === "ArrowDown" ? 1 : -1) + matches.length) %
            matches.length,
        );
        return;
      }
      if (e.key === " " && trigger?.type === "file" && trigger.query && !suggestions.filesLoading) {
        const name = trigger.query.toLowerCase();
        const exact = matches.filter(m => "bot" in m && m.bot.address.name.toLowerCase() === name);
        if (exact.length === 1 && !matches.some(m => "file" in m && m.file?.path.toLowerCase() === name)) {
          e.preventDefault();
          choose(matches.indexOf(exact[0]));
          return;
        }
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        choose(Math.min(active, matches.length - 1));
        return;
      }
    }
    if (open && e.key === "Escape") {
      e.preventDefault();
      suggestions.dismiss();
      return;
    }
    if (sendKeys(e)) return;
    // Recall earlier prompts from an empty composer.
    if (
      (e.key === "ArrowUp" || e.key === "ArrowDown") &&
      promptHistory.length
    ) {
      const el = e.currentTarget;
      const atEdge =
        e.key === "ArrowUp"
          ? el.selectionStart === 0
          : el.selectionEnd === el.value.length;
      if (!atEdge || (historyIndex < 0 && text.trim())) return;
      const next = historyIndex + (e.key === "ArrowUp" ? 1 : -1);
      if (next < -1 || next >= promptHistory.length) return;
      e.preventDefault();
      setHistoryIndex(next);
      setText(next < 0 ? "" : promptHistory[promptHistory.length - 1 - next]);
    }
  };

  const placeholder = disabled
    ? disabledReason || "This agent can't receive messages right now."
    : answers.length
      ? "Anything else to add"
      : hint || "Message the agent, tag @files, or use /commands and /skills";

  return (
    <div className="composer-shell">
      {agent && (
        <QueueList
          agent={agent}
          running={running}
          disabled={disabled}
          onNotice={onNotice}
          onEdit={editQueued}
        />
      )}
      {activity}
      {offered.length > 0 && (
        <AskStrip
          questions={offered}
          messageId={replyAsks?.messageId}
          answering={replyAsks?.answering}
          disabled={disabled}
          onAnswer={(q) => addAnswer(q.text, quickReplies(q))}
          onAnswerAll={() => {
            const added = offered.map((q) => ({
              id: uid(),
              question: q.text,
              answer: "",
              options: quickReplies(q),
            }));
            setAnswers((all) => [...all, ...added]);
            setFocusAnswer(added[0].id);
          }}
          onQuick={(q, value) => quick(q.text, quickReplies(q), value)}
          onDismiss={() => {
            setDismissed(askedIn);
            writeStore(dismissKey, askedIn);
          }}
        />
      )}
      {suggestion && (
        <SuggestStrip
          suggestion={suggestion}
          disabled={disabled || sending}
          onSend={() => void sendSuggestion(suggestion)}
          onDismiss={settleSuggestion}
        />
      )}
      {agent && !draftScope && (
        <PresetTray
          disabled={disabled || sending}
          hasPr={!!pullRequest}
          onSend={(p) => void sendPreset(p.prompt)}
        />
      )}
      <div
        className={`composer2 ${disabled ? "disabled" : ""} ${focused ? "focused" : ""}`}
      >
        {recipients.length > 0 && <div className="mail-recipients">
          <span>Ask separately</span>
          {recipients.map(p => <button key={botKey(p.address)} type="button" disabled={sending}
            aria-label={"Remove " + p.address.name} data-tip={p.projectName + " · " + p.hostLabel}
            onClick={() => selectRecipients(recipients.filter(other => other !== p))}>
            @{p.address.name} · {p.hostLabel}<X size={12}/>
          </button>)}
        </div>}
        <Autocomplete
          agent={agent}
          folder={draft?.source?.cwd}
          suggestions={suggestions}
          onChoose={choose}
        />
        {attachments.length > 0 && (
          <AttachmentTray
            attachments={attachments}
            onOpen={setPreview}
            onRemove={removeAttachment}
          />
        )}
        {answers.length > 0 && (
          <AnswerList
            answers={answers}
            disabled={disabled}
            focusId={focusAnswer}
            onChange={(id, value) =>
              setAnswers((all) =>
                all.map((a) => (a.id === id ? { ...a, answer: value } : a)),
              )
            }
            onRemove={(id) => {
              setAnswers((all) => all.filter((a) => a.id !== id));
              area.current?.focus();
            }}
            onQuick={(a, value) => quick(a.question, a.options, value)}
            onKeyDown={(e) => void sendKeys(e)}
          />
        )}
        <textarea
          {...plainText}
          id={inputId}
          ref={area}
          rows={1}
          value={text}
          disabled={disabled || (recipients.length > 0 && sending)}
          placeholder={recipients.length ? "Ask a read-only question. Only this text is shared." : placeholder}
          aria-label={label}
          onChange={(e) => {
            setText(e.target.value);
            setCaret(e.target.selectionStart);
            setHistoryIndex(-1);
          }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            flushDraft();
            setFocused(false);
          }}
          onPaste={onPaste}
          onKeyDown={onKeyDown}
        />
        <div className="composer-row">
          <div className="composer-left">
            <span className="menu-anchor">
              <button
                className="tool"
                data-tip="Add attachment"
                aria-label="Add attachment"
                aria-haspopup="menu"
                aria-expanded={menu === "attach" || menu === "github"}
                disabled={disabled}
                onClick={() => setMenu(menu === "attach" ? null : "attach")}
              >
                <Plus size={15} />
              </button>
              {menu === "attach" && (
                <Menu onClose={() => setMenu(null)} label="Add attachment">
                  <button
                    aria-description="Attach PNG, JPEG, GIF or WebP images (or paste or drop them)"
                    role="menuitem"
                    onClick={() => (setMenu(null), imageInput.current?.click())}
                  >
                    <ImagePlus size={14} /> Add image
                  </button>
                  {/* Uploads and GitHub items go to an agent's host: not before it starts. */}
                  {agent && (
                    <button
                      aria-description="Upload any file for the agent to read (up to 50 MB)"
                      role="menuitem"
                      onClick={() => (
                        setMenu(null),
                        fileInput.current?.click()
                      )}
                    >
                      <Upload size={14} /> Upload file
                    </button>
                  )}
                  {agent && (
                    <button
                      aria-description="Search this repository's GitHub issues and pull requests"
                      role="menuitem"
                      onClick={() => setMenu("github")}
                    >
                      <GitPullRequest size={14} /> Add issue or PR
                    </button>
                  )}
                </Menu>
              )}
              {menu === "github" && agent && (
                <GitHubPicker
                  agentId={agent.id}
                  host={host}
                  onClose={() => setMenu(null)}
                  onPick={(item) => {
                    setAttachments((a) =>
                      a.some(
                        (x) => x.kind === "github" && x.item.url === item.url,
                      )
                        ? a
                        : [...a, { kind: "github", id: uid(), item }],
                    );
                    setMenu(null);
                    area.current?.focus();
                  }}
                />
              )}
            </span>
            {agent ? (
              <AgentControls
                agent={agent}
                modes={modes}
                mode={mode}
                onSetMode={onSetMode}
                disabled={disabled}
                readOnly={started}
                usage={usage}
                onNotice={onNotice}
              />
            ) : (
              draft?.controls
            )}
          </div>
          <div className="composer-right">
            <SendControls
              botQuestion={recipients.length > 0}
              running={running && !recipients.length}
              disabled={disabled}
              sending={sending}
              cancelling={cancelling}
              hasContent={hasContent}
              ready={ready}
              hideOptions={!agent || !!recipients.length}
              defaultBehavior={defaultBehavior}
              menuOpen={menu === "send"}
              onToggleMenu={() => setMenu(menu === "send" ? null : "send")}
              onCloseMenu={() => setMenu(null)}
              onChooseBehavior={(b) => {
                setDefaultBehavior(b);
                writeStore("send-behavior", b);
                setMenu(null);
              }}
              onSubmit={(how) => void submit(how)}
              onCancel={() => void cancelAgent()}
            />
          </div>
        </div>
        <input
          ref={imageInput}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          multiple
          hidden
          onChange={(e) => {
            void addFiles([...(e.target.files || [])]);
            e.target.value = "";
          }}
        />
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            void addFiles([...(e.target.files || [])]);
            e.target.value = "";
          }}
        />
      </div>
      {preview && (
        <Lightbox
          shown={{ url: preview.dataUrl, alt: "", name: preview.name }}
          onClose={() => setPreview(null)}
        />
      )}
    </div>
  );
}
