import { useLocalisation } from "@/localisation/localisation";
import {
  heldTracks,
  unavailableSearchQuery,
  type PlaylistSong,
  type QueueContext,
} from "@wave/core";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useDeferredValue, useMemo, useRef, useState } from "react";
import { View } from "react-native";

import { Text } from "@/components/Text";
import { router } from "@/lib/timingRouter";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { SongRow } from "@wave/client";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { CELL, grid } from "@/catalog/grid";
import { SearchField } from "@/search/SearchField";
import { songResults } from "@/search/rows";
import { useSearchIndex } from "@/search/searchIndex";
import { useYtMusicSongsSection } from "@/search/ytMusicSearch";
import { useHeldSongs, useHeldYtSectionView, useSongsInPlace } from "@/ytmusic/songsInPlace";
import { usePlaylist } from "@/library/hooks";
import { parseId } from "@/library/routes";
import { replacePlaylistEntry } from "@/library/playlists";
import { showError } from "@/overlay/alert";
import { showToast } from "@/overlay/toast";
import { mixedSongEntry } from "@/songs/mixedSongs";
import { librarySongEntry } from "@/songs/songListSources";
import { SongList } from "@/songs/SongList";
import { useChromeInset } from "@/chrome/chrome";

type PickedSong =
  | { readonly kind: "library"; readonly track: SongRow }
  | { readonly kind: "stream"; readonly song: NativeYtSong };

const NO_TRACKS: ReadonlySet<number> = new Set();
const NO_YT_SONGS: readonly NativeYtSong[] = [];
const CONTEXT: QueueContext = { kind: "search", id: null };
const SONG_CARD = { leading: { kind: "cover" }, kindLine: true } as const;
const keyOf = (song: PickedSong): string =>
  song.kind === "library" ? `library:${song.track.id}` : `yt:${song.song.videoId}`;
const asPlaylistSong = (song: PickedSong): PlaylistSong =>
  song.kind === "library"
    ? { source: "library", trackId: song.track.id }
    : { source: "stream", song: song.song };
const asListEntry = (song: PickedSong) =>
  song.kind === "library"
    ? librarySongEntry(song.track, { leading: SONG_CARD.leading, kindLine: SONG_CARD.kindLine })
    : mixedSongEntry({ source: "stream", song: song.song }, SONG_CARD);
const ignore = (): void => undefined;

/**
 * Replace… on a playlist's unavailable or unsearched entry: a song-only
 * search, opened on the entry's title and main artist (Core's
 * `unavailableSearchQuery`), whose tapped song takes the entry's place
 * (Core's `entryReplacement`) and closes it. Leaving without a tap changes
 * nothing.
 */
export default function ReplacePlaylistEntryScreen() {
  const { strings } = useLocalisation();
  const params = useLocalSearchParams<{ id: string; item: string }>();
  const playlistId = parseId(params.id);
  const itemId = parseId(params.item);
  const detail = usePlaylist(playlistId);
  const playlist = detail?.playlist;
  const entry = detail?.items.find((item) => item.itemId === itemId);
  const listed =
    entry?.source === "unavailable" || entry?.source === "unsearched" ? entry.song : null;
  const insets = useSafeAreaInsets();
  const bottomInset = useChromeInset();
  // The search starts on the entry's title and main artist, once the entry is read.
  const [typed, setTyped] = useState<string | null>(null);
  const text = typed ?? (listed === null ? "" : unavailableSearchQuery(listed));
  const query = useDeferredValue(text);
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
  const songs = useMemo<readonly PickedSong[]>(
    () => [
      ...(results === null
        ? []
        : songResults(results).map((track) => ({ kind: "library" as const, track }))),
      ...placed.songs.map((found) =>
        found.source === "library"
          ? ({ kind: "library" as const, track: found.track } satisfies PickedSong)
          : ({ kind: "stream" as const, song: found.song } satisfies PickedSong),
      ),
    ],
    [results, placed.songs],
  );

  // One replacement at a time: a second tap while the first is saved does nothing.
  const replacing = useRef(false);
  const choose = useCallback(
    async (song: PickedSong) => {
      if (replacing.current) return;
      replacing.current = true;
      const name = playlist?.name ?? "";
      try {
        const done = await replacePlaylistEntry({ playlistId, itemId }, asPlaylistSong(song));
        if (done.kind === "alreadyIn") {
          void showToast(strings.playlists.alreadyIn(name));
          return;
        }
        if (done.kind === "replace") void showToast(strings.playlists.replaced(name));
        router.back();
      } catch (error) {
        void showError(strings.playlists.couldntReplace, error);
      } finally {
        replacing.current = false;
      }
    },
    [playlistId, itemId, playlist, strings],
  );
  const renderSong = useCallback((song: PickedSong) => asListEntry(song), []);
  return (
    <View className="flex-1 bg-background">
      <View style={{ paddingTop: insets.top + 16, paddingHorizontal: grid.margin, gap: CELL }}>
        <View>
          <Text variant="title1" accessibilityRole="header">
            {strings.playlists.replaceSong}
          </Text>
          {listed !== null && (
            <Text variant="subheadline" tone="secondary" numberOfLines={1}>
              {strings.playlists.replacing(listed.title)}
            </Text>
          )}
        </View>
        <SearchField
          value={text}
          onChange={setTyped}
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
          keyExtractor={(song) => keyOf(song)}
          song={renderSong}
          context={CONTEXT}
          onPlay={(song) => void choose(song)}
          onMenu={ignore}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottomInset }}
        />
      )}
    </View>
  );
}
