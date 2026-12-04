import { RADIUS } from "@wave/core";
import { useLocalisation } from "@/localisation/localisation";
import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { Artwork } from "@/catalog/Artwork";
import { CELL, grid } from "@/catalog/grid";
import { Press } from "@/motion/Press";
import type { PlaybackState } from "@/playback/Player";

/**
 * What's playing, small: the artwork, title and artist in one row. Tops the
 * Queue and Lyrics views; tapping it returns to the player.
 */
export function TrackHeader({
  item,
  onShowPlayer,
  trailing,
}: {
  item: NonNullable<PlaybackState["item"]>;
  onShowPlayer: () => void;
  trailing?: ReactNode;
}) {
  const { strings } = useLocalisation();
  return (
    <View className="flex-row items-center" style={{ height: grid.row + CELL * 2, gap: CELL }}>
      <Press
        accessibilityRole="button"
        accessibilityLabel={strings.playbackText.showPlayer}
        onPress={onShowPlayer}
        haptic="selection"
        depth={0.015}
        className="min-w-0 flex-1 flex-row items-center"
        style={{ gap: CELL * 1.5 }}
      >
        <Artwork uri={item.artworkUri ?? undefined} size={grid.row} radius={RADIUS.row} />
        <View className="flex-1">
          <Text numberOfLines={1} className="font-sans text-body font-medium text-foreground">
            {item.title ?? strings.playbackText.unknownTitle}
          </Text>
          <Text numberOfLines={1} className="font-sans text-body text-secondary">
            {item.artist ?? strings.playbackText.unknownArtist}
          </Text>
        </View>
      </Press>
      {trailing}
    </View>
  );
}
