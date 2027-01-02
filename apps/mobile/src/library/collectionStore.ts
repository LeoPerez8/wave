import {
  listGenres,
  listArtistsSync,
  getGenreSync,
  albumsByIds,
} from "@wave/client/db/libraryQueries";
import type {
  AlbumDetail,
  AlbumRow,
  ArtistDetail,
  ArtistRow,
  GenreDetail,
  GenreRow,
  SongRow,
} from "@wave/client";
import type { LibrarySongSort } from "@wave/core";
import * as Effect from "effect/Effect";
import { selectAlbumDetail, selectAlbumSongIds, selectAlbums } from "@wave/client/db/albums";
import { selectGenreSongIds, selectGenreSongs } from "@wave/client/db/genres";
import {
  selectArtistCovers,
  selectArtistDetail,
  selectArtistSongIds,
  selectArtistSongs,
  selectArtists,
  selectArtistNamesForLink,
} from "@wave/client/db/artists";
import {
  selectGenreOpening,
  selectGenreFindTexts,
  selectGenreOrderSlice,
  type GenreCursor,
  type GenreOpening,
  type GenreOrderSlice,
} from "@wave/client/db/genrePages";
import type { RowPage } from "@wave/client/db/database";
import {
  selectLinkRows,
  selectNamedRows,
  selectNameOf,
  type LinkIds,
  type LinkRows,
  type NamedKind,
  type NamedRows,
} from "@wave/client/db/links";
import type { TrackScope } from "@wave/client/db/tracks";
import {
  selectAlbumSongCounts,
  type AlbumSongCount,
  type FindTextsSlice,
} from "@wave/client/db/songOrder";
import type { LibraryStoreAccess, LibraryStoreError } from "./libraryStoreAccess.ts";

/** The Library store's albums, artists and genres: their lists, their pages and the links to them. */
export interface CollectionStore {
  /** Every album by title, then album artist, for Library › Albums. */
  readonly listAlbums: Effect.Effect<readonly AlbumRow[], LibraryStoreError>;
  /**
   * [page] of the albums with a file in the same order, for lists that page
   * (Auto, which leaves missing songs out).
   */
  readonly listAlbumsPage: (page: RowPage) => Effect.Effect<readonly AlbumRow[], LibraryStoreError>;
  /** Bounded name page, used only by an artist-link gesture. */
  readonly artistNamesForLink: (
    after: { readonly sort: string; readonly id: number } | null,
  ) => Effect.Effect<readonly { id: number; name: string; sort: string }[], LibraryStoreError>;
  /** Every artist with songs, by name, for Library › Artists. */
  readonly listArtists: Effect.Effect<readonly ArtistRow[], LibraryStoreError>;
  /** [page] of the artists with a file in the same order, for lists that page (Auto). */
  readonly listArtistsPage: (
    page: RowPage,
  ) => Effect.Effect<readonly ArtistRow[], LibraryStoreError>;
  /** [page] of an artist's songs with a file, in their screen's order (by title), for Auto. */
  readonly listArtistSongsPage: (
    id: number,
    page: RowPage,
  ) => Effect.Effect<readonly SongRow[], LibraryStoreError>;
  /** A cover for each of [ids] that has one (an album or song of theirs), for Auto. */
  readonly artistCovers: (
    ids: readonly number[],
  ) => Effect.Effect<ReadonlyMap<number, string>, LibraryStoreError>;
  /** Every genre with songs, by name, for Library › Genres. */
  readonly listGenres: Effect.Effect<readonly GenreRow[], LibraryStoreError>;
  /**
   * An album and its tracks in [scope] (missing songs included unless
   * "files"), or null when it has none.
   */
  readonly getAlbum: (
    id: number,
    scope?: TrackScope,
  ) => Effect.Effect<AlbumDetail | null, LibraryStoreError>;
  /** An artist's page, of their songs in [scope]; null when they have none. */
  readonly getArtist: (
    id: number,
    scope?: TrackScope,
  ) => Effect.Effect<ArtistDetail | null, LibraryStoreError>;
  /** Every song of a genre, as full rows: what its menu acts on (its screen opens on `openGenre`). */
  readonly getGenre: (id: number) => Effect.Effect<GenreDetail | null, LibraryStoreError>;
  /** Every song of the genres [ids], each once, by title: one genre's, or a genre family's. */
  readonly genreSongs: (
    ids: readonly number[],
  ) => Effect.Effect<readonly SongRow[], LibraryStoreError>;
  /**
   * The ids of an album's, artist's or genre's songs as `getAlbum`, `getArtist` and `getGenre`
   * give them, in no order: what Add to Playlist's marks check, without reading their rows.
   */
  readonly collectionSongIds: (
    kind: "album" | "artist" | "genre",
    id: number,
  ) => Effect.Effect<readonly number[], LibraryStoreError>;
  /**
   * What a genre's screen opens on (#601): its header and count, and the
   * first page of its songs in [sort], read by an index seek; null once
   * the genre is gone. `genreOrderSlice` reads the rest of its order.
   */
  readonly openGenre: (
    id: number,
    sort: LibrarySongSort,
  ) => Effect.Effect<GenreOpening | null, LibraryStoreError>;
  /**
   * The next stretch of a genre's order in [sort] from [cursor] (from the
   * start without one), as Track ids; null once the genre's order has
   * changed since the cursor's read, or the cursor isn't this genre's and sort's.
   */
  readonly genreOrderSlice: (
    id: number,
    sort: LibrarySongSort,
    cursor: GenreCursor | null,
  ) => Effect.Effect<GenreOrderSlice | null, LibraryStoreError>;
  /** What finds the next stretch of a genre's songs after the Track [after] (from the first without one). */
  readonly genreFindTexts: (
    id: number,
    after: number | null,
  ) => Effect.Effect<FindTextsSlice, LibraryStoreError>;
  /** Each of [albumIds]' song count, and its song when it holds one (Home's one-song albums). */
  readonly albumSongCounts: (
    albumIds: readonly number[],
  ) => Effect.Effect<ReadonlyMap<number, AlbumSongCount>, LibraryStoreError>;
  /** The albums with these ids, in no particular order; albums no longer in the library are left out. */
  readonly albumsByIds: (
    ids: readonly number[],
  ) => Effect.Effect<readonly AlbumRow[], LibraryStoreError>;
  /** The artists with these ids, in no particular order; artists without songs are left out. */
  readonly artistsByIds: (
    ids: readonly number[],
  ) => Effect.Effect<readonly ArtistRow[], LibraryStoreError>;
  /** The album and artist rows behind links to them, read ahead of a tap (`db/links.ts`). */
  readonly linkRows: (ids: LinkIds) => Effect.Effect<LinkRows, LibraryStoreError>;
  /**
   * The artists of [names] and the albums credited to them, found by index, and the album
   * [albumId] when given (`db/links.ts`).
   */
  readonly namedRows: (
    names: readonly string[],
    albumId?: number | null,
  ) => Effect.Effect<NamedRows, LibraryStoreError>;
  /** The name alone of a playlist, artist or genre; null once it's gone (`db/links.ts`). */
  readonly nameOf: (kind: NamedKind, id: number) => Effect.Effect<string | null, LibraryStoreError>;
}

/** The albums', artists' and genres' part of the Library store, over its shared reads and writes. */
export const collectionStore = ({ attempt, markedList }: LibraryStoreAccess): CollectionStore => {
  return {
    listAlbums: attempt("list albums", (db) => selectAlbums(db, undefined)),

    listAlbumsPage: (page) =>
      attempt("list albums", (db) => selectAlbums(db, undefined, page, "files")),

    artistNamesForLink: (after) =>
      attempt("read artist link names", (db) => selectArtistNamesForLink(db, after)),

    listArtists: markedList(attempt("list artists", (db) => listArtistsSync(db))),

    listArtistsPage: (page) =>
      attempt("list artists", (db) => selectArtists(db, { page, scope: "files" })),

    listArtistSongsPage: (id, page) =>
      attempt("list the artist's songs", (db) => selectArtistSongs(db, id, page, "files")),

    artistCovers: (ids) => attempt("load artist covers", (db) => selectArtistCovers(db, ids)),

    listGenres: attempt("list genres", (db) => listGenres(db)),

    getAlbum: (id, scope) =>
      attempt(
        "open the album",
        (db) => selectAlbumDetail(db, id, scope),
        (result) => (result === null ? 0 : 1 + result.tracks.length),
      ),

    getArtist: (id, scope) =>
      attempt(
        "open the artist",
        (db) => selectArtistDetail(db, id, scope),
        (result) =>
          result === null
            ? 0
            : 1 + result.albums.length + result.appearsOn.length + result.songs.length,
      ),

    openGenre: (id, sort) =>
      attempt(
        "open the genre",
        (db) => selectGenreOpening(db, id, sort),
        (result) => (result === null ? 0 : 1 + result.songs.length),
      ),

    genreOrderSlice: (id, sort, cursor) =>
      attempt(
        "order the genre",
        (db) => selectGenreOrderSlice(db, id, sort, cursor),
        (result) => result?.ids.length ?? 0,
      ),
    genreFindTexts: (id, after) =>
      attempt(
        "read the genre's songs to find",
        (db) => selectGenreFindTexts(db, id, after),
        (result) => result.texts.length,
      ),

    getGenre: (id) =>
      attempt(
        "read the genre's songs",
        (db) => getGenreSync(db, id),
        (result) => (result === null ? 0 : 1 + result.songs.length),
      ),

    genreSongs: (ids) =>
      attempt(
        "read the genre's songs",
        (db) => selectGenreSongs(db, ...ids),
        (songs) => songs.length,
      ),

    collectionSongIds: (kind, id) =>
      attempt(
        "read the songs to check the playlists for",
        (db) =>
          kind === "album"
            ? selectAlbumSongIds(db, id)
            : kind === "artist"
              ? selectArtistSongIds(db, id)
              : selectGenreSongIds(db, id),
        (ids) => ids.length,
      ),
    albumSongCounts: (albumIds) =>
      attempt("read albums' song counts", (db) => selectAlbumSongCounts(db, albumIds)),

    albumsByIds: (ids) => attempt("read ranked albums", (db) => albumsByIds(db, ids)),

    artistsByIds: (ids) =>
      attempt("read ranked artists", (db) => (ids.length === 0 ? [] : listArtistsSync(db, ids))),

    linkRows: (ids) =>
      attempt(
        "read linked rows",
        (db) => selectLinkRows(db, ids),
        (result) => Number(result.album !== null) + Number(result.artist !== null),
      ),

    nameOf: (kind, id) =>
      attempt("read what the song plays from", (db) => selectNameOf(db, kind, id)),

    namedRows: (names, albumId) =>
      attempt(
        "read the rows of tapped names",
        (db) => selectNamedRows(db, names, albumId),
        (result) => result.artists.length + result.albums.length,
      ),
  };
};
