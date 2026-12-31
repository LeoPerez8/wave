import {
  progressBarAtRest,
  progressBarRestMs,
  progressBarShape,
  seekProgressBar,
  skipProgressBar,
  stayProgressBar,
  stepProgressBar,
  type NetworkSignal,
  type ProgressBarDirection,
  type ProgressBarInput,
} from "@wave/core";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import {
  useAnimatedReaction,
  useDerivedValue,
  useSharedValue,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";

import { layoutDuration, useReducedMotion } from "@/motion/motionDuration";
import { playbackState } from "@/playback/Player";
import { queueState } from "@/playback/Queue";
import { seekSignal } from "@/playback/seekSignal";

import { playhead } from "./playhead";
import { firstSongTurn, nextSongTurn } from "./songTurn";

/** No finger on the bar, or no release waiting for JavaScript. */
export const NONE = -1;

const FRAME_MS = 1000 / 60;
/** A late frame moves the bar no further than this. */
const LONGEST_FRAME_MS = 50;
/** A song that starts over from this close to its end played through. */
const LOOP_EDGE_MS = 1500;

interface BarSource {
  readonly width: number;
  readonly durationMs: number;
  readonly playing: boolean;
  readonly waiting: "offline" | "slow" | null;
  readonly returned: boolean;
  readonly reduced: boolean;
}

const barInput = (
  source: BarSource,
  positionMs: number,
  fingerMs: number,
  releasedMs: number,
  live: boolean,
): ProgressBarInput => {
  "worklet";
  const { width, durationMs, playing, waiting, returned } = source;
  const ready = width > 0 && durationMs > 0;
  const scale = ready ? width / durationMs : 0;
  return {
    width,
    position: Math.min(releasedMs === NONE ? positionMs : releasedMs, durationMs) * scale,
    finger: fingerMs === NONE ? null : fingerMs * scale,
    playing,
    waiting,
    returned,
    ready,
    still: source.reduced || !live,
  };
};

/**
 * Runs Core's progress bar on the UI thread. Frames run only while the bar moves; between two calls
 * of a held-up song it sleeps, and a finger wakes it without JavaScript.
 */
export function useBarMotion({
  width,
  durationMs,
  playing,
  signal,
  scrub,
  released,
}: {
  width: number;
  durationMs: number;
  playing: boolean;
  signal: NetworkSignal;
  /** Where the finger points and where it let go, in ms, or `NONE`. */
  scrub: SharedValue<number>;
  released: SharedValue<number>;
}) {
  const reduced = useReducedMotion();
  const waiting = signal === "offline" || signal === "slow" ? signal : null;
  const returned = signal === "back";
  const now: BarSource = { width, durationMs, playing, waiting, returned, reduced };
  const source = useSharedValue(now);
  const state = useSharedValue(progressBarAtRest(barInput(now, 0, NONE, NONE, false)));
  const mounted = useSharedValue(true);
  /** The song's jump back to its start is a turn or a seek already told of, not a loop. */
  const told = useSharedValue(false);
  const loop = useSharedValue({ running: false, woke: true, at: 0 });

  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const napping = useRef<((ms: number) => void) | undefined>(undefined);
  const nap = useCallback((ms: number) => napping.current?.(ms), []);

  const { wake, skip, stay, seek } = useMemo(() => {
    const input = (): ProgressBarInput => {
      "worklet";
      return barInput(
        source.get(),
        playhead.positionMs.get(),
        scrub.get(),
        released.get(),
        playhead.live.get(),
      );
    };
    function tick(timestamp: number): void {
      "worklet";
      const { woke, at } = loop.get();
      if (!mounted.get()) {
        loop.set({ running: false, woke: true, at: timestamp });
        return;
      }
      const since = timestamp - at;
      const realMs = woke || since <= 0 ? FRAME_MS : Math.min(LONGEST_FRAME_MS, since);
      const scale = layoutDuration(1) || 1;
      const next = stepProgressBar(
        state.get(),
        input(),
        realMs / scale,
        realMs,
        woke && at > 0 ? Math.max(0, since - realMs) / scale : 0,
      );
      state.set(next);
      const rest = progressBarRestMs(next);
      loop.set({ running: rest === 0, woke: false, at: timestamp });
      if (rest === 0) requestAnimationFrame(tick);
      else if (rest !== Number.POSITIVE_INFINITY) scheduleOnRN(nap, rest * scale);
    }
    const wakeUp = (): void => {
      "worklet";
      const { running, at } = loop.get();
      if (running) return;
      loop.set({ running: true, woke: true, at });
      requestAnimationFrame(tick);
    };
    return {
      wake: wakeUp,
      skip: (direction: ProgressBarDirection, from: number): void => {
        "worklet";
        state.set(skipProgressBar(state.get(), input(), direction, from));
        wakeUp();
      },
      stay: (): void => {
        "worklet";
        state.set(stayProgressBar(state.get(), input()));
        wakeUp();
      },
      seek: (lifted: boolean): void => {
        "worklet";
        state.set(seekProgressBar(state.get(), input(), lifted));
        wakeUp();
      },
    };
  }, [source, state, mounted, loop, scrub, released, nap]);

  useEffect(() => {
    mounted.set(true);
    napping.current = (ms) => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => scheduleOnUI(wake), ms);
    };
    return () => {
      mounted.set(false);
      clearTimeout(timer.current);
      napping.current = undefined;
    };
  }, [mounted, wake]);

  useLayoutEffect(() => {
    source.set({ width, durationMs, playing, waiting, returned, reduced });
    scheduleOnUI(wake);
  }, [source, wake, width, durationMs, playing, waiting, returned, reduced]);

  useAnimatedReaction(
    () => playhead.live.get(),
    (live, before) => {
      if (live !== before) wake();
    },
  );
  // Repeat One starts the same song over with no turn of the queue. This stays above `shape`, so
  // the dot leaves the end in the frame the position goes back.
  useAnimatedReaction(
    () => playhead.positionMs.get(),
    (at, before) => {
      const { width: barWidth, durationMs: length } = source.get();
      // Until the jump comes, the player still reports the song's last moments.
      const known = told.get();
      if (known && (at <= LOOP_EDGE_MS || at < length - LOOP_EDGE_MS)) told.set(false);
      if (before === null || at > LOOP_EDGE_MS || before - at < 2 * LOOP_EDGE_MS) return;
      if (known || length <= 0 || before < length - LOOP_EDGE_MS) return;
      if (scrub.get() === NONE && released.get() === NONE)
        skip(1, (Math.min(before, length) / length) * barWidth);
    },
  );

  const shape = useDerivedValue(() =>
    progressBarShape(
      state.get(),
      barInput(
        source.get(),
        playhead.positionMs.get(),
        scrub.get(),
        released.get(),
        playhead.live.get(),
      ),
    ),
  );

  useEffect(() => {
    const turned = (direction: ProgressBarDirection): void => {
      "worklet";
      skip(direction, shape.get().join);
    };
    const itemId = () => playbackState.get().item?.id ?? null;
    let turn = firstSongTurn(queueState.get(), itemId());
    // Straight from the stores: a render would come after the player's first report of the new
    // song, with the dot already back at the start.
    const follow = () => {
      const next = nextSongTurn(turn, queueState.get(), itemId());
      turn = next.state;
      if (next.turned !== null) told.set(true);
      if (next.turned === "stay") scheduleOnUI(stay);
      else if (next.turned !== null) scheduleOnUI(turned, next.turned);
    };
    const stopQueue = queueState.subscribe(follow);
    const stopPlayback = playbackState.subscribe(follow);
    const stopSeeks = seekSignal.subscribe(() => {
      const { source: from, positionMs } = seekSignal.get();
      if (positionMs <= LOOP_EDGE_MS) told.set(true);
      if (from === "previousRestart") scheduleOnUI(turned, -1);
      // The finger's own seeks moved the bar as it lifted.
      else if (from !== "scrubber") scheduleOnUI(seek, from === "lyric");
    });
    return () => {
      stopQueue();
      stopPlayback();
      stopSeeks();
    };
  }, [shape, told, skip, stay, seek]);

  return { shape, wake, seek };
}
