/** New looks for a bot, told apart from the team's (@diagonal-hq/bot-studio). */
import type { Recipe } from "@diagonal-hq/bot-studio";
import { ALIKE, difference, distinct } from "@diagonal-hq/bot-studio/distinct";

const apart = (look: Recipe, team: Recipe[]) => Math.min(Infinity, ...team.map((other) => difference(look, other)));

/** A new bot's look: its name's own when no other bot looks like that, else one that stands apart. */
export const firstLook = (seed: string, team: Recipe[]) => distinct(seed, team);

/** Another roll for the same bot, unlike the look it has and the team's: the first of a few that is, else the furthest. */
export function anotherLook(now: Recipe, team: Recipe[], roll = () => crypto.getRandomValues(new Uint32Array(1))[0]!.toString(36)): Recipe {
  const others = [now, ...team];
  let best: Recipe | undefined;
  let far = -1;
  for (let i = 0; i < 8; i++) {
    const look: Recipe = { v: now.v, seed: now.seed, mix: roll() };
    const gap = apart(look, others);
    if (gap >= ALIKE) return look;
    if (gap > far) [best, far] = [look, gap];
  }
  return best!;
}
