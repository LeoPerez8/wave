import { countsOn, MOTION_MS } from "@wave/core";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from "react";
import { useWindowDimensions, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

import { inWindow, measureRectNow } from "./measureRect";
import { motionDuration, timingConfig, useReducedMotion } from "./motionDuration";
import { SLOT_OVERFLOW } from "./slotOverflow";
import {
  arrivingFade,
  arrivingOpacity,
  leavingFade,
  leavingOpacity,
  swapDuration,
  type SwapBlend,
} from "./swapFade";
import { easeOutExpo } from "@/motion/easeOutExpo";

/** What a swap leaves behind, at the opacity it showed when the swap began. */
interface Copy {
  readonly node: ReactNode;
  readonly opacity: number;
  readonly fade: ReturnType<typeof leavingFade>;
}

/** The swap under way, or the last one. */
interface Swap {
  readonly marks: readonly unknown[];
  readonly owner: unknown;
  /** Which content this is, in its place; 0 for the first, which has no box around it. */
  readonly id: number;
  readonly blend: SwapBlend;
  readonly since: number;
  readonly changedAt: number;
  /** From the lowest up. */
  readonly copies: readonly Copy[];
  readonly entering: ReturnType<typeof arrivingFade>;
}

const NONE: readonly Copy[] = [];
/** The moment a change is drawn: how far the one before it got. */
const clock = (): number => performance.now();
const LONG_AGO = Number.NEGATIVE_INFINITY;

/** What is on screen of [swap] now, with its content [node], as copies for the next one to leave. */
const drawnOf = (swap: Swap, node: ReactNode, now: number, blend: SwapBlend): readonly Copy[] => {
  const part = swap.since === LONG_AGO ? 1 : (now - swap.since) / Math.max(1, swapDuration());
  const under = swap.copies.map((copy) => ({
    node: copy.node,
    opacity: leavingOpacity(swap.blend, copy.opacity, part),
  }));
  const content = { node, opacity: arrivingOpacity(swap.blend, part) };
  return (swap.blend === "uncovers" ? [content, ...under] : [...under, content])
    .filter((copy) => copy.node != null && copy.node !== false && copy.opacity > 0.01)
    .map((copy) => ({ ...copy, fade: leavingFade(blend, copy.opacity) }));
};

/**
 * A content's changes, for `MotionSwap`, `MotionGlyph` and `MotionTint`. The render that brings new
 * [marks] is the one that starts their swap: the new content is never on screen before it. [owner]
 * is whose content it is: another owner's (a recycled row's next song) shows at once.
 */
export function useSwap({
  marks,
  owner,
  node,
  blend,
  pop,
}: {
  marks: readonly unknown[];
  owner: unknown;
  node: ReactNode;
  /** How the new content takes over from one with the marks [before]. */
  blend: (before: readonly unknown[]) => SwapBlend;
  /** The new content grows the last of the way in. */
  pop?: boolean;
}): Swap {
  const reduced = useReducedMotion();
  const drawn = useRef(node);
  useLayoutEffect(() => {
    drawn.current = node;
  });
  const [swap, setSwap] = useState<Swap>({
    marks,
    owner,
    id: 0,
    blend: "handsOver",
    since: LONG_AGO,
    changedAt: LONG_AGO,
    copies: NONE,
    entering: undefined,
  });
  const same = (mark: unknown, at: number) => Object.is(mark, swap.marks[at]);
  if (swap.owner !== owner || !marks.every(same)) {
    const now = clock();
    const atOnce = swap.owner !== owner || reduced;
    if (atOnce)
      setSwap({
        ...swap,
        marks,
        owner,
        // Content still on its way in is let go of, or it would bring this one in with it.
        id: now - swap.since < swapDuration() ? swap.id + 1 : swap.id,
        since: LONG_AGO,
        changedAt: LONG_AGO,
        copies: NONE,
        entering: undefined,
      });
    else if (
      marks.every(
        (mark, at) => same(mark, at) || countsOn(swap.marks[at], mark, now - swap.changedAt),
      )
    )
      setSwap({ ...swap, marks, changedAt: now });
    else {
      const next = blend(swap.marks);
      setSwap({
        marks,
        owner,
        id: swap.id + 1,
        blend: next,
        since: now,
        changedAt: now,
        // oxlint-disable-next-line react-hooks/refs -- What the last commit drew, read only as it goes.
        copies: drawnOf(swap, drawn.current, now, next),
        entering: arrivingFade(next, pop),
      });
    }
  }
  const { id } = swap;
  const leaves = swap.copies.length > 0;
  useEffect(() => {
    if (!leaves) return;
    // By now they can't be seen: the content isn't touched.
    const timer = setTimeout(
      () => setSwap((current) => (current.id === id ? { ...current, copies: NONE } : current)),
      swapDuration(),
    );
    return () => clearTimeout(timer);
  }, [id, leaves]);
  return reduced && leaves ? { ...swap, copies: NONE } : swap;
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

const GONE = { opacity: 0 } as const;
const SHRINKS = { flexShrink: 1 } as const;
const KEEPS = { flexShrink: 0 } as const;

const JUSTIFY = { start: "flex-start", center: "center", end: "flex-end" } as const;
export type SwapAlign = keyof typeof JUSTIFY;

const lineStyle = (align: SwapAlign): ViewStyle => ({
  flexDirection: "row",
  alignItems: "center",
  justifyContent: JUSTIFY[align],
});

type ViewRef = RefObject<ComponentRef<typeof View> | null>;

/** What the swap leaves, each fading where it was. */
const leavingCopies = (
  { id, copies }: Swap,
  laid: ViewStyle,
  last?: { readonly view: ViewRef; readonly laid: ViewStyle | undefined },
): ReactNode[] =>
  copies.map(({ node, opacity, fade }, at) => {
    const top = last !== undefined && at === copies.length - 1;
    return (
      <Animated.View
        {...HIDDEN}
        key={`${id} left ${at}`}
        ref={top ? last.view : undefined}
        entering={fade}
        style={[top ? last.laid : laid, fade === undefined ? { opacity } : GONE]}
      >
        {node}
      </Animated.View>
    );
  });

const blank = (node: ReactNode) => node == null || node === false;

type LayersProps = {
  swap: Swap;
  align?: SwapAlign | undefined;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
};

/** The new content with what it takes over from. Each content mounts once and stays as it lands. */
export function SwapLayers({
  swap,
  laid,
  align = "start",
  style,
  children,
}: LayersProps & { laid: "inline" | "block" }) {
  if (blank(children) && swap.copies.length === 0) return null;
  const left = leavingCopies(swap, LAID[laid]);
  const inline = laid === "inline";
  return (
    <View pointerEvents="box-none" style={[inline && lineStyle(align), style]}>
      {swap.blend !== "uncovers" && left}
      {!blank(children) && (
        <Animated.View key={swap.id} entering={swap.entering} style={inline ? SHRINKS : undefined}>
          {children}
        </Animated.View>
      )}
      {swap.blend === "uncovers" && left}
    </View>
  );
}

/** A ground's old colour, fading off what its parent draws now. */
export const SwapGround = ({ swap }: { swap: Swap }) => <>{leavingCopies(swap, LAID.fill)}</>;

/** A view's laid-out width: the press it is in may be sinking, which a window rect would count. */
const laidOutWidth = (view: ComponentRef<typeof View> | null): number | undefined => {
  const offset = (view as { offsetWidth?: unknown } | null)?.offsetWidth;
  if (typeof offset === "number") return offset;
  const rect = measureRectNow(view);
  return rect && rect.right - rect.left;
};

/** The width a box at [align] can take in a window [width] wide before it leaves it. */
const roomFor = (
  { left, right }: { readonly left: number; readonly right: number },
  align: SwapAlign,
  width: number,
): number =>
  align === "start"
    ? width - left
    : align === "end"
      ? right
      : Math.min(left + right, 2 * width - left - right);

/**
 * `SwapLayers` in a box as wide as its content (a button's label), easing from one width to the
 * other. The old content holds the box while it does, so no frame has the new width before then.
 */
export function HuggedSwapLayers({ swap, align = "start", style, children }: LayersProps) {
  const window = useWindowDimensions();
  const width = useSharedValue<number | null>(null);
  const box = useRef<ComponentRef<typeof View>>(null);
  const arriving = useRef<ComponentRef<typeof View>>(null);
  const leaving = useRef<ComponentRef<typeof View>>(null);
  // The swap whose box doesn't ease: its content sets the width from the start.
  const [plain, setPlain] = useState(0);
  const swapping = swap.copies.length > 0;
  const held = swapping && plain !== swap.id;
  const empty = blank(children);

  useLayoutEffect(() => {
    if (!held) {
      width.set(null);
      return;
    }
    const rect = measureRectNow(box.current);
    const from = laidOutWidth(box.current);
    const old = laidOutWidth(leaving.current);
    const to = empty ? 0 : laidOutWidth(arriving.current);
    const easing = width.get() !== null;
    if (
      from === undefined ||
      old === undefined ||
      to === undefined ||
      // A box its parent stretches keeps its width, and one with no room for its content wraps it.
      (!easing && Math.abs(from - old) >= 1) ||
      (rect !== undefined && to > roomFor(rect, align, window.width)) ||
      !inWindow(rect, window.width, window.height)
    ) {
      setPlain(swap.id);
      return;
    }
    if (Math.abs(from - to) < 1) return;
    width.set(from);
    width.set(
      withTiming(to, {
        ...timingConfig(motionDuration(MOTION_MS.tabSwitch)),
        easing: easeOutExpo,
      }),
    );
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- One run per swap, and one as it lands.
  }, [swap.id, held]);

  const hugged = useAnimatedStyle(() => ({ width: width.get() ?? "auto" }));
  if (empty && !swapping) return null;
  const left = leavingCopies(swap, LAID.inline, held ? { view: leaving, laid: KEEPS } : undefined);
  return (
    <Animated.View
      ref={box}
      pointerEvents="box-none"
      style={[
        lineStyle(align),
        { maxWidth: "100%" },
        // A "scroll" row gives its content all the width it asks for, as `slotOverflow` explains.
        swapping && { overflow: SLOT_OVERFLOW },
        style,
        hugged,
      ]}
    >
      {swap.blend !== "uncovers" && left}
      {!empty && (
        <Animated.View
          key={swap.id}
          ref={arriving}
          entering={swap.entering}
          style={held ? LAID.inline : SHRINKS}
        >
          {children}
        </Animated.View>
      )}
      {swap.blend === "uncovers" && left}
    </Animated.View>
  );
}
