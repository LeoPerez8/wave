import { drawnTextSize, textEm } from "@wave/core";

import { useLocalisation } from "@/localisation/localisation";
import { View, type StyleProp, type ViewStyle } from "react-native";

import { CELL } from "@/catalog/grid";
import { useDrawnTextSizes } from "@/native/drawnTextSizes";

import { Text } from "./Text";
import { TextButton } from "./TextButton";
import { SUBHEADLINE_SIZE } from "./textVariants";

/**
 * The quiet line a recommendation surface shows when its read failed, with
 * Try Again ([onRetry]) at its end: Up Next's Magic Queue batch, a Discover
 * mix row. [message] says something else (Up Next's "No songs found like …").
 */
export function RecommendationsFailed({
  onRetry,
  style,
  message,
}: {
  onRetry: () => void;
  style?: StyleProp<ViewStyle>;
  message?: string;
}) {
  const { strings } = useLocalisation();
  const sizes = useDrawnTextSizes();
  const text = message ?? strings.playbackText.couldntLoadRecommendations;
  // Room for its longest word, without which Try Again goes under it. It must not shrink: Yoga
  // ignores the basis of a row's only child that both grows and shrinks, so the row never wrapped.
  const longest = Math.max(...text.split(" ").map(textEm)) * drawnTextSize(sizes, SUBHEADLINE_SIZE);
  return (
    <View className="flex-row flex-wrap items-center" style={[{ columnGap: CELL }, style]}>
      <Text
        accessibilityLiveRegion="polite"
        variant="subheadline"
        tone="secondary"
        style={{ flexGrow: 1, flexBasis: longest, maxWidth: "100%" }}
      >
        {text}
      </Text>
      <TextButton label={strings.playbackText.tryAgain} onPress={onRetry} />
    </View>
  );
}
