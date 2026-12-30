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

const RowMoves = createContext<Moves>({
  layout: rowTransition,
  entering: enterContent,
  exiting: leaveContent,
});

/**
 * Around the `MotionRow`s of a short list drawn whole (a page's own rows, never a recycled list's):
 * one that comes fades in, one that goes fades out and the rest slide to their places. What it
 * first draws is simply there, and nothing moves while its screen is out of sight. Keep it mounted
 * while its rows change.
 */
export function MotionRows({ children }: { children?: ReactNode }) {
  const sight = useScreenSight();
  // One value for all its rows: going out of sight, which every push does, renders none of them.
  const seen = useSharedValue(true);
  useLayoutEffect(() => {
    seen.set(sight.visible());
    return sight.subscribe((visible) => seen.set(visible));
  }, [sight, seen]);
  const moves = useMemo<Moves>(
    () => ({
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
    }),
    [seen],
  );
  return (
    <RowMoves value={moves}>
      <LayoutAnimationConfig skipEntering>{children}</LayoutAnimationConfig>
    </RowMoves>
  );
}

/**
 * A row of a short list that isn't recycled: it fades in and out, and closes up as another leaves.
 * Key it by what it shows. Put the list in a `MotionSlot`, which eases what's under it, or in
 * `MotionRows`, where what stands after the rows (a rule, a button) is a row too and follows them.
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
  const reduced = useReducedMotion();
  const moves = useContext(RowMoves);
  return (
    <Animated.View
      style={style}
      layout={reduced ? undefined : moves.layout}
      entering={reduced || !arrives ? undefined : moves.entering}
      exiting={reduced ? undefined : moves.exiting}
    >
      {children}
    </Animated.View>
  );
}
