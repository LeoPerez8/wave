import * as Effect from "effect/Effect";

import { LibraryStore, type LibraryStoreError } from "./LibraryStore";
import { type PlaylistEntryRow, type SongRow } from "@wave/client";
import { appRuntime } from "./runtime";
import { sortedForKind } from "./songSort";

type Store = LibraryStore["Service"];
type Query<A> = (store: Store) => Effect.Effect<A, LibraryStoreError>;

// oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
const run = <A>(query: Query<A>): Promise<A> => appRuntime.runPromise(LibraryStore.use(query));

/** The Library songs among a playlist's entries, in playlist order. */
const playlistLibrarySongs = (entries: readonly PlaylistEntryRow[]): SongRow[] =>
  entries.flatMap((entry) => (entry.source === "library" ? [entry.track] : []));

/**
 * A playlist's entries in playlist order: its Library songs and its YT Music
 * songs, streamed (none once it's gone).
 */
export const playlistEntries = (id: number): Promise<readonly PlaylistEntryRow[]> =>
  run((store) => store.getPlaylist(id)).then((detail) => detail?.items ?? []);

/** The full rows of the Library songs [ids], missing songs included, in that order; ids gone left out. */
export const songsWithIds = (ids: readonly number[]): Promise<readonly SongRow[]> =>
  run((store) => store.songsWithIds(ids));

/** One item's songs, as its own screen lists them; none once it's gone. */
const songsOf =
  <D>(
    detail: (store: Store, id: number) => Effect.Effect<D | null, LibraryStoreError>,
    songs: (detail: D) => readonly SongRow[],
  ) =>
  (id: number): Promise<readonly SongRow[]> =>
    run((store) =>
      detail(store, id).pipe(Effect.map((found) => (found === null ? [] : songs(found)))),
    );

/** Each kind's songs: artists' in the sort chosen for their kind. */
const collections = {
  albums: songsOf(
    (store, id) => store.getAlbum(id),
    (album) => album.tracks,
  ),
  artists: songsOf(
    (store, id) => store.getArtist(id),
    (artist) => sortedForKind("artist", artist.songs),
  ),
  playlists: songsOf(
    (store, id) => store.getPlaylist(id),
    // Its Library songs; a playlist's own menu also takes its YT Music entries (`playlistEntries`).
    (playlist) => playlistLibrarySongs(playlist.items),
  ),
};

/** The songs of the genres [ids], each once, in the sort chosen for genres. */
export const genreSongs = (ids: readonly number[]): Promise<readonly SongRow[]> =>
  run((store) => store.genreSongs(ids)).then((songs) => sortedForKind("genre", songs));

/**
 * The ids of one album's, artist's or genre's songs, the same songs as `itemSongs`, in no order:
 * what Add to Playlist's marks check without reading the songs' rows (#2415).
 */
export const collectionSongIds = (
  kind: "album" | "artist" | "genre",
  id: number,
): Promise<readonly number[]> => run((store) => store.collectionSongIds(kind, id));

/** One album's, artist's or playlist's songs, as its own screen lists them. */
export const itemSongs = (
  section: keyof typeof collections,
  id: number,
): Promise<readonly SongRow[]> => collections[section](id);
