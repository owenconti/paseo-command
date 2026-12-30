import { useMemo, useState } from "react";
import { FileText, GitBranch } from "lucide-react";
import { autolinkRuns, canAutolink, fileTitle, type AutolinkRun } from "./autolink";
import { useAutolinkContext } from "./autolinkStore";
import { Lightbox, MarkdownImage } from "./Images";
import { extractImages } from "./imageSource";
import { loadSent, type SentAttachments } from "./sent";
import { urlRuns } from "./urlRuns";

function SentExtras({ sent }: { sent: SentAttachments }) {
  const [preview, setPreview] = useState<string | null>(null);
  return (
    <>
      {sent.images.length > 0 && (
        <div className="msg-images">
          {sent.images.map((src, i) => (
            <button
              key={i}
              type="button"
              data-tip="View image"
              aria-label="View attached image"
              aria-haspopup="dialog"
              onClick={() => setPreview(src)}
            >
              <img src={src} alt="Attached image" />
            </button>
          ))}
        </div>
      )}
      {preview && (
        <Lightbox
          shown={{ url: preview, alt: "Attached image", name: "" }}
          onClose={() => setPreview(null)}
        />
      )}
      {(sent.files.length > 0 || sent.github.length > 0) && (
        <div className="msg-attachments">
          {sent.files.map((f, i) => (
            <span key={`f${i}`} className="chip">
              <FileText size={12} />
              <span>{f.name}</span>
            </span>
          ))}
          {sent.github.map((g) => (
            <a
              key={g.url}
              className="chip"
              href={g.url}
              target="_blank"
              rel="noreferrer noopener"
            >
              <GitBranch size={12} />
              <span>
                #{g.number} {g.title}
              </span>
            </a>
          ))}
        </div>
      )}
    </>
  );
}

export function UserText({
  text,
  imageHost,
  messageId,
  full = false,
  pendingImages,
}: {
  text: string;
  imageHost?: string;
  messageId?: string;
  full?: boolean;
  pendingImages?: string[];
}) {
  const [open, setOpen] = useState(false);
  const sent = useMemo(() => loadSent(messageId) ?? (pendingImages?.length
    ? { images: pendingImages, files: [], github: [] }
    : null), [messageId, pendingImages]);
  // Images the daemon stored for this prompt appear as Markdown links to local files.
  const { images, text: rest } = useMemo(() => extractImages(text), [text]);
  const clean = rest.replace(/\n{3,}/g, "\n\n").trim();
  const links = useAutolinkContext();
  const runs = useMemo(
    () =>
      urlRuns(clean).flatMap((run): AutolinkRun[] =>
        run.href || !canAutolink(links) ? [run] : autolinkRuns(run.text, links),
      ),
    [clean, links],
  );
  const long = !full && (clean.length > 700 || clean.split("\n").length > 12);
  return (
    <>
      {sent && <SentExtras sent={sent} />}
      {images.length > 0 && (
        <div className="msg-images">
          {images.map((image, i) => (
            <MarkdownImage
              key={i}
              src={image.src}
              alt={image.alt}
              host={imageHost}
            />
          ))}
        </div>
      )}
      {clean && (
        <div className={`user-text ${long && !open ? "clamped" : ""}`}>
          {runs.map((run, i) =>
            run.file ? (
              <a
                key={i}
                href={run.href}
                className="file-link"
                title={fileTitle(run.file)}
                data-file-path={run.file.path}
                {...(run.file.reveal ? { "data-file-reveal": "true" } : {})}
                {...(imageHost ? { "data-file-host": imageHost } : {})}
                {...(run.file.line ? { "data-file-line": String(run.file.line) } : {})}
                {...(run.file.endLine ? { "data-file-end": String(run.file.endLine) } : {})}
              >
                {run.text}
              </a>
            ) : run.href ? (
              <a
                key={i}
                href={run.href}
                target="_blank"
                rel="noopener noreferrer"
              >
                {run.text}
              </a>
            ) : (
              run.text
            ),
          )}
        </div>
      )}
      {long && (
        <button
          aria-description={
            open ? "Show less of this message" : "Show all of this message"
          }
          className="link-btn"
          onClick={() => setOpen(!open)}
        >
          {open ? "Show less" : "Show more"}
        </button>
      )}
    </>
  );
}
