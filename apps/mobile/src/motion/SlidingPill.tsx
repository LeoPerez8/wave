import { type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";

type Follows = Pick<SharedValue<number>, "get">;

/**
 * The pill of a selected segment or tab, sliding and stretching to [x] and [width] by transforms alone: no
 * frame lays anything out. A frame as wide as the [widest] place ends where the pill does, and cuts
 * the fill that starts where the pill does, so both ends stay round.
 */
export function SlidingPill({
  x,
  width,
  widest,
  height,
  radius,
  color,
  style,
}: {
  x: Follows;
  width: Follows;
  widest: number;
  height: number;
  radius: number;
  color: string;
  style?: ViewStyle;
}) {
  const frame = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() + width.get() - widest }],
  }));
  const fill = useAnimatedStyle(() => ({
    transform: [{ translateX: widest - width.get() }],
  }));
  const shape = { width: widest, height, borderRadius: radius };
  return (
    <Animated.View
      pointerEvents="none"
      style={[{ position: "absolute", left: 0, overflow: "hidden" }, shape, style, frame]}
    >
      <Animated.View style={[shape, { backgroundColor: color }, fill]} />
    </Animated.View>
  );
}
