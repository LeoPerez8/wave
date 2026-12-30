import { MOTION_MS } from "@wave/core";
import { useCallback, useLayoutEffect, useRef, useState, type ComponentRef } from "react";
import type { ReactNode } from "react";
import { useWindowDimensions, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

import { inWindow, measureRectNow } from "./measureRect";
import { motionDuration, timingConfig, useReducedMotion } from "./motionDuration";

type Mark = {
  /** Always given: a mark on its way out still draws. */
  children: ReactNode;
  /** The mark's own width where it stands in a row, which opens and closes with it. */
  space?: number | undefined;
  /** The row's gap, which the space takes with it. */
  gap?: number | undefined;
  className?: string | undefined;
  style?: StyleProp<ViewStyle>;
};

/**
 * A mark that comes and goes (a check, a dot, a pin): it fades and grows in when [shown] turns on
 * and leaves the same way, opening and closing its [space] in the row. What a row first draws is
 * simply there, and a mark at rest costs no animation. [owner] is whose mark it is in a recycled
 * row: another's shows, or doesn't, at once.
 */
export function MotionPresence({
  shown,
  owner,
  ...mark
}: Mark & { shown: boolean; owner?: string | number | undefined }) {
  const reduced = useReducedMotion();
  const [state, setState] = useState({ owner, shown, moving: false });
  if (state.owner !== owner) setState({ owner, shown, moving: false });
  else if (state.shown !== shown) setState({ owner, shown, moving: true });
  const land = useCallback(() => setState((now) => ({ ...now, moving: false })), []);
  if (state.moving && !reduced) return <MovingMark {...mark} shown={shown} land={land} />;
  if (!shown) return null;
  return (
    <View
      className={mark.className}
      style={[mark.space === undefined ? undefined : { width: mark.space }, mark.style]}
    >
      {mark.children}
    </View>
  );
}

function MovingMark({
  shown,
  land,
  children,
  space,
  gap = 0,
  className,
  style,
}: Mark & { shown: boolean; land: () => void }) {
  const { width, height } = useWindowDimensions();
  const view = useRef<ComponentRef<typeof View>>(null);
  const progress = useSharedValue(shown ? 0 : 1);
  useLayoutEffect(() => {
    if (!inWindow(measureRectNow(view.current), width, height)) {
      land();
      return;
    }
    const duration = motionDuration(MOTION_MS.tabSwitch);
    progress.set(withTiming(shown ? 1 : 0, timingConfig(duration)));
    const timer = setTimeout(land, duration);
    return () => clearTimeout(timer);
  }, [shown, progress, land, width, height]);
  const moved = useAnimatedStyle(() =>
    space === undefined
      ? { opacity: progress.get(), transform: [{ scale: 0.86 + progress.get() * 0.14 }] }
      : { opacity: progress.get(), width: progress.get() * (space + gap) },
  );
  return (
    <Animated.View
      pointerEvents={shown ? "auto" : "none"}
      importantForAccessibility={shown ? "auto" : "no-hide-descendants"}
      className={className}
      style={[style, space !== undefined && { overflow: "hidden", marginRight: -gap }, moved]}
    >
      <View
        ref={view}
        collapsable={false}
        style={space === undefined ? undefined : { width: space }}
      >
        {children}
      </View>
    </Animated.View>
  );
}
