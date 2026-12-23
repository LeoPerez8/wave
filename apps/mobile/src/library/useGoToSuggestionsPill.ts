import {
  GO_TO_SUGGESTIONS_WAIT_MS,
  goToSuggestionsPillAfter,
  type GoToSuggestionsPill,
  type GoToSuggestionsPillEvent,
} from "@wave/core";
import { useCallback, useEffect } from "react";
import type { ScrollView } from "react-native";
import {
  cancelAnimation,
  ReduceMotion,
  useEvent,
  useSharedValue,
  withDelay,
  withTiming,
  type AnimatedRef,
  type ScrollEvent,
} from "react-native-reanimated";
import { scheduleOnUI } from "react-native-worklets";

import { followOwnerScroll, type NativeScrollState } from "./followOwnerScroll";

const WAIT_ENDS = { duration: 0, reduceMotion: ReduceMotion.Never };

/**
 * Follows the owner's scrolling of the list at [scrollRef] for a playlist's pills (Go to
 * Suggestions, and the playing song's, which shares its phase), on the UI thread: it listens as
 * `useScrollOffset` does, since the list keeps its own `onScroll`. The wait is a delayed animation
 * that never moves anything, so it must ignore reduce motion, or the pill would leave at once
 * there. The native list (#2252) has no scroll events to listen to and tells `scrollState`
 * instead, once each time it changes: there the wait starts as it rests, or at a tap while it
 * still glides. A tap's own scroll never starts it again.
 */
export function useGoToSuggestionsPill(scrollRef: AnimatedRef<ScrollView>) {
  const phase = useSharedValue<GoToSuggestionsPill>("hidden");
  const wait = useSharedValue(0);
  const waiting = useSharedValue(false);

  const stopWait = useCallback(() => {
    "worklet";
    cancelAnimation(wait);
    waiting.set(false);
  }, [wait, waiting]);
  const startWait = useCallback(() => {
    "worklet";
    cancelAnimation(wait);
    waiting.set(true);
    wait.set(0);
    wait.set(
      withDelay(
        GO_TO_SUGGESTIONS_WAIT_MS,
        withTiming(1, WAIT_ENDS, (finished) => {
          if (finished !== true) return;
          wait.set(0);
          waiting.set(false);
          phase.set(goToSuggestionsPillAfter(phase.get(), "waited"));
        }),
        ReduceMotion.Never,
      ),
    );
  }, [phase, wait, waiting]);

  const onScrollEvent = useEvent<ScrollEvent>(
    (event: ScrollEvent) => {
      "worklet";
      const started = event.eventName.endsWith("onScrollBeginDrag");
      const ended = event.eventName.endsWith("onScrollEndDrag");
      const before = phase.get();
      const now = goToSuggestionsPillAfter(
        before,
        started ? "dragStarted" : ended ? "dragEnded" : "scrolled",
      );
      if (now !== before) phase.set(now);
      if (now === "dragging") stopWait();
      if (now === "gliding") startWait();
    },
    ["onScroll", "onScrollBeginDrag", "onScrollEndDrag"],
  );

  const after = useCallback(
    (event: GoToSuggestionsPillEvent) => {
      scheduleOnUI(() => {
        "worklet";
        const now = goToSuggestionsPillAfter(phase.get(), event);
        phase.set(now);
        if (now === "tapped" && !waiting.get()) startWait();
      });
    },
    [phase, waiting, startWait],
  );
  const tapped = useCallback(() => after("tapped"), [after]);
  const wentToSong = useCallback(() => after("wentToSong"), [after]);

  const scrollState = useCallback(
    (state: NativeScrollState) => {
      scheduleOnUI(() => {
        "worklet";
        const now = goToSuggestionsPillAfter(
          phase.get(),
          state === "dragging" ? "dragStarted" : "dragEnded",
        );
        phase.set(now);
        if (now === "dragging") stopWait();
        else if (now === "gliding") {
          if (state === "idle") startWait();
          else stopWait();
        }
      });
    },
    [phase, startWait, stopWait],
  );

  useEffect(
    () => followOwnerScroll(scrollRef, onScrollEvent, scrollState),
    [scrollRef, onScrollEvent, scrollState],
  );

  return { phase, tapped, wentToSong, scrollState };
}
