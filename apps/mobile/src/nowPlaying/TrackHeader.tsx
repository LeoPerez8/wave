import { RADIUS, spokenWithAdder } from "@wave/core";
import { useLocalisation } from "@/localisation/localisation";
import type { ReactNode } from "react";
import { useWindowDimensions, View } from "react-native";

import { Artwork } from "@/catalog/Artwork";
import { CELL, grid, twoLineRowHeight } from "@/catalog/grid";
import { MemberCircle } from "@/catalog/MemberCircle";
import { Text } from "@/components/Text";
import { Press } from "@/motion/Press";
import type { PlaybackState } from "@/playback/Player";

import { usePlayingAdder } from "./playingAdder";

/**
 * What's playing, small: the artwork, title and artist in one row. Tops the
 * Queue and Lyrics views; tapping it returns to the player. The Queue's ([showsAdder]) also
 * shows who added the song before [trailing], in the column of Up Next's adder cells.
 */
export function TrackHeader({
  item,
  onShowPlayer,
  trailing,
  showsAdder = false,
}: {
  item: NonNullable<PlaybackState["item"]>;
  onShowPlayer: () => void;
  trailing?: ReactNode;
  showsAdder?: boolean;
}) {
  const { strings, language } = useLocalisation();
  const { fontScale } = useWindowDimensions();
  const adder = usePlayingAdder(showsAdder);
  return (
    <View
      className="flex-row items-center"
      style={{ height: twoLineRowHeight(fontScale) + CELL * 2, gap: CELL }}
    >
      <Press
        accessibilityRole="button"
        accessibilityLabel={spokenWithAdder(strings.playbackText.showPlayer, adder?.name, language)}
        onPress={onShowPlayer}
        haptic="selection"
        depth={0.015}
        className="min-w-0 flex-1 flex-row items-center"
        style={{ gap: CELL * 1.5 }}
      >
        <Artwork uri={item.artworkUri ?? undefined} size={grid.row} radius={RADIUS.row} />
        <View className="flex-1">
          <Text verbatim numberOfLines={1} variant="body" weight={500}>
            {item.title ?? strings.playbackText.unknownTitle}
          </Text>
          <Text numberOfLines={1} variant="body" tone="secondary">
            {item.artist ?? strings.playbackText.unknownArtist}
          </Text>
        </View>
      </Press>
      {adder !== undefined && (
        // Up Next's rows have no gap before their X, so the circle takes back the row's gap to sit
        // in the column of theirs.
        <View style={{ marginRight: -CELL }}>
          <MemberCircle initial={adder.initial} photoUrl={adder.photoUrl} />
        </View>
      )}
      {trailing}
    </View>
  );
}
