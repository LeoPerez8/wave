import { MotionSlot } from "@/motion/MotionSlot";
import { ActivityIndicator, View } from "react-native";

import { Text } from "@/components/Text";

import { CELL } from "@/catalog/grid";
import { useThemeColor } from "@/theme/useThemeColor";

import { useImportBatchLine } from "./importProgress";

/**
 * The quiet line at the top of Library › Playlists while a batch of
 * playlists imports, From YT Music or From Spotify (Core's
 * `importBatchLine`): a spinner and "Importing playlists · 12 of 80", or
 * "Import paused · offline" with no spinner while the batch waits. Nothing
 * once the batch is done, nor for a From a Link import.
 */
export function ImportBatchLine() {
  const line = useImportBatchLine();
  const secondary = useThemeColor("secondary");
  return (
    <MotionSlot swapKey={line?.paused ? "offline" : "active"}>
      {line !== null && (
        <View
          className="flex-row items-center"
          style={{ minHeight: CELL * 2 + 20, columnGap: CELL, paddingBottom: CELL * 2 }}
        >
          {line.paused ? null : <ActivityIndicator size="small" color={secondary} />}
          <Text
            variant="footnote"
            tone="secondary"
            tabular
            accessibilityLiveRegion="polite"
            numberOfLines={1}
            style={{ flexShrink: 1 }}
          >
            {line.text}
          </Text>
        </View>
      )}
    </MotionSlot>
  );
}
