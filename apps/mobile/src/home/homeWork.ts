/**
 * Home's build runs only while Home is in sight (#1351): the mixes, the
 * recommendation snapshot they read and the Magic Queue carousel's seeds take
 * their turns through `homeWork.turn`, which waits while Home is out of sight
 * (another tab or a pushed screen shown, Now Playing over it, Wave in the
 * background). Work already in a slice finishes it; the next one waits for
 * Home to come back. Someone off Home who waits for that work (a Magic Queue
 * started from Search waiting for the snapshot) opens the gate while they
 * wait (`wanted`). While Home's screen waits to draw its first content
 * (`waitForContent`), its own work waits too, so none of it competes with
 * Home's first rows (#1487). On a phone judged weak, it also waits until the
 * owner stops navigating (`quietWith`, Core's `homeWorkOpensAt`, #1593), so its
 * slices don't fall between taps and land on the next one. Kept free of React
 * Native for the Node tests.
 */
import type { ScreenSight } from "@wave/client/sight";
import { homeWorkOpensAt } from "@wave/core";
import * as Effect from "effect/Effect";

/** What Home's gate hears of the phone and the owner's touches, on a weak phone (#1593). */
export interface HomeWorkQuietSource {
  /** Whether the phone was judged weak: a strong phone keeps the gate it had. */
  readonly weak: boolean;
  readonly now: () => number;
  /** Runs [run] in [ms]; returns the cancel. */
  readonly schedule: (ms: number, run: () => void) => () => void;
  /** Whether a finger is on Wave, and each time it goes down or lifts. */
  readonly finger: {
    readonly isDown: () => boolean;
    readonly subscribe: (listener: () => void) => () => void;
  };
}

export const createHomeWork = () => {
  let sight: ScreenSight | null = null;
  let stopSight: (() => void) | null = null;
  /** Fibers off Home waiting for Home's work. */
  let wanted = 0;
  /** Home screens still waiting to draw their first content. */
  let drawing = 0;
  const waiting = new Set<() => void>();
  let quiet: HomeWorkQuietSource | null = null;
  /** When Home first showed its first content in sight, on the quiet source's clock. */
  let settledAt: number | null = null;
  /** When a finger last went down or lifted. */
  let touchedAt: number | null = null;
  let cancelQuiet: (() => void) | null = null;
  /** Since when the quiet holds work that Home's sight would let go, and how often and long it did. */
  let heldSince: number | null = null;
  let holds = 0;
  let heldMs = 0;
  const shown = (): boolean => drawing === 0 && sight?.visible() === true;
  /** From when the weak phone's quiet lets Home's work go (`-Infinity` with no source). */
  const quietAt = (): number => {
    if (quiet === null) return Number.NEGATIVE_INFINITY;
    if (settledAt === null && shown()) settledAt = quiet.now();
    return homeWorkOpensAt({
      weak: quiet.weak,
      wanted: wanted > 0,
      fingerDown: quiet.finger.isDown(),
      touchedAt,
      settledAt,
    });
  };
  const open = (): boolean =>
    wanted > 0 || (shown() && (quiet === null || quietAt() <= quiet.now()));
  /** Quiet-only turns waiting: each looks again at any change. */
  const quietWaiting = new Set<() => void>();
  const wake = (): void => {
    // A copy: a turn that resumes may wait again, adding itself back.
    for (const recheck of Array.from(quietWaiting)) recheck();
    cancelQuiet?.();
    cancelQuiet = null;
    if (!open()) {
      // Shown, held by the quiet alone: look again once it ends (a finger down waits for its lift).
      if (quiet === null || waiting.size === 0 || !shown()) return;
      heldSince ??= quiet.now();
      const at = quietAt();
      if (Number.isFinite(at)) cancelQuiet = quiet.schedule(Math.max(0, at - quiet.now()), wake);
      return;
    }
    if (heldSince !== null && quiet !== null) {
      holds++;
      heldMs += quiet.now() - heldSince;
      heldSince = null;
    }
    const ready = [...waiting];
    waiting.clear();
    for (const resume of ready) resume();
  };
  const turn: Effect.Effect<void> = Effect.suspend(() =>
    open()
      ? Effect.void
      : Effect.callback<void>((resume) => {
          const ready = () => resume(Effect.void);
          waiting.add(ready);
          if (waiting.size === 1) wake();
          return Effect.sync(() => {
            waiting.delete(ready);
          });
        }),
  );
  /** Waits for the weak phone's quiet alone, Home in sight or not; now with no source. */
  const quietTurn: Effect.Effect<void> = Effect.suspend(() => {
    const source = quiet;
    if (source === null) return Effect.void;
    const at = quietAt();
    if (at <= source.now()) return Effect.void;
    const once = Effect.callback<void>((resume) => {
      let done = false;
      const recheck = (): void => {
        if (done) return;
        done = true;
        quietWaiting.delete(recheck);
        cancel?.();
        resume(Effect.void);
      };
      const cancel = Number.isFinite(at)
        ? source.schedule(Math.max(0, at - source.now()), recheck)
        : null;
      quietWaiting.add(recheck);
      return Effect.sync(() => {
        done = true;
        quietWaiting.delete(recheck);
        cancel?.();
      });
    });
    return Effect.andThen(once, quietTurn);
  });
  return {
    /** Whether Home's work may take a turn now. */
    open,
    /** Before each of Home's slices and reads: now while open, else once Home is back. */
    turn,
    /**
     * Follows the phone's verdict and the owner's touches (#1593): on a weak phone, Home's work
     * waits until the owner stops navigating. Returns how to stop.
     */
    quietWith: (source: HomeWorkQuietSource): (() => void) => {
      quiet = source;
      const stop = source.finger.subscribe(() => {
        touchedAt = source.now();
        wake();
      });
      wake();
      return () => {
        if (quiet !== source) return;
        stop();
        cancelQuiet?.();
        cancelQuiet = null;
        quiet = null;
        wake();
      };
    },
    /**
     * The weak phone's quiet alone, for Home's work that may run while Home is out of sight
     * (a mix page's re-blend reading the known videos): now on a strong phone.
     */
    quietTurn,
    /** How often the weak phone's quiet held Home's work, and for how long in all, for a perf run. */
    quietStats: () => ({ holds, heldMs }),
    /** Home's screen reports its sight while mounted; returns how to stop. */
    follow: (next: ScreenSight): (() => void) => {
      stopSight?.();
      sight = next;
      const stop = next.subscribe(wake);
      stopSight = stop;
      wake();
      return () => {
        if (sight !== next) return;
        stop();
        sight = null;
        stopSight = null;
      };
    },
    /**
     * Holds Home's work while Home's screen draws its first content; returns
     * how to say it's drawn (or that the screen left first). Once is enough.
     */
    waitForContent: (): (() => void) => {
      drawing++;
      let done = false;
      return () => {
        if (done) return;
        done = true;
        drawing--;
        wake();
      };
    },
    /** [effect], with Home's work open while it runs: for those off Home who wait for it. */
    wanted: <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
      Effect.acquireUseRelease(
        Effect.sync(() => {
          wanted++;
          wake();
        }),
        () => effect,
        () =>
          Effect.sync(() => {
            wanted--;
          }),
      ),
  };
};

/** The app's one gate for Home's work. */
export const homeWork = createHomeWork();

/**
 * [turn] (a frame's or a free turn), then Home's gate, so no slice starts off Home. A gate that
 * held asks [turn] again: what it waited out (the owner's navigation) may have started a tap's
 * transition or used the frame.
 */
export const homeTurnOf = <R>(
  turn: Effect.Effect<void, never, R>,
): Effect.Effect<void, never, R> => {
  const next: Effect.Effect<void, never, R> = Effect.flatMap(turn, () =>
    homeWork.open()
      ? Effect.void
      : Effect.andThen(
          homeWork.turn,
          Effect.suspend(() => next),
        ),
  );
  return next;
};
