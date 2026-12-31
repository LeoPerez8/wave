import { MOTION_MS, RADIUS } from "@wave/core";
import { useEffect, useState, type ReactNode } from "react";
import { PixelRatio, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { PlainText } from "@/components/Text";
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";

import { flapAt, type StationFlap } from "./stationFlaps";

const UPPER = "#1b2327";
const LOWER = "#151c1f";
const SEAM = "#0a0d0f";

/**
 * How far the board has come, from blank to its answer: it runs once, the first time it is
 * [inView]. Undefined with Remove animations, where it stands on the answer.
 */
export function useStationBoard(inView: boolean): SharedValue<number> | undefined {
  const reduced = useReducedMotion();
  const board = useSharedValue(0);
  useEffect(() => {
    if (!inView || board.get() !== 0) return;
    // Linear: each flap slows down by itself.
    const config = {
      ...timingConfig(motionDuration(MOTION_MS.stationBoard)),
      easing: Easing.linear,
    };
    board.set(withTiming(1, config));
  }, [inView, board]);
  return reduced ? undefined : board;
}

interface Size {
  readonly width: number;
  /** A whole number of pixels, and even: a strip of faces moves by it. */
  readonly height: number;
  /** The letter's, which follows the flap. */
  readonly letter: number;
  readonly radius: number;
  readonly ink: string;
}

/** Half of a flap, cut out of what fills the whole of it. */
function Half({ upper, size, children }: { upper: boolean; size: Size; children: ReactNode }) {
  const { width, height, radius } = size;
  const corners = upper
    ? { borderTopLeftRadius: radius, borderTopRightRadius: radius }
    : { borderBottomLeftRadius: radius, borderBottomRightRadius: radius };
  return (
    <View
      style={{
        width,
        height: height / 2,
        overflow: "hidden",
        backgroundColor: upper ? UPPER : LOWER,
        ...corners,
      }}
    >
      <View style={{ position: "absolute", top: upper ? 0 : -height / 2, width }}>{children}</View>
    </View>
  );
}

function Faces({ faces, size }: { faces: readonly string[]; size: Size }) {
  return (
    <PlainText
      allowFontScaling={false}
      verbatim
      className="font-sans font-bold text-on-recap"
      style={{
        width: size.width,
        height: size.height * faces.length,
        color: size.ink,
        fontSize: size.letter,
        lineHeight: size.height,
        includeFontPadding: false,
        textAlign: "center",
      }}
    >
      {faces.join("\n")}
    </PlainText>
  );
}

const Seam = ({ size }: { size: Size }) => (
  <View
    style={{
      position: "absolute",
      top: size.height / 2 - 0.5,
      width: size.width,
      height: 1,
      backgroundColor: SEAM,
    }}
  />
);

/** A flap on its way: the next face waits behind the one that falls. */
function TurningFlap({
  flap: { faces, start, length },
  board,
  size,
}: {
  flap: StationFlap;
  board: SharedValue<number>;
  size: Size;
}) {
  const { height, width } = size;
  const count = faces.length;
  const now = useDerivedValue(() => flapAt(board.get(), count, start, length));
  const leaving = useAnimatedStyle(() => ({
    transform: [{ translateY: -now.get().from * height }],
  }));
  const coming = useAnimatedStyle(() => ({ transform: [{ translateY: -now.get().to * height }] }));
  const falls = useAnimatedStyle(() => {
    const { turn } = now.get();
    return {
      opacity: turn < 0.5 ? 1 : 0,
      transform: [{ perspective: 500 }, { rotateX: `${-Math.min(90, 180 * turn)}deg` }],
    };
  });
  const lands = useAnimatedStyle(() => {
    const { turn } = now.get();
    return {
      opacity: turn < 0.5 ? 0 : 1,
      transform: [{ perspective: 500 }, { rotateX: `${Math.max(0, 180 - 180 * turn)}deg` }],
    };
  });
  const strip = (moves: typeof leaving) => (
    <Animated.View style={moves}>
      <Faces faces={faces} size={size} />
    </Animated.View>
  );
  const under = { position: "absolute", top: height / 2 } as const;
  return (
    <View style={{ width, height }}>
      <Half upper size={size}>
        {strip(coming)}
      </Half>
      <Half upper={false} size={size}>
        {strip(leaving)}
      </Half>
      <Animated.View style={[{ position: "absolute", top: 0, transformOrigin: "bottom" }, falls]}>
        <Half upper size={size}>
          {strip(leaving)}
        </Half>
      </Animated.View>
      <Animated.View style={[under, { transformOrigin: "top" }, lands]}>
        <Half upper={false} size={size}>
          {strip(coming)}
        </Half>
      </Animated.View>
      <Seam size={size} />
    </View>
  );
}

/** Cut in halves as the turning one is, which it takes the place of without a pixel moving. */
function StoppedFlap({ face, size }: { face: string; size: Size }) {
  const drawn = <Faces faces={[face]} size={size} />;
  return (
    <View style={{ width: size.width, height: size.height }}>
      <Half upper size={size}>
        {drawn}
      </Half>
      <Half upper={false} size={size}>
        {drawn}
      </Half>
      <Seam size={size} />
    </View>
  );
}

/** A row of flaps, following [board]; once it ends, or without one, stopped at its answer. */
export function StationFlaps({
  flaps,
  board,
  width,
  height,
  gap,
  ink,
}: {
  flaps: readonly StationFlap[];
  board: SharedValue<number> | undefined;
  /** Of one flap, in dp. */
  width: number;
  height: number;
  gap: number;
  ink: string;
}) {
  const [ended, setEnded] = useState(false);
  useAnimatedReaction(
    () => board !== undefined && board.get() >= 1,
    (now, before) => {
      if (now && now !== before) scheduleOnRN(setEnded, true);
    },
  );
  const pixels = PixelRatio.get();
  const size: Size = {
    width,
    height: (2 * Math.round((height * pixels) / 2)) / pixels,
    // The widest letter still fits.
    letter: Math.min(height * 0.88, width * 1.04),
    radius: width > 48 ? RADIUS.tile : RADIUS.badge,
    ink,
  };
  return (
    <View className="flex-row" style={{ gap }}>
      {flaps.map((flap, at) =>
        board === undefined || ended ? (
          <StoppedFlap key={at} face={flap.faces.at(-1)!} size={size} />
        ) : (
          <TurningFlap key={at} flap={flap} board={board} size={size} />
        ),
      )}
    </View>
  );
}
