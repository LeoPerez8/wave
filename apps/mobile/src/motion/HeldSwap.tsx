import { MOTION_MS } from "@wave/core";
import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { motionDuration, timingConfig, useReducedMotion } from "./motionDuration";
import { COMES_AT, GONE_BY } from "./swapFade";

/** The longest a picture is waited for, in ms: one that can't be loaded has a placeholder to show. */
const DRAWN_WITHIN = 400;

/** Something to show, or how to draw it given what to call once it is drawn. */
type Shown = ReactNode | ((drawn: () => void) => ReactNode);

interface Content {
  readonly id: number;
  /** What it last drew, once another has come; the last one draws the children. */
  readonly node: Shown;
}

/**
 * Trades [children] for new ones as [swapKey] changes, on a phone too busy for frames too (#3358).
 * The old ones stay mounted, whole, in the commit that brings the new, and go only as the UI thread
 * draws the fade, so the place never stands empty waiting for it: an `entering` hides its view until
 * its first frame. A [picture] holds whole under the next one, which waits to be loaded when it can
 * say so. Words hand over (`GONE_BY`); a change
 * while they do takes the place of the words coming in, on the fade under way.
 */
export function HeldSwap({
  swapKey,
  active,
  picture = false,
  children,
}: {
  swapKey: string;
  /** In sight: out of it, a change just lands. */
  active: boolean;
  picture?: boolean;
  children: Shown;
}) {
  const still = useReducedMotion() || !active;
  const drawn = useRef(children);
  useLayoutEffect(() => {
    drawn.current = children;
  });
  const [swap, setSwap] = useState<{ swapKey: string; contents: readonly Content[] }>({
    swapKey,
    contents: [{ id: 0, node: null }],
  });
  if (swap.swapKey !== swapKey) {
    const { contents } = swap;
    const last = contents.at(-1)!;
    setSwap({
      swapKey,
      contents: still
        ? [last]
        : !picture && contents.length > 1
          ? contents
          : [
              ...contents.slice(0, -1),
              // oxlint-disable-next-line react/refs -- What the last commit drew, read only as it goes.
              { id: last.id, node: drawn.current },
              { id: last.id + 1, node: null },
            ],
    });
  }
  /** The content [id] is all there: those before it can't be seen. */
  const came = useCallback(
    (id: number) =>
      setSwap((now) =>
        now.contents[0]!.id < id
          ? { ...now, contents: now.contents.filter((content) => content.id >= id) }
          : now,
      ),
    [],
  );
  const { contents } = swap;
  return (
    <View>
      {contents.map(({ id, node }, at) => {
        const leaves = at < contents.length - 1;
        return (
          <Layer key={id} id={id} leaves={leaves} picture={picture} onCame={came}>
            {leaves ? node : children}
          </Layer>
        );
      })}
    </View>
  );
}

/** Takes no height, so the next one lies on it, and the place is as wide as the wider of the two. */
const UNDER = { height: 0 } as const;

function Layer({
  id,
  leaves,
  picture,
  onCame,
  children,
}: {
  id: number;
  leaves: boolean;
  picture: boolean;
  onCame: (id: number) => void;
  children: Shown;
}) {
  const opacity = useSharedValue(id === 0 ? 1 : 0);
  const comes = useRef(false);
  const waits = typeof children === "function";
  const come = useCallback(() => {
    if (id === 0 || comes.current) return;
    comes.current = true;
    const ms = motionDuration(MOTION_MS.tabSwitch);
    const wait = picture ? 0 : ms * COMES_AT;
    opacity.set(
      withDelay(
        wait,
        withTiming(1, timingConfig(ms - wait), (finished) => {
          "worklet";
          if (finished) scheduleOnRN(onCame, id);
        }),
      ),
    );
  }, [id, picture, onCame, opacity]);
  useLayoutEffect(() => {
    if (leaves) {
      if (!picture)
        opacity.set(withTiming(0, timingConfig(motionDuration(MOTION_MS.tabSwitch) * GONE_BY)));
      return;
    }
    if (!waits) return come();
    const limit = setTimeout(come, DRAWN_WITHIN);
    return () => clearTimeout(limit);
  }, [leaves, picture, waits, come, opacity]);
  const style = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  return (
    <Animated.View
      pointerEvents={leaves ? "none" : "auto"}
      accessibilityElementsHidden={leaves}
      importantForAccessibility={leaves ? "no-hide-descendants" : "auto"}
      style={[leaves && UNDER, style]}
    >
      {/* oxlint-disable-next-line react/refs -- Called once the picture has loaded, never as it renders. */}
      {typeof children === "function" ? children(come) : children}
    </Animated.View>
  );
}
