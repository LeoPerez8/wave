import { largeCoverRadius } from "@/catalog/coverRadius";
import { useScreenContent } from "@/lib/screenTiming";

import {
  albumDiscHeads,
  artistLink,
  ytAlbumSongCount,
  ytTrackId,
  type MixedSong,
  type YtAlbumEntry,
  type YtSong,
  albumDownloadOrigin,
  listDuration,
} from "@wave/core";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Text, useWindowDimensions, View } from "react-native";

import { artworkUri } from "@wave/client/artworkUri";
import { Artwork } from "@/catalog/Artwork";

import { CELL, grid } from "@/catalog/grid";
import { PlayShuffle, type LineToggle } from "@/catalog/PlayShuffle";
import {
  CompactTitleHead,
  CompactTitleMark,
  useCompactTitleTopList,
} from "@/components/CompactTitle";

import { Press } from "@/motion/Press";
import { playPage, playSongs } from "@/playback/actions";

import { followArtistLink } from "@/library/ArtistChoice";
import { DetailFrame } from "@/library/DetailFrame";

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

import { useListSelection } from "@/selection/useListSelection";
import { useYtAlbumSection } from "@/ytmusic/albumSection";
import { YtPageSection } from "@/ytmusic/YtPageSection";
import { useSearchOnlineAlways } from "@/settings/searchOnline";
import { DownloadProgressLine } from "@/ytmusic/DownloadGroupControls";
import { listDownloadAction, useYtAlbumDownloadButton } from "@/ytmusic/YtSongList";

type Entry = YtAlbumEntry<NativeYtSong, SongRow>;

type Item =
  | { readonly type: "disc"; readonly disc: number }
  | { readonly type: "track"; readonly track: AlbumTrackRow; readonly index: number }
  /** With YouTube Music's songs joined in: a Library song or a streamed one, in the release's order. */
  | { readonly type: "entry"; readonly entry: Entry; readonly index: number }
  /** Prototype for #1701: the head of the YT Music section after the Library's tracks. */
  | { readonly type: "ytHead" };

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
  item.type === "disc" || item.type === "ytHead"
    ? null
    : item.type === "track"
      ? { source: "library", track: item.track }
      : item.entry;
const NO_SONGS: readonly NativeYtSong[] = [];

const itemKey = (item: Item): string => {
  switch (item.type) {
    case "disc":
      return `disc-${item.disc}`;
    case "ytHead":
      return "yt-head";
    case "track":
      return String(item.track.id);
    case "entry":
      return item.entry.source === "library"
        ? String(item.entry.track.id)
        : ytTrackId(item.entry.song.videoId);
  }
};

/** The entries as playback takes them: the Library's files, the rest streamed. */
const mixedSongs = (entries: readonly Entry[]): MixedSong<YtSong, SongRow>[] =>
  entries.map((entry) =>
    entry.source === "library"
      ? { source: "library", track: entry.track }
      : { source: "stream", song: entry.song },
  );

function AlbumHead({
  shown,
  mixed,
  ytSongs,
  toggle,
  songs: songTotal,
}: {
  shown: Shown;
  /** With YouTube Music's songs joined in, Play and Shuffle play them too. */
  mixed: readonly MixedSong<YtSong, SongRow>[] | null;
  /** The album's release on YouTube Music, once read: Download beside Play and Shuffle. */
  ytSongs: readonly NativeYtSong[];
  /** The Library | Online toggle ending the Play and Shuffle line, YT Music on. */
  toggle: LineToggle | null;
  /** How many songs the page lists: with YouTube Music's joined in, the whole tracklist. */
  songs: number;
}) {
  const { width } = useWindowDimensions();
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
  return (
    <View style={{ gap: CELL * 2, paddingBottom: CELL }}>
      <Artwork
        uri={artworkUri(album, "original")}
        size={width - grid.margin * 2}
        radius={largeCoverRadius(width - grid.margin * 2)}
      />
      <View style={{ gap: CELL / 2 }}>
        <CompactTitleMark>
          <Text
            accessibilityRole="header"
            className="font-sans text-title1 font-light text-foreground"
            style={{ letterSpacing: -0.4 }}
          >
            {album.title}
          </Text>
        </CompactTitleMark>
        <Press
          accessibilityRole="link"
          accessibilityLabel={strings.library.goTo(album.albumArtist)}
          onPress={() => artistTo !== undefined && followArtistLink(artistTo, artist)}
          haptic="selection"
          className="self-start justify-center"
          style={{ minHeight: 48 }}
        >
          <Text className="font-sans text-body font-medium text-accent">{album.albumArtist}</Text>
        </Press>
        <Text
          className="font-sans text-footnote text-secondary"
          style={{ fontVariant: ["tabular-nums"] }}
        >
          {furniture}
        </Text>
        <DownloadProgressLine download={download} />
      </View>
      <PlayShuffle
        onPlay={() => play(false)}
        onShuffle={() => play(true)}
        last={listDownloadAction(download.button)}
        toggle={toggle}
      />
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
  const { list, listProps } = useCompactTitleTopList();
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
  // Prototype for #1701: the Library's tracks stay as they are; the songs YouTube Music adds
  // follow in their own YT Music section, in the release's order.
  const items = useMemo<readonly Item[]>(() => {
    const own = albumItems(layoutTracks ?? tracks);
    if (entries === null) return own;
    const streamed: Item[] = [];
    entries.forEach((entry, index) => {
      if (entry.source !== "library") streamed.push({ type: "entry", entry, index });
    });
    return streamed.length === 0 ? own : [...own, { type: "ytHead" }, ...streamed];
  }, [entries, tracks, layoutTracks]);
  // Not asked yet, the section offers See on YT Music (Core's `ytPageSectionFace`).
  const asks = useSearchOnlineAlways();
  const [asked, setAsked] = useState(false);
  const toggle = ytView === null ? null : yt.toggle;
  const ask = useCallback(() => {
    setAsked(true);
    toggle?.onPick("online");
  }, [toggle]);
  const context = useMemo(
    () => ({ kind: "album", id: String(shown.album.id) }) as const,
    [shown.album.id],
  );

  const source = useCallback(
    (item: Item): SongListEntry => {
      if (item.type === "ytHead")
        return {
          source: { kind: "discHeader", key: itemKey(item), label: strings.library.ytMusicSection },
        };
      if (item.type === "disc")
        return {
          source: {
            kind: "discHeader",
            key: itemKey(item),
            label: strings.library.disc(item.disc),
          },
        };
      if (item.type === "track")
        return librarySongEntry(item.track, {
          leading: { kind: "trackNumber", number: item.track.trackNumber ?? undefined },
        });
      return mixedSongEntry(item.entry, {
        leading: { kind: "trackNumber", number: item.entry.number ?? undefined },
      });
    },
    [strings],
  );
  const rowSelection = useMemo(
    () =>
      songSelection(listSelection, (item: Item) => {
        const song = listedOf(item);
        return song === null ? null : listedTrackItem(song);
      }),
    [listSelection],
  );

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
      onPlay={(item) => {
        if (item.type === "track") playSongs(tracks, item.index, context);
        else if (item.type === "entry" && mixed !== null) void playPage(mixed, item.index, context);
      }}
      onMenu={(item, options) => {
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
            toggle={null}
            songs={ytAlbumSongCount(shown.album.trackCount, ytView)}
          />
        </CompactTitleHead>
      }
      ListFooterComponent={
        // The YT Music section's offer, skeletons or quiet line; its songs are rows above.
        toggle === null ? null : (
          <YtPageSection
            asks={asks}
            asked={asked || toggle.selected === "online"}
            note={ytView?.note ?? null}
            onAsk={ask}
            leading="number"
          />
        )
      }
    />
  );
}

/**
 * An album: large cover, title, album artist, furniture, Play / Shuffle,
 * tracks by disc and number. Opened from a list that knows the album, the
 * header is there on the first frame and the tracks follow once read. While
 * YT Music is on a Library | Online toggle ends the Play and Shuffle line;
 * opened from an integrated view (`openAlbum`'s `integrated`) it opens with
 * Online selected. With Online, the album's songs on YouTube Music that the
 * Library lacks join the tracks, streamed; Library shows the album as it is again.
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
