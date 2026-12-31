import { fullRadius, MOTION_MS } from "@wave/core";
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from "react";
import { useWindowDimensions, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { CELL } from "@/catalog/grid";
import { measureRectNow } from "@/motion/measureRect";
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { enterContent, leaveContent } from "@/motion/MotionSlot";
import { MotionTint } from "@/motion/MotionSwap";
import { tileTransition } from "@/motion/rowTransition";
import { useGlide } from "@/motion/useGlide";

import { posterRail } from "./posterRail";
import { coverGrowthAt, type CoverPlace } from "./recapPath";

const FILLS = { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 } as const;

/** What full screen takes away and brings back. */
export function ViewerChrome({ children }: { children: ReactNode }) {
  const reduced = useReducedMotion();
  return (
    <Animated.View
      entering={reduced ? undefined : enterContent}
      exiting={reduced ? undefined : leaveContent}
    >
      {children}
    </Animated.View>
  );
}

/** A control in the viewer's row: it slides over as another comes or goes. */
export function ViewerControl({ children }: { children: ReactNode }) {
  const reduced = useReducedMotion();
  return (
    <Animated.View
      className="shrink"
      layout={reduced ? undefined : tileTransition}
      entering={reduced ? undefined : enterContent}
      exiting={reduced ? undefined : leaveContent}
    >
      {children}
    </Animated.View>
  );
}

/** The line over the segment of the poster in sight, sliding to the next one's in its colour. */
export function PageMarker({ index, count, tint }: { index: number; count: number; tint: string }) {
  const at = useGlide(index, MOTION_MS.skipIn);
  const place = useAnimatedStyle(() => ({ left: `${(at.get() * 100) / count}%` as const }));
  return (
    <Animated.View
      pointerEvents="none"
      className="absolute inset-y-0 justify-center"
      style={[{ width: `${100 / count}%`, paddingHorizontal: CELL / 2 }, place]}
    >
      <View className="rounded-full" style={{ height: 3, backgroundColor: tint }}>
        <MotionTint color={tint} swapKey={tint} radius={fullRadius(3)} />
      </View>
    </Animated.View>
  );
}

/**
 * The room the posters have, and their move as full screen changes it: they grow or shrink from the
 * size and place they stood at, in the same frame that gives them the new room.
 */
export function useViewerArea(fullscreen: boolean, count: number) {
  const [area, setArea] = useState({ width: 0, height: 0 });
  const view = useRef<ComponentRef<typeof View>>(null);
  const reduced = useReducedMotion();
  const scale = useSharedValue(1);
  const shift = useSharedValue(0);
  const stood = useRef<{ width: number; middle: number } | null>(null);
  const measure = useCallback(() => {
    const rect = measureRectNow(view.current);
    if (rect === undefined) return null;
    const [width, height] = [rect.right - rect.left, rect.bottom - rect.top];
    return {
      width,
      height,
      poster: posterRail(width, height, count).width,
      middle: (rect.top + rect.bottom) / 2,
    };
  }, [count]);
  useLayoutEffect(() => {
    const now = measure();
    const before = stood.current;
    if (now === null || now.poster === 0) return;
    stood.current = { width: now.poster, middle: now.middle };
    if (before === null) return;
    // The new room, before it's painted with the old poster.
    setArea({ width: now.width, height: now.height });
    if (reduced) return;
    const timing = {
      ...timingConfig(motionDuration(MOTION_MS.skipIn)),
      easing: Easing.out(Easing.exp),
    };
    scale.set((before.width * scale.get()) / now.poster);
    shift.set(before.middle + shift.get() - now.middle);
    scale.set(withTiming(1, timing));
    shift.set(withTiming(0, timing));
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- One move per change of full screen.
  }, [fullscreen]);
  const moved = useAnimatedStyle(() => ({
    transform: [{ translateY: shift.get() }, { scale: scale.get() }],
  }));
  const onLayout = useCallback(
    ({
      nativeEvent: { layout },
    }: {
      nativeEvent: { layout: { width: number; height: number } };
    }) => {
      setArea({ width: layout.width, height: layout.height });
      const now = measure();
      if (now !== null) stood.current = { width: now.poster, middle: now.middle };
    },
    [measure],
  );
  return { area, view, moved, onLayout };
}

export interface GrownCover {
  readonly draw: (size: number) => ReactNode;
  /** Where the poster has it; undefined when that place is gone, and it only fades. */
  readonly from: CoverPlace | undefined;
  readonly open: boolean;
}

/** A poster's cover grown to the middle of the window from its place there, and back into it. */
export function CoverGrowing({
  cover: { draw, from, open },
  ground,
  onGone,
}: {
  cover: GrownCover;
  ground: string;
  onGone: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const size = Math.min(width, height);
  const reduced = useReducedMotion();
  const progress = useSharedValue(0);
  useLayoutEffect(() => {
    const goal = open ? 1 : 0;
    if (reduced) {
      progress.set(goal);
      if (!open) onGone();
      return;
    }
    progress.set(
      withTiming(
        goal,
        {
          ...timingConfig(motionDuration(MOTION_MS.artworkSwap)),
          easing: Easing.out(Easing.cubic),
        },
        (done) => {
          "worklet";
          if (done && !open) scheduleOnRN(onGone);
        },
      ),
    );
  }, [open, reduced, progress, onGone]);
  const back = useAnimatedStyle(() => ({ opacity: progress.get() }));
  const grown = useAnimatedStyle(() => {
    const at = coverGrowthAt(progress.get(), from, width, height);
    return {
      opacity: at.opacity,
      borderRadius: at.radius,
      transform: [
        { translateX: at.x },
        { translateY: at.y },
        { rotate: `${at.angle}deg` },
        { scale: at.scale },
      ],
    };
  });
  return (
    <View pointerEvents="none" style={FILLS}>
      <Animated.View style={[FILLS, { backgroundColor: ground }, back]} />
      <Animated.View
        style={[
          {
            position: "absolute",
            left: (width - size) / 2,
            top: (height - size) / 2,
            width: size,
            height: size,
            overflow: "hidden",
          },
          grown,
        ]}
      >
        {draw(size)}
      </Animated.View>
    </View>
  );
}
