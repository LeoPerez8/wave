import { createContext, useContext, useLayoutEffect, useMemo, type ReactNode } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import Animated, {
  LayoutAnimationConfig,
  useSharedValue,
  type EntryAnimationsValues,
  type ExitAnimationsValues,
  type LayoutAnimationFunction,
} from "react-native-reanimated";

import { useScreenSight } from "@/lib/screenSight";
import { useReducedMotion } from "./motionDuration";
import { enterContent, leaveContent } from "./MotionSlot";
import { rowTransition } from "./rowTransition";

const STILL = { initialValues: {}, animations: {} };

interface Moves {
  readonly layout: LayoutAnimationFunction;
  readonly entering: (frame: EntryAnimationsValues) => ReturnType<typeof enterContent>;
  readonly exiting: (frame: ExitAnimationsValues) => ReturnType<typeof leaveContent>;
}

const RowMoves = createContext<Moves | null>(null);

/**
 * Around the `MotionRow`s of a short list drawn whole (a page's own rows, never a recycled list's):
 * one that comes fades in, one that goes fades out and the rest slide to their places. What it
 * first draws is simply there, and nothing moves while its screen is out of sight. Keep it mounted
 * while its rows change.
 */
export function MotionRows({ children }: { children?: ReactNode }) {
  const reduced = useReducedMotion();
  const sight = useScreenSight();
  // One value for all its rows: going out of sight, which every push does, renders none of them.
  const seen = useSharedValue(true);
  useLayoutEffect(() => {
    seen.set(sight.visible());
    return sight.subscribe((visible) => seen.set(visible));
  }, [sight, seen]);
  const moves = useMemo<Moves | null>(
    () =>
      reduced
        ? null
        : {
            layout: (frame) => {
              "worklet";
              return seen.get() ? rowTransition(frame) : STILL;
            },
            entering: (frame) => {
              "worklet";
              return seen.get() ? enterContent(frame) : STILL;
            },
            exiting: (frame) => {
              "worklet";
              return seen.get() ? leaveContent(frame) : STILL;
            },
          },
    [reduced, seen],
  );
  return (
    <RowMoves value={moves}>
      <LayoutAnimationConfig skipEntering>{children}</LayoutAnimationConfig>
    </RowMoves>
  );
}

/**
 * One row of `MotionRows`, under a key of its own. What stands after the rows (a rule, a button)
 * is one too, so it follows them.
 */
export function MotionRow({
  children,
  arrives = true,
  style,
}: {
  children?: ReactNode;
  /** False for a row mounted late that was there all along (`StagedSections`). */
  arrives?: boolean | undefined;
  style?: StyleProp<ViewStyle>;
}) {
  const moves = useContext(RowMoves);
  return (
    <Animated.View
      style={style}
      layout={moves?.layout}
      entering={arrives ? moves?.entering : undefined}
      exiting={moves?.exiting}
    >
      {children}
    </Animated.View>
  );
}
