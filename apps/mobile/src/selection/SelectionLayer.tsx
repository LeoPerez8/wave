import { MOTION_MS } from "@wave/core";
import { useIsFocused } from "expo-router";
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { forgetLastSelection, useIsSelecting } from "@/selection/selection";
import { SelectionChrome } from "@/selection/SelectionChrome";

import { GlassTakenContext, SelectionTravelContext, TRAVEL } from "./selectionTravel";

const HIDDEN = {
  pointerEvents: "none",
  importantForAccessibility: "no-hide-descendants",
} as const;
const SHOWN = { pointerEvents: "box-none", importantForAccessibility: "auto" } as const;

/**
 * Trades the floating controls for the selection's, and back along the same path from wherever it
 * was. The bar's glass stands in its place throughout; what is on it fades and rises. The navigator
 * and its list stay mounted underneath.
 */
export function SelectionLayer({
  backdropId,
  children,
}: {
  backdropId: string;
  children?: ReactNode;
}) {
  const selecting = useIsSelecting();
  const focused = useIsFocused();
  const reduced = useReducedMotion();
  const moves = focused && !reduced;
  const progress = useSharedValue(selecting ? 1 : 0);
  const [state, setState] = useState({ selecting, travelling: false });
  if (state.selecting !== selecting) setState({ selecting, travelling: moves });
  const travelling = moves && (state.selecting === selecting ? state.travelling : true);

  const last = useRef(selecting);
  // The tabs' layer lies covered under Library's, whose heading still shows the ended selection.
  const moved = useRef(false);
  useLayoutEffect(() => {
    const target = selecting ? 1 : 0;
    const land = () => {
      if (!selecting && (focused || moved.current)) forgetLastSelection();
      moved.current = false;
      setState((current) =>
        current.selecting === selecting && current.travelling
          ? { selecting, travelling: false }
          : current,
      );
    };
    const changed = last.current !== selecting;
    last.current = selecting;
    if (!moves) {
      progress.set(target);
      // Also what was still on its way as the screen was covered: its timer is gone.
      land();
      return;
    }
    if (!changed) return;
    moved.current = true;
    // The way back from half way takes half the time.
    const duration = motionDuration(MOTION_MS.artworkSwap) * Math.abs(target - progress.get());
    progress.set(withTiming(target, { ...timingConfig(duration), easing: Easing.linear }));
    const timer = setTimeout(land, duration);
    return () => clearTimeout(timer);
  }, [selecting, moves, focused, progress]);

  const travel = useMemo(() => ({ progress, leaving: !selecting }), [progress, selecting]);
  const navigation = useAnimatedStyle(() => ({
    opacity: interpolate(progress.get(), TRAVEL.navigation, [1, 0], "clamp"),
  }));
  return (
    <>
      {(selecting || travelling) && (
        <Animated.View
          key="selection"
          className="absolute inset-0"
          {...(selecting ? SHOWN : HIDDEN)}
        >
          <SelectionTravelContext value={travel}>
            <SelectionChrome backdropId={backdropId} />
          </SelectionTravelContext>
        </Animated.View>
      )}
      {(!selecting || travelling) && (
        <Animated.View
          key="navigation"
          className="absolute inset-0"
          {...(selecting ? HIDDEN : SHOWN)}
          style={navigation}
        >
          <GlassTakenContext value={selecting || travelling}>{children}</GlassTakenContext>
        </Animated.View>
      )}
    </>
  );
}
