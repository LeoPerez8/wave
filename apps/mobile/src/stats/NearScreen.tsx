import { useState, type ReactNode } from "react";
import { useWindowDimensions, View } from "react-native";
import { useAnimatedReaction, useSharedValue, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

/** How far under the screen's end a section is near it, as a share of the screen. */
const AHEAD = 0.2;

/**
 * A section of a scrolling page, right in its content, drawn as `false` until [scroll] brings it
 * near the screen and as `true` from then on: what only a listener who gets there needs is read
 * then. It waits while [ready] is false, as what stands over it hasn't its height yet, and is
 * measured anew once it is: a position from before then says nothing.
 */
export function NearScreen({
  scroll,
  ready,
  children,
}: {
  scroll: SharedValue<number>;
  ready: boolean;
  children: (near: boolean) => ReactNode;
}) {
  const { height } = useWindowDimensions();
  const [near, setNear] = useState(false);
  const top = useSharedValue<number | null>(null);
  useAnimatedReaction(
    () => {
      const at = top.get();
      return at !== null && at <= scroll.get() + height * (1 + AHEAD);
    },
    (reached, before) => {
      if (reached && before !== true) scheduleOnRN(setNear, true);
    },
    [height],
  );
  return (
    // A new view once ready, so it is measured even where it already stood.
    <View
      key={ready ? "ready" : "waiting"}
      onLayout={ready ? ({ nativeEvent }) => top.set(nativeEvent.layout.y) : undefined}
    >
      {children(near)}
    </View>
  );
}
