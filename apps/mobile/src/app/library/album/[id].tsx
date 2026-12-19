import { largeCoverRadius } from "@wave/core";
import { useScreenContent } from "@/lib/screenTiming";

import {
  albumDiscHeads,
  albumDiscSongs,
  discHeadText,
  artistLink,
  ytAlbumSongCount,
  ytTrackId,
  type Catalogue,
  type DiscHeadText,
  type MixedSong,
  type YtAlbumEntry,
  type YtLibraryAlbumNote,
  type YtSong,
  albumDownloadOrigin,
  listDuration,
} from "@wave/core";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo } from "react";
import { View } from "react-native";

import { Text } from "@/components/Text";

import { artworkUri } from "@wave/client/artworkUri";
import { Artwork } from "@/catalog/Artwork";

import { CELL, grid } from "@/catalog/grid";
import { HeadActionButton, LineWithActions, PlayShuffle } from "@/catalog/PlayShuffle";
import { TrackSkeletons } from "@/catalog/Skeletons";
import {
  CompactTitleHead,
  CompactTitleMark,
  useCompactTitleTopList,
} from "@/components/CompactTitle";

import { Press } from "@/motion/Press";
import { playPage, playSongs } from "@/playback/actions";

import { followArtistLink } from "@/library/ArtistChoice";
import { DetailFrame } from "@/library/DetailFrame";
import { openDiscActions } from "@/library/DiscActions";

import { useAlbum, useLinkRows } from "@/library/hooks";
import type { AlbumRow, AlbumTrackRow, SongRow } from "@wave/client";
import { parseId, useKnownRow, useOpenedIntegrated } from "@/library/routes";
import { songCount } from "@/library/TrackList";
import { useLocalisation } from "@/localisation/localisation";
import { useVisitState } from "@/lib/useVisitState";
import { usePlayPage } from "@/playback/hooks";
import { useChromeInset } from "@/chrome/chrome";
import { SongList } from "@/songs/SongList";
import { librarySongEntry, type SongListEntry } from "@/songs/songListSources";
import {
  mixedSongEntry,
  openMixedSongActions,
  runMixedSongSwipe,
  songSelection,
  type ListedSong,
} from "@/songs/mixedSongs";
import type { NativeYtSong } from "@/native/waveYtMusic";
import {
  listedTrackItem,
  trackItemKey,
  tracksTarget,
  type TrackItem,
} from "@/playback/actionTargets";

import { useDragSelectPreview } from "@/library/dragSelectPreview";
import { dragRowsThrough } from "@/selection/dragRows";
import { useDragSelect } from "@/selection/useDragSelect";
import { useListSelection } from "@/selection/useListSelection";
import { albumJoinedItems } from "@/ytmusic/albumOpening";
import { useYtAlbumSection } from "@/ytmusic/albumSection";
import { YtLookupFooter } from "@/ytmusic/YtLookupFooter";
import { DownloadProgressLine } from "@/ytmusic/DownloadGroupControls";
import { listDownloadAction, useYtAlbumDownloadButton } from "@/ytmusic/YtSongList";

type Entry = YtAlbumEntry<NativeYtSong, SongRow>;

type Item =
  | { readonly type: "disc"; readonly disc: number }
  | { readonly type: "track"; readonly track: AlbumTrackRow; readonly index: number }
  /** With YouTube Music's songs joined in: a Library song or a streamed one, in the release's order. */
  | { readonly type: "entry"; readonly entry: Entry; readonly index: number };

/** Tracks in album order, with a "Disc n" head before each disc when there is more than one. */
const albumItems = (tracks: readonly AlbumTrackRow[]): Item[] => {
  const heads = new Map(
    albumDiscHeads(tracks.map((track) => track.discNumber ?? null)).map((head) => [
      head.at,
      head.disc,
    ]),
  );
  const items: Item[] = [];
  tracks.forEach((track, index) => {
    const disc = heads.get(index);
    if (disc !== undefined) items.push({ type: "disc", disc });
    items.push({ type: "track", track, index });
  });
  return items;
};

/** What the screen shows: the album, and its tracks (and genre) once they are read. */
interface Shown {
  readonly album: AlbumRow;
  readonly genre: string | null;
  /** Undefined until the tracks are read; the header doesn't wait for them. */
  readonly tracks: readonly AlbumTrackRow[] | undefined;
}

const NO_TRACKS: readonly AlbumTrackRow[] = [];

/** A track or a joined entry as the mixed song it is; a disc head is none. */
const listedOf = (item: Item): ListedSong | null =>
  item.type === "disc"
    ? null
    : item.type === "track"
      ? { source: "library", track: item.track }
      : item.entry;
const NO_SONGS: readonly NativeYtSong[] = [];

/** What a row checks while selecting: its song; a disc head checks nothing. */
const selectedOf = (item: Item): TrackItem | null => {
  const song = listedOf(item);
  return song === null ? null : listedTrackItem(song);
};

/** Drag-select's rows: keyed by the song each selects, the disc heads passed over. */
const DRAG_ROWS = dragRowsThrough(selectedOf, trackItemKey);

const itemKey = (item: Item): string => {
  switch (item.type) {
    case "disc":
      return `disc-${item.disc}`;
    case "track":
      return String(item.track.id);
    case "entry":
      return item.entry.source === "library"
        ? String(item.entry.track.id)
        : ytTrackId(item.entry.song.videoId);
  }
};

/** The quiet line under the tracks about the album online: an outcome (loading shows skeleton rows). */
const ytNote = (note: Exclude<YtLibraryAlbumNote, "loading">, { library }: Catalogue): string =>
  note === "notFound"
    ? library.notFoundOnline
    : note === "offline"
      ? library.offlineLibraryOnly
      : library.noAnswerTryLater;

/** The entries as playback takes them: the Library's files, the rest streamed. */
const mixedSongs = (entries: readonly Entry[]): MixedSong<YtSong, SongRow>[] =>
  entries.map((entry) =>
    entry.source === "library"
      ? { source: "library", track: entry.track }
      : { source: "stream", song: entry.song },
  );

/** The album's cover on its page, centred: a back cover, leaving room for the tracks below. */
const BACK_COVER = CELL * 29;

function AlbumHead({
  shown,
  mixed,
  ytSongs,
  songs: songTotal,
}: {
  shown: Shown;
  /** With YouTube Music's songs joined in, Play and Shuffle play them too. */
  mixed: readonly MixedSong<YtSong, SongRow>[] | null;
  /** The album's release on YouTube Music, once read: Download beside Play and Shuffle. */
  ytSongs: readonly NativeYtSong[];
  /** How many songs the page lists: with YouTube Music's joined in, the whole tracklist. */
  songs: number;
}) {
  const { strings } = useLocalisation();
  const { album, genre, tracks } = shown;
  const context = useMemo(() => ({ kind: "album", id: String(album.id) }) as const, [album.id]);
  // Its tracks, or with YouTube Music's songs joined in the whole list, by `playPage`'s rule.
  const songs = useMemo(
    () => mixed ?? tracks?.map((track) => ({ source: "library" as const, track })),
    [mixed, tracks],
  );
  const play = usePlayPage(songs, context);
  const origin = useMemo(
    () => albumDownloadOrigin({ id: album.id, title: album.title }),
    [album.id, album.title],
  );
  const download = useYtAlbumDownloadButton(ytSongs, origin);
  // Several album artists: the line opens Go to Artist's choice (Core's `artistLink`). The
  // head is on the album's page, where no artist is left out; it doesn't follow the route,
  // which would render it on every navigation while the album stays in a stack.
  const artistTo = artistLink(album.albumArtistIds, "");
  // Read ahead, so the artist's screen opens header-first.
  const { artist } = useLinkRows(
    undefined,
    artistTo?.kind === "open" ? artistTo.artistId : undefined,
  );
  // "Rock · 1997 · 12 songs · 52 min": the grid's furniture line, spelled out.
  const furniture = [
    genre,
    album.year,
    songCount(songTotal, strings),
    listDuration(album.durationMs, strings.library) ?? strings.library.minutes(1),
  ]
    .filter((part) => part !== null)
    .join(" · ");
  const downloadAction = listDownloadAction(download.button);
  return (
    // A back cover: the cover, then the album's title, artist, furniture and Play / Shuffle,
    // all centred under it.
    <View style={{ gap: CELL * 2, paddingBottom: CELL }}>
      <View className="items-center">
        <Artwork
          uri={artworkUri(album, "original")}
          size={BACK_COVER}
          radius={largeCoverRadius(BACK_COVER)}
        />
      </View>
      <View className="items-center" style={{ gap: CELL / 2 }}>
        <CompactTitleMark>
          <Text variant="title1" accessibilityRole="header" className="text-center">
            {album.title}
          </Text>
        </CompactTitleMark>
        <Press
          accessibilityRole="link"
          accessibilityLabel={strings.library.goTo(album.albumArtist)}
          onPress={() => artistTo !== undefined && followArtistLink(artistTo, artist)}
          haptic="selection"
          className="justify-center"
          hitSlop={{ top: CELL * 2, bottom: CELL * 2 }}
        >
          <Text variant="body" weight={500} tone="accent" className="text-center">
            {album.albumArtist}
          </Text>
        </Press>
        <View className="self-stretch">
          <LineWithActions
            centred
            actions={downloadAction && <HeadActionButton action={downloadAction} />}
          >
            <Text variant="catalog" tone="secondary" tabular className="text-center">
              {furniture}
            </Text>
          </LineWithActions>
        </View>
        <DownloadProgressLine download={download} />
      </View>
      <PlayShuffle centred onPlay={() => play(false)} onShuffle={() => play(true)} />
    </View>
  );
}

function AlbumTracks({ shown, openedIntegrated }: { shown: Shown; openedIntegrated: boolean }) {
  const { strings } = useLocalisation();
  const tracks = shown.tracks ?? NO_TRACKS;
  // The album goes by its first album artist's YouTube Music answer.
  const { artist } = useLinkRows(
    undefined,
    shown.album.albumArtistIds[0] ?? shown.album.albumArtistId,
  );
  // Once the page shows the tracklist with YouTube Music's songs, it keeps it for the visit:
  // the last download finishing leaves every row where it was.
  const [keepTracklist, keep] = useVisitState(false);
  const [layoutTracks, keepLayout] = useVisitState<readonly AlbumTrackRow[] | null>(
    null,
    String(shown.album.id),
  );
  useEffect(() => {
    if (layoutTracks === null && shown.tracks !== undefined) keepLayout(shown.tracks);
  }, [layoutTracks, shown.tracks, keepLayout]);
  const yt = useYtAlbumSection(
    artist?.name ?? "",
    artist?.id ?? 0,
    shown.album,
    tracks,
    openedIntegrated,
    keepTracklist,
    shown.tracks !== undefined && artist !== null,
  );
  // Nothing is joined until the tracks and the artist are read.
  const ytView = shown.tracks === undefined || artist === null ? null : yt.view;
  const entries = ytView?.tracks ?? null;
  const joined = entries !== null;
  useEffect(() => {
    if (joined) keep(true);
  }, [joined, keep]);
  const mixed = useMemo(() => (entries === null ? null : mixedSongs(entries)), [entries]);
  const bottomInset = useChromeInset();
  const { list, listProps, scroll, scrollRef } = useCompactTitleTopList();
  // Selection keys the tracks themselves (every disc), not the disc heads.
  const selectable = useMemo(
    (): TrackItem[] =>
      entries === null ? tracks.map((song) => ({ song })) : entries.map(listedTrackItem),
    [entries, tracks],
  );
  const listSelection = useListSelection({
    items: selectable,
    keyOf: trackItemKey,
    target: tracksTarget,
  });
  const items = useMemo<readonly Item[]>(
    () =>
      entries === null ? albumItems(tracks) : albumJoinedItems(layoutTracks ?? tracks, entries),
    [entries, tracks, layoutTracks],
  );
  const context = useMemo(
    () => ({ kind: "album", id: String(shown.album.id) }) as const,
    [shown.album.id],
  );

  const albumCredit = useMemo(
    () => ({ credit: shown.album.albumArtist, compilation: shown.album.compilation }),
    [shown.album.albumArtist, shown.album.compilation],
  );
  // Each disc head's Library songs and its words (Core's `albumDiscSongs`, `discHeadText`).
  const discs = useMemo(() => {
    const heads = new Map<
      number,
      { readonly songs: readonly AlbumTrackRow[]; readonly text: DiscHeadText }
    >();
    for (const item of items) {
      if (item.type !== "disc") continue;
      const songs = albumDiscSongs(tracks, item.disc);
      heads.set(item.disc, { songs, text: discHeadText(item.disc, songs, strings.library) });
    }
    return heads;
  }, [items, tracks, strings]);
  const source = useCallback(
    (item: Item): SongListEntry => {
      if (item.type === "disc") {
        const head = discs.get(item.disc);
        return {
          source: {
            kind: "discHeader",
            key: itemKey(item),
            label: head?.text.line ?? strings.library.disc(item.disc),
            spokenLabel: head?.text.spoken,
            menuLabel:
              head === undefined || head.songs.length === 0 ? undefined : head.text.options,
          },
        };
      }
      // A track credited exactly as the album shows on one line (Core's `oneLine`).
      if (item.type === "track")
        return librarySongEntry(item.track, {
          leading: { kind: "trackNumber", number: item.track.trackNumber ?? undefined },
          album: albumCredit,
        });
      return mixedSongEntry(item.entry, {
        leading: { kind: "trackNumber", number: item.entry.number ?? undefined },
        album: albumCredit,
      });
    },
    [discs, strings, albumCredit],
  );
  const rowSelection = useMemo(() => songSelection(listSelection, selectedOf), [listSelection]);
  // Drag-select (A3): no spine here, so only the edges scroll while selecting; a drag passes
  // over the disc heads, which are never checked.
  const dragSelect = useDragSelect({
    list,
    scroll: { scrollRef, scroll },
    data: items,
    ...DRAG_ROWS,
    selection: listSelection,
    covered: { top: 0, bottom: bottomInset },
  });
  useDragSelectPreview({
    rows: items,
    keyOf: DRAG_ROWS.keyOf,
    start: rowSelection.start,
    selection: listSelection,
    ready: shown.tracks !== undefined && items.length > 0,
  });

  return (
    <SongList
      {...listProps}
      ref={list}
      className="flex-1"
      stagedRows
      data={items}
      keyExtractor={itemKey}
      song={source}
      context={context}
      selection={rowSelection}
      dragSelect={dragSelect}
      onPlay={(item) => {
        if (item.type === "track") playSongs(tracks, item.index, context);
        else if (item.type === "entry" && mixed !== null) void playPage(mixed, item.index, context);
      }}
      onMenu={(item, options) => {
        if (item.type === "disc") {
          openDiscActions(shown.album, item.disc, discs.get(item.disc)?.songs ?? []);
          return;
        }
        const song = listedOf(item);
        if (song !== null) openMixedSongActions(song, options);
      }}
      onSongSwipe={(item, shown) => {
        const song = listedOf(item);
        if (song !== null) runMixedSongSwipe(song, shown);
      }}
      contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottomInset }}
      ListHeaderComponent={
        <CompactTitleHead>
          <AlbumHead
            shown={shown}
            mixed={mixed}
            ytSongs={ytView?.songs ?? NO_SONGS}
            songs={ytAlbumSongCount(shown.album.trackCount, ytView)}
          />
        </CompactTitleHead>
      }
      ListFooterComponent={
        // Until the combined tracklist arrives, skeleton rows follow the Library's tracks.
        ytView === null ? null : ytView.note === "loading" ? (
          <TrackSkeletons leading="number" />
        ) : (
          <YtLookupFooter note={ytView.note === null ? null : ytNote(ytView.note, strings)} />
        )
      }
    />
  );
}

/**
 * An album as a back cover: its cover centred, title, album artist,
 * furniture and Play / Shuffle centred under it, tracks by disc and number
 * (a track credited as the album on one line). Opened from a list that knows the album, the
 * header is there on the first frame and the tracks follow once read. While
 * YT Music is on and it may go online (`useYtOnlineAllowed`), the album's
 * songs on YouTube Music that the Library lacks join the tracks by
 * themselves, streamed; otherwise the album shows as it is.
 */
export default function AlbumScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const albumId = parseId(id);
  const detail = useAlbum(albumId);
  useScreenContent(detail !== undefined);
  const known = useKnownRow("album", albumId);
  const openedIntegrated = useOpenedIntegrated();
  const shown: Shown | null | undefined =
    detail === undefined && known !== undefined
      ? { album: known, genre: null, tracks: undefined }
      : detail;
  return (
    <DetailFrame
      detail={shown}
      noun="album"
      compactTitle={({ album }) => album.title}
      cover={({ album }) => album.artworkPath}
    >
      {(album) => <AlbumTracks shown={album} openedIntegrated={openedIntegrated} />}
    </DetailFrame>
  );
}
