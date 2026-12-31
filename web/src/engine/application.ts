import { useCallback, useReducer } from "react";
import type { DispatchTarget } from "../Dispatch";
import type { Selection } from "../types";
import { navigate, screen } from "../../.blood/engine";

type Worker = { id: string; subagent?: string } | null;
type Place = { kind: NonNullable<Selection>["type"]; id: string; host?: string; subagent?: string } | null;

type WindowState = {
  selected: Place;
  worker: Worker;
  adding: boolean;
  drafting: boolean;
  focus: number;
  draft: number;
};
type State = { control: WindowState; selection: Selection; target: DispatchTarget | null };
type Event =
  | { kind: "select" | "place" | "restore"; selected: Place }
  | { kind: "worker"; worker: Worker }
  | { kind: "dispatch"; target: DispatchTarget }
  | { kind: "add" | "dismiss" | "close-add" | "close-draft" }
  | { kind: "removed-agent"; id: string; selected: Place }
  | { kind: "removed"; id: string };

function place(selection: Selection): Place {
  if (!selection) return null;
  const { type, ...details } = selection;
  return { kind: type, ...details };
}

function initial(selection: Selection): State {
  return {
    control: { selected: place(selection), worker: null, adding: false, drafting: false, focus: selection ? 1 : 0, draft: 0 },
    selection, target: null,
  };
}

// React retains the original target (including any unsent handoff brief).
// Navigation passes only IDs and the event kind to the Blood application.
function step(state: State, event: Event): State {
  const control = navigate<WindowState>({
    state: state.control,
    event: event.kind === "dispatch" ? { kind: event.kind } : event,
  });
  const target = event.kind === "dispatch" ? event.target : control.drafting ? state.target : null;
  const old = state.control;
  if (JSON.stringify(control.worker) === JSON.stringify(old.worker)) control.worker = old.worker;
  let selection = state.selection;
  if (JSON.stringify(control.selected) !== JSON.stringify(old.selected)) {
    if (control.selected) {
      const { kind, ...details } = control.selected;
      selection = { type: kind, ...details };
    } else selection = null;
  }
  if (selection === state.selection && target === state.target && control.worker === old.worker &&
    control.adding === old.adding && control.focus === old.focus && control.draft === old.draft) return state;
  return { control, selection, target };
}

export function useNavigation(start: Selection) {
  const [state, send] = useReducer(step, start, initial);
  const select = useCallback((s: Selection) => send({ kind: "select", selected: place(s) }), []);
  const restore = useCallback((s: Selection) => send({ kind: "restore", selected: place(s) }), []);
  const setSelection = useCallback((s: Selection) => send({ kind: "place", selected: place(s) }), []);
  const setRosterWorker = useCallback((worker: Worker) => send({ kind: "worker", worker }), []);
  return {
    selection: state.selection, rosterWorker: state.control.worker, dispatchTarget: state.target,
    addingProject: state.control.adding, dispatchRevision: state.control.draft, focusRevision: state.control.focus,
    select, restore, setSelection, setRosterWorker, send,
  };
}

type Surface = {
  command: boolean; native: boolean; compact?: boolean; project: boolean; workspace: boolean;
  agent: boolean; adding: boolean; draft: boolean;
};
type Detail = "overview" | "agent" | "project" | "workspace" | "new-agent" | "add-project";
export const currentScreen = (surface: Surface) => screen<{ detail: Detail; panel: boolean }>(surface);
