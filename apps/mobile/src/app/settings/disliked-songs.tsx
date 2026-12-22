import { AnimatedLegendList } from "@legendapp/list/reanimated";
import { useListScroll } from "@/lib/useListScroll";

import { Artwork } from "@/catalog/Artwork";
import { CardRow } from "@/catalog/cards/CardParts";
import { dislikedCovers, useStored, type DislikedCover } from "@/library/round5";
import { RADIUS } from "@wave/core";
import type { DislikedSongRow } from "@wave/core";
import { memo } from "react";
import { View } from "react-native";
import { Text } from "@/components/Text";

import { grid } from "@/catalog/grid";
import { usePreviewBarRoom } from "@/chrome/previewBarRoom";
import { Hairline } from "@/catalog/Hairline";
import { TextButton } from "@/components/TextButton";
import { useScreenContent } from "@/lib/screenTiming";
import { useDislikedSongList } from "@/library/dislikedSongList";
import { forgetDislikes } from "@/library/dislikes";
import { dislikeFailed } from "@/library/dislikeSongs";
import { useLocalisation } from "@/localisation/localisation";
import { SECTION_GAP, SettingsEditorScreen } from "@/settings/SettingsPage";

/** About a row's height: its title and artist lines with their padding. */
const ROW_ESTIMATE = 64;

/** A disliked song: its title and artist as they were listed, and Remove, over a hairline. */
const DislikedSongItem = memo(function DislikedSongItem({ song }: { song: DislikedSongRow }) {
  const { strings } = useLocalisation();
  return (
    <View>
      <View className="flex-row items-center py-2" style={{ minHeight: grid.row }}>
        <View
          className="flex-1"
          accessible
          accessibilityLabel={[song.title, song.artist].filter(Boolean).join(", ")}
        >
          <Text numberOfLines={1} variant="body" weight={500}>
            {song.title}
          </Text>
          {song.artist !== "" && (
            <Text numberOfLines={1} variant="body" tone="secondary">
              {song.artist}
            </Text>
          )}
        </View>
        <TextButton
          label={strings.settings.remove}
          accessibilityLabel={strings.settings.removeDislikeOf(song.title)}
          // Removing a dislike leaves the star alone and says nothing (Core's `dislikeSongs`).
          onPress={() => void forgetDislikes([song.key]).catch(dislikeFailed)}
        />
      </View>
      <Hairline />
    </View>
  );
});

function CoverItem({ song }: { song: DislikedCover }) {
  const { strings } = useLocalisation();
  return (
    <View className="flex-row items-center" style={{ gap: 16 }}>
      <View className="flex-1">
        <CardRow
          lead={<Artwork uri={song.cover} size={40} radius={RADIUS.row} />}
          title={song.title}
          detail={song.artist}
          onPress={() => {}}
        />
      </View>
      <TextButton label={strings.settings.remove} onPress={() => {}} />
    </View>
  );
}

const keyOf = (song: DislikedSongRow): string => song.key;
const renderItem = ({ item }: { item: DislikedSongRow }) =>
  "cover" in item ? (
    <CoverItem song={item as unknown as DislikedCover} />
  ) : (
    <DislikedSongItem song={item} />
  );

/**
 * Settings › Disliked songs: every disliked song, the Library's and YT Music's
 * alike, the newest first, each with Remove, which takes it off the list and
 * lets Wave pick it again. With none, a line says so.
 */
export default function DislikedSongsSettingsScreen() {
  const { strings } = useLocalisation();
  const own = useDislikedSongList();
  const sample = useStored(dislikedCovers);
  const songs = sample ?? own;
  // The Look preview bar floats at the bottom: the last row scrolls clear of it.
  const { legendProps } = useListScroll(0);
  const previewBarRoom = usePreviewBarRoom();
  useScreenContent(songs !== null);
  return (
    <SettingsEditorScreen page="dislikedSongs">
      <AnimatedLegendList
        {...legendProps}
        className="flex-1"
        data={songs ?? []}
        keyExtractor={keyOf}
        renderItem={renderItem}
        estimatedItemSize={ROW_ESTIMATE}
        recycleItems={false}
        contentContainerStyle={{
          paddingHorizontal: grid.margin,
          paddingBottom: SECTION_GAP + previewBarRoom,
        }}
        ListHeaderComponent={
          <View>
            <Text variant="footnote" tone="secondary" className="pb-3">
              {strings.settings.dislikedSongsAreLeftOut}
            </Text>
            <Hairline />
          </View>
        }
        ListEmptyComponent={
          songs === null ? null : (
            <Text variant="subheadline" tone="secondary" className="py-3">
              {strings.settings.youHaventDislikedAnySongs}
            </Text>
          )
        }
      />
    </SettingsEditorScreen>
  );
}
