import { type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";

/** A pill's left edge and width, in dp. */
export type PillPlace = { readonly x: number; readonly width: number };
export type PillPlaceValue = Pick<SharedValue<PillPlace>, "get">;

/**
 * The pill of a selected segment or tab, sliding and stretching to [place] by transforms alone: no
 * frame lays anything out. A frame as wide as the [widest] place ends where the pill does, and cuts
 * the fill that starts where the pill does, so both ends stay round.
 */
export function SlidingPill({
  place,
  widest,
  height,
  radius,
  color,
  style,
}: {
  place: PillPlaceValue;
  widest: number;
  height: number;
  radius: number;
  color: string;
  style?: ViewStyle;
}) {
  const frame = useAnimatedStyle(() => {
    const { x, width } = place.get();
    return { transform: [{ translateX: x + width - widest }] };
  });
  const fill = useAnimatedStyle(() => ({
    transform: [{ translateX: widest - place.get().width }],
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
