import { RADIUS } from "@wave/core";
import { View, type PressableProps } from "react-native";

import { Text } from "@/components/Text";

import { Press } from "@/motion/Press";

import { CheckCell } from "./CheckCell";
import { CELL, grid } from "./grid";
import { Mosaic } from "./Mosaic";

type Props = {
  name: string;
  /** The quiet second line: the song count. */
  detail: string;
  /** Mosaic thumbnails (none, one or four). */
  paths: readonly string[];
  onPress: () => void;
  onLongPress?: (() => void) | undefined;
  /**
   * In selection mode, whether the row is checked: it shows a leading check
   * cell. Undefined outside selection mode.
   */
  checked?: boolean | undefined;
  /** Actions for screen readers beyond a tap and a long press (Move up, Move down). */
  accessibilityActions?: PressableProps["accessibilityActions"];
  onAccessibilityAction?: PressableProps["onAccessibilityAction"];
};

/** A playlist in a list: its mosaic as a 40dp thumbnail, the name over a graphite count. */
export function PlaylistEntry({
  name,
  detail,
  paths,
  onPress,
  onLongPress,
  checked,
  accessibilityActions,
  onAccessibilityAction,
}: Props) {
  const selecting = checked !== undefined;
  return (
    <Press
      accessibilityRole={selecting ? "checkbox" : "button"}
      accessibilityLabel={`${name}, ${detail}`}
      accessibilityState={selecting ? { checked } : undefined}
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={onAccessibilityAction}
      haptic="selection"
      depth={0.015}
    >
      <View className="flex-row items-center" style={{ height: grid.row, gap: CELL * 1.5 }}>
        {selecting && <CheckCell checked={checked} />}
        <Mosaic paths={paths} size={CELL * 5} radius={RADIUS.badge} />
        <View className="flex-1">
          <Text variant="body" weight={500} numberOfLines={1}>
            {name}
          </Text>
          <Text variant="body" tone="secondary" tabular numberOfLines={1}>
            {detail}
          </Text>
        </View>
      </View>
    </Press>
  );
}
