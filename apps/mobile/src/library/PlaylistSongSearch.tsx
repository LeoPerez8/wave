import { heldTracks, type PlaylistSong, type QueueContext } from "@wave/core";
import type { SongRow } from "@wave/client";
import { useCallback, useDeferredValue, useMemo, type ReactNode } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CELL, grid } from "@/catalog/grid";
import { useChromeInset } from "@/chrome/chrome";
import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { SearchField } from "@/search/SearchField";
import { songResults } from "@/search/rows";
import { useSearchIndex } from "@/search/searchIndex";
import { useYtMusicSongsSection } from "@/search/ytMusicSearch";
import { mixedSongEntry } from "@/songs/mixedSongs";
import { librarySongEntry } from "@/songs/songListSources";
import { SongList, type SongListSelection } from "@/songs/SongList";
import { useHeldSongs, useHeldYtSectionView, useSongsInPlace } from "@/ytmusic/songsInPlace";

/** A song a playlist's song search finds: the Library's, or YT Music's. */
export type SearchedSong =
  | { readonly kind: "library"; readonly track: SongRow }
  | { readonly kind: "stream"; readonly song: NativeYtSong };

const NO_TRACKS: ReadonlySet<number> = new Set();
const NO_YT_SONGS: readonly NativeYtSong[] = [];
const CONTEXT: QueueContext = { kind: "search", id: null };
const SONG_CARD = { leading: { kind: "cover" }, kindLine: true } as const;
const keyOf = (song: SearchedSong): string =>
  song.kind === "library" ? `library:${song.track.id}` : `yt:${song.song.videoId}`;
const asListEntry = (song: SearchedSong) =>
  song.kind === "library"
    ? librarySongEntry(song.track, { leading: SONG_CARD.leading, kindLine: SONG_CARD.kindLine })
    : mixedSongEntry({ source: "stream", song: song.song }, SONG_CARD);
const ignore = (): void => undefined;

/** [song] as the playlist holds it. */
export const searchedPlaylistSong = (song: SearchedSong): PlaylistSong =>
  song.kind === "library"
    ? { source: "library", trackId: song.track.id }
    : { source: "stream", song: song.song };

/** The songs [query] finds: the Library's first, then YT Music's, each the Library's once held. */
const useSearchedSongs = (query: string): readonly SearchedSong[] => {
  const library = useSearchIndex(query.trim() !== "");
  const index = library?.index ?? null;
  const find = library?.find ?? null;
  const holding = useHeldSongs(query);
  const downloads = useMemo(
    () => (find === null ? NO_TRACKS : heldTracks(holding.held, find, (song) => song.id)),
    [holding.held, find],
  );
  const results = useMemo(
    () =>
      index === null || query.trim() === ""
        ? null
        : index.search(query, {
            limit: 200,
            skip:
              downloads.size === 0
                ? undefined
                : (hit) => hit.kind === "song" && downloads.has(hit.song.id),
          }),
    [index, query, downloads],
  );
  const ytSection = useYtMusicSongsSection(query);
  const ytView = useHeldYtSectionView(ytSection, library?.library, holding.held);
  const placed = useSongsInPlace(holding, ytView?.songs ?? NO_YT_SONGS, find);
  return useMemo<readonly SearchedSong[]>(
    () => [
      ...(results === null
        ? []
        : songResults(results).map((track) => ({ kind: "library" as const, track }))),
      ...placed.songs.map((found) =>
        found.source === "library"
          ? ({ kind: "library" as const, track: found.track } satisfies SearchedSong)
          : ({ kind: "stream" as const, song: found.song } satisfies SearchedSong),
      ),
    ],
    [results, placed.songs],
  );
};

/**
 * A playlist's song-only search (Add Songs, Replace…): a heading, the field and the songs it
 * finds, none of which plays. A tap on a song runs [onPick]; with [selection], songs show checked.
 */
export function PlaylistSongSearch({
  heading,
  subheading,
  text,
  onChange,
  autoFocus = false,
  selection,
  onPick,
  extraData,
}: {
  heading: string;
  subheading?: string | undefined;
  text: string;
  onChange: (text: string) => void;
  autoFocus?: boolean;
  selection?: SongListSelection<SearchedSong> | undefined;
  onPick: (song: SearchedSong) => void;
  extraData?: unknown;
}): ReactNode {
  const { strings } = useLocalisation();
  const insets = useSafeAreaInsets();
  const bottomInset = useChromeInset();
  const query = useDeferredValue(text);
  const songs = useSearchedSongs(query);
  const renderSong = useCallback((song: SearchedSong) => asListEntry(song), []);
  return (
    <View className="flex-1 bg-background">
      <View style={{ paddingTop: insets.top + 16, paddingHorizontal: grid.margin, gap: CELL }}>
        <View>
          <Text variant="title1" accessibilityRole="header">
            {heading}
          </Text>
          {subheading !== undefined && (
            <Text variant="subheadline" tone="secondary" numberOfLines={1}>
              {subheading}
            </Text>
          )}
        </View>
        <SearchField
          value={text}
          onChange={onChange}
          autoFocus={autoFocus}
          placeholder={strings.playbackText.searchSongs}
          accessibilityLabel={strings.playbackText.searchSongs}
        />
      </View>
      {query.trim() === "" ? (
        <View className="flex-1" />
      ) : (
        <SongList
          className="flex-1"
          data={songs}
          keyExtractor={keyOf}
          song={renderSong}
          context={CONTEXT}
          selection={selection}
          onPlay={onPick}
          onMenu={ignore}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottomInset }}
          extraData={extraData}
        />
      )}
    </View>
  );
}
