import { View } from "react-native";

import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import { Press } from "@/motion/Press";
import type { SelectableRowProps } from "@/selection/selectableRow";

import { titleLineHeight } from "./cards/CardParts";
import { CheckCell } from "./CheckCell";
import { CELL, grid } from "./grid";

/** global.css's body line, which `grid.row` holds at font scale 1. */
const BODY_LINE = titleLineHeight(1);
/** The bar's thickness, and its space from the name above and the row's foot below. */
const BAR = 1;
const BAR_TOP = CELL * 1.25;
const BAR_BOTTOM = CELL * 1.5;

/**
 * Height of a genre's row at [fontScale]: a track row's 56dp, growing with its
 * one line of text so a larger font never clips it; fixed per list so it lays
 * out by index.
 */
export const genreRowHeight = (fontScale: number): number =>
  grid.row - BODY_LINE + titleLineHeight(fontScale);

type Props = SelectableRowProps & {
  name: string;
  trackCount: number;
  /** The bar's length as a share of the row (Core's `genreBarShare`). */
  share: number;
  height: number;
  /**
   * How far in from the row's end the count sits, under a column head set before a sort button;
   * below 0 it reaches past a row that ends beside the A–Z spine.
   */
  countInset?: number;
};

/**
 * Library › Genres' row: the name and its song count on one baseline, the
 * count a bare figure under the list's "Songs" column, and a thin bar in the
 * primary colour on a graphite track under them, as long as the genre is
 * relative to the Library's largest. TalkBack reads the count with its unit.
 */
export function GenreBarRow({
  name,
  trackCount,
  share,
  height,
  countInset = 0,
  checked,
  onPress,
  onLongPress,
  onIntent,
}: Props) {
  const { strings } = useLocalisation();
  const selecting = checked !== undefined;
  return (
    <Press
      accessibilityRole={selecting ? "checkbox" : "button"}
      accessibilityLabel={`${name}, ${strings.library.songCount(trackCount)}`}
      accessibilityState={selecting ? { checked } : undefined}
      onPress={onPress}
      onLongPress={onLongPress}
      onIntent={onIntent}
      haptic="selection"
      depth={0.015}
    >
      <View className="flex-row items-end" style={{ height, gap: CELL * 1.5 }}>
        {selecting && (
          <View className="self-center">
            <CheckCell checked={checked} />
          </View>
        )}
        <View className="flex-1" style={{ paddingBottom: BAR_BOTTOM }}>
          <View className="flex-row items-baseline" style={{ gap: CELL * 1.5 }}>
            <Text variant="body" weight={500} numberOfLines={1} className="flex-1">
              {name}
            </Text>
            <Text
              variant="body"
              tone="secondary"
              tabular
              numberOfLines={1}
              style={countInset === 0 ? undefined : { marginRight: countInset }}
            >
              {strings.library.figure(trackCount)}
            </Text>
          </View>
          <View className="bg-separator" style={{ height: BAR, marginTop: BAR_TOP }}>
            <View
              className="bg-accent"
              style={{ height: BAR, width: `${(share * 100).toFixed(2)}%` }}
            />
          </View>
        </View>
      </View>
    </Press>
  );
}
