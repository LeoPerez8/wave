import type { ComponentType } from "react";
import IconCheck from "@tabler/icons-react-native/IconCheck";
import IconChevronDown from "@tabler/icons-react-native/IconChevronDown";
import IconCircle from "@tabler/icons-react-native/IconCircle";
import IconCircleArrowDownFilled from "@tabler/icons-react-native/IconCircleArrowDownFilled";
import IconCircleCheckFilled from "@tabler/icons-react-native/IconCircleCheckFilled";
import IconCloudDownload from "@tabler/icons-react-native/IconCloudDownload";
import IconDotsVertical from "@tabler/icons-react-native/IconDotsVertical";
import IconFileOff from "@tabler/icons-react-native/IconFileOff";
import IconGripVertical from "@tabler/icons-react-native/IconGripVertical";
import IconMenu2 from "@tabler/icons-react-native/IconMenu2";
import IconMusic from "@tabler/icons-react-native/IconMusic";
import IconPin from "@tabler/icons-react-native/IconPin";
import IconPlayerPlay from "@tabler/icons-react-native/IconPlayerPlay";
import IconPlayerPlayFilled from "@tabler/icons-react-native/IconPlayerPlayFilled";
import IconPlus from "@tabler/icons-react-native/IconPlus";
import IconSearch from "@tabler/icons-react-native/IconSearch";
import IconStarFilled from "@tabler/icons-react-native/IconStarFilled";
import IconUser from "@tabler/icons-react-native/IconUser";
import IconUsers from "@tabler/icons-react-native/IconUsers";
import IconX from "@tabler/icons-react-native/IconX";
import { disabledTone, ICON } from "@wave/core";
import { useLocalSearchParams } from "expo-router";
import { PixelRatio, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { rowIcon } from "@/components/rowIcon";
import { useScreenContent } from "@/lib/screenTiming";
import { NativeRowIcon } from "@/native/RowIcon";
import { useThemeColor } from "@/theme/useThemeColor";

/**
 * Every row icon in each size a row draws it, react-native-svg's on the left and the rows' own on
 * the right (#3487), for `scripts/perf/rowIcons.ts` to compare pixel by pixel. Measuring builds only.
 */

type Icon = ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;
const { button, menu, small, caption } = ICON;

/** [icon, size, stroke]: a cover's placeholder is a quarter of it, an artist's a third. */
const LOOKS: readonly (readonly [Icon, number, number?])[] = [
  [IconStarFilled, 14],
  [IconCircleArrowDownFilled, 14],
  [IconFileOff, 18, button.stroke],
  [IconCloudDownload, 30, button.stroke],
  [IconCircleCheckFilled, button.size],
  [IconCircle, button.size, button.stroke],
  [IconPin, 13, menu.stroke],
  [IconUsers, 13, menu.stroke],
  [IconPlayerPlay, 14, button.stroke],
  [IconPlayerPlay, 18, button.stroke],
  [IconPlayerPlayFilled, caption.size],
  [IconCheck, small.size, small.stroke],
  [IconChevronDown, small.size, small.stroke],
  [IconGripVertical, small.size, button.stroke],
  [IconMenu2, small.size, small.stroke],
  [IconSearch, small.size, small.stroke],
  [IconX, small.size, small.stroke],
  [IconX, button.size, button.stroke],
  [IconPlus, button.size, button.stroke],
  [IconDotsVertical, button.size, button.stroke],
  [IconMusic, 12, 1.25],
  [IconMusic, 14, 1.25],
  [IconMusic, 40.5, 1.25],
  [IconUser, 16, 1.25],
  [IconUser, 44 / 3, 1.25],
  [IconUser, 50, 1.25],
];
const PAGE = 13;
const ROWS = LOOKS.map(([Old, size, stroke]) => ({ Old, New: rowIcon(Old), size, stroke }));

function Half({ page, side, left }: { page: number; side: "Old" | "New"; left: number }) {
  const inks = useThemeColor([
    "accent",
    "highlight",
    "foreground",
    "secondary",
    "tertiary",
    disabledTone("glyph"),
  ]);
  return (
    <View style={{ position: "absolute", left, top: 2 }}>
      {ROWS.slice(page * PAGE, (page + 1) * PAGE).map((row, y) => {
        const Shown = row[side];
        return (
          <View key={y} style={{ flexDirection: "row", gap: 2, height: row.size + 1 }}>
            {inks.slice(0, row.size > 24 ? 3 : 6).map((ink, x) => (
              <Shown key={x} size={row.size} color={ink} strokeWidth={row.stroke ?? 2} />
            ))}
          </View>
        );
      })}
    </View>
  );
}

export default function RowIconsScreen() {
  useScreenContent(true);
  const { page = "0" } = useLocalSearchParams<{ page?: string }>();
  const { width } = useWindowDimensions();
  const { top } = useSafeAreaInsets();
  // Without the view both halves would be react-native-svg's, and equal.
  if (process.env.EXPO_PUBLIC_WAVE_PERF !== "1" || NativeRowIcon === null) return null;
  const at = Number(page);
  const height = ROWS.slice(at * PAGE, (at + 1) * PAGE).reduce((sum, row) => sum + row.size + 1, 6);
  const density = PixelRatio.get();
  // Halves of whole pixels, so React rounds both alike.
  const half = Math.floor(Math.round(width * density) / 2) / density;
  const line = { height: 2, backgroundColor: "#ff00ff" };
  return (
    <View className="bg-background" style={StyleSheet.absoluteFill}>
      <View style={{ marginTop: top + 8 }}>
        <View style={line} />
        <View style={{ height }}>
          <Half page={at} side="Old" left={0} />
          <Half page={at} side="New" left={half} />
        </View>
        <View style={line} />
      </View>
    </View>
  );
}
