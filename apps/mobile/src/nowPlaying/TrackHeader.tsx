import { RADIUS } from "@wave/core";
import { useLocalisation } from "@/localisation/localisation";
import type { ReactNode } from "react";
import { View } from "react-native";

import { Artwork } from "@/catalog/Artwork";
import { CELL, grid } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { Press } from "@/motion/Press";
import type { PlaybackState } from "@/playback/Player";
import { MemberCircle } from "@/catalog/MemberCircle";

import { usePlayingAdder } from "./playingAdder";

const qmock = (): string =>
  typeof location === "undefined" ? "" : (new URLSearchParams(location.search).get("qmock") ?? "");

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
  const adder = usePlayingAdder();
  const q = adder === undefined ? "" : qmock();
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
        <View>
          <Artwork uri={item.artworkUri ?? undefined} size={grid.row} radius={RADIUS.row} />
          {q === "2" && adder !== undefined ? (
            <View style={{ position: "absolute", right: -CELL * 0.75, bottom: -CELL * 0.75 }}>
              <MemberCircle initial={adder.initial} photoUrl={adder.photoUrl} stacked />
            </View>
          ) : null}
        </View>
        <View className="flex-1">
          <Text numberOfLines={1} variant="body" weight={500}>
            {item.title ?? strings.playbackText.unknownTitle}
          </Text>
          {q === "3" && adder !== undefined ? (
            <View className="flex-row items-center" style={{ gap: CELL * 0.75 }}>
              <MemberCircle initial={adder.initial} photoUrl={adder.photoUrl} />
              <Text numberOfLines={1} variant="body" tone="secondary" style={{ flexShrink: 1 }}>
                {item.artist ?? strings.playbackText.unknownArtist}
              </Text>
            </View>
          ) : (
            <Text numberOfLines={1} variant="body" tone="secondary">
              {item.artist ?? strings.playbackText.unknownArtist}
            </Text>
          )}
        </View>
      </Press>
      {q === "1" && adder !== undefined ? (
        <MemberCircle initial={adder.initial} photoUrl={adder.photoUrl} />
      ) : null}
      {trailing}
    </View>
  );
}
