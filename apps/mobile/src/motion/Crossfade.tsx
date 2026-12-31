import { MOTION_MS } from "@wave/core";
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  FadeIn,
  FadeOut,
  LayoutAnimationConfig,
  ReduceMotion,
} from "react-native-reanimated";

import { keyframes } from "./keyframes";
import { motionDuration, useReducedMotion } from "./motionDuration";
import { COMES_AT, GONE_BY } from "./swapFade";

type Props = {
  swapKey: string;
  children: ReactNode;
  duration?: number;
  /** Whether it's in sight: out of it, a change just lands. */
  active?: boolean | undefined;
  style?: StyleProp<ViewStyle>;
  pointerEvents?: "none" | "box-none" | undefined;
};

type HandOverProps = Props & {
  /**
   * What shows now goes with no fade at the next change, nor any fade of its own views: something
   * else moves over its place. Say so in a render before that change; Reanimated reads it there.
   */
  dropsOld?: boolean | undefined;
};

/**
 * Shows [children] and fades to new ones whenever [swapKey] changes, the old ones untouchable from
 * then on. It mounts still (no fade on first show) and, with reduce motion on, every change is a
 * plain swap. A one-shot fade, never a loop, so the glass chrome over it re-blurs only while it
 * runs. Give [swapKey] everything the children show (a mix tile's cover and caption).
 *
 * Words and lists hand over: the old ones are almost gone as the new ones come, so no line is read
 * over another. A picture is [opaque]: the old one holds whole under the new one as it fades in, so
 * the ground never shows through. Words beside such a picture go in `FadesUnderNext`.
 */
export function Crossfade({
  opaque = false,
  ...props
}:
  | (Props & { opaque: boolean | undefined; dropsOld?: never })
  | (HandOverProps & { opaque?: false })) {
  return opaque ? <PictureCrossfade {...props} /> : <HandOver {...props} />;
}

function HandOver({
  swapKey,
  children,
  duration = MOTION_MS.tileCrossfade,
  active = true,
  style,
  pointerEvents,
  dropsOld,
}: HandOverProps) {
  const still = useReducedMotion() || !active;
  const ms = motionDuration(duration);
  const view = (
    <Animated.View
      key={swapKey}
      style={style}
      pointerEvents={pointerEvents}
      entering={
        still
          ? undefined
          : FadeIn.delay(ms * COMES_AT)
              .duration(ms * (1 - COMES_AT))
              .reduceMotion(ReduceMotion.Never)
      }
      exiting={still ? undefined : FadeOut.duration(ms * GONE_BY).reduceMotion(ReduceMotion.Never)}
    >
      {children}
    </Animated.View>
  );
  return (
    <LayoutAnimationConfig skipEntering>
      {dropsOld === undefined ? (
        view
      ) : (
        <LayoutAnimationConfig key={swapKey} skipExiting={dropsOld || undefined}>
          {view}
        </LayoutAnimationConfig>
      )}
    </LayoutAnimationConfig>
  );
}

/** One content of an opaque fade, under the ones after it until the last of them has come in. */
interface Under {
  readonly id: number;
  readonly node: ReactNode;
  readonly entering: FadeIn | undefined;
}

const NONE: readonly Under[] = [];
const HELD = { position: "absolute", top: 0, left: 0, right: 0 } as const;
const HIDDEN = {
  pointerEvents: "none",
  accessibilityElementsHidden: true,
  importantForAccessibility: "no-hide-descendants",
} as const;

const blank = (node: ReactNode) => node == null || node === false;

function PictureCrossfade({
  swapKey,
  children,
  duration = MOTION_MS.tileCrossfade,
  active = true,
  style,
  pointerEvents,
}: Props) {
  const still = useReducedMotion() || !active;
  const drawn = useRef(children);
  useLayoutEffect(() => {
    drawn.current = children;
  });
  const [top, setTop] = useState({
    swapKey,
    id: 0,
    entering: undefined as FadeIn | undefined,
    under: NONE,
  });
  const ms = motionDuration(duration);
  if (top.swapKey !== swapKey) {
    // oxlint-disable-next-line react/refs -- What the last commit drew, read only as it goes.
    const left = { id: top.id, node: drawn.current, entering: top.entering };
    setTop({
      swapKey,
      id: top.id + 1,
      entering: still ? undefined : FadeIn.duration(ms).reduceMotion(ReduceMotion.Never),
      under: still ? NONE : [...top.under, left],
    });
  }
  const { id, under, entering } = top;
  const holds = under.length > 0;
  useEffect(() => {
    if (!holds) return;
    const timer = setTimeout(
      () => setTop((now) => (now.id === id ? { ...now, under: NONE } : now)),
      ms,
    );
    return () => clearTimeout(timer);
  }, [id, holds, ms]);
  const covered = !blank(children);
  const { leaving, coming } = useMemo(() => wordFades(ms), [ms]);
  return (
    <View style={style} pointerEvents={pointerEvents}>
      {[...under, { id, node: children, entering }].map((layer) => {
        const leaves = layer.id !== id;
        return (
          // The same view from the first frame to the last, so its picture is never loaded again.
          <Animated.View
            key={layer.id}
            {...(leaves && HIDDEN)}
            entering={layer.entering}
            style={
              leaves ? [HELD, !covered && keyframes({ "0%": SHOWN, "100%": CLEAR }, ms)] : undefined
            }
          >
            <Words value={!holds ? STILL : leaves ? leaving : coming}>{layer.node}</Words>
          </Animated.View>
        );
      })}
    </View>
  );
}

const SHOWN = { opacity: 1 } as const;
const CLEAR = { opacity: 0 } as const;

/** The words of the old picture go first, and the new one's show once those have. */
const wordFades = (ms: number) => ({
  leaving: keyframes({ "0%": SHOWN, "45%": CLEAR, "100%": CLEAR }, ms),
  coming: keyframes({ "0%": CLEAR, "35%": CLEAR, "75%": SHOWN, "100%": SHOWN }, ms),
});
const STILL = {} as const;

/** What the words in an opaque fade's content do now; null outside any. */
const Words = createContext<ReturnType<typeof keyframes> | typeof STILL | null>(null);

/**
 * Words in the content of an opaque `Crossfade`: the next picture can lie over the last one, but
 * their words would be read one over the other, so these take turns.
 */
export function FadesUnderNext({
  style,
  children,
}: {
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const fade = useContext(Words);
  if (fade === null)
    return style === undefined ? <>{children}</> : <View style={style}>{children}</View>;
  return <Animated.View style={[style, fade]}>{children}</Animated.View>;
}
