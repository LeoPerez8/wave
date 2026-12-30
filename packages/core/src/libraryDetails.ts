/**
 * A Library album's and artist's page drawn from rows already in memory
 * (#1352): the Songs, Albums and Artists lists the app keeps for the session
 * (Search's index holds them, #1354), so opening one reads nothing from the
 * Library. Each page is what the Library's own reads answer (the client's
 * `selectAlbumDetail`, `selectArtistDetail`), from the same rows.
 */

import { artistAlbums, type ArtistAlbum } from "./browse.ts";
import { compareAlbumTracks, compareStrings } from "./library.ts";

/** What a page needs to know about a song (the client's `SongRow`). */
export interface DetailSong {
  readonly id: number;
  readonly path: string | null;
  readonly titleSort: string;
  readonly albumId: number;
  /** Every artist its credit names. */
  readonly artistIds: readonly number[];
  readonly discNumber: number | null;
  readonly trackNumber: number | null;
  readonly genre: string | null;
}

/** What a page needs to know about an album (the client's `AlbumRow`). */
export interface DetailAlbum extends ArtistAlbum {
  readonly id: number;
  /** Every artist its album artist credit names. */
  readonly albumArtistIds: readonly number[];
}

/** What a page needs to know about an artist (the client's `ArtistRow`). */
export interface DetailArtist {
  readonly id: number;
  readonly albumCount: number;
  readonly trackCount: number;
}

/** A genre's name and sort key, which settles a tie for an album's genre. */
export interface DetailGenre {
  readonly name: string;
  readonly sort: string;
}

/** The Library's rows, each list in its own order (songs by title, the Songs list's). */
export interface LibraryDetailRows<S, A, R> {
  readonly songs: readonly S[];
  readonly albums: readonly A[];
  readonly artists: readonly R[];
  readonly genres: readonly DetailGenre[];
}

export interface AlbumPage<S, A> {
  readonly album: A;
  /** The genre most of its tracks carry; ties go to the first by sort. */
  readonly genre: string | null;
  /** By disc, then track number (`compareAlbumTracks`). */
  readonly tracks: readonly S[];
}

export interface ArtistPage<S, A, R> {
  /** Their row, counting what the page lists. */
  readonly artist: R;
  /** Filed under them, newest first. */
  readonly albums: readonly A[];
  /** Other albums with songs by them, newest first. */
  readonly appearsOn: readonly A[];
  /** Songs credited to them or on albums credited to them, by title. */
  readonly songs: readonly S[];
}

export interface LibraryDetails<S, A, R> {
  /** Album [id]'s page; undefined when the rows don't hold it (ask the Library). */
  readonly album: (id: number) => AlbumPage<S, A> | undefined;
  /** Artist [id]'s page; undefined when the rows don't hold them (ask the Library). */
  readonly artist: (id: number) => ArtistPage<S, A, R> | undefined;
}

const push = <K, V>(map: Map<K, V[]>, key: K, value: V): void => {
  const list = map.get(key);
  if (list === undefined) map.set(key, [value]);
  else list.push(value);
};

/**
 * Pages over [rows]. Its lookups are indexed separately on first use
 * over the rows; a page is then the work of its own rows, done once.
 */
export const createLibraryDetails = <
  S extends DetailSong,
  A extends DetailAlbum,
  R extends DetailArtist,
>(
  rows: LibraryDetailRows<S, A, R>,
): LibraryDetails<S, A, R> => {
  const albums = new Map<number, A>();
  const artists = new Map<number, R>();
  const albumSongs = new Map<number, number[]>();
  const creditedSongs = new Map<number, number[]>();
  const creditedAlbums = new Map<number, A[]>();
  const genreSort = new Map<string, string>();
  let haveAlbums = false;
  let haveArtists = false;

  const albumIndex = () => {
    if (haveAlbums) return;
    for (const album of rows.albums) albums.set(album.id, album);
    for (const genre of rows.genres) genreSort.set(genre.name, genre.sort);
    for (let i = 0; i < rows.songs.length; i++) push(albumSongs, rows.songs[i]!.albumId, i);
    haveAlbums = true;
  };

  const artistIndex = () => {
    if (haveArtists) return;
    albumIndex();
    for (const artist of rows.artists) artists.set(artist.id, artist);
    for (const album of rows.albums) {
      for (const id of new Set(album.albumArtistIds)) push(creditedAlbums, id, album);
    }
    for (let i = 0; i < rows.songs.length; i++) {
      for (const id of rows.songs[i]!.artistIds) {
        // Repeated credits for this song can only be at the end of its artist's list.
        const list = creditedSongs.get(id);
        if (list === undefined) creditedSongs.set(id, [i]);
        else if (list[list.length - 1] !== i) list.push(i);
      }
    }
    haveArtists = true;
  };

  const albumGenre = (tracks: readonly S[], genreSort: Map<string, string>): string | null => {
    const counts = new Map<string, number>();
    for (const track of tracks) {
      if (track.genre !== null) counts.set(track.genre, (counts.get(track.genre) ?? 0) + 1);
    }
    let best: string | null = null;
    let bestCount = 0;
    for (const [genre, count] of counts) {
      const wins =
        count > bestCount ||
        (count === bestCount &&
          best !== null &&
          compareStrings(genreSort.get(genre) ?? genre, genreSort.get(best) ?? best) < 0);
      if (wins) {
        best = genre;
        bestCount = count;
      }
    }
    return best;
  };

  const albumPages = new Map<number, AlbumPage<S, A> | undefined>();
  const artistPages = new Map<number, ArtistPage<S, A, R> | undefined>();

  const albumPage = (id: number): AlbumPage<S, A> | undefined => {
    albumIndex();
    const album = albums.get(id);
    if (album === undefined) return undefined;
    const songs = (albumSongs.get(id) ?? []).map((i) => rows.songs[i]!);
    const tracks = [...songs].sort(compareAlbumTracks);
    return { album, genre: albumGenre(songs, genreSort), tracks };
  };

  const artistPage = (id: number): ArtistPage<S, A, R> | undefined => {
    artistIndex();
    const row = artists.get(id);
    if (row === undefined) return undefined;
    const ownAlbums = creditedAlbums.get(id) ?? [];
    // Theirs: credited on the song, or on its album (a song shows once).
    const positions = [...(creditedSongs.get(id) ?? [])];
    for (const album of ownAlbums)
      for (const i of albumSongs.get(album.id) ?? []) positions.push(i);
    // A repeated row object takes its last position in the title list.
    positions.sort((a, b) => b - a);
    const songs = [...new Set(positions.map((i) => rows.songs[i]!))].reverse();
    // Albums filed or credited under them, and those their credited songs are on.
    const onAlbums = new Set<A>(ownAlbums);
    for (const i of creditedSongs.get(id) ?? []) {
      const song = rows.songs[i]!;
      const album = albums.get(song.albumId);
      if (album !== undefined) onAlbums.add(album);
    }
    const split = artistAlbums(id, [...onAlbums]);
    return {
      artist: { ...row, albumCount: split.albums.length, trackCount: songs.length },
      albums: split.albums,
      appearsOn: split.appearsOn,
      songs,
    };
  };

  // Each page is worked out once: asked again, it is the same page.
  return {
    album: (id) => {
      if (!albumPages.has(id)) albumPages.set(id, albumPage(id));
      return albumPages.get(id);
    },
    artist: (id) => {
      if (!artistPages.has(id)) artistPages.set(id, artistPage(id));
      return artistPages.get(id);
    },
  };
};
