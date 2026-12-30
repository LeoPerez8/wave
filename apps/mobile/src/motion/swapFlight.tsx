import { countsOn, MOTION_MS } from "@wave/core";
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from "react";
import { useWindowDimensions, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

import { scheduleWhenFree } from "../lib/backgroundWorkTurns";
import { inWindow, measureRectNow } from "./measureRect";
import { motionDuration, timingConfig, useReducedMotion } from "./motionDuration";
import { SLOT_OVERFLOW } from "./slotOverflow";

/** What a swap leaves behind, at the opacity it showed when the swap began. */
interface Layer {
  readonly node: ReactNode;
  readonly opacity: number;
}

/** One swap under way. */
interface Flight {
  readonly id: number;
  readonly owner: unknown;
  readonly layers: readonly Layer[];
  /** The width an interrupted swap had reached, where this one starts. */
  readonly width: number | undefined;
}

/** Where the running swap is, read when another interrupts it. */
interface Live {
  readonly id: number;
  readonly layers: readonly Layer[];
  at: () => number;
  width: () => number | undefined;
}

/**
 * A content's changes, for `MotionSwap`, `MotionGlyph` and `MotionTint`: at rest it holds no
 * shared value or animated style, and a change of [marks] gives a flight to draw until it lands.
 * [owner] is whose content it is: another owner's (a recycled row's next song) shows at once.
 */
export function useSwap(marks: readonly unknown[], owner: unknown, node: ReactNode) {
  const reduced = useReducedMotion();
  const [flight, setFlight] = useState<Flight | null>(null);
  const shown = useRef({ marks, owner, node });
  const live = useRef<Live | null>(null);
  const flights = useRef(0);
  const changedAt = useRef(Number.NEGATIVE_INFINITY);
  const land = useCallback((id: number) => {
    if (live.current?.id === id) live.current = null;
    setFlight((current) => (current?.id === id ? null : current));
  }, []);

  useLayoutEffect(() => {
    const before = shown.current;
    shown.current = { marks, owner, node };
    const running = live.current;
    if (before.owner !== owner) {
      changedAt.current = Number.NEGATIVE_INFINITY;
      if (running !== null) land(running.id);
      return;
    }
    if (reduced) {
      live.current = null;
      if (running !== null) scheduleWhenFree(() => land(running.id), "Motion glyph cleanup");
      return;
    }
    if (marks.every((mark, index) => Object.is(mark, before.marks[index]))) return;
    const now = performance.now();
    const counting = marks.every(
      (mark, index) =>
        Object.is(mark, before.marks[index]) ||
        countsOn(before.marks[index], mark, now - changedAt.current),
    );
    changedAt.current = now;
    if (counting) return;
    const at = running?.at() ?? 1;
    const layers = [
      ...(running?.layers ?? []).map((layer) => ({ ...layer, opacity: layer.opacity * (1 - at) })),
      { node: before.node, opacity: at },
    ].filter((layer) => layer.node != null && layer.node !== false && layer.opacity > 0.01);
    const id = ++flights.current;
    const width = running?.width();
    live.current = { id, layers, at: () => 0, width: () => width };
    setFlight({ id, owner, layers, width });
  }, [marks, owner, node, reduced, land]);

  return { flight: reduced || flight?.owner !== owner ? null : flight, live, land };
}

const HIDDEN = {
  pointerEvents: "none",
  accessibilityElementsHidden: true,
  importantForAccessibility: "no-hide-descendants",
} as const;

/** How the old content lies over the new: on its line, over its block, or filling the box. */
const LAID = {
  inline: { position: "absolute" },
  block: { position: "absolute", top: 0, left: 0, right: 0 },
  fill: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
} as const satisfies Record<string, ViewStyle>;

const JUSTIFY = { start: "flex-start", center: "center", end: "flex-end" } as const;

function LeavingLayer({
  layer,
  progress,
  laid,
  view,
}: {
  layer: Layer;
  progress: SharedValue<number>;
  laid: keyof typeof LAID;
  view?: RefObject<ComponentRef<typeof View> | null> | undefined;
}) {
  const style = useAnimatedStyle(() => ({ opacity: layer.opacity * (1 - progress.get()) }));
  return (
    <Animated.View {...HIDDEN} ref={view} style={[LAID[laid], style]}>
      {layer.node}
    </Animated.View>
  );
}

/** A view's laid-out width: the press it is in may be sinking, which a window rect would count. */
const laidOutWidth = (view: ComponentRef<typeof View> | null): number | undefined => {
  const offset = (view as { offsetWidth?: unknown } | null)?.offsetWidth;
  if (typeof offset === "number") return offset;
  const rect = measureRectNow(view);
  return rect && rect.right - rect.left;
};

/** Draws one flight of `useSwap`: [children] fade in as what they replace fades out. */
export function SwapFlight({
  flight,
  live,
  land,
  laid,
  align = "start",
  hug = false,
  pop = false,
  style,
  children,
}: {
  flight: Flight;
  live: RefObject<Live | null>;
  land: (id: number) => void;
  laid: keyof typeof LAID;
  align?: keyof typeof JUSTIFY | undefined;
  /** Eases the box from the old content's width to the new one's. */
  hug?: boolean | undefined;
  /** The new content grows the last of the way in. */
  pop?: boolean | undefined;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const progress = useSharedValue(0);
  const widths = useSharedValue<{ readonly from: number; readonly to: number } | null>(null);
  const frame = useRef<ComponentRef<typeof View>>(null);
  const arriving = useRef<ComponentRef<typeof View>>(null);
  const leaving = useRef<ComponentRef<typeof View>>(null);
  // Content too long for its line wraps, and its old lines wrap under it.
  const [wrapped, setWrapped] = useState(false);
  const inline = laid === "inline" && !wrapped;

  useLayoutEffect(() => {
    if (!inWindow(measureRectNow(frame.current), windowWidth, windowHeight)) {
      land(flight.id);
      return;
    }
    if (hug) {
      const box = laidOutWidth(frame.current);
      const to = laidOutWidth(arriving.current);
      const from = flight.width ?? laidOutWidth(leaving.current);
      if (box !== undefined && to !== undefined && to > box + 1) setWrapped(true);
      // A box its parent stretches keeps its width.
      else if (from !== undefined && to !== undefined && box !== undefined && box - to < 1)
        if (Math.abs(from - to) >= 1) widths.set({ from, to });
    }
    const running = live.current;
    if (running?.id === flight.id) {
      running.at = () => progress.get();
      running.width = () => {
        const between = widths.get();
        return between === null
          ? undefined
          : between.from + (between.to - between.from) * progress.get();
      };
    }
    const duration = motionDuration(MOTION_MS.tabSwitch);
    progress.set(withTiming(1, { ...timingConfig(duration), easing: Easing.out(Easing.exp) }));
    const timer = setTimeout(() => land(flight.id), duration);
    return () => clearTimeout(timer);
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- One run per flight, which mounts its own.
  }, []);

  const box = useAnimatedStyle(() => {
    const between = widths.get();
    return {
      width:
        between === null ? undefined : between.from + (between.to - between.from) * progress.get(),
    };
  });
  const incoming = useAnimatedStyle(() => ({
    opacity: progress.get(),
    transform: [{ scale: pop ? 0.86 + progress.get() * 0.14 : 1 }],
  }));
  return (
    <Animated.View
      ref={frame}
      pointerEvents="box-none"
      style={[
        laid === "fill"
          ? LAID.fill
          : inline
            ? { flexDirection: "row", alignItems: "center", justifyContent: JUSTIFY[align] }
            : undefined,
        // A "scroll" row gives its content all the width it asks for, as `slotOverflow` explains.
        hug && inline && { maxWidth: "100%", overflow: SLOT_OVERFLOW },
        style,
        box,
      ]}
    >
      {flight.layers.map((layer, index) => (
        <LeavingLayer
          key={index}
          layer={layer}
          progress={progress}
          laid={laid === "inline" && wrapped ? "block" : laid}
          view={index === flight.layers.length - 1 ? leaving : undefined}
        />
      ))}
      {children != null && children !== false && (
        <Animated.View ref={arriving} style={[inline && { flexShrink: hug ? 0 : 1 }, incoming]}>
          {children}
        </Animated.View>
      )}
    </Animated.View>
  );
}
