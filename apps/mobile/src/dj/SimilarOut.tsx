import { MOTION_MS } from "@wave/core";
import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  type ComponentRef,
  type ReactNode,
} from "react";
import { useWindowDimensions, type View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

import { inWindow, measureRectNow, type Measurable } from "@/motion/measureRect";
import { motionDuration, timingConfig } from "@/motion/motionDuration";

import { gridTileTransition, similarName, similarPicture, type SimilarStart } from "./similarPath";

interface Leaving {
  readonly progress: SharedValue<number>;
  readonly start: SharedValue<SimilarStart | null>;
  readonly order: number;
}

/** The tile coming out, for its portrait and its name. Null in every other tile, which stays plain. */
const LeavingTile = createContext<Leaving | null>(null);

/**
 * The grid's place for a similar artist that arrives while DJ is open: on mount, its portrait leaves
 * from behind the tile that opened it ([opener]) and its name follows. It stays below that tile
 * ([depth]) so nothing on screen has to change places in the view order.
 */
export function SimilarCell({
  opener,
  order,
  depth,
  moving,
  register,
  children,
}: {
  opener: () => Measurable | undefined;
  order: number;
  depth: number;
  moving: boolean;
  register: (cell: Measurable | null) => void;
  children: ReactNode;
}) {
  const { width, height } = useWindowDimensions();
  const cell = useRef<ComponentRef<typeof View>>(null);
  const progress = useSharedValue(moving ? 0 : 1);
  const start = useSharedValue<SimilarStart | null>(null);
  useLayoutEffect(() => {
    register(cell.current);
    return () => register(null);
  }, [register]);
  useLayoutEffect(() => {
    if (!moving) return;
    const from = measureRectNow(opener());
    const to = measureRectNow(cell.current);
    if (
      to !== undefined &&
      !inWindow(to, width, height) &&
      !(from && inWindow(from, width, height))
    )
      return progress.set(1);
    if (from && to) start.set({ x: from.left - to.left, y: from.top - to.top });
    progress.set(
      withTiming(1, {
        ...timingConfig(motionDuration(MOTION_MS.similarOut)),
        easing: Easing.linear,
      }),
    );
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- It comes out once, as it mounts.
  }, []);
  return (
    <Animated.View
      ref={cell}
      layout={moving ? gridTileTransition : undefined}
      style={{ zIndex: -depth }}
    >
      <LeavingTile value={{ progress, start, order }}>{children}</LeavingTile>
    </Animated.View>
  );
}

/** A tile's portrait, which slides out when the tile is a `SimilarCell`'s. */
export function SimilarPicture({ children }: { children: ReactNode }) {
  const leaving = useContext(LeavingTile);
  if (leaving === null) return children;
  return (
    <Moving {...leaving} part={similarPicture}>
      {children}
    </Moving>
  );
}

/** A tile's name, which shows once its portrait is nearly there. */
export function SimilarName({ children }: { children: ReactNode }) {
  const leaving = useContext(LeavingTile);
  if (leaving === null) return children;
  return (
    <Moving {...leaving} part={similarName}>
      {children}
    </Moving>
  );
}

function Moving({
  progress,
  start,
  order,
  part,
  children,
}: Leaving & { part: typeof similarPicture | typeof similarName; children: ReactNode }) {
  const style = useAnimatedStyle(() => part(progress.get(), order, start.get()));
  return <Animated.View style={style}>{children}</Animated.View>;
}
