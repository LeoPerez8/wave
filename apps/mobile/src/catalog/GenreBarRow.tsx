import IconChevronDown from "@tabler/icons-react-native/IconChevronDown";
import { familyBarParts, ICON } from "@wave/core";
import { View } from "react-native";

import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import { Press } from "@/motion/Press";
import type { SelectableRowProps } from "@/selection/selectableRow";
import { useThemeColor } from "@/theme/useThemeColor";

import { CheckCell } from "./CheckCell";
import { CELL, FOOTNOTE_LINE, SUBHEADLINE_LINE } from "./grid";

/** A row's bar, and its room: over the name, between the text and the bar, under the bar. */
const BAR = { height: CELL / 2, top: CELL * 1.25, gap: CELL, bottom: CELL * 1.25 } as const;
/** The thin bar of a genre under its open family. */
const THIN = { height: 1, top: CELL * 1.5, gap: CELL * 1.25, bottom: CELL * 1.5 } as const;
/** The space between the parts of a family's bar. */
const PART_GAP = CELL / 4;
/** How far in from its family a genre under it starts. */
const INDENT = CELL * 3;

/** The name's line, in every list row's title type (#2850). */
const nameLine = (fontScale: number): number => SUBHEADLINE_LINE * Math.max(1, fontScale);

/** Height at [fontScale] of a row with a [line] under its name, or without: fixed, so it lays out by index. */
export const genreRowHeight = (fontScale: number, line: boolean): number =>
  BAR.top +
  nameLine(fontScale) +
  (line ? FOOTNOTE_LINE * Math.max(1, fontScale) : 0) +
  BAR.gap +
  BAR.height +
  BAR.bottom;

/** The same of a genre's row under its open family. */
export const familyGenreRowHeight = (fontScale: number): number =>
  THIN.top + nameLine(fontScale) + THIN.gap + THIN.height + THIN.bottom;

type Props = SelectableRowProps & {
  name: string;
  /** What is under the name: a genre's family, or a closed family's genres. */
  line: string | null;
  trackCount: number;
  /** The bar's length as a share of the row (Core's `genreBarShare`). */
  share: number;
  /** The genres that split the bar, a family's (Core's `familyBarParts`). */
  parts?: readonly { readonly trackCount: number }[] | undefined;
  /**
   * A family's: whether it is unfolded, its chevron pointing the way, or null when it has nothing
   * to unfold, its chevron's cell left empty so the counts line up.
   */
  open?: boolean | null | undefined;
  /** A genre under its open family: stepped in, its bar thin. */
  inFamily?: boolean;
  height: number;
};

/**
 * Library › Genres' row: the name and its song count on one baseline, what is under the name, and
 * a bar in the primary colour as long as the genre or the family is relative to the largest. A
 * family's bar is split by genre in shades of that colour. TalkBack reads the count with its unit,
 * and whether a family is open.
 */
export function GenreBarRow({
  name,
  line,
  trackCount,
  share,
  parts,
  open,
  inFamily = false,
  height,
  checked,
  onPress,
  onLongPress,
  onIntent,
}: Props) {
  const { strings } = useLocalisation();
  const accent = useThemeColor("accent");
  const selecting = checked !== undefined;
  const count = strings.library.songCount(trackCount);
  const bar = inFamily ? THIN : BAR;
  const shades = parts === undefined ? [{ songs: 1, shade: 1 }] : familyBarParts(parts);
  return (
    <Press
      accessibilityRole={selecting ? "checkbox" : "button"}
      accessibilityLabel={line === null ? `${name}, ${count}` : `${name}, ${count}, ${line}`}
      accessibilityState={
        selecting ? { checked } : typeof open === "boolean" ? { expanded: open } : undefined
      }
      onPress={onPress}
      onLongPress={onLongPress}
      onIntent={onIntent}
      haptic="selection"
      depth={0.015}
    >
      <View
        className="flex-row"
        style={{ height, gap: CELL * 1.5, paddingLeft: inFamily ? INDENT : 0 }}
      >
        {selecting && (
          <View className="self-center">
            <CheckCell checked={checked} />
          </View>
        )}
        <View className="flex-1 justify-end" style={{ paddingBottom: bar.bottom }}>
          <View className="flex-row items-center" style={{ gap: CELL * 1.5 }}>
            <View className="flex-1 flex-row items-baseline" style={{ gap: CELL * 1.5 }}>
              <Text variant="subheadline" weight={500} numberOfLines={1} className="flex-1">
                {name}
              </Text>
              <Text variant="footnote" tone="secondary" tabular numberOfLines={1}>
                {strings.library.figure(trackCount)}
              </Text>
            </View>
            {open !== undefined && (
              <View
                style={{
                  width: ICON.small.size,
                  transform: [{ rotate: open === true ? "180deg" : "0deg" }],
                }}
              >
                {open !== null && (
                  <IconChevronDown
                    size={ICON.small.size}
                    color={accent}
                    strokeWidth={ICON.small.stroke}
                  />
                )}
              </View>
            )}
          </View>
          {line !== null && (
            <Text variant="footnote" tone="secondary" numberOfLines={1}>
              {line}
            </Text>
          )}
          <View className="bg-separator" style={{ height: bar.height, marginTop: bar.gap }}>
            <View
              className="flex-row"
              style={{ height: bar.height, gap: PART_GAP, width: `${(share * 100).toFixed(2)}%` }}
            >
              {shades.map(({ songs, shade }, index) => (
                <View
                  key={index}
                  className="bg-accent"
                  style={{ flexGrow: songs, flexBasis: 0, minWidth: 1, opacity: shade }}
                />
              ))}
            </View>
          </View>
        </View>
      </View>
    </Press>
  );
}

/** The room of an open family's Play and Shuffle, in line with its genres, and the room after the last of them. */
export const FAMILY_PLAY = { paddingLeft: INDENT, height: CELL * 6.75, after: CELL * 1.5 } as const;
