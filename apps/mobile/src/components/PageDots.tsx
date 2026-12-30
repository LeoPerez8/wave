import { fullRadius, MOTION_MS } from "@wave/core";
import { memo, useEffect, useRef } from "react";
import { View } from "react-native";
import Animated, {
  Easing,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { useThemeColor } from "@/theme/useThemeColor";

const DOT = 6;
const STEP = DOT * 2;

/** How a dot looks away from the page in sight. */
type Rest = { readonly tone: "foreground" | "secondary"; readonly opacity: number };

/**
 * A dot per page, the page in sight's stretched into a pill [pill] wide. As [index] changes the
 * pill flows into the next dot, and with more pages than [max] the run of dots slides along,
 * those at its ends fading. An interrupted move goes on from where it is. Still on first show
 * and with animations off. Only the drawing: the parent says the page to screen readers.
 */
export const PageDots = memo(function PageDots({
  count,
  index,
  pill,
  rest,
  max = count,
}: {
  count: number;
  index: number;
  pill: number;
  rest: Rest;
  max?: number;
}) {
  const reduced = useReducedMotion();
  const drawn = Math.min(count, max);
  const first = Math.min(count - drawn, Math.max(0, index - Math.floor(drawn / 2)));
  const page = useSharedValue(index);
  const start = useSharedValue(first);
  // Where each was last sent. A read of the value can lag behind a move just asked for, and
  // skipping the move back would leave the pill on the page passed through.
  const sent = useRef({ index, first });
  useEffect(() => {
    const before = sent.current;
    sent.current = { index, first };
    const move = (value: SharedValue<number>, was: number, to: number) => {
      if (was === to) return;
      value.set(
        reduced
          ? to
          : withTiming(to, {
              ...timingConfig(motionDuration(MOTION_MS.segmentSwitch)),
              easing: Easing.out(Easing.cubic),
            }),
      );
    };
    move(page, before.index, index);
    move(start, before.first, first);
  }, [page, start, index, first, reduced]);
  // One more on each side, to fade as the run slides.
  const from = Math.max(0, first - 1);
  const to = Math.min(count, first + drawn + 1);
  return (
    <View style={{ width: (drawn - 1) * STEP + pill, height: DOT }}>
      {Array.from({ length: to - from }, (_, nth) => from + nth).map((place) => (
        <Dot
          key={place}
          place={place}
          page={page}
          start={start}
          drawn={drawn}
          pill={pill}
          rest={rest}
        />
      ))}
    </View>
  );
});

function Dot({
  place,
  page,
  start,
  drawn,
  pill,
  rest,
}: {
  place: number;
  page: SharedValue<number>;
  start: SharedValue<number>;
  drawn: number;
  pill: number;
  rest: Rest;
}) {
  const foreground = useThemeColor("foreground");
  const quiet = useThemeColor(rest.tone);
  const style = useAnimatedStyle(() => {
    const past = place - page.get();
    const lit = Math.max(0, 1 - Math.abs(past));
    const nth = place - start.get();
    // 1 inside the run, 0 a whole place outside it.
    const inRun = Math.max(0, Math.min(1, nth + 1, drawn - nth));
    return {
      width: DOT + (pill - DOT) * lit,
      opacity: (rest.opacity + (1 - rest.opacity) * lit) * inRun,
      backgroundColor: interpolateColor(lit, [0, 1], [quiet, foreground]),
      // Dots after the pill sit past its extra width.
      transform: [{ translateX: nth * STEP + (pill - DOT) * Math.max(0, Math.min(1, past)) }],
    };
  });
  return (
    <Animated.View
      style={[{ position: "absolute", height: DOT, borderRadius: fullRadius(DOT) }, style]}
    />
  );
}
