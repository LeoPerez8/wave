import { useLocalisation } from "@/localisation/localisation";
import {
  formatNumber,
  shownGenre,
  type GeniusLyricsHit,
  type OpenedResult,
  type QueueContext,
  type SearchFilter,
  type SearchKind,
} from "@wave/core";
import type { LegendListRef } from "@legendapp/list/react-native";
import { memo, useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { useWindowDimensions, View } from "react-native";

import { artworkUri } from "@wave/client/artworkUri";
import { AlbumCardRow } from "@/catalog/cards/AlbumCard";
import { ArtistCardRow } from "@/catalog/cards/ArtistCard";
import { PlaylistCardRow } from "@/catalog/cards/PlaylistCard";
import { CatalogLine, SECTION_HEAD } from "@/catalog/CatalogLine";
import { CELL, grid, LEAD_INSET, lyricRowHeight, twoLineRowHeight } from "@/catalog/grid";
import { NameRow } from "@/catalog/NameRow";
import { SKELETON_ROWS, TrackSkeletons } from "@/catalog/Skeletons";
import { useChromeInset } from "@/chrome/chrome";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { WaveSignInButton } from "@/sync/WaveSignInButton";
import { openCommunityPlaylistActions } from "@/home/CommunityPlaylistActions";
import { listedTrackItem, type TrackItem } from "@/playback/actionTargets";
import { LibraryAlbumCardRow } from "@/library/LibraryAlbumCard";
import {
  openAlbumActions,
  openArtistActions,
  openGenreActions,
  openPlaylistActions,
} from "@/playback/ActionsMenu";

import { GeniusLyricResultRow, LyricResultRow } from "./LyricResultRows";
import { playFromLyricLine } from "./playFromLyricLine";
import { openedOf, songOf, tapResultRow, ytAlbumHead } from "./resultTap";
import { useResultMotion } from "./useResultMotion";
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
import { SongList, type SongListProps } from "@/songs/SongList";
import type { SongListEntry } from "@/songs/songListSources";

/** The list's songs' context (a tap plays what `playSearchSong` decides). */
const SEARCH_CONTEXT: QueueContext = { kind: "search", id: null };

/** The height of a line with no cover: a note, or Show all. */
const NOTE_ROW = CELL * 6;

/** A community playlist YouTube Music lists no cover for. */
const NO_COVERS: readonly string[] = [];
const NO_FILTERS: readonly SearchFilter[] = [];

/** Non-song results stay in place while selecting. */
const ignore = (): void => undefined;

const keyExtractor = (row: ResultRow): string => row.key;
const itemType = (row: ResultRow): ResultRow["type"] => row.type;
/**
 * A section head's height, a label head's: 40dp lead-in, its catalog line, 8dp over its group. Under
 * the lead song its label sits 32dp from the cover, the row's inset included.
 */
const headingHeight = (row: ResultRow & { type: "heading" }): number =>
  SECTION_HEAD - (row.underLead === true ? CELL + LEAD_INSET : 0);

/** A row's fixed height at [fontScale]; notes size to their text. */
const itemSize = (row: ResultRow, fontScale: number): number | undefined => {
  switch (row.type) {
    case "note":
    case "capped":
    case "geniusState":
      return undefined;
    case "heading":
      return headingHeight(row);
    case "lyric":
      return row.lead ? undefined : lyricRowHeight(fontScale);
    case "more":
    case "moreLyrics":
      return NOTE_ROW;
    case "skeleton":
      return twoLineRowHeight(fontScale) * SKELETON_ROWS;
    default:
      return twoLineRowHeight(fontScale);
  }
};

/** A song result as a song card's row: its 4dp cover, the artist under the title. */
const SONG_CARD = { leading: { kind: "cover" }, kindLine: true } as const;
/** The song shown once as the top result (#2372): a large cover, its title's notes on their own line. */
const LEAD_CARD = { leading: { kind: "lead" }, kindLine: true } as const;

const songEntry = (row: ResultRow): SongListEntry | null => {
  const song = songOf(row);
  if (song === null) return null;
  const lead = (row.type === "hit" || row.type === "ytSong") && row.lead === true;
  return mixedSongEntry(song, lead ? LEAD_CARD : SONG_CARD);
};

const songItem = (row: ResultRow): TrackItem | null => {
  const song = songOf(row);
  return song === null ? null : listedTrackItem(song);
};

type Props = {
  query: string | null;
  /** The filter pills on: the last one tapped has its section on top. */
  filters?: readonly SearchFilter[];
  rows: readonly ResultRow[];
  /** Called when a result opens, to keep it among the recent searches (`ResultTapContext`). */
  onOpen: (opened: OpenedResult | null) => void;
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
  selecting,
}: {
  hit: Exclude<SearchHit, { readonly kind: "song" }>;
  /** The top result says what type it is (genres, which have no card). */
  top: boolean;
  /** The row's tap (`tapResultRow`). */
  onPress: () => void;
  selecting: boolean;
}) {
  const { strings } = useLocalisation();
  const press = selecting ? ignore : onPress;
  const menu = (action: () => void) => (selecting ? ignore : action);
  switch (hit.kind) {
    case "artist":
      return (
        <ArtistCardRow
          name={hit.name}
          artist={hit.artist}
          opens={selecting ? undefined : hit.artist.id}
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
          name={shownGenre(hit.genre, strings).name}
          detail={`${top ? strings.playbackText.genre : ""}${strings.playbackText.songCount(hit.genre.trackCount)}`}
          onPress={press}
          onLongPress={menu(() => openGenreActions(hit.genre))}
        />
      );
  }
}

// Events on a retained cell must act on the current query and current selection source.
function useCurrentAction<A extends unknown[]>(action: (...args: A) => void) {
  const current = useRef(action);
  useLayoutEffect(() => {
    current.current = action;
  }, [action]);
  return useCallback((...args: A) => current.current(...args), []);
}

type SlotProps = {
  item: ResultRow;
  selecting: boolean;
  pending: boolean;
  actions: Pick<
    Props,
    "integrated" | "onOpen" | "onShowAll" | "onShowAllLyrics" | "onGeniusHit" | "onRetryGenius"
  >;
};

// searchLayout rebuilds lightweight row wrappers. Keep a recycled cell when all its fields
// (including the actual hit and not just its key) and actions still match.
const ResultSlot = memo(
  function ResultSlot({ item, selecting, pending, actions }: SlotProps) {
    const { strings, language } = useLocalisation();
    const { integrated, onOpen, onShowAll, onShowAllLyrics, onGeniusHit, onRetryGenius } = actions;
    const tap = selecting ? ignore : () => tapResultRow(item, { integrated, onOpen, onGeniusHit });
    switch (item.type) {
      case "heading":
        return (
          <View
            className="justify-end"
            style={{ height: headingHeight(item), paddingBottom: CELL }}
          >
            <CatalogLine header>{item.label}</CatalogLine>
          </View>
        );
      case "lyric":
        return (
          <LyricResultRow
            lead={item.lead === true}
            hit={item.hit}
            selecting={selecting}
            onPress={tap}
            onPlayFrom={(timeMs) => {
              onOpen(openedOf(item));
              void playFromLyricLine(item.hit, timeMs);
            }}
          />
        );
      case "geniusLyric":
        return (
          <GeniusLyricResultRow
            hit={item.hit}
            selecting={selecting}
            pending={pending}
            onPress={tap}
          />
        );
      case "geniusState":
        // Why the online part of Lyrics has nothing to show; wraps, so its height varies.
        return (
          <View className="justify-center" style={{ minHeight: NOTE_ROW }}>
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
          <View style={{ height: NOTE_ROW }}>
            <TextButton
              label={
                item.total === null
                  ? strings.playbackText.showAll
                  : strings.playbackText.showAllValue(formatNumber(language, item.total))
              }
              onPress={onShowAllLyrics}
            />
          </View>
        );
      case "hit":
        return item.hit.kind === "song" ? null : (
          <Hit hit={item.hit} top={item.top} onPress={tap} selecting={selecting} />
        );
      case "more":
        return (
          <View style={{ height: NOTE_ROW }}>
            <TextButton
              label={strings.playbackText.showAllValue(formatNumber(language, item.total))}
              onPress={() => onShowAll(item.kind)}
            />
          </View>
        );
      case "capped":
        return (
          <View className="justify-center" style={{ minHeight: NOTE_ROW, paddingVertical: CELL }}>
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
            detail={strings.playbackText.youtubeMusic}
            spokenDetail={strings.playbackText.artistYouTubeMusic}
            onPress={tap}
            onLongPress={selecting ? ignore : () => openYtArtistActions(artist)}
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
            onLongPress={selecting ? ignore : () => openYtAlbumActions(head)}
          />
        );
      }
      case "ytPlaylist": {
        const { playlist } = item;
        const author = playlist.author?.trim() || null;
        return (
          <PlaylistCardRow
            name={playlist.title}
            detail={author ?? strings.library.pageKind.playlist}
            plainDetail={author === null}
            paths={playlist.artworkUrl === null ? NO_COVERS : [playlist.artworkUrl]}
            onPress={tap}
            onLongPress={
              selecting
                ? ignore
                : () =>
                    openCommunityPlaylistActions({
                      kind: "ytPlaylist",
                      item: { ...playlist, author: author ?? "" },
                    })
            }
          />
        );
      }
      case "note":
        return (
          <View className="justify-center" style={{ minHeight: NOTE_ROW, paddingVertical: CELL }}>
            <Text accessibilityLiveRegion="polite" variant="footnote" tone="secondary">
              {item.text}
            </Text>
          </View>
        );
      case "skeleton":
        return <TrackSkeletons label={strings.playbackText.loadingOnlineResults} leading="card" />;
    }
  },
  (previous, next) =>
    previous.selecting === next.selecting &&
    previous.pending === next.pending &&
    previous.actions === next.actions &&
    previous.item.type === next.item.type &&
    // A field only the next row has (`underLead`) counts as a change too.
    Object.keys(previous.item).length === Object.keys(next.item).length &&
    Object.keys(previous.item).every((key) =>
      Object.is(previous.item[key as never], next.item[key as never]),
    ),
);

const menu: NonNullable<SongListProps<ResultRow>["onMenu"]> = (row, options) => {
  const song = songOf(row);
  if (song !== null) openMixedSongActions(song, options);
};
const swipe: NonNullable<SongListProps<ResultRow>["onSongSwipe"]> = (row, side) => {
  const song = songOf(row);
  if (song !== null) runMixedSongSwipe(song, side);
};

/**
 * Search results in one virtualised list of fixed-height rows: section heads,
 * results and "Show all". Scrolling or tapping a row lets the keyboard go.
 */
export const SearchResultsList = memo(function SearchResultsList({
  query,
  filters = NO_FILTERS,
  rows,
  onOpen: remember,
  onShowAll,
  onShowAllLyrics,
  onGeniusHit,
  pendingGeniusHit,
  onRetryGenius: retry,
  integrated,
  selection,
}: Props) {
  const { language } = useLocalisation();
  const bottomInset = useChromeInset();
  const { decorate, listMotion } = useResultMotion(query, rows, filters);
  const list = useRef<LegendListRef>(null);
  const chosen = useRef(filters.length);
  useLayoutEffect(() => {
    const added = filters.length > chosen.current;
    chosen.current = filters.length;
    if (added) void list.current?.scrollToOffset({ offset: 0, animated: false });
  }, [filters]);
  const { fontScale } = useWindowDimensions();
  const slotSize = useCallback((row: ResultRow) => itemSize(row, fontScale), [fontScale]);
  const { selecting, isChecked, toggle } = selection;
  const start = useCurrentAction(selection.start);
  const rowSelection = useMemo(
    () => songSelection({ selecting, isChecked, toggle, start }, songItem),
    [selecting, isChecked, toggle, start],
  );
  const rowState = useMemo(
    () => ({ selection: selection.selection, integrated, language, pendingGeniusHit, decorate }),
    [selection.selection, integrated, language, pendingGeniusHit, decorate],
  );
  const onOpen = useCurrentAction(remember);
  const onRetryGenius = useCurrentAction(retry);
  const actions = useMemo(
    () => ({ integrated, onOpen, onShowAll, onShowAllLyrics, onGeniusHit, onRetryGenius }),
    [integrated, onOpen, onShowAll, onShowAllLyrics, onGeniusHit, onRetryGenius],
  );
  const play = useCallback((row: ResultRow) => tapResultRow(row, actions), [actions]);
  const renderSlot = useCallback(
    ({ item }: { item: ResultRow }) =>
      decorate(
        <ResultSlot
          item={item}
          selecting={selecting}
          pending={item.type === "geniusLyric" && pendingGeniusHit === item.hit.id}
          actions={actions}
        />,
        item,
      ),
    [actions, selecting, pendingGeniusHit, decorate],
  );
  const contentStyle = useMemo(
    () => ({ paddingHorizontal: grid.margin, paddingBottom: bottomInset }),
    [bottomInset],
  );

  return (
    <View className="flex-1">
      <SongList
        ref={list}
        className="flex-1"
        {...listMotion}
        decorateRow={decorate}
        data={rows}
        keyExtractor={keyExtractor}
        song={songEntry}
        context={SEARCH_CONTEXT}
        renderSlot={renderSlot}
        slotType={itemType}
        slotSize={slotSize}
        extraData={rowState}
        selection={rowSelection}
        onPlay={play}
        onMenu={menu}
        onSongSwipe={swipe}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={contentStyle}
      />
    </View>
  );
});
