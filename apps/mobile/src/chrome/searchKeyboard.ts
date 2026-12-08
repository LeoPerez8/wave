import { useSyncExternalStore } from "react";

/** Where the keyboard is in its travel. */
export type KeyboardPhase = "opening" | "open" | "closing" | "closed";

/**
 * The keyboard as the JS side hears it while Search's field is on the tab
 * bar's row (#1946). The field and the filter pills follow its frames on the
 * UI thread (`useKeyboardRide`); this is what the rest needs: the mini player
 * steps aside while it's [up], and Search's lists pad for the [height] it
 * settled at.
 */
export interface SearchKeyboard {
  /** From the moment it starts opening until it has closed. */
  readonly up: boolean;
  /** Its height when open, in dp, the navigation bar included; 0 when closed. */
  readonly height: number;
}

const CLOSED: SearchKeyboard = { up: false, height: 0 };
let value: SearchKeyboard = CLOSED;
const listeners = new Set<() => void>();

/**
 * The keyboard is in [phase] at [height]. Only an open keyboard's height is
 * kept: on the way up or down the lists keep the room they had.
 */
export function followSearchKeyboard(phase: KeyboardPhase, height: number): void {
  const next: SearchKeyboard =
    phase === "closed" ? CLOSED : { up: true, height: phase === "open" ? height : value.height };
  if (next.up === value.up && next.height === value.height) return;
  value = next;
  for (const listener of listeners) listener();
}

export const searchKeyboard = {
  get: (): SearchKeyboard => value,
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

const ignore = (): (() => void) => () => {};
const closed = (): SearchKeyboard => CLOSED;

/**
 * The keyboard on Search; with [follow] false it hears nothing and reads
 * closed, so a list on another tab never renders for it.
 */
export const useSearchKeyboard = (follow = true): SearchKeyboard =>
  useSyncExternalStore(
    follow ? searchKeyboard.subscribe : ignore,
    follow ? searchKeyboard.get : closed,
  );
