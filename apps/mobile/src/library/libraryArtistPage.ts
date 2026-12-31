import {
  artistAwards,
  artistSongOrder,
  sortSongs,
  type ArtistReleases,
  type RankedArtistSong,
  type YtArtistAlbum,
} from "@wave/core";
import type { ArtistDetail, ArtistRow, SongRow } from "@wave/client";
import { useEffect, useMemo } from "react";

import type { ArtistPageModel, ArtistPageQuiet, ArtistPageShown } from "@/catalog/ArtistPage";
import { useArtistShows } from "@/library/ArtistShows";
import {
  libraryCell,
  useArtistInLibrary,
  ytCell,
  type AlbumCell,
  type ArtistTabsKnown,
} from "@/library/ArtistTabsList";
import { useArtist } from "@/library/hooks";
import { useKnownRow, useOpenedIntegrated } from "@/library/routes";
import { useSongSort } from "@/library/songSort";
import { useScreenContent } from "@/lib/screenTiming";
import { useLocalisation } from "@/localisation/localisation";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { perfMark } from "@/perf/perf";
import { mixedTarget } from "@/playback/mixedItems";
import { useArtistKeptPage } from "@/ytmusic/artistKeptPage";
import { useArtistSongsFinder, useYtArtistSection } from "@/ytmusic/artistSection";
import { useHeldSongs, useSongsInPlace } from "@/ytmusic/songsInPlace";

/**
 * A row of the songs tab: the Library's song, or a song of the artist YouTube Music adds,
 * with its rank under Popular (`artistSongOrder`).
 */
export type LibraryArtistSong = RankedArtistSong<NativeYtSong, SongRow>;

/** What YouTube Music adds to the page once asked: the artist's releases and songs the Library lacks. */
interface YtAdditions {
  readonly albums: readonly YtArtistAlbum[];
  readonly singles: readonly YtArtistAlbum[];
  readonly songs: readonly NativeYtSong[];
}

const NO_ADDITIONS: YtAdditions = { albums: [], singles: [], songs: [] };

/** The Library artist the page shows: the artist, and their page once it is read. */
export interface LibraryArtistShown {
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

/**
 * Library artist [artistId] as far as it's known: from the list that opened it on the first
 * frame, then read (`useArtist`). Undefined while nothing is known; null once they left the Library.
 */
export const useLibraryArtist = (artistId: number): LibraryArtistShown | null | undefined => {
  const detail = useArtist(artistId);
  useScreenContent(detail !== undefined);
  const known = useKnownRow("artist", artistId);
  return detail === undefined
    ? known === undefined
      ? undefined
      : { artist: known, detail: undefined }
    : detail === null
      ? null
      : { artist: detail.artist, detail };
};

/** The page while nothing of the artist is known, or once they left the Library. */
export const libraryArtistWithout = (shown: null | undefined): ArtistPageModel =>
  ({ status: shown === null ? "gone" : "loading" }) as const;

/**
 * The Library's reader of the Artist page: the artist [shown] from the Library, their songs in
 * the sort chosen for artists (Popular first and the default), their albums and the ones they
 * appear on, and Stats. While YT Music is on and the page may go online (`useYtOnlineAllowed`),
 * the releases and every song YouTube Music has of theirs that the Library lacks join by
 * themselves, ranked under Popular by YouTube Music's list (`artistSongOrder`); otherwise the
 * page shows the Library alone. What YouTube Music couldn't answer leaves the quiet line with
 * Try Again.
 */
export const useLibraryArtistPage = (
  shown: LibraryArtistShown,
): ArtistPageShown<LibraryArtistSong> => {
  const { language } = useLocalisation();
  const openedIntegrated = useOpenedIntegrated();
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
  // Under Popular with the list known: the songs are ranked as listed.
  const ranked = sort.key === "popular" && yt.popular !== null;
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
  // The In Library tab's songs: the Library's among them.
  const inLibrary = useArtistInLibrary(orderedSongs);
  // Fans might also like and About, from the artist's YouTube Music page: looked up once the
  // page is read and the screen has settled, never before the songs and albums.
  const kept = useArtistKeptPage(detail.artist.name, loaded, yt);
  // About's Awards, in the app's language, and their source (Core's `artistAwards`).
  const awards = useMemo(() => artistAwards(kept.awards, language), [kept.awards, language]);
  const shows = useArtistShows(detail.artist.name);
  // The artist's releases by kind: the Library's albums with YouTube Music's it lacks after them,
  // its Singles & EPs the Library lacks, and the Library's albums the artist appears on.
  const releases = useMemo(
    (): ArtistReleases<AlbumCell> => ({
      albums: [
        ...detail.albums.map((album) => libraryCell(album)),
        ...additions.albums.map((album) => ytCell(album, "albums")),
      ],
      singles: additions.singles.map((album) => ytCell(album, "singles")),
      appearsOn: detail.appearsOn.map((album) => libraryCell(album, true)),
    }),
    [detail.albums, detail.appearsOn, additions],
  );
  const known = useMemo(
    (): ArtistTabsKnown<LibraryArtistSong> => ({
      songs: orderedSongs,
      unread: !loaded && detail.artist.trackCount > 0,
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
    [loaded, orderedSongs, yt.popular, ytLoading, kept, awards, inLibrary, detail, releases],
  );
  // In Library's shelf: the artist's albums in the Library.
  const yourAlbums = useMemo(
    () => detail.albums.map((album) => libraryCell(album)),
    [detail.albums],
  );
  const context = useMemo(
    () => ({ kind: "artist", id: String(detail.artist.id) }) as const,
    [detail.artist.id],
  );
  const stats = useMemo(
    () => (loaded ? { artistId: detail.artist.id, songs: detail.songs } : null),
    [loaded, detail.artist.id, detail.songs],
  );
  const { retry } = yt;
  const quiet = useMemo(
    (): ArtistPageQuiet | null =>
      ytView === null || ytView.note === "loading"
        ? null
        : { note: ytView.note, retry: ytView.retry ? retry : null },
    [ytView, retry],
  );
  // The push's response in the release runner's push-artist scenario: the read page on screen.
  useEffect(() => {
    if (!loaded) return;
    const frame = requestAnimationFrame(() => perfMark("artist.page", "songs"));
    return () => cancelAnimationFrame(frame);
  }, [loaded]);

  return {
    status: "shown",
    name: detail.artist.name,
    follow: detail.artist,
    hero: detail.artist,
    heroLoading: false,
    reading: !loaded,
    cover: detail.artist.artworkPath,
    playable: loaded,
    known,
    context,
    yourAlbums,
    integrated,
    shows,
    stats,
    target: mixedTarget,
    sortable: true,
    ranked,
    quiet,
  };
};
