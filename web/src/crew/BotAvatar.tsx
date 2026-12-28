/** A Bot's own avatar (@diagonal-hq/bot-studio, drawn in code from its recipe), where another agent has its robot: only
 * Bots have one, so an agent's robot still says its model by its colour. Its face and pose follow the bot's state. The
 * package moves every avatar on the page from one timer, sliding strips drawn once, as `frameClock.ts` does the robots. */
import type { Recipe, State as Pose } from "@diagonal-hq/bot-studio";
import type {} from "@diagonal-hq/bot-studio/react";
import "@diagonal-hq/bot-studio";
import "@diagonal-hq/bot-studio/styles";
import type { State } from "../model/fleet";

const POSE: Record<State, Pose> = {
  idle: "idle",
  running: "working",
  done: "done",
  approval: "approval",
  question: "question",
  asking: "question",
  failed: "failed",
  offline: "offline",
};

/** `avatar` null holds its place while the settings are read. Named beside it wherever it shows, so it is decoration. */
export function BotAvatar({ avatar, state, size }: { avatar: Recipe | null; state: State; size: number }) {
  return (
    <span className="crew-avatar" aria-hidden="true" style={{ width: Math.round(size / 1.08), height: size }}>
      {avatar && <bot-avatar bot={JSON.stringify(avatar)} state={POSE[state]} size={size} />}
    </span>
  );
}
