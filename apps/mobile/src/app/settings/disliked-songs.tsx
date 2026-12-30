import type { SongRow as LibrarySong } from "@wave/client";
import type { DislikedSongRow } from "@wave/core";
import { cloneElement, memo, useCallback, type ReactElement } from "react";
import { View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { usePreviewBarRoom } from "@/chrome/previewBarRoom";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useListScroll } from "@/lib/useListScroll";
import { useScreenContent } from "@/lib/screenTiming";
import { useDislikedSongList } from "@/library/dislikedSongList";
import { removeDislike } from "@/library/dislikeSongs";
import { useLocalisation } from "@/localisation/localisation";
import { DISLIKED_CONTEXT, dislikedSongEntry, playDislikedSong } from "@/settings/dislikedSongs";
import { SECTION_GAP, SettingsEditorScreen } from "@/settings/SettingsPage";
import { SongList } from "@/songs/SongList";
import type { SongRowPresentation } from "@/songs/songListModel";
import type { SongRowActions } from "@/songs/SongRow";

type Row = DislikedSongRow<LibrarySong>;

const NONE: readonly Row[] = [];
const keyOf = (song: Row): string => song.key;
const play = (song: Row): void => void playDislikedSong(song);
/** Every row is a disliked song in one fixed order: only one leaving or coming back moves them. */
const ROW_MOTION = {};
const ignore = (): void => undefined;

/** Takes the dislike away; it keeps its width, so a long title ends before it. */
const RemoveButton = memo(function RemoveButton({ id, title }: { id: string; title: string }) {
  const { strings } = useLocalisation();
  return (
    <View style={{ paddingLeft: CELL * 2 }}>
      <TextButton
        label={strings.settings.remove}
        accessibilityLabel={strings.settings.removeDislikeOf(title)}
        onPress={() => void removeDislike(id)}
      />
    </View>
  );
});

/**
 * Settings › Disliked songs: every disliked song, the Library's and YT Music's
 * alike, the newest first, each with its cover and Remove, which takes it off
 * the list and lets Wave pick it again. A tap plays the song and leaves its
 * dislike. With none, a line says so.
 */
export default function DislikedSongsSettingsScreen() {
  const { strings } = useLocalisation();
  const songs = useDislikedSongList();
  // The Look preview bar floats at the bottom: the last row scrolls clear of it.
  const { listProps } = useListScroll(0);
  const previewBarRoom = usePreviewBarRoom();
  useScreenContent(songs !== null);
  // Remove takes the room of the star and the length, and a row has no menu. With no artist to
  // look it up by, a song with no known cover shows an empty one.
  const decorateRow = useCallback(
    (row: ReactElement, { key, title }: Row) =>
      cloneElement(row as ReactElement<SongRowPresentation & SongRowActions>, {
        accessory: <RemoveButton id={key} title={title} />,
        trailing: false,
        coverArtist: undefined,
        onLongPress: undefined,
      }),
    [],
  );
  return (
    <SettingsEditorScreen page="dislikedSongs">
      <SongList
        {...listProps}
        className="flex-1"
        data={songs ?? NONE}
        keyExtractor={keyOf}
        motion={ROW_MOTION}
        song={dislikedSongEntry}
        context={DISLIKED_CONTEXT}
        onPlay={play}
        onMenu={ignore}
        decorateRow={decorateRow}
        contentContainerStyle={{
          paddingHorizontal: grid.margin,
          paddingBottom: SECTION_GAP + previewBarRoom,
        }}
        ListHeaderComponent={
          <View style={{ paddingBottom: CELL }}>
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
