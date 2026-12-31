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
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { easeOutExpo } from "@/motion/easeOutExpo";
import { CELL } from "@/catalog/grid";
import { measureRectNow } from "@/motion/measureRect";
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { enterContent, leaveContent } from "@/motion/MotionSlot";
import { MotionTint } from "@/motion/MotionSwap";
import { tileTransition } from "@/motion/rowTransition";
import { useGlide } from "@/motion/useGlide";

import { posterRail } from "./posterRail";
import { coverGrowthAt, type CoverPlace } from "./recapPath";

/** How far back a grown cover is, of its way, when only its poster's crop shows. */
const WHOLE_FROM = 0.7;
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
  const place = useAnimatedStyle(() => ({
    transform: [{ translateX: `${at.get() * 100}%` as const }],
  }));
  return (
    <Animated.View
      pointerEvents="none"
      className="absolute inset-y-0 left-0 justify-center"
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
    // The new room, before it's painted with the old poster, or with none.
    setArea({ width: now.width, height: now.height });
    if (before === null || reduced) return;
    const timing = {
      ...timingConfig(motionDuration(MOTION_MS.skipIn)),
      easing: easeOutExpo,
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

/** Draws a poster's cover at a size, in its crop or whole, and tells which picture it has loaded. */
export type DrawCover = (
  size: number,
  fit: "cover" | "contain",
  onReady?: (uri: string | undefined) => void,
) => ReactNode;

export interface GrownCover {
  readonly draw: DrawCover;
  /** Where the poster has it; undefined when that place is gone, and it only fades. */
  readonly from: CoverPlace | undefined;
  /** The size the poster draws it at; undefined when that wasn't found. */
  readonly edge: number | undefined;
  readonly open: boolean;
}

/** The whole cover at its full size: it comes in once loaded, and goes before the way back. */
function WholeCover({
  draw,
  size,
  ground,
  progress,
}: {
  draw: DrawCover;
  size: number;
  ground: string;
  progress: SharedValue<number>;
}) {
  const reduced = useReducedMotion();
  const shown = useSharedValue(0);
  const onReady = useCallback(
    (uri: string | undefined) => {
      if (uri === undefined) shown.set(0);
      else
        shown.set(
          reduced
            ? 1
            : withTiming(1, {
                ...timingConfig(motionDuration(MOTION_MS.tabSwitch)),
                easing: Easing.out(Easing.cubic),
              }),
        );
    },
    [shown, reduced],
  );
  const shows = useAnimatedStyle(() => ({
    opacity: shown.get() * Math.max(0, (progress.get() - WHOLE_FROM) / (1 - WHOLE_FROM)),
  }));
  return (
    <Animated.View style={[FILLS, { backgroundColor: ground }, shows]}>
      {draw(size, "contain", onReady)}
    </Animated.View>
  );
}

/**
 * A poster's cover grown to the middle of the window from its place there, and back into it. What
 * moves is the picture the poster has already loaded, in its crop; the whole one comes over it once
 * it has landed (#3358).
 */
export function CoverGrowing({
  cover: { draw, from, edge, open },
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
  const [landed, setLanded] = useState<DrawCover | null>(null);
  const small = edge ?? size;
  useLayoutEffect(() => {
    const goal = open ? 1 : 0;
    const land = () => setLanded(() => draw);
    if (reduced) {
      if (open) land();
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
          if (done) scheduleOnRN(open ? land : onGone);
        },
      ),
    );
  }, [open, draw, reduced, progress, onGone]);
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
        <View
          style={{
            width: small,
            height: small,
            transformOrigin: "top left",
            transform: [{ scale: size / small }],
          }}
        >
          {draw(small, "cover")}
        </View>
        {landed === draw && (
          <WholeCover draw={draw} size={size} ground={ground} progress={progress} />
        )}
      </Animated.View>
    </View>
  );
}
