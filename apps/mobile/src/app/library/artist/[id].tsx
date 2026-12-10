import { useScreenContent } from "@/lib/screenTiming";

import {
  artistSongOrder,
  inLibraryFilter,
  sortSongs,
  wikidataAwards,
  type ArtistReleases,
  type RankedArtistSong,
  type YtArtistAlbum,
} from "@wave/core";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo } from "react";
import { View } from "react-native";

import { CELL } from "@/catalog/grid";
import { perfMark } from "@/perf/perf";
import { mixedTarget } from "@/playback/mixedItems";
import { useArtistShows } from "@/library/ArtistShows";
import { ArtistHero, FollowPill } from "@/library/ArtistTabs";
import {
  ArtistTabsList,
  libraryCell,
  ytCell,
  type AlbumCell,
  type ArtistTabsKnown,
} from "@/library/ArtistTabsList";
import { DetailFrame } from "@/library/DetailFrame";
import { useFavoriteWithoutFileVideos } from "@/library/favorites";
import { useArtist } from "@/library/hooks";
import type { ArtistDetail, ArtistRow, SongRow } from "@wave/client";
import { parseId, useKnownRow, useOpenedIntegrated } from "@/library/routes";
import { useSongSort } from "@/library/songSort";
import { ListIntro, songCount } from "@/library/TrackList";
import { useLocalisation } from "@/localisation/localisation";
import type { SongListEntry } from "@/songs/songListSources";
import { mixedSongEntry } from "@/songs/mixedSongs";
import { ArtistStatsBlock } from "@/stats/ArtistStatsBlock";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { useArtistKeptPage } from "@/ytmusic/artistKeptPage";
import { useArtistSongsFinder, useYtArtistSection } from "@/ytmusic/artistSection";
import { useHeldSongs, useSongsInPlace } from "@/ytmusic/songsInPlace";
import { ytArtistNote } from "@/ytmusic/YtArtistSection";
import { YtLookupFooter } from "@/ytmusic/YtLookupFooter";

/**
 * A row of the songs tab: the Library's song, or a song of the artist YouTube Music adds,
 * with its rank under Popular (`artistSongOrder`).
 */
type PageSong = RankedArtistSong<NativeYtSong, SongRow>;

/** What YouTube Music adds to the page once asked: the artist's releases and songs the Library lacks. */
interface YtAdditions {
  readonly albums: readonly YtArtistAlbum[];
  readonly singles: readonly YtArtistAlbum[];
  readonly songs: readonly NativeYtSong[];
}

const NO_ADDITIONS: YtAdditions = { albums: [], singles: [], songs: [] };

/** What the screen shows: the artist, and their page once it is read. */
interface Shown {
  readonly artist: ArtistRow;
  /** Undefined until the page is read; the head doesn't wait for it. */
  readonly detail: ArtistDetail | undefined;
}

/** The page before it's read: the artist alone, no albums or songs yet. */
const unread = (artist: ArtistRow): ArtistDetail => ({
  artist,
  albums: [],
  appearsOn: [],
  songs: [],
});

function ArtistContent({ shown, openedIntegrated }: { shown: Shown; openedIntegrated: boolean }) {
  const { strings, language } = useLocalisation();
  const loaded = shown.detail !== undefined;
  const detail = useMemo(() => shown.detail ?? unread(shown.artist), [shown.detail, shown.artist]);
  // The releases among these the Library has aren't YouTube Music's to add.
  const libraryAlbums = useMemo(
    () => [...detail.albums, ...detail.appearsOn],
    [detail.albums, detail.appearsOn],
  );
  // The artist's songs YouTube Music added that the page has shown keep their rows this visit.
  const holding = useHeldSongs();
  // Asked on its own while the page may go online (`useYtOnlineAllowed`); nothing shows until
  // the page is read.
  const yt = useYtArtistSection(
    detail.artist.name,
    detail.artist.id,
    libraryAlbums,
    openedIntegrated,
    holding.held,
    loaded,
  );
  const ytView = loaded ? yt.view : null;
  const ytShelves = loaded ? yt.shelves : null;
  const integrated = loaded && yt.integrated;
  // Popular's songs in the sort chosen for artists (Popular first and the default).
  // `artistSongOrder` below ranks them by YouTube Music's list once it's known.
  const sort = useSongSort("artist");
  const songs = useMemo(() => sortSongs(detail.songs, sort), [detail.songs, sort]);
  // Under Popular with the list known: the songs carry their ranks.
  const byPopularity = sort.key === "popular" && yt.popular !== null;
  const additions = useMemo((): YtAdditions => {
    if (ytView === null || ytShelves === null) return NO_ADDITIONS;
    const missing = (kind: "albums" | "singles") =>
      ytShelves
        .find((shelf) => shelf.kind === kind)
        ?.releases.filter((release) => release.library === null)
        .map((release) => release.album) ?? [];
    return { albums: missing("albums"), singles: missing("singles"), songs: ytView.songs };
  }, [ytView, ytShelves]);
  // A finished download keeps its row, now the Library's file, until the page is opened again,
  // and the Library's songs above leave that file out. The page's own songs are looked in
  // first, so whichever of them and the shared finder follows the download first, it shows once.
  const find = useArtistSongsFinder(songs, yt.find);
  const placed = useSongsInPlace(holding, additions.songs, find);
  const librarySongs = useMemo(
    () => (placed.tracks.size === 0 ? songs : songs.filter((song) => !placed.tracks.has(song.id))),
    [songs, placed.tracks],
  );
  // Popular ranks by the saved list, merging the visible online list in. Other sorts keep their
  // existing order. Playback and displayed rows use this same Core result.
  const onlineSongsShown = integrated && yt.find !== null && ytView?.toggle === "online";
  const orderedSongs = useMemo(
    () =>
      artistSongOrder(
        [...librarySongs.map((track) => ({ source: "library" as const, track })), ...placed.songs],
        yt.popular,
        { sort: sort.key, online: onlineSongsShown },
      ),
    [librarySongs, placed.songs, yt.popular, sort.key, onlineSongsShown],
  );
  // While YouTube Music is asked, skeletons stand where its releases and songs will go, and the
  // list In Library looks at isn't settled.
  const ytLoading = ytView?.note === "loading";
  // The In Library tab's songs: the Library's among them, a favorite without a file included, so
  // a song starred, unstarred or downloaded joins or leaves the tab.
  const favoriteVideos = useFavoriteWithoutFileVideos();
  const inLibrary = useMemo(
    () => inLibraryFilter(orderedSongs, favoriteVideos, true),
    [orderedSongs, favoriteVideos],
  );
  // Fans might also like and About, from the artist's YouTube Music page: looked up once the
  // page is read and the screen has settled, never before the songs and albums.
  const kept = useArtistKeptPage(detail.artist.name, loaded, yt);
  // About's Awards, in the app's language (Core's `wikidataAwards`).
  const awards = useMemo(() => wikidataAwards(kept.awards, language), [kept.awards, language]);
  const shows = useArtistShows(detail.artist.name);
  // The artist's releases by kind: the Library's albums with YouTube Music's it lacks after them,
  // its Singles & EPs the Library lacks, and the Library's albums the artist appears on.
  const releases = useMemo(
    (): ArtistReleases<AlbumCell> => ({
      albums: [...detail.albums.map(libraryCell), ...additions.albums.map(ytCell)],
      singles: additions.singles.map(ytCell),
      appearsOn: detail.appearsOn.map(libraryCell),
    }),
    [detail.albums, detail.appearsOn, additions],
  );
  const known = useMemo(
    (): ArtistTabsKnown<PageSong> => ({
      songs: orderedSongs,
      popularKnown: yt.popular !== null,
      settled: !ytLoading,
      about: kept.about,
      awards,
      similar: kept.similar,
      // Every Library artist has a Stats block, read once the page is.
      stats: true,
      inLibrary,
      libraryAlbums: detail.albums.length > 0,
      releases,
    }),
    [orderedSongs, yt.popular, ytLoading, kept, awards, inLibrary, detail.albums, releases],
  );
  // In Library's shelf: the artist's albums in the Library.
  const yourAlbums = useMemo(() => detail.albums.map(libraryCell), [detail.albums]);
  const context = useMemo(
    () => ({ kind: "artist", id: String(detail.artist.id) }) as const,
    [detail.artist.id],
  );
  // The push's response in the release runner's push-artist scenario: the read page on screen.
  useEffect(() => {
    if (!loaded) return;
    const frame = requestAnimationFrame(() => perfMark("artist.page", "songs"));
    return () => cancelAnimationFrame(frame);
  }, [loaded]);

  const entry = useCallback(
    (song: PageSong): SongListEntry => {
      const rank = song.popularRank;
      const leading =
        byPopularity && song.source === "library"
          ? rank === undefined
            ? { kind: "trackNumber" as const }
            : { kind: "rank" as const, number: rank }
          : rank === undefined
            ? { kind: "cover" as const }
            : { kind: "rank" as const, number: rank };
      return mixedSongEntry(song, { leading, kindLine: true });
    },
    [byPopularity],
  );
  const stats = useMemo(
    () => (loaded ? <ArtistStatsBlock artistId={detail.artist.id} songs={detail.songs} /> : null),
    [loaded, detail.artist.id, detail.songs],
  );

  // With Online and an answer found, the counts take in what YouTube Music adds to the page.
  const local = {
    albums: detail.artist.albumCount,
    songs: loaded ? songs.length : detail.artist.trackCount,
  };
  const counts = loaded ? yt.counts(local) : local;
  const line = [
    counts.albums > 0 ? strings.library.albumCount(counts.albums) : null,
    songCount(counts.songs, strings),
  ]
    .filter((part) => part !== null)
    .join(" · ");

  // The hero, then the count line with Follow, Play and Shuffle (the open tab's list).
  const head = (play: readonly PageSong[]) => (
    <>
      <ArtistHero artist={detail.artist} />
      <View style={{ paddingTop: CELL * 2 }}>
        <ListIntro
          line={line}
          songs={loaded ? songs : undefined}
          mixed={loaded ? play : undefined}
          context={context}
          sortControl={<FollowPill artist={detail.artist} />}
        />
      </View>
    </>
  );

  return (
    <ArtistTabsList
      known={known}
      head={head}
      context={context}
      entry={entry}
      yourAlbums={yourAlbums}
      integrated={integrated}
      shows={shows}
      stats={stats}
      target={mixedTarget}
      popularFooter={
        ytView === null || ytView.note === "loading" ? null : (
          <YtLookupFooter note={ytView.note === null ? null : ytArtistNote(ytView.note, strings)} />
        )
      }
    />
  );
}

/**
 * An artist (docs/spec.md › Artist page): their photo edge to edge with their name over its
 * foot, the count line with Follow, Play and Shuffle, then the tabs (Core's `artistTabItems`).
 * **Popular** (Songs with no Popular list) lists every song of the artist in the sort chosen for
 * artists, with Find in artist and the sort on one row at its top; **Discography** their
 * releases newest first, two covers to a row under pills for their kinds; **In Library**, while
 * the list mixes the Library's songs with streams, holds Your albums, then Your songs (Core's
 * `inLibraryFilter`) with Find and the sort; **About** holds the description, Shows, Stats and
 * Fans might also like. While YT Music is on and the page may go online
 * (`useYtOnlineAllowed`), the releases and every song YouTube Music
 * has of theirs that the Library lacks join the albums and songs by themselves, and Play,
 * Shuffle and taps play the mixed list; otherwise the page shows the Library alone. Opened from
 * a list that knows the artist, the head is there on the first frame and the rest follows once
 * read. The artist's Songs screen route opens this page too, on Popular. Scrolled past, the tabs
 * pin under Back, and a sideways swipe across the content changes tabs (`ArtistTabSwipe`).
 */
export default function ArtistScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const artistId = parseId(id);
  const detail = useArtist(artistId);
  useScreenContent(detail !== undefined);
  const known = useKnownRow("artist", artistId);
  const openedIntegrated = useOpenedIntegrated();
  const shown: Shown | null | undefined =
    detail === undefined
      ? known === undefined
        ? undefined
        : { artist: known, detail: undefined }
      : detail === null
        ? null
        : { artist: detail.artist, detail };
  return (
    <DetailFrame
      detail={shown}
      noun="artist"
      compactTitle={({ artist }) => artist.name}
      overlayHeader
      cover={({ artist }) => artist.artworkPath}
    >
      {(artist) => <ArtistContent shown={artist} openedIntegrated={openedIntegrated} />}
    </DetailFrame>
  );
}
