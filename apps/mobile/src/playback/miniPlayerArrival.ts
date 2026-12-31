import { MOTION_MS } from "@wave/core";
import { useLayoutEffect, useRef, useState } from "react";
import { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { easeOutExpo } from "@/motion/easeOutExpo";
import { motionDuration, timingConfig } from "@/motion/motionDuration";

/**
 * The pill rising into place with the first song and sinking away with the last. [present] stays
 * true until it has sunk, and a song that loads meanwhile raises it from where it is. Out of
 * sight, or with animations removed ([active] false), it is there or gone at once.
 *
 * As Wave opens it holds its place, empty, for the [awaited] song (#3325), which [contents] fades
 * in. One that doesn't come lets it sink.
 */
export function useMiniPlayerArrival({
  loaded,
  awaited,
  active,
  height,
}: {
  loaded: boolean;
  awaited: boolean;
  active: boolean;
  height: number;
}) {
  const empty = awaited && active;
  const shown = loaded || empty;
  const [sinking, setSinking] = useState(false);
  const [was, setWas] = useState(shown);
  if (was !== shown) {
    setWas(shown);
    setSinking(!shown && active);
  } else if (sinking && !active) setSinking(false);

  const reveal = useSharedValue(shown ? 1 : 0);
  const previous = useRef({ shown, active });
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = { shown, active };
    const target = shown ? 1 : 0;
    if (before.shown === shown || !before.active || !active) {
      reveal.set(target);
      return;
    }
    const sunk = () => setSinking(false);
    reveal.set(
      withTiming(
        target,
        { ...timingConfig(motionDuration(MOTION_MS.skipIn)), easing: easeOutExpo },
        (finished) => {
          "worklet";
          if (finished && target === 0) scheduleOnRN(sunk);
        },
      ),
    );
  }, [shown, active, reveal]);

  const contents = useSharedValue(empty ? 0 : 1);
  const wasEmpty = useRef(empty);
  useLayoutEffect(() => {
    const before = wasEmpty.current;
    wasEmpty.current = empty;
    if (empty) contents.set(0);
    else if (before && loaded && active)
      contents.set(withTiming(1, timingConfig(motionDuration(MOTION_MS.tileCrossfade))));
    else if (before || !active) contents.set(1);
  }, [empty, loaded, active, contents]);
  const style = useAnimatedStyle(() => ({
    opacity: reveal.get(),
    transform: [{ translateY: (1 - reveal.get()) * height }],
  }));
  return { present: shown || sinking, style, contents };
}
