import {
  longListBurstPace,
  type CollectionKind,
  type FavoriteEntry,
  type FavoritePlays,
  type LibraryQueryTraits,
  type LibraryReads,
  type MissingTrack,
  type MenuSoundGaps,
} from "@wave/core";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";

import { WaveNative } from "@/native/waveNative";
import { homeContent, type HomeContent } from "@/home/homeOpening";
import { useSightedSelector, useSightedStore } from "@/lib/screenSight";
import { librarySongsOf } from "@/playback/playlistMenuReads";
import { createAllFilesAccess, type AllFilesAccessState } from "./allFilesAccess";

import type { LibraryCounts } from "@wave/client/db/counts";
import type { LinkRows } from "@wave/client/db/links";
import type { AlbumSongCount } from "@wave/client/db/songOrder";
import type { HomePlays, HomeSections } from "@wave/client/db/playHistory";
import { scanState, type ScanState } from "./LibraryScan";
import { scanBannerScan } from "./scanBanner";
import { homeReads } from "./homeReads";
import { LibraryStore, type LibraryStoreError } from "./LibraryStore";
import {
  type AlbumDetail,
  type AlbumRow,
  type ArtistDetail,
  type ArtistRow,
  type FavoriteRow,
  type GenreRow,
  type PlaylistDetail,
  type PlaylistEntryRow,
  type PlaylistRow,
  type ScanRootSummary,
  type SongRow,
} from "@wave/client";
import { knownPlaylists, listPlaylistsRemembered } from "./playlists";
import { appRuntime } from "./runtime";
import {
  albumRowInMemory,
  artistRowInMemory,
  useMemoryAlbum,
  useMemoryAlbumRow,
  useMemoryArtist,
  useMemoryArtistRow,
} from "./libraryMemory";
import {
  keepRecentlyOpened,
  libraryQuery,
  libraryQueryResult,
  useLibraryQuery,
  type LibraryQuery,
} from "./sharedQueries";

export { libraryQuery, useLibraryQuery } from "./sharedQueries";

const scanStatusNow = (): ScanState["status"] => scanState.get().status;

/**
 * Whether a scan runs, ended or failed, without its progress: a scan's
 * progress re-renders only the banner (`useScanProgress`). A screen out of
 * sight doesn't follow it.
 */
export const useScanStatus = (): ScanState["status"] =>
  useSightedStore(scanState.subscribe, scanStatusNow);

/**
 * The scan's progress while the banner shows it, else null (`scanBannerScan`), for
 * `ScanProgressBanner` alone; everything else reads `useScanStatus`.
 */
export const useScanProgress = (): ScanState | null =>
  useSightedSelector(scanState, scanBannerScan);

/**
 * Whether Wave holds all-files access. Re-checked whenever the app comes back
 * to the foreground, which is how a grant from system settings is noticed.
 */
export const useAllFilesAccess = (): AllFilesAccessState & {
  readonly request: () => Promise<void>;
} => {
  const [access] = useState(() =>
    createAllFilesAccess({
      hasAccess: () => WaveNative.hasAllFilesAccess(),
      openSettings: () => WaveNative.requestAllFilesAccess(),
    }),
  );
  const state = useSyncExternalStore(access.subscribe, access.get);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (appState) => {
      if (appState === "active") access.recheck();
    });
    // Also cover a grant between initial render and listener attachment.
    access.recheck();
    return () => subscription.remove();
  }, [access]);

  return { ...state, request: access.request };
};

/** A query over the tracks and what derives from them (albums, artists, genres, counts). */
const TRACKS: LibraryReads = { tracks: true };

/** Declares a store read as a shared query. */
const storeQuery = <A>(
  key: string,
  reads: LibraryReads,
  read: (store: LibraryStore["Service"]) => Effect.Effect<A, LibraryStoreError>,
  traits?: LibraryQueryTraits<A>,
): LibraryQuery<A> =>
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  libraryQuery(key, reads, LibraryStore.use(read), traits);

/** Home's short results: read again unchanged, they draw nothing again (#2705). */
const KEEPS_SAME = { keepsSame: true } as const;

export const useMissingMenuSound = (ids: number[], videos: string[], playlists: number[]) => {
  const key = JSON.stringify([ids, videos, playlists]);
  const query = useMemo(() => {
    const args = JSON.parse(key) as [number[], string[], number[]];
    return args.some((rows) => rows.length)
      ? storeQuery(`missingMenuSound:${key}`, TRACKS, (store) => store.missingMenuSound(...args))
      : null;
  }, [key]);
  return useLibraryQuery(query, false);
};

/** One off-thread read for a native playlist, shared across repeated songs and holds. */
export const useMenuSoundGaps = (
  items: readonly PlaylistEntryRow[],
  enabled: boolean,
): MenuSoundGaps => {
  const query = useMemo(() => {
    if (!enabled) return null;
    const ids: number[] = [];
    const videos: string[] = [];
    for (const item of items) {
      if (item.source === "library") ids.push(item.track.id);
      if (item.source === "stream") videos.push(item.song.videoId);
    }
    if (!ids.length && !videos.length) return null;
    return storeQuery(
      "menuSoundGaps:" + JSON.stringify([ids, videos]),
      { tracks: true, sound: true },
      (store) => store.menuSoundGaps(ids, videos),
    );
  }, [items, enabled]);
  const gaps = useLibraryQuery(query, null);
  return useMemo(() => ({ ids: new Set(gaps?.ids), videos: new Set(gaps?.videos) }), [gaps]);
};

const listMissingSongs = storeQuery("missingSongs", TRACKS, (store) => store.missingSongs());
const NO_MISSING_SONGS: readonly MissingTrack[] = [];

/** The missing songs, by title: the Wave account's songs with no file on this phone. */
export const useMissingSongs = (): readonly MissingTrack[] =>
  useLibraryQuery(listMissingSongs, NO_MISSING_SONGS);

/** The missing songs, or null until they're first read: none read isn't none missing. */
export const useLoadedMissingSongs = (): readonly MissingTrack[] | null =>
  useLibraryQuery<readonly MissingTrack[] | null>(listMissingSongs, null);

const NO_ALBUMS_MISSING_SONGS: readonly (readonly number[])[] = [];

/**
 * Each album of [albumIds]'s missing songs, as Track ids in album order; none
 * until they're read (other albums' answer is never passed off as theirs).
 * No albums ask the Library nothing.
 */
export const useAlbumsMissingSongs = (
  albumIds: readonly number[],
): readonly (readonly number[])[] =>
  useAlbumsRead(
    "albumsMissingSongs",
    albumIds,
    (store, ids) => store.albumsMissingSongs(ids),
    NO_ALBUMS_MISSING_SONGS,
  );

/**
 * A read of [albumIds] named [name], [none] until it answers; no albums ask nothing. Keyed by
 * the ids, not the array: the same albums in a new array ask nothing again.
 */
const useAlbumsRead = <A>(
  name: string,
  albumIds: readonly number[],
  read: (
    store: LibraryStore["Service"],
    ids: readonly number[],
  ) => Effect.Effect<A, LibraryStoreError>,
  none: A,
): A => {
  const key = albumIds.join(",");
  const query = useMemo(() => {
    if (key === "") return null;
    const ids = key.split(",").map(Number);
    return storeQuery(`${name}:${key}`, TRACKS, (store) => read(store, ids));
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- [name] and [read] are fixed per caller.
  }, [key]);
  return useLibraryQuery(query, none);
};

const NO_ALBUM_SONG_COUNTS: ReadonlyMap<number, AlbumSongCount> = new Map();

/**
 * Each Library album of [albumIds]' song count, and its song when it holds
 * one (Home's one-song albums, #1637); none until read. No albums ask the
 * Library nothing.
 */
export const useAlbumSongCounts = (
  albumIds: readonly number[],
): ReadonlyMap<number, AlbumSongCount> =>
  useAlbumsRead(
    "albumSongCounts",
    albumIds,
    (store, ids) => store.albumSongCounts(ids),
    NO_ALBUM_SONG_COUNTS,
  );

/** A collection whose Library songs a menu reads (`useCollectionSongs`). */
type SongsCollection = CollectionKind;

/** One of them: a kind's item, or every genre of a genre family ([genreIds], #2856). */
export type CollectionOfSongs =
  | { readonly kind: SongsCollection; readonly id: number }
  | { readonly kind: "genre"; readonly genreIds: readonly number[] };

const COLLECTION_SONGS: {
  readonly [K in SongsCollection]: (
    store: LibraryStore["Service"],
    id: number,
  ) => Effect.Effect<readonly SongRow[], LibraryStoreError>;
} = {
  album: (store, id) => store.getAlbum(id).pipe(Effect.map((album) => album?.tracks ?? [])),
  artist: (store, id) => store.getArtist(id).pipe(Effect.map((artist) => artist?.songs ?? [])),
  genre: (store, id) => store.getGenre(id).pipe(Effect.map((genre) => genre?.songs ?? [])),
  // Its Library songs only: a YT Music or unsearched entry has no file.
  playlist: (store, id) =>
    store.getPlaylist(id).pipe(Effect.map((playlist) => librarySongsOf(playlist?.items ?? []))),
};

/**
 * The Library songs of [collection] (missing songs included), or undefined
 * until read; null asks nothing. A menu reads them to tell whether any lacks
 * what Fix Song fills in.
 */
export const useCollectionSongs = (
  collection: CollectionOfSongs | null,
): readonly SongRow[] | undefined => {
  const kind = collection?.kind;
  const id = collection !== null && "id" in collection ? collection.id : undefined;
  const genres =
    collection !== null && "genreIds" in collection ? collection.genreIds.join() : undefined;
  const query = useMemo(
    () =>
      genres !== undefined
        ? collectionSongsQuery({ kind: "genre", genreIds: genres.split(",").map(Number) })
        : kind === undefined || id === undefined
          ? null
          : collectionSongsQuery({ kind, id }),
    [kind, id, genres],
  );
  return useLibraryQuery<readonly SongRow[] | undefined>(query, undefined);
};

const collectionSongsQuery = (collection: CollectionOfSongs) => {
  if ("genreIds" in collection) {
    const { genreIds } = collection;
    return storeQuery(`collectionSongs:genre:${genreIds.join()}`, TRACKS, (store) =>
      store.genreSongs(genreIds),
    );
  }
  const { kind, id } = collection;
  return storeQuery(
    `collectionSongs:${kind}:${id}`,
    kind === "playlist" ? { playlists: [id], tracks: true } : TRACKS,
    (store) => COLLECTION_SONGS[kind](store, id),
  );
};

/**
 * The Library songs of [collection], read once: what a menu
 * reads before it opens, so Fix Songs doesn't join it under a finger.
 */
export const readCollectionSongs = (collection: CollectionOfSongs): Promise<readonly SongRow[]> =>
  appRuntime.runPromise(collectionSongsQuery(collection).read);

const listSongs = storeQuery("songs", TRACKS, (store) => store.listSongs);

/** What the Library entries count: songs, playlists and Favorites. */
const COUNTED: LibraryReads = { tracks: true, playlists: true, favorites: true };

const countLibrary = storeQuery(
  "libraryCounts",
  COUNTED,
  (store) => store.countLibrary,
  KEEPS_SAME,
);

/**
 * How many items each Library entry holds, or undefined before the first count
 * arrives. Re-counted as soon as a playlist is edited or a star is saved.
 */
export const useLibraryCounts = (): LibraryCounts | undefined =>
  useLibraryQuery<LibraryCounts | undefined>(countLibrary, undefined);

const listRoots = storeQuery(
  "scanRoots",
  { folders: true, tracks: true },
  (store) => store.listRoots,
);

const NO_ROOTS: readonly ScanRootSummary[] = [];

/** The music folders Wave indexes, with their song counts. */
export const useScanRoots = (): readonly ScanRootSummary[] => useLibraryQuery(listRoots, NO_ROOTS);

/** Null while the roots load; an empty answer must not stand in for pending content. */
export const useLoadedScanRoots = (): readonly ScanRootSummary[] | null =>
  useLibraryQuery<readonly ScanRootSummary[] | null>(listRoots, null);

const listAlbums = storeQuery("albums", TRACKS, (store) => store.listAlbums);
const listArtists = storeQuery("artists", TRACKS, (store) => store.listArtists);
const listGenres = storeQuery("genres", TRACKS, (store) => store.listGenres);

const NO_ALBUMS: readonly AlbumRow[] = [];
const NO_ARTISTS: readonly ArtistRow[] = [];
const NO_GENRES: readonly GenreRow[] = [];

export const useAlbums = (active = true): readonly AlbumRow[] =>
  useLibraryQuery(active ? listAlbums : null, NO_ALBUMS);
/** The Library's albums, or null until they're first read. */
export const useLoadedAlbums = (active = true): readonly AlbumRow[] | null =>
  useLibraryQuery<readonly AlbumRow[] | null>(active ? listAlbums : null, null);
export const useArtists = (active = true): readonly ArtistRow[] =>
  useLibraryQuery(active ? listArtists : null, NO_ARTISTS);
/** The Library's artists, or null until they're first read: none read isn't none in the Library. */
export const useLoadedArtists = (active = true): readonly ArtistRow[] | null =>
  useLibraryQuery<readonly ArtistRow[] | null>(active ? listArtists : null, null);
export const useGenres = (): readonly GenreRow[] => useLibraryQuery(listGenres, NO_GENRES);

/**
 * A detail screen's data: `undefined` while loading, `null` once the item is
 * gone from the library (removed folder, deleted files).
 */
const useDetail = <A>(
  kind: string,
  id: number,
  get: (store: LibraryStore["Service"], id: number) => Effect.Effect<A | null, LibraryStoreError>,
  /** The page from memory (`libraryMemory.ts`): while there is one, the Library isn't asked. */
  inMemory?: A,
): A | null | undefined => {
  const query = useMemo(
    () => storeQuery(`${kind}:${id}`, TRACKS, (store) => get(store, id)),
    [kind, get, id],
  );
  const read = useLibraryQuery<A | null | undefined>(
    inMemory === undefined ? query : null,
    undefined,
  );
  return inMemory ?? read;
};

const getAlbum = (store: LibraryStore["Service"], id: number) => store.getAlbum(id);
const getArtist = (store: LibraryStore["Service"], id: number) => store.getArtist(id);

const NO_LINKS: LinkRows = { album: null, artist: null };

/**
 * The album and artist rows behind links to them (Go to Album / Artist, Now
 * Playing, an album's artist), read ahead of a tap so `openAlbum` /
 * `openArtist` can hand them to the screen for its first frame. Null until
 * read (or for an id not asked for). One targeted read per id: no
 * library-wide count.
 */
export const useLinkRows = (
  albumId: number | undefined,
  artistId: number | undefined,
  active = true,
): LinkRows => {
  const query = useMemo(() => linkRowsQuery(albumId, artistId), [albumId, artistId]);
  // From memory when its pages hold both (#1352): a link draws without a read.
  const album = useMemoryAlbumRow(albumId);
  const artist = useMemoryArtistRow(artistId);
  const known =
    (albumId === undefined || album !== undefined) &&
    (artistId === undefined || artist !== undefined);
  const read = useLibraryQuery(active && !known ? query : null, NO_LINKS);
  return useMemo(
    () => (known ? { album: album ?? null, artist: artist ?? null } : read),
    [known, album, artist, read],
  );
};

const linkRowsQuery = (albumId: number | undefined, artistId: number | undefined) =>
  storeQuery(`linkRows:${albumId}:${artistId}`, TRACKS, (store) =>
    store.linkRows({ albumId, artistId }),
  );

/**
 * `useLinkRows` read once, followed by nothing: for a menu that works out its entries as it
 * opens (#1643). Memory answers at once when its pages hold both rows; else the read starts
 * now, and the result says what it has read by the time a Go to entry is tapped.
 */
export const linkRowsAhead = (
  albumId: number | undefined,
  artistId: number | undefined,
): (() => LinkRows) => {
  if (albumId === undefined && artistId === undefined) return () => NO_LINKS;
  const album = albumId === undefined ? undefined : albumRowInMemory(albumId);
  const artist = artistId === undefined ? undefined : artistRowInMemory(artistId);
  if (
    (albumId === undefined || album !== undefined) &&
    (artistId === undefined || artist !== undefined)
  ) {
    const known: LinkRows = { album: album ?? null, artist: artist ?? null };
    return () => known;
  }
  let read = NO_LINKS;
  void libraryQueryResult(linkRowsQuery(albumId, artistId))
    .then((rows) => {
      if (rows !== undefined) read = rows;
    })
    .catch(() => {});
  return () => read;
};

/** An album's page: from memory once Search's index holds the Library's lists (#1352). */
export const useAlbum = (id: number): AlbumDetail | null | undefined =>
  useDetail("album", id, getAlbum, useMemoryAlbum(id));
/** An artist's page: from memory once Search's index holds the Library's lists (#1352). */
export const useArtist = (id: number): ArtistDetail | null | undefined =>
  useDetail("artist", id, getArtist, useMemoryArtist(id));

const listExcludedFolders = storeQuery(
  "excludedFolders",
  { folders: true },
  (store) => store.excludedFolders,
);

/** Null until the exclusions load, distinct from a library with nothing excluded. */
export const useLoadedExcludedFolders = (): readonly string[] | null =>
  useLibraryQuery<readonly string[] | null>(listExcludedFolders, null);

/** Playlists show their songs' titles, lengths and covers, and link YT Music entries on scans. */
const PLAYLISTS: LibraryReads = { playlists: true, tracks: true };

const listPlaylists = libraryQuery("playlists", PLAYLISTS, listPlaylistsRemembered);

const NO_PLAYLISTS: readonly PlaylistRow[] = [];

/**
 * Library › Playlists, refreshed as soon as a playlist is edited. Starts from
 * the remembered list when it is up to date, so a card listing them opens full.
 */
export const usePlaylists = (): readonly PlaylistRow[] =>
  useLibraryQuery(listPlaylists, knownPlaylists() ?? NO_PLAYLISTS);

/**
 * The Library's lists as shared queries, for what reads them as they are
 * (Search's index): the same reads as the Library's tabs, so a screen showing
 * one shares it.
 */
export const libraryListQueries = {
  songs: listSongs,
  albums: listAlbums,
  artists: listArtists,
  genres: listGenres,
  playlists: listPlaylists,
} as const;

const playlistTracks = new WeakMap<PlaylistDetail, ReadonlySet<number>>();

/** Whether the playlist as read holds the Library song [trackId] (kept per read). */
const playlistHoldsTrack = (detail: PlaylistDetail | null, trackId: number): boolean => {
  if (detail === null) return false;
  let tracks = playlistTracks.get(detail);
  if (tracks === undefined) {
    tracks = new Set(
      detail.items.flatMap((entry) => (entry.source === "library" ? [entry.track.id] : [])),
    );
    playlistTracks.set(detail, tracks);
  }
  return tracks.has(trackId);
};

/**
 * A playlist screen's data (see `useDetail`), refreshed as soon as it is edited.
 * A scan's batch of songs it doesn't hold leaves it as read (#842): reading it
 * costs, and showing a long one far more.
 */
export const usePlaylist = (id: number): PlaylistDetail | null | undefined => {
  const query = useMemo(() => playlistQuery(id), [id]);
  // Kept for a quick return among the screens opened last (#1352).
  useEffect(() => keepRecentlyOpened(query), [query]);
  return useLibraryQuery<PlaylistDetail | null | undefined>(query, undefined);
};

/** Playlist [id]'s screen's query (`usePlaylist`), which `readyScreens.ts` keeps ahead too. */
export const playlistQuery = (id: number): LibraryQuery<PlaylistDetail | null> =>
  libraryQuery<PlaylistDetail | null>(
    `playlist:${id}`,
    { playlists: [id], tracks: true },
    // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
    LibraryStore.use((store) => store.getPlaylist(id)),
    {
      holdsTrack: playlistHoldsTrack,
      burstPace: (detail) => longListBurstPace(detail?.items.length ?? 0),
    },
  );

/** Library › Favorites' query: re-read when a star or a song changes. */
export const favoriteEntriesQuery = storeQuery(
  "favorites",
  { favorites: true, tracks: true },
  (store) => store.listFavoriteEntries,
);

/**
 * Library › Favorites: the Library's starred songs and the favorites without
 * a file in one list, most recently starred first; undefined while it loads,
 * or while not [active] (nothing is read then).
 */
export const useFavoriteEntries = (
  active = true,
): readonly FavoriteEntry<FavoriteRow>[] | undefined =>
  useLibraryQuery<readonly FavoriteEntry<FavoriteRow>[] | undefined>(
    active ? favoriteEntriesQuery : null,
    undefined,
  );

/**
 * When each favorite last played, for Favorites' Last played: re-read after each play, and
 * only while that sort is chosen. The store keeps the history's part (`favoritePlays`), so it
 * reads the history again only after a counted play ended or plays came in.
 */
export const favoritePlaysQuery = storeQuery(
  "favoritePlays",
  { plays: true, tracks: true },
  (store) => store.favoritePlays,
);

/** The store's last `favoritePlays`, without waiting: undefined before the app's services are up. */
const keptFavoritePlays = (): FavoritePlays | undefined => {
  const services = appRuntime.cachedContext;
  return services === undefined
    ? undefined
    : Context.get(services, LibraryStore).keptFavoritePlays();
};

/**
 * Favorites' plays (`favoritePlaysQuery`); undefined while not [active]. Until the read
 * answers, the store's last result stands (`keptFavoritePlays`), so Favorites opens in the
 * last known order at once (#2406); undefined only before the first read of the session.
 */
export const useFavoritePlays = (active: boolean): FavoritePlays | undefined => {
  const kept = useMemo(() => (active ? keptFavoritePlays() : undefined), [active]);
  return useLibraryQuery<FavoritePlays | undefined>(active ? favoritePlaysQuery : null, kept);
};

// Home's sections by what they read, so a play doesn't re-read Recently Added
// or Favorites, and a star doesn't re-read what plays change.
const readHomeAdded = storeQuery(
  homeReads.added.key,
  homeReads.added.reads,
  homeReads.added.read,
  KEEPS_SAME,
);
const readHomePlays = storeQuery<HomePlays | undefined>(
  homeReads.plays.key,
  homeReads.plays.reads,
  homeReads.plays.read,
  KEEPS_SAME,
);
const readHomeFavorites = storeQuery(
  homeReads.favorites.key,
  homeReads.favorites.reads,
  homeReads.favorites.read,
  KEEPS_SAME,
);

/**
 * Home's independently answered slices; missing properties are still loading. Each part is re-read
 * only for what changes it: songs added or removed, stars (at once), plays
 * (at most every 1.5 s while Home is in sight; plays while it's hidden are
 * read once when it comes back). Home and Library's shelf share the reads.
 */
export const useHomeContent = (): HomeContent => {
  const added = useLibraryQuery<Pick<HomeSections, "recentlyAdded"> | undefined>(
    readHomeAdded,
    undefined,
  );
  const plays = useLibraryQuery(readHomePlays, undefined);
  const favorites = useLibraryQuery<Pick<HomeSections, "favorites"> | undefined>(
    readHomeFavorites,
    undefined,
  );
  return useMemo(() => homeContent(added, plays, favorites), [added, plays, favorites]);
};

/** Complete snapshot for callers that need all lists (the Library's shelf). */
export const useHome = (): HomeSections | undefined => {
  const home = useHomeContent();
  return home.recentlyAdded === undefined ||
    home.recentlyPlayed === undefined ||
    home.mostPlayed === undefined ||
    home.favorites === undefined
    ? undefined
    : (home as HomeSections);
};

export const readListeningSums = storeQuery(
  "listeningSums",
  { tracks: true, plays: true },
  (store) => store.listeningSums,
  KEEPS_SAME,
);

export const usePlaylistGraveyard = (id: number) => {
  const query = useMemo(
    () =>
      libraryQuery(
        `playlist-graveyard:${id}`,
        { playlists: [id], tracks: true },
        // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
        LibraryStore.use((store) => store.playlistGraveyard(id)),
      ),
    [id],
  );
  // Kept for a quick return among the screens opened last (#1352).
  useEffect(() => keepRecentlyOpened(query), [query]);
  return useLibraryQuery(query, undefined);
};

export const usePlaylistTimeline = (id: number) => {
  const query = useMemo(
    () =>
      libraryQuery(
        `playlist-timeline:${id}`,
        { playlists: [id], tracks: true },
        // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
        LibraryStore.use((store) => store.playlistTimeline(id)),
      ),
    [id],
  );
  return useLibraryQuery(query, undefined);
};

export const useCurrentPlaylistTimelineSongs = (id: number) => {
  const query = useMemo(
    () =>
      libraryQuery(
        `playlist-timeline-current:${id}`,
        { playlists: [id], tracks: true },
        // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
        LibraryStore.use((store) => store.currentPlaylistTimelineSongs(id)),
      ),
    [id],
  );
  return useLibraryQuery(query, undefined);
};

export const usePlaylistTimelineVersions = (id: number) => {
  const query = useMemo(
    () =>
      libraryQuery(
        `playlist-timeline-versions:${id}`,
        { playlists: [id], tracks: true },
        // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
        LibraryStore.use((store) => store.playlistTimelineVersions(id)),
      ),
    [id],
  );
  return useLibraryQuery(query, undefined);
};

export const usePlaylistTimelineVersionEntries = (
  id: number,
  actionId: string,
  side: "before" | "after",
) => {
  const query = useMemo(
    () =>
      libraryQuery(
        `playlist-timeline-version-entries:${id}:${actionId}:${side}`,
        { playlists: [id], tracks: true },
        // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
        LibraryStore.use((store) => store.playlistTimelineVersionEntries(id, actionId, side)),
      ),
    [id, actionId, side],
  );
  return useLibraryQuery(query, undefined);
};

export const useHiddenPlaylistTimelineActions = (id: number, accountId: string | null) => {
  const query = useMemo(
    () =>
      libraryQuery(
        `playlist-timeline-hidden:${id}:${accountId ?? "signed-out"}`,
        { playlists: [id] },
        // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
        LibraryStore.use((store) =>
          accountId === null
            ? Effect.succeed([])
            : store.hiddenPlaylistTimelineActions(id, accountId),
        ),
      ),
    [id, accountId],
  );
  return useLibraryQuery(query, undefined);
};

/**
 * What the Library's pages and Settings › Library open on, kept in memory from
 * startup (`readyScreens.ts`, #1352): each is one list or count, the same
 * query its screen shows.
 */
export const readyLibraryQueries: readonly LibraryQuery<unknown>[] = [
  countLibrary,
  listPlaylists,
  favoriteEntriesQuery,
  listAlbums,
  listArtists,
  listGenres,
  listMissingSongs,
  listRoots,
  listExcludedFolders,
  // The Library's shelf shows Home's sections from Home's reads (#1353 keeps Home's own).
  readHomeAdded,
  readHomePlays,
  readHomeFavorites,
  // Home's Stats facts (#1353).
  readListeningSums,
] as readonly LibraryQuery<unknown>[];
