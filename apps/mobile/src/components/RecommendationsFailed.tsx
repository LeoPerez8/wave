import { useLocalisation } from "@/localisation/localisation";
import { View, type StyleProp, type ViewStyle } from "react-native";

import { CELL } from "@/catalog/grid";

import { Text } from "./Text";
import { TextButton } from "./TextButton";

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
  return (
    <View className="flex-row items-center" style={[{ gap: CELL }, style]}>
      <Text
        accessibilityLiveRegion="polite"
        variant="subheadline"
        tone="secondary"
        className="flex-1"
      >
        {message ?? strings.playbackText.couldntLoadRecommendations}
      </Text>
      <TextButton label={strings.playbackText.tryAgain} onPress={onRetry} />
    </View>
  );
}
