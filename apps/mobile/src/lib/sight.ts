/**
 * Screen sight, free of React Native and navigation: what `useScreenSight`
 * (src/lib/screenSight.ts) puts together, and how a screen follows an
 * external store only while it's in sight (#722).
 */
import type { LeavingScreen, LibraryQueries, LibraryQueryTraits, LibraryReads } from "@wave/core";
import { useMemo, useSyncExternalStore } from "react";

import { sightOf, type ScreenSight, type SightCondition } from "@wave/client/sight";

export { sightOf, type ScreenSight, type SightCondition };

/**
 * The screen known as [key] isn't the one a navigation under way is leaving (Core's
 * `createLeavingScreen`, #1605): while it is, its stores hold their updates as a hidden screen's
 * do, so they render nothing in the commit that shows the next screen. A component outside any
 * screen (no [key]) is never left.
 */
export const notLeaving = (
  leaving: Pick<LeavingScreen, "leaving" | "subscribe">,
  key: string | undefined,
): SightCondition => ({
  holds: () => key === undefined || !leaving.leaving(key),
  subscribe: (listener) =>
    key === undefined ? () => {} : leaving.subscribe((left) => listener(left !== key)),
});

/** A store as `useSyncExternalStore` reads it. */
interface FollowedStore<A> {
  readonly subscribe: (onChange: () => void) => () => void;
  readonly get: () => A;
}

/**
 * [store] as a screen follows it: while [sight] is out, [get] keeps answering
 * what it answered when the screen went out of sight and the store isn't
 * subscribed, so its changes render nothing. Coming back calls `onChange`
 * once if the store moved meanwhile. Make one per subscriber.
 */
const followInSight = <A>(sight: ScreenSight, store: FollowedStore<A>): FollowedStore<A> => {
  let held: { readonly value: A } | null = null;
  return {
    get: () => (held === null ? store.get() : held.value),
    subscribe: (onChange) => {
      let stopStore: (() => void) | null = null;
      const follow = (): void => {
        stopStore ??= store.subscribe(onChange);
      };
      const pause = (): void => {
        held ??= { value: store.get() };
        stopStore?.();
        stopStore = null;
      };
      if (sight.visible()) follow();
      else pause();
      const stopSight = sight.subscribe((visible) => {
        if (!visible) {
          pause();
          return;
        }
        const shown = held;
        held = null;
        follow();
        if (shown !== null && !Object.is(shown.value, store.get())) onChange();
      });
      return () => {
        stopSight();
        stopStore?.();
        stopStore = null;
        held = null;
      };
    },
  };
};

/**
 * Attaches the calling screen to shared query [key] (Core's
 * `createLibraryQueries`) and follows [sight]: out of sight it stops re-reading,
 * back in sight it catches up once. Returns how to detach.
 */
export const attachInSight = (
  queries: Pick<LibraryQueries<unknown>, "attach">,
  key: string,
  reads: LibraryReads,
  sight: ScreenSight,
  onChange: () => void,
  traits: LibraryQueryTraits<unknown> = {},
): (() => void) => {
  const attached = queries.attach(key, reads, {
    visible: sight.visible(),
    onChange,
    onStateChange: onChange,
    ...traits,
  });
  const stopWatching = sight.subscribe((visible) => (visible ? attached.show() : attached.hide()));
  return () => {
    stopWatching();
    attached.detach();
  };
};

/** Frame callbacks, as `requestAnimationFrame` and `cancelAnimationFrame` give them. */
export interface SightFrames {
  readonly request: (run: () => void) => number;
  readonly cancel: (id: number) => void;
}

/**
 * [sight] as a screen's own work follows it (#1554): out of sight at once, back
 * in sight only once the screen has drawn its first frame on its return, so
 * the work its return starts (reads, checks, state that renders) never holds
 * up that frame. The first frame callback after it comes back runs before the
 * frame paints, so it waits for the next one. A screen already in sight when
 * first followed counts as drawn. Make one per screen.
 */
export const sightAfterFrame = (sight: ScreenSight, frames: SightFrames): ScreenSight => {
  let drawn = sight.visible();
  let frame: number | null = null;
  let stopSight: (() => void) | null = null;
  const listeners = new Set<(visible: boolean) => void>();
  const tell = (visible: boolean): void => {
    for (const listener of listeners) listener(visible);
  };
  const giveUpFrame = (): void => {
    if (frame !== null) frames.cancel(frame);
    frame = null;
  };
  const onSight = (visible: boolean): void => {
    giveUpFrame();
    if (!visible) {
      if (!drawn) return;
      drawn = false;
      tell(false);
      return;
    }
    frame = frames.request(() => {
      frame = frames.request(() => {
        frame = null;
        if (drawn || !sight.visible()) return;
        drawn = true;
        tell(true);
      });
    });
  };
  return {
    visible: () => drawn && sight.visible(),
    subscribe: (listener) => {
      listeners.add(listener);
      if (stopSight === null) {
        drawn = sight.visible();
        stopSight = sight.subscribe(onSight);
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size > 0) return;
        stopSight?.();
        stopSight = null;
        giveUpFrame();
      };
    },
  };
};

/**
 * Runs [run] every [ms] while [sight] holds, and once each time the screen
 * comes back into sight; out of sight no timer runs. Returns how to stop.
 */
export const everyWhileInSight = (
  sight: ScreenSight,
  ms: number,
  run: () => void,
): (() => void) => {
  let timer: ReturnType<typeof setInterval> | null = null;
  const start = (): void => {
    timer ??= setInterval(run, ms);
  };
  const pause = (): void => {
    if (timer !== null) clearInterval(timer);
    timer = null;
  };
  if (sight.visible()) start();
  const stopWatching = sight.subscribe((visible) => {
    if (!visible) {
      pause();
      return;
    }
    run();
    start();
  });
  return () => {
    stopWatching();
    pause();
  };
};

/**
 * [subscribe] and [get]'s store as the calling component follows it: through
 * [sight] (`followInSight`), or always when [sight] is null. [subscribe] and
 * [get] must be stable (module functions, or memoized).
 */
export const useStoreInSight = <A>(
  sight: ScreenSight | null,
  subscribe: (onChange: () => void) => () => void,
  get: () => A,
): A => {
  const followed = useMemo(
    () => (sight === null ? { subscribe, get } : followInSight(sight, { subscribe, get })),
    [sight, subscribe, get],
  );
  return useSyncExternalStore(followed.subscribe, followed.get);
};
