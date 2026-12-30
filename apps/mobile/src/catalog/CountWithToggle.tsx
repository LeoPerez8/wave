import { View } from "react-native";
import { Text } from "@/components/Text";
import { MotionSwap } from "@/motion/MotionSwap";
import { TextButton } from "@/components/TextButton";

import { CELL } from "./grid";

/** Keep the count whole when possible. At larger text sizes the toggle gets its own line. */
export function CountWithToggle({
  count,
  toggle,
}: {
  count: string | null;
  toggle: {
    label: string;
    expanded: boolean;
    onPress: () => void;
    hint?: string;
  } | null;
}) {
  if (count === null && toggle === null) return null;
  return (
    <View
      className="flex-row flex-wrap items-center justify-between"
      style={{ columnGap: CELL * 1.5, marginVertical: toggle ? -CELL : 0 }}
    >
      {count !== null && (
        <MotionSwap swapKey={count} style={{ maxWidth: "100%" }}>
          <Text variant="footnote" tone="secondary" tabular style={{ maxWidth: "100%" }}>
            {count}
          </Text>
        </MotionSwap>
      )}
      {toggle !== null && (
        <TextButton
          label={toggle.label}
          accessibilityState={{ expanded: toggle.expanded }}
          accessibilityHint={toggle.hint}
          onPress={toggle.onPress}
          labelVariant={{ variant: "footnote" }}
          style={{ maxWidth: "100%" }}
        />
      )}
    </View>
  );
}
