import { useLocalisation } from "@/localisation/localisation";
import { formatNumber, type QueueContext, type GeniusLyricsHit, type SearchKind } from "@wave/core";
import { useCallback, useMemo } from "react";
import { View } from "react-native";

import { artworkUri } from "@wave/client/artworkUri";
import { AlbumCardRow } from "@/catalog/cards/AlbumCard";
import { ArtistCardRow } from "@/catalog/cards/ArtistCard";
import { PlaylistCardRow } from "@/catalog/cards/PlaylistCard";
import { CatalogLine, SECTION_HEAD } from "@/catalog/CatalogLine";
import { CELL, grid } from "@/catalog/grid";
import { NameRow } from "@/catalog/NameRow";
import { SKELETON_ROWS, TrackSkeletons } from "@/catalog/Skeletons";
import { useChromeInset } from "@/chrome/chrome";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { WaveSignInButton } from "@/sync/WaveSignInButton";
import { listedTrackItem, type TrackItem } from "@/playback/actionTargets";
import { LibraryAlbumCardRow } from "@/library/LibraryAlbumCard";
import {
  openAlbumActions,
  openArtistActions,
  openGenreActions,
  openPlaylistActions,
} from "@/playback/ActionsMenu";

import { GeniusLyricResultRow, LYRIC_ROW_HEIGHT, LyricResultRow } from "./LyricResultRows";
import { songOf, tapResultRow, ytAlbumHead } from "./resultTap";
import type { ResultRow } from "./rows";
import type { SearchHit } from "./searchIndex";
import type { ListSelection } from "@/selection/useListSelection";
import { openYtAlbumActions } from "@/ytmusic/YtAlbumActions";
import { openYtArtistActions } from "@/ytmusic/YtArtistActions";
import {
  mixedSongEntry,
  openMixedSongActions,
  runMixedSongSwipe,
  songSelection,
} from "@/songs/mixedSongs";
import { SongList } from "@/songs/SongList";
import type { SongListEntry } from "@/songs/songListSources";

/** The list's songs' context (a tap plays what `playSearchSong` decides). */
const SEARCH_CONTEXT: QueueContext = { kind: "search", id: null };

const HEIGHT: Readonly<Record<ResultRow["type"], number>> = {
  // A result section's head is a label head: 40dp lead-in, its catalog line, 8dp over its group.
  heading: SECTION_HEAD,
  lyric: LYRIC_ROW_HEIGHT,
  geniusLyric: LYRIC_ROW_HEIGHT,
  geniusState: CELL * 6,
  moreLyrics: CELL * 6,
  hit: grid.row,
  more: CELL * 6,
  capped: CELL * 6,
  ytSong: grid.row,
  ytArtist: grid.row,
  ytAlbum: grid.row,
  ytPlaylist: grid.row,
  note: CELL * 6,
  skeleton: grid.row * SKELETON_ROWS,
};

/** A community playlist YouTube Music lists no cover for. */
const NO_COVERS: readonly string[] = [];

/** Non-song results stay in place while selecting. */
const ignore = (): void => undefined;

const keyExtractor = (row: ResultRow): string => row.key;
const itemType = (row: ResultRow): ResultRow["type"] => row.type;
const itemSize = (row: ResultRow): number | undefined =>
  row.type === "note" || row.type === "capped" || row.type === "geniusState"
    ? undefined
    : HEIGHT[row.type];

/** A song result as a song card's row: its 4dp cover, "Song · " before its artist. */
const SONG_CARD = { leading: { kind: "cover" }, kindLine: true } as const;

const songEntry = (row: ResultRow): SongListEntry | null => {
  const song = songOf(row);
  return song === null ? null : mixedSongEntry(song, SONG_CARD);
};

const songItem = (row: ResultRow): TrackItem | null => {
  const song = songOf(row);
  return song === null ? null : listedTrackItem(song);
};

type Props = {
  rows: readonly ResultRow[];
  /** Called when a result opens, so the search is kept among the recent ones. */
  onOpen: () => void;
  onShowAll: (kind: SearchKind) => void;
  onShowAllLyrics: () => void;
  onGeniusHit: (hit: GeniusLyricsHit) => void;
  /** The Genius result whose song a tap is looking up, by id; its row shows it's busy. */
  pendingGeniusHit: number | null;
  onRetryGenius: () => void;
  /** Search shows YouTube Music's results (an integrated view): Library albums open integrated. */
  integrated: boolean;
  /** Song results are selectable; other results ignore taps while selecting. */
  selection: ListSelection<TrackItem>;
};

/** A result that isn't a song: a card or name row, which ignores taps while selecting. */
function Hit({
  hit,
  top,
  onPress,
  selection,
}: {
  hit: Exclude<SearchHit, { readonly kind: "song" }>;
  /** The top result says what type it is (genres, which have no card). */
  top: boolean;
  /** The row's tap (`tapResultRow`). */
  onPress: () => void;
  selection: ListSelection<TrackItem>;
}) {
  const { strings } = useLocalisation();
  const { selecting } = selection;
  const press = selecting ? ignore : onPress;
  const menu = (action: () => void) => (selecting ? ignore : action);
  switch (hit.kind) {
    case "artist":
      return (
        <ArtistCardRow
          name={hit.name}
          artist={hit.artist}
          onPress={press}
          onLongPress={menu(() => openArtistActions(hit.artist))}
        />
      );
    case "album":
      return (
        <LibraryAlbumCardRow
          albumId={hit.album.id}
          title={hit.name}
          artist={hit.album.albumArtist}
          artworkUri={artworkUri(hit.album)}
          onPress={press}
          onLongPress={menu(() => openAlbumActions(hit.album))}
        />
      );
    case "playlist":
      return (
        <PlaylistCardRow
          name={hit.name}
          detail={strings.playbackText.songCount(hit.playlist.trackCount)}
          paths={hit.playlist.thumbPaths}
          onPress={press}
          onLongPress={menu(() => openPlaylistActions(hit.playlist))}
        />
      );
    case "genre":
      return (
        <NameRow
          name={hit.name}
          detail={`${top ? strings.playbackText.genre : ""}${strings.playbackText.songCount(hit.genre.trackCount)}`}
          onPress={press}
          onLongPress={menu(() => openGenreActions(hit.genre))}
        />
      );
  }
}

/**
 * Search results in one virtualised list of fixed-height rows: section heads,
 * results and "Show all". Scrolling or tapping a row lets the keyboard go.
 */
export function SearchResultsList({
  rows,
  onOpen,
  onShowAll,
  onShowAllLyrics,
  onGeniusHit,
  pendingGeniusHit,
  onRetryGenius,
  integrated,
  selection,
}: Props) {
  const { strings } = useLocalisation();
  const { language } = useLocalisation();
  const bottomInset = useChromeInset();
  const rowSelection = useMemo(() => songSelection(selection, songItem), [selection]);
  const rowState = useMemo(
    () => ({ selection: selection.selection, integrated, language, pendingGeniusHit }),
    [selection.selection, integrated, language, pendingGeniusHit],
  );

  const renderSlot = useCallback(
    ({ item }: { item: ResultRow }) => {
      const tap = selection.selecting
        ? ignore
        : () => tapResultRow(item, { integrated, onOpen, onGeniusHit });
      switch (item.type) {
        case "heading":
          return (
            <View className="justify-end" style={{ height: HEIGHT.heading, paddingBottom: CELL }}>
              <CatalogLine header>{item.label}</CatalogLine>
            </View>
          );
        case "lyric":
          return <LyricResultRow hit={item.hit} selecting={selection.selecting} onPress={tap} />;
        case "geniusLyric":
          return (
            <GeniusLyricResultRow
              hit={item.hit}
              selecting={selection.selecting}
              pending={pendingGeniusHit === item.hit.id}
              onPress={tap}
            />
          );
        case "geniusState":
          // Why the online part of Lyrics has nothing to show; wraps, so its height varies.
          return (
            <View className="justify-center" style={{ minHeight: HEIGHT.geniusState }}>
              {item.status === "signedOut" ? (
                <WaveSignInButton
                  look="row"
                  message={strings.playbackText.signInToWaveAccountToSearchLyricsOnline}
                />
              ) : item.status === "offline" ? (
                <Text accessibilityLiveRegion="polite" variant="footnote" tone="secondary">
                  {strings.playbackText.noConnection}
                </Text>
              ) : (
                <View className="flex-row items-center" style={{ gap: CELL * 2 }}>
                  <Text
                    accessibilityLiveRegion="polite"
                    variant="footnote"
                    tone="secondary"
                    className="flex-1"
                  >
                    {strings.playbackText.couldntSearchLyricsOnline}
                  </Text>
                  <TextButton label={strings.playbackText.tryAgain} onPress={onRetryGenius} />
                </View>
              )}
            </View>
          );
        case "moreLyrics":
          return (
            <View style={{ height: HEIGHT.moreLyrics }}>
              <TextButton
                label={strings.playbackText.showAllValue(formatNumber(language, item.total))}
                onPress={onShowAllLyrics}
              />
            </View>
          );
        case "hit":
          return item.hit.kind === "song" ? null : (
            <Hit hit={item.hit} top={item.top} onPress={tap} selection={selection} />
          );
        case "more":
          return (
            <View style={{ height: HEIGHT.more }}>
              <TextButton
                label={strings.playbackText.showAllValue(formatNumber(language, item.total))}
                onPress={() => onShowAll(item.kind)}
              />
            </View>
          );
        case "capped":
          return (
            <View
              className="justify-center"
              style={{ minHeight: HEIGHT.capped, paddingVertical: CELL }}
            >
              <Text variant="footnote" tone="secondary">
                {strings.playbackText.theBestValueOfValueKeepTypingToNarrowThemDown(
                  formatNumber(language, item.shown),
                  formatNumber(language, item.total),
                )}
              </Text>
            </View>
          );
        case "ytSong":
          return null;
        case "ytArtist": {
          const { artist } = item;
          return (
            <ArtistCardRow
              name={artist.name}
              artist={{
                name: artist.name,
                thumbPath: null,
                artworkPath: null,
                imageUrl: artist.artworkUrl,
              }}
              detail={strings.playbackText.artistYouTubeMusic}
              onPress={tap}
              onLongPress={selection.selecting ? ignore : () => openYtArtistActions(artist)}
            />
          );
        }
        case "ytAlbum": {
          const head = ytAlbumHead(item.album);
          return (
            <AlbumCardRow
              title={head.title}
              artist={head.line}
              artworkUri={head.artworkUrl ?? undefined}
              onPress={tap}
              onLongPress={selection.selecting ? ignore : () => openYtAlbumActions(head)}
            />
          );
        }
        case "ytPlaylist": {
          const { playlist } = item;
          const { author } = playlist;
          // Reads "Playlist · <author>", as a Library playlist's row does; TalkBack says title and author.
          return (
            <PlaylistCardRow
              name={playlist.title}
              detail={author ?? strings.library.pageKind.playlist}
              plainDetail={author === null}
              paths={playlist.artworkUrl === null ? NO_COVERS : [playlist.artworkUrl]}
              onPress={tap}
            />
          );
        }
        case "note":
          return (
            <View
              className="justify-center"
              style={{ minHeight: HEIGHT.note, paddingVertical: CELL }}
            >
              <Text accessibilityLiveRegion="polite" variant="footnote" tone="secondary">
                {item.text}
              </Text>
            </View>
          );
        case "skeleton":
          return (
            <TrackSkeletons label={strings.playbackText.loadingOnlineResults} leading="card" />
          );
      }
    },
    [
      onOpen,
      onShowAll,
      onShowAllLyrics,
      onGeniusHit,
      pendingGeniusHit,
      onRetryGenius,
      integrated,
      selection,
      language,
      strings,
    ],
  );

  return (
    <View className="flex-1">
      <SongList
        className="flex-1"
        data={rows}
        keyExtractor={keyExtractor}
        song={songEntry}
        context={SEARCH_CONTEXT}
        renderSlot={renderSlot}
        slotType={itemType}
        slotSize={itemSize}
        extraData={rowState}
        selection={rowSelection}
        onPlay={(row) => tapResultRow(row, { integrated, onOpen, onGeniusHit })}
        onMenu={(row, options) => {
          const song = songOf(row);
          if (song !== null) openMixedSongActions(song, options);
        }}
        onSongSwipe={(row, side) => {
          const song = songOf(row);
          if (song !== null) runMixedSongSwipe(song, side);
        }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottomInset }}
      />
    </View>
  );
}
