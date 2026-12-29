import { File as FileIcon, LoaderCircle, Slash } from "lucide-react";
import { BotAvatar } from "../crew/BotAvatar";
import { pathText } from "../names";
import { placePopover } from "../popover";
import type { Agent } from "../types";
import type { useAutocomplete } from "./useAutocomplete";

/** The /commands and @files suggestion list above the text area. */
export function Autocomplete({
  agent,
  folder,
  suggestions,
  onChoose,
}: {
  /** Whose files are listed: an agent's, or a draft's `folder`. */
  agent?: Agent;
  folder?: string;
  suggestions: ReturnType<typeof useAutocomplete>;
  onChoose: (index: number) => void;
}) {
  const {
    open,
    trigger,
    matches,
    filesLoading,
    commands,
    commandError,
    active,
    setActive,
  } = suggestions;
  if (
    !open ||
    !(
      matches.length > 0 ||
      (trigger?.type === "file" && filesLoading) ||
      commands === null ||
      commandError
    )
  )
    return null;
  const withBots = matches.some(m => "bot" in m);
  const withPresets = matches.some((m) => m.command?.kind === "preset");
  return (
    <div
      ref={placePopover}
      className="autocomplete"
      role="listbox"
      aria-label={
        trigger?.type === "file"
          ? withBots ? "Bots and files" : "Files"
          : withPresets
            ? "Commands, skills and presets"
            : "Commands and skills"
      }
    >
      <div className="autocomplete-head">
        {trigger?.type === "file" ? (
          <>
            <FileIcon size={11} /> {withBots ? "Bots and files in" : "Files in"}{" "}
            {pathText(
              (agent?.cwd ?? folder ?? "").split("/").slice(-2).join("/"),
              agent ? [agent.id, agent.shortId] : [],
            )}
          </>
        ) : (
          <>
            <Slash size={11} /> Commands &amp; skills{withPresets && <> &amp; presets</>}
          </>
        )}
        {(filesLoading ||
          (trigger?.type === "command" && commands === null)) && (
          <LoaderCircle size={11} className="spinning" />
        )}
      </div>
      {commandError && trigger?.type === "command" && (
        <p className="autocomplete-note">{commandError}</p>
      )}
      {matches.map((m, i) => (
        <button
          aria-description={
            "command" in m && m.command?.kind === "preset"
              ? `Puts this preset prompt in the message box: ${(m.command.prompt ?? "").slice(0, 200)}`
              : "command" in m && m.command
              ? `/${m.command.name}${m.command.description ? ` — ${m.command.description}` : ""}`
              : "file" in m && m.file
                ? `Insert @${m.file.path}`
                : undefined
          }
          key={m.key}
          role="option"
          aria-selected={i === active}
          className={i === active ? "active" : ""}
          onMouseDown={(e) => {
            e.preventDefault();
            onChoose(i);
          }}
          onMouseMove={() => i !== active && setActive(i)}
          ref={(el) => {
            if (el && i === active) el.scrollIntoView({ block: "nearest" });
          }}
        >
          {"bot" in m ? (
            <>
              <BotAvatar size={22} avatar={m.bot.avatar} state={m.bot.offline ? "offline" : "idle"} />
              <b>@{m.bot.address.name}</b>
              <span>{m.bot.projectName} · {m.bot.hostLabel}{m.bot.offline && " · Offline"}</span>
              <em>bot</em>
            </>
          ) : "command" in m && m.command ? (
            <>
              <b>{m.command.kind === "preset" ? "" : "/"}{m.command.name}</b>
              {m.command.argumentHint && <code>{m.command.argumentHint}</code>}
              <span>{m.command.description}</span>
              <em className={m.command.kind}>
                {m.command.kind === "client" ? "app" : m.command.kind}
              </em>
            </>
          ) : "file" in m && m.file ? (
            <>
              <FileIcon size={12} />
              <b className="path">{m.file.path}</b>
              {m.file.kind === "directory" && <em>folder</em>}
            </>
          ) : null}
        </button>
      ))}
      {trigger?.type === "file" && !filesLoading && !matches.length && (
        <p className="autocomplete-note">No matching files.</p>
      )}
    </div>
  );
}
