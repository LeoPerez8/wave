import {
  artistAwards,
  ytArtistPageRanks,
  type ArtistReleases,
  type DiscoverSong,
  type YtArtistRelease,
  type YtArtistShelf,
} from "@wave/core";
import type { AlbumRow, SongRow } from "@wave/client";
import { useMemo } from "react";

import type { ArtistPageQuiet, ArtistPageShown } from "@/catalog/ArtistPage";
import { useArtistShows } from "@/library/ArtistShows";
import { ytArtistReleaseCard } from "@/library/discographyCardDetail";
import {
  libraryCell,
  useArtistInLibrary,
  type AlbumCell,
  type ArtistTabsKnown,
} from "@/library/ArtistTabsList";
import { useScreenContent } from "@/lib/screenTiming";
import { useLocalisation } from "@/localisation/localisation";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { artistSelectionTarget } from "@/playback/mixedItems";
import { useYtArtistAwards } from "@/ytmusic/artistKeptPage";
import { useYtArtistPage } from "@/ytmusic/artistPage";
import { useOpenedArtistCover } from "@/ytmusic/routes";

/** A song of the page, ranked by its place in YouTube Music's list (Core's `ytArtistPageRanks`). */
export type YtArtistSong = DiscoverSong<NativeYtSong, SongRow> & { readonly popularRank: number };

const NO_SONGS: readonly DiscoverSong<NativeYtSong, SongRow>[] = [];
const NO_SHELVES: readonly YtArtistShelf<AlbumRow>[] = [];

/** A release as a cover: keep YT Music's shelf and kind even when its card opens a Library album. */
const releaseCell = (
  release: YtArtistRelease<AlbumRow>,
  shelf: "albums" | "singles",
): AlbumCell => {
  return ytArtistReleaseCard(release.album, shelf, release.library);
};

/** The covers of the page's [kind] shelf, newest first as the page has them. */
const shelfCells = (
  shelves: readonly YtArtistShelf<AlbumRow>[],
  kind: YtArtistShelf<AlbumRow>["kind"],
): AlbumCell[] =>
  shelves
    .find((shelf) => shelf.kind === kind)
    ?.releases.map((release) => releaseCell(release, kind)) ?? [];

/**
 * YouTube Music's reader of the Artist page: the artist [browseId] (or, with none, the one an
 * Artists search finds for [knownName]), read as it opens and saved for a week (`useYtArtistPage`).
 * Their songs are YouTube Music's list read whole, in its order and ranked so (the Library's
 * play its files, the rest stream), with no sort; their Albums and Singles & EPs, a release the
 * Library has as its album; About's Awards looked up and kept with the page; no Stats. Offline
 * or failing, the quiet line with Try Again; with YT Music off, it says so.
 */
export const useYtArtistPageModel = (
  browseId: string | null,
  knownName: string | null,
  offline: boolean,
): ArtistPageShown<YtArtistSong> => {
  useScreenContent(true);
  const { language } = useLocalisation();
  const page = useYtArtistPage(browseId, knownName, offline);
  const { view, similar, retry, name, contextId, savedKey, read } = page;
  const cover = useOpenedArtistCover(browseId);
  // Until the artist's page is in, skeletons hold its place (the view waits on the Library first).
  const loading = view === null || view.note === "loading";
  const songs = useMemo(
    (): readonly YtArtistSong[] => ytArtistPageRanks(view?.songs ?? NO_SONGS),
    [view],
  );
  // In Library, while some of the songs are the Library's.
  const inLibrary = useArtistInLibrary(songs);
  const shelves = view?.shelves ?? NO_SHELVES;
  // Discography: their Albums and Singles & EPs, a release the Library has as its album.
  const releases = useMemo(
    (): ArtistReleases<AlbumCell> => ({
      albums: shelfCells(shelves, "albums"),
      singles: shelfCells(shelves, "singles"),
      appearsOn: [],
    }),
    [shelves],
  );
  // In Library's Your albums: the releases the Library has.
  const yourAlbums = useMemo(
    () =>
      shelves.flatMap((shelf) =>
        shelf.releases.flatMap(({ library }) => (library === null ? [] : [libraryCell(library)])),
      ),
    [shelves],
  );
  const shows = useArtistShows(name ?? "");
  // About's Awards from Wikipedia or Wikidata, kept with the page, in the app's language (`artistAwards`).
  const wins = useYtArtistAwards(savedKey, name ?? "", read);
  const awards = useMemo(() => artistAwards(wins, language), [wins, language]);
  const known = useMemo(
    (): ArtistTabsKnown<YtArtistSong> => ({
      songs,
      // The page's songs are YouTube Music's list itself once it's read.
      popularKnown: view !== null && view.note === null,
      settled: !loading,
      about: view?.about ?? null,
      similar,
      awards,
      // A YouTube Music artist has no Stats: nothing of theirs was played from the Library.
      stats: false,
      inLibrary,
      libraryAlbums: yourAlbums.length > 0,
      releases,
    }),
    [songs, view, loading, similar, awards, inLibrary, yourAlbums.length, releases],
  );
  const context = useMemo(() => ({ kind: "ytArtist", id: contextId }) as const, [contextId]);
  // The page's own image once it's read, else the cover the tapped tile drew.
  const imageUrl = view?.artworkUrl ?? cover;
  const hero = useMemo(
    () => ({ name: name ?? "", thumbPath: null, artworkPath: null, imageUrl }),
    [name, imageUrl],
  );
  const follow = useMemo(
    () => (name === null ? null : { name, ytBrowseId: page.browseId }),
    [name, page.browseId],
  );
  const quiet = useMemo(
    (): ArtistPageQuiet | null =>
      view === null || view.note === "loading"
        ? null
        : { note: view.note, retry: view.retry ? retry : null },
    [view, retry],
  );
  return {
    status: "shown",
    name: name ?? knownName ?? "",
    follow,
    hero,
    heroLoading: loading,
    // The page-top gradient takes the playing song's colours.
    cover: undefined,
    playable: true,
    known,
    context,
    yourAlbums,
    // A release the Library has opens integrated, as the page always is.
    integrated: true,
    shows,
    stats: null,
    target: artistSelectionTarget,
    // Its songs are YouTube Music's list itself, in its order: Find alone, no sort.
    sortable: false,
    ranked: true,
    quiet,
  };
};
