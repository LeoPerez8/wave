import { MOTION_MS, type OverlayRect } from "@wave/core";
import { useCallback, useLayoutEffect, useRef, useState, type ComponentRef } from "react";
import type { ReactNode } from "react";
import { useWindowDimensions, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";

import { inWindow, measureRectNow } from "./measureRect";
import { motionDuration, timingConfig, useReducedMotion } from "./motionDuration";

type Mark = {
  /** Always given: a mark on its way out still draws. */
  children: ReactNode;
  /** The mark's own width where it stands in a row, which opens and closes with it. */
  space?: number | undefined;
  /** The row's gap, which the space takes with it. */
  gap?: number | undefined;
  /** The mark's own height where it stands in a column, which opens and closes with it. */
  tall?: number | undefined;
  /** How long the mark waits, by where it sits, as it comes ([entering]) or goes. */
  wait?: ((rect: OverlayRect | undefined, entering: boolean) => number) | undefined;
  /** It only fades: a ground, or a line as wide as its row, which growing would push about. */
  fades?: boolean | undefined;
  className?: string | undefined;
  style?: StyleProp<ViewStyle>;
};

/** Where one of a row's marks stands. */
export interface Presence {
  readonly name: string;
  /** False on its way out. */
  readonly shown: boolean;
  readonly moving: boolean;
  readonly land: (name: string) => void;
}

const STILL: readonly string[] = [];

/**
 * A row's marks that come and go (its check, dot, pin), by whether each is [shown]. One that
 * isn't there gives undefined, so a row mounts nothing for it; the rest go to a `MotionMark`.
 * [owner] is whose marks they are in a recycled row: another's show, or don't, at once.
 */
export function usePresences<Name extends string>(
  owner: string | number | undefined,
  shown: Readonly<Record<Name, boolean>>,
): Readonly<Partial<Record<Name, Presence>>> {
  const reduced = useReducedMotion();
  const names = Object.keys(shown) as Name[];
  const [state, setState] = useState({ owner, shown, moving: STILL });
  let now = state;
  if (state.owner !== owner) now = { owner, shown, moving: STILL };
  else {
    const changed = names.filter((name) => state.shown[name] !== shown[name]);
    if (changed.length > 0)
      now = {
        owner,
        shown,
        moving: reduced ? STILL : [...new Set([...state.moving, ...changed])],
      };
  }
  if (now !== state) setState(now);
  const land = useCallback(
    (name: string) =>
      setState((last) => ({ ...last, moving: last.moving.filter((other) => other !== name) })),
    [],
  );
  const marks: Partial<Record<Name, Presence>> = {};
  for (const name of names) {
    const moving = !reduced && now.moving.includes(name);
    if (shown[name] || moving) marks[name] = { name, shown: shown[name], moving, land };
  }
  return marks;
}

/** `usePresences` for a single mark. */
export const usePresence = (
  owner: string | number | undefined,
  shown: boolean,
): Presence | undefined => usePresences(owner, { mark: shown }).mark;

/**
 * One of `usePresences`' marks: it fades and grows in when it turns on and leaves the same way,
 * opening and closing its [space] in the row. What a row first draws is simply there, and a mark
 * at rest costs no animation.
 */
export function MotionMark({ at, ...mark }: Mark & { at: Presence }) {
  if (at.moving) return <MovingMark {...mark} name={at.name} shown={at.shown} land={at.land} />;
  return (
    <View
      className={mark.className}
      style={[mark.space === undefined ? undefined : { width: mark.space }, mark.style]}
    >
      {mark.children}
    </View>
  );
}

/** A mark with its own state, outside the long lists: a row in one uses `usePresences`. */
export function MotionPresence({
  shown,
  owner,
  ...mark
}: Mark & { shown: boolean; owner?: string | number | undefined }) {
  const at = usePresence(owner, shown);
  return at === undefined ? null : <MotionMark {...mark} at={at} />;
}

function MovingMark({
  name,
  shown,
  land,
  children,
  space,
  gap = 0,
  tall,
  wait,
  fades = false,
  className,
  style,
}: Mark & { name: string; shown: boolean; land: Presence["land"] }) {
  const { width, height } = useWindowDimensions();
  const view = useRef<ComponentRef<typeof View>>(null);
  const progress = useSharedValue(shown ? 0 : 1);
  useLayoutEffect(() => {
    const rect = measureRectNow(view.current);
    if (!inWindow(rect, width, height)) {
      land(name);
      return;
    }
    const duration = motionDuration(MOTION_MS.tabSwitch);
    const delay = wait?.(rect, shown) ?? 0;
    const move = withTiming(shown ? 1 : 0, timingConfig(duration));
    progress.set(delay > 0 ? withDelay(delay, move) : move);
    const timer = setTimeout(() => land(name), delay + duration);
    return () => clearTimeout(timer);
  }, [name, shown, progress, land, wait, width, height]);
  const opens = space !== undefined || tall !== undefined;
  const moved = useAnimatedStyle(() =>
    tall !== undefined
      ? { opacity: progress.get(), height: progress.get() * tall }
      : space === undefined
        ? {
            opacity: progress.get(),
            transform: [{ scale: fades ? 1 : 0.86 + progress.get() * 0.14 }],
          }
        : { opacity: progress.get(), width: progress.get() * (space + gap) },
  );
  return (
    <Animated.View
      pointerEvents={shown ? "auto" : "none"}
      importantForAccessibility={shown ? "auto" : "no-hide-descendants"}
      className={className}
      style={[
        style,
        opens && { overflow: "hidden" },
        space !== undefined && { marginRight: -gap },
        moved,
      ]}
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
