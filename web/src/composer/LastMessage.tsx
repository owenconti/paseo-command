import { createContext, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { ChevronDown, MessageSquareText } from "lucide-react";
import { onOwnedAppCommand } from "../appCommands";
import type { AutolinkContext } from "../autolink";
import { Autolinks } from "../autolinkStore";
import { extractImages } from "../imageSource";
import type { UserMessage } from "../lastMessage";
import { loadSent } from "../sent";
import { UserText } from "../UserText";

/** Only the focused conversation tells ⌘K whether its preview is available and expanded. */
export const LastMessageContext = createContext<(expanded: boolean | null) => void>(() => {});

type Props = {
  message: UserMessage;
  active?: boolean;
  imageHost?: string;
  links?: AutolinkContext;
};

export function LastMessage({ message, ...props }: Omit<Props, "message"> & { message?: UserMessage }) {
  if (!message) return null;
  return <Preview key={message.messageId ?? message.text} message={message} {...props} />;
}

function Preview({ message, active = true, imageHost, links }: Props) {
  const [open, setOpen] = useState(false);
  const report = useContext(LastMessageContext);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const { text, messageId, images } = message;
  const preview = useMemo(() => {
    const prompt = extractImages(text);
    if (prompt.text.trim()) return prompt.text.trim();
    const sent = loadSent(messageId);
    const count = prompt.images.length || images?.length || sent?.images.length;
    if (count) return count === 1 ? "1 image" : `${count} images`;
    return sent?.files[0]?.name || sent?.github[0]?.title || "";
  }, [text, messageId, images]);

  const available = active && !!preview;
  useEffect(() => {
    if (!available) return;
    report(open);
    const off = onOwnedAppCommand("agent-last-message", () => setOpen((expanded) => !expanded));
    return () => {
      off();
      report(null);
    };
  }, [available, open, report]);

  if (!preview) return null;
  return (
    <div
      className="last-message"
      data-expanded={open || undefined}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        trigger.current?.focus({ preventScroll: true });
      }}
    >
      <button
        type="button"
        ref={trigger}
        className="last-message-toggle"
        aria-label={open ? "Collapse your last message" : "Expand your last message"}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-description={open ? undefined : preview.slice(0, 240)}
        onClick={() => setOpen(!open)}
      >
        <MessageSquareText size={14} aria-hidden="true" />
        <span className="last-message-label">{open ? "Your last message" : "You"}</span>
        {!open && <span className="last-message-summary" dir="auto">{preview}</span>}
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <div id={id} className="last-message-body" role="region" aria-label="Your last message" tabIndex={0}>
          <Autolinks.Provider value={links}>
            <UserText text={text} messageId={messageId} imageHost={imageHost} pendingImages={images} full />
          </Autolinks.Provider>
        </div>
      )}
    </div>
  );
}
