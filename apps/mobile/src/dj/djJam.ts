/**
 * DJ Jam (spec #2118), canvas mock: DJ's mode, the people picked for a Jam
 * and whether the queue playing is one. Kept in memory only; the real
 * selection, its bounds and the queue's attribution belong in Core.
 */
import { useSyncExternalStore } from "react";

/** The owner's own tile in Jam's grid. */
export const JAM_YOU = "you";
/** A Jam takes between 2 and 6 people, the owner counted. */
export const JAM_MIN = 2;
export const JAM_MAX = 6;

export type DjMode = "dj" | "jam";

interface JamState {
  readonly mode: DjMode;
  /** Account ids in selection order, [JAM_YOU] for the owner. */
  readonly picked: readonly string[];
  /** The people the queue playing is a Jam of, in order, or null when it isn't one. */
  readonly playing: readonly { readonly id: string; readonly name: string }[] | null;
}

let state: JamState = { mode: "dj", picked: [JAM_YOU], playing: null };
const listeners = new Set<() => void>();

const set = (next: Partial<JamState>): void => {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
};

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const djJam = {
  get: (): JamState => state,
  set,
  /** Selects or unselects [id], never past [JAM_MAX]. */
  toggle: (id: string): void => {
    const picked = state.picked.includes(id)
      ? state.picked.filter((each) => each !== id)
      : state.picked.length >= JAM_MAX
        ? state.picked
        : [...state.picked, id];
    set({ picked });
  },
  useValue: (): JamState => useSyncExternalStore(subscribe, () => state),
};
