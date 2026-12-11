import { AnimatedLegendList } from "@legendapp/list/reanimated";
import { useListScroll } from "@/lib/useListScroll";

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

const keyOf = (song: DislikedSongRow): string => song.key;
const renderItem = ({ item }: { item: DislikedSongRow }) => <DislikedSongItem song={item} />;

/**
 * Settings › Disliked songs: every disliked song, the Library's and YT Music's
 * alike, the newest first, each with Remove, which takes it off the list and
 * lets Wave pick it again. With none, a line says so.
 */
export default function DislikedSongsSettingsScreen() {
  const { strings } = useLocalisation();
  const songs = useDislikedSongList();
  // The Look preview bar floats at the bottom: the last row scrolls clear of it.
  const { listProps } = useListScroll(0);
  const previewBarRoom = usePreviewBarRoom();
  useScreenContent(songs !== null);
  return (
    <SettingsEditorScreen page="dislikedSongs">
      <AnimatedLegendList
        refScrollView={listProps.refScrollView}
        scrollEventThrottle={16}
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
