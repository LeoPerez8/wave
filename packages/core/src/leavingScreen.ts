/**
 * The screen being left (#1605): from the moment a navigation begins until it settles, is called
 * off or fails, the screen in front at its start takes no updates, as a screen out of sight
 * already doesn't. What a play or a scan changed on it then can't render inside the commit that
 * shows the next screen; it catches up once if the navigation never took it away.
 */
import type { TimingKind } from "./timing.ts";

/** The steps that take the user away from the screen in front. What opens over it doesn't. */
const LEAVING_KINDS: ReadonlySet<TimingKind> = new Set<TimingKind>([
  "tab",
  "push",
  "pop",
  "artistLink",
  "albumLink",
  "goToArtist",
]);

/** A navigation whose end never comes stops holding the screen it left after this long. */
export const LEAVING_SCREEN_MAX_MS = 2000;

export interface LeavingScreenPorts {
  /** The key of the screen in front now (the focused route), or null when there is none. */
  readonly frontScreen: () => string | null;
  /** Runs [run] [ms] from now; returns how to call it off. */
  readonly later: (ms: number, run: () => void) => () => void;
  /** Runs [run] once the current turn ends (a microtask): a step superseded in it hands over. */
  readonly soon: (run: () => void) => void;
}

export interface LeavingScreen {
  /** Step [id] of [kind] began: a navigation marks the screen in front as leaving. */
  readonly started: (id: number, kind: TimingKind) => void;
  /** Step [id] settled, was called off or failed: the screen it left takes updates again. */
  readonly ended: (id: number) => void;
  /** Whether the screen known as [key] is being left. */
  readonly leaving: (key: string) => boolean;
  /** Calls [listener] with the leaving screen's key (null for none) each time it changes. */
  readonly subscribe: (listener: (key: string | null) => void) => () => void;
}

export const createLeavingScreen = (ports: LeavingScreenPorts): LeavingScreen => {
  let current: { readonly id: number; readonly key: string; readonly stop: () => void } | null =
    null;
  /** The step whose end is releasing its screen once the turn ends, if nothing takes over. */
  let ending: number | null = null;
  const listeners = new Set<(key: string | null) => void>();
  const set = (next: typeof current): void => {
    const was = current?.key ?? null;
    current?.stop();
    current = next;
    const now = current?.key ?? null;
    if (now === was) return;
    for (const listener of listeners) listener(now);
  };
  const release = (id: number): void => {
    if (current?.id === id) set(null);
  };
  return {
    started: (id, kind) => {
      ending = null;
      const key = LEAVING_KINDS.has(kind) ? ports.frontScreen() : null;
      if (key === null) {
        set(null);
        return;
      }
      const stop = ports.later(LEAVING_SCREEN_MAX_MS, () => release(id));
      set({ id, key, stop });
    },
    ended: (id) => {
      if (current?.id !== id) return;
      ending = id;
      ports.soon(() => {
        if (ending !== id) return;
        ending = null;
        release(id);
      });
    },
    leaving: (key) => current?.key === key,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};
