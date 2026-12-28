/** Changing how a bot looks: the avatar editor (`<bot-studio>`, @diagonal-hq/bot-studio) in the app's colours, and the
 * bot dialog's avatar row, which rolls another look or opens that editor in place. */
import { Palette, Shuffle } from "lucide-react";
import type { Recipe } from "@diagonal-hq/bot-studio";
import type {} from "@diagonal-hq/bot-studio/react";
import "@diagonal-hq/bot-studio/studio";
import { anotherLook } from "./botLooks";
import { BotAvatar } from "./crew/BotAvatar";

/** The editor keeps its own undo history and says each change, a drag's or a slider's as it moves. */
export function AvatarStudio({ avatar, onChange }: { avatar: Recipe; onChange: (avatar: Recipe) => void }) {
  return (
    <bot-studio
      className="hq-avatar-studio"
      bot={JSON.stringify(avatar)}
      oninput={(e) => onChange(e.detail)}
      onchange={(e) => onChange(e.detail)}
    />
  );
}

export function AvatarField({
  avatar,
  team,
  open,
  disabled,
  onOpen,
  onChange,
}: {
  avatar: Recipe;
  /** The other bots' looks, which a shuffle keeps away from. */
  team: Recipe[];
  /** The editor shows beneath. */
  open: boolean;
  disabled?: boolean;
  onOpen: (open: boolean) => void;
  onChange: (avatar: Recipe) => void;
}) {
  return (
    <div className="hq-instructions hq-avatar-field" role="group" aria-label="Avatar">
      {!open && <BotAvatar avatar={avatar} state="idle" size={56} />}
      <span className="hq-avatar-label">Avatar</span>
      {!open && (
        <button type="button" className="ghost-btn" disabled={disabled} onClick={() => onChange(anotherLook(avatar, team))}>
          <Shuffle size={13} aria-hidden="true" />
          Shuffle
        </button>
      )}
      <button type="button" className="ghost-btn" disabled={disabled} aria-expanded={open} onClick={() => onOpen(!open)}>
        <Palette size={13} aria-hidden="true" />
        {open ? "Hide the editor" : "Customize…"}
      </button>
      {open && <AvatarStudio avatar={avatar} onChange={onChange} />}
    </div>
  );
}
