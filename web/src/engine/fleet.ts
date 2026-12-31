import { agentState, displayState, status } from "../../.blood/engine";
import type { State } from "../model/fleet";

// Ordered by workspace priority. These are the wire values in fleet.blood.
export const states: State[] = [
  "failed", "approval", "question", "asking", "done", "running", "idle", "offline",
];
const snapshotCodes = { failed: 0, attention: 1, unread: 4, running: 5, idle: 6 } as const;
type SnapshotState = keyof typeof snapshotCodes;
const snapshotStates = Object.fromEntries(
  Object.entries(snapshotCodes).map(([name, code]) => [code, name]),
) as Record<number, SnapshotState>;

export function snapshotState(pending: boolean, replied: boolean, failed: boolean, working: boolean) {
  return snapshotStates[agentState({ pending, replied, failed, working })];
}
export function shownState(state: SnapshotState, stale: boolean, question: boolean, asking: boolean) {
  return states[displayState({ state: snapshotCodes[state], stale, question, asking })];
}

// Daemons reuse the same handful of status words across a large snapshot.
const statusBits = new Map<string, number>();
export function classify(value: string) {
  const cached = statusBits.get(value);
  if (cached !== undefined) return cached;
  const bits = status(value);
  if (statusBits.size >= 128) statusBits.clear();
  statusBits.set(value, bits);
  return bits;
}
