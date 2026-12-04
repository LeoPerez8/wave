import { DISABLED_COVER_OPACITY, disabledTone } from "@wave/core";
import { View } from "react-native";

import { Text } from "@/components/Text";

import { Press } from "@/motion/Press";

import { ArtistImage, type ArtistImageSource } from "./ArtistImage";
import { CheckCell } from "./CheckCell";
import { CELL, grid } from "./grid";
import { RankNumber } from "./RankNumber";

type Props = {
  name: string;
  /** The quiet second line: counts, a path. */
  detail: string;
  onPress: () => void;
  onLongPress?: (() => void) | undefined;
  unavailable?: boolean | undefined;
  /** In a ranking: the entry's rank, shown leading (the top one in ember). */
  rank?: { readonly number: number; readonly top: boolean } | undefined;
  /** An artist row: the artist, whose image leads the row (after the rank). */
  artist?: ArtistImageSource | undefined;
  /**
   * In selection mode, whether the row is checked: it leads with a check cell
   * and reads as a checkbox. Undefined outside selection mode.
   */
  checked?: boolean | undefined;
};

/** The artist circle in a row: a track row's thumbnail size. */
const ARTIST_THUMB = CELL * 5;
/** An unavailable row's picture, faded as the disabled tone draws pictures. */
const UNAVAILABLE_PICTURE = { opacity: DISABLED_COVER_OPACITY } as const;

/**
 * An artist or genre in a list: the name over a graphite detail line,
 * at one size like a track row, 56dp so long lists lay out by index. Artists
 * lead with their image.
 */
export function NameRow({
  name,
  detail,
  onPress,
  onLongPress,
  rank,
  artist,
  checked,
  unavailable,
}: Props) {
  const selecting = checked !== undefined;
  return (
    <Press
      accessibilityRole={selecting ? "checkbox" : "button"}
      accessibilityLabel={`${name}, ${detail}`}
      accessibilityState={
        selecting ? { checked, disabled: unavailable } : { disabled: unavailable }
      }
      disabled={unavailable}
      onPress={onPress}
      onLongPress={onLongPress}
      haptic="selection"
      depth={0.015}
    >
      <View className="flex-row items-center" style={{ height: grid.row, gap: CELL * 1.5 }}>
        {selecting && <CheckCell checked={checked} />}
        {rank !== undefined && <RankNumber rank={rank.number} top={rank.top && !unavailable} />}
        {artist !== undefined && (
          <View style={unavailable ? UNAVAILABLE_PICTURE : undefined}>
            <ArtistImage artist={artist} size={ARTIST_THUMB} />
          </View>
        )}
        <View className="flex-1 justify-center">
          <Text
            variant="body"
            weight={500}
            tone={unavailable ? disabledTone("text") : "foreground"}
            numberOfLines={1}
          >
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
