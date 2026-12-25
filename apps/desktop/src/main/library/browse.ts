import { sql, type SQL } from "drizzle-orm";
import type { LibraryDatabase } from "@wave/client/db/database";
import { listFavoriteEntries } from "@wave/client/db/favoritesList";
import { songOfFavoriteId } from "@wave/client/db/stars";
import type { FavoriteRow } from "@wave/client/db/playHistory";
import { selectYtArtist } from "@wave/client/db/ytArtists";
import {
  albumDiscHeads,
  artistPopularSongs,
  artistSongOrder,
  createFindMatcher,
  defaultSongSort,
  favoriteSpineKeys,
  hasFindQuery,
  identityKey,
  joinArtists,
  readPlaylistYtSong,
  sortFavoriteEntries,
  sortKey,
  sortPlaylistSongs,
  stepYtArtistSection,
  YT_ARTIST_SECTION_START,
  type FavoriteEntry,
  type PlaylistSongSort,
  type YtAlbumSong,
  type YtSong,
  type AppLanguage,
} from "@wave/core";
import type { Page } from "../../shared/bridge.ts";
import type { BrowsePage, BrowseRow, BrowseScope } from "../../shared/browse.ts";
import { ytRow } from "../../shared/yt.ts";
import { searchSongIds } from "./search.ts";
import { browseSongs, findOf, genresSource, listing, row, rowsById } from "./browseListing.ts";
import { genreLetter, genrePage } from "./genrePage.ts";
import { playlistListSort, sortedPlaylistIds } from "./playlistList.ts";
import { releaseSongDate, typedReleaseDates } from "./releaseDates.ts";
import { playlistSongSort, readBrowseSort, songBrowseSpine } from "./browseSort.ts";

export type PlaylistSong = (
  | { readonly trackId: number }
  | {
      readonly itemId: number;
      readonly song: YtAlbumSong;
      /** In Favorites, the favorite without a file this song is. */
      readonly favoriteId?: string;
    }
) & {
  /** When the entry joined the playlist, and its place (from 1) in the playlist's own order. */
  readonly addedAt?: number;
  readonly order?: number;
  /** In Favorites, when the song was starred. */
  readonly starredAt?: number;
};

const hasStoredEntries = (db: LibraryDatabase, id: number) =>
  db.get(sql`SELECT 1 FROM playlist_items WHERE playlist_id=${id}
    AND deleted=0 AND yt_song IS NOT NULL LIMIT 1`) != null;

// Match Core's readPlaylistYtSong shape so malformed, unsearched and unavailable entries
// do not occupy positions. Decode full song metadata only for rows returned by SQLite.
const storedStream = sql`CASE WHEN json_valid(i.yt_song) THEN
  json_type(i.yt_song, '$.videoId') = 'text' AND json_extract(i.yt_song, '$.videoId') <> ''
  AND json_type(i.yt_song, '$.title') = 'text'
  AND json_type(i.yt_song, '$.artists') = 'array'
  AND NOT EXISTS (SELECT 1 FROM json_each(i.yt_song, '$.artists') WHERE type <> 'text')
  AND json_type(i.yt_song, '$.album') IN ('null', 'text')
  AND json_type(i.yt_song, '$.artworkUrl') IN ('null', 'text')
  AND json_type(i.yt_song, '$.durationMs') IN ('null', 'integer', 'real')
  END`;

const listableEntries = (id: number) => sql`
  FROM playlist_items i
  LEFT JOIN tracks t ON t.id=i.track_id
  LEFT JOIN artists p ON p.id=t.artist_id
  LEFT JOIN albums a ON a.id=t.album_id
  WHERE i.playlist_id=${id} AND i.deleted=0 AND
    (CASE WHEN i.yt_song IS NULL THEN a.id IS NOT NULL AND p.id IS NOT NULL
      ELSE ${storedStream} END)`;

const mixedEntries = (db: LibraryDatabase, scope: BrowseScope): SQL | undefined =>
  scope.kind === "playlist" && scope.id !== undefined && hasStoredEntries(db, scope.id)
    ? listableEntries(scope.id)
    : undefined;

const rowCount = (db: LibraryDatabase, source: SQL, mixed: SQL | undefined): number =>
  db.get<{ count: number }>(
    mixed ? sql`SELECT count(*) AS count ${mixed}` : sql`SELECT count(*) AS count FROM (${source})`,
  )!.count;

const orderedEntries = (db: LibraryDatabase, source: SQL, page = sql``): PlaylistSong[] =>
  db
    .all<{ itemId: number; trackId: number | null; stored: string | null; addedAt: number }>(
      sql`SELECT i.id AS itemId, i.track_id AS trackId, i.yt_song AS stored, i.added_at AS addedAt
      ${source} ORDER BY i.order_key, i.sync_id ${page}`,
    )
    .flatMap(({ itemId, trackId, stored, addedAt }): PlaylistSong[] => {
      if (stored === null) return trackId === null ? [] : [{ trackId, addedAt }];
      const song = readPlaylistYtSong(stored);
      return song === null ? [] : [{ itemId, song, addedAt }];
    });

/**
 * The date a playlist's Release date sort reads: the one the owner typed (here or on a phone),
 * else a Library song's date tag, else its Year.
 */
const released = (
  typed: Readonly<Record<string, string>>,
  song: {
    readonly title: string;
    readonly artist: string;
    readonly album: string | null;
    readonly releaseDate?: string | null;
    readonly year: number | null;
  },
) => releaseSongDate(typed, { ...song, original: song.releaseDate ?? null }) ?? undefined;

/**
 * The playlist's every entry in [sort]'s order (Core's `sortPlaylistSongs`), each with its place
 * in the playlist's own order; with [find], only the entries it finds, by title, artist and album.
 * A sort reads the whole playlist: SQLite can't page Core's order.
 */
const sortedEntries = (
  db: LibraryDatabase,
  id: number,
  sort: PlaylistSongSort,
  find?: string,
): PlaylistSong[] => {
  const finds = find === undefined ? null : createFindMatcher(find);
  const typed = typedReleaseDates(db);
  const entries = db
    .all<{
      itemId: number;
      trackId: number | null;
      stored: string | null;
      addedAt: number;
      title: string | null;
      artist: string | null;
      album: string | null;
      releaseDate: string | null;
      year: number | null;
      discNumber: number | null;
      trackNumber: number | null;
    }>(
      sql`SELECT i.id AS itemId, i.track_id AS trackId, i.yt_song AS stored, i.added_at AS addedAt,
      t.title, t.artist_credit AS artist, a.title AS album, t.release_date AS releaseDate, t.year,
      t.disc_number AS discNumber, t.track_number AS trackNumber
      ${listableEntries(id)} ORDER BY i.order_key, i.sync_id`,
    )
    .flatMap((entry) => {
      const { itemId, trackId, stored, addedAt } = entry;
      if (stored === null)
        return trackId === null
          ? []
          : [
              {
                title: entry.title ?? "",
                artist: entry.artist ?? "",
                album: entry.album ?? "",
                addedAt,
                releaseDate:
                  released(typed, {
                    ...entry,
                    title: entry.title ?? "",
                    artist: entry.artist ?? "",
                  }) ?? null,
                discNumber: entry.discNumber,
                trackNumber: entry.trackNumber,
                song: { trackId, addedAt } as PlaylistSong,
              },
            ];
      const song = readPlaylistYtSong(stored);
      return song === null
        ? []
        : [
            {
              title: song.title,
              artist: joinArtists(song.artists),
              album: song.album ?? "",
              addedAt,
              releaseDate:
                released(typed, {
                  title: song.title,
                  artist: joinArtists(song.artists),
                  album: song.album ?? null,
                  year: null,
                }) ?? null,
              song: { itemId, song, addedAt } as PlaylistSong,
            },
          ];
    })
    .map((entry, index) => ({ ...entry, song: { ...entry.song, order: index + 1 } }))
    .filter((entry) => finds === null || finds(entry));
  return sortPlaylistSongs(entries, sort).map((entry) => entry.song);
};

/**
 * The playlist's entries as its page shows them, when SQLite can't page them in its own order:
 * sorted, or narrowed by a Find (which keeps each entry's place in `order`). Undefined otherwise.
 */
const arrangedEntries = (
  db: LibraryDatabase,
  id: number,
  find: string | undefined,
): PlaylistSong[] | undefined => {
  const sort = playlistSongSort(db, id);
  return sort.key === "custom" && find === undefined
    ? undefined
    : sortedEntries(db, id, sort, find);
};

/**
 * The playlist's songs as its page shows them, YT Music songs in their places, for starting
 * playback; with [find], the ones its Find field finds. Undefined when `browseTrackIds` gives the
 * same (a playlist of files in its own order).
 */
export const playlistSongs = (
  db: LibraryDatabase,
  id: number,
  find?: string,
): PlaylistSong[] | undefined =>
  arrangedEntries(
    db,
    id,
    findOf({ kind: "playlist", id, ...(find === undefined ? {} : { find }) }),
  ) ?? (hasStoredEntries(db, id) ? orderedEntries(db, listableEntries(id)) : undefined);

/** Whether a starred song has no Library file (`stars.ts`). */
const hasFavoritesWithoutFile = (db: LibraryDatabase) =>
  db.get(sql`SELECT 1 FROM song_stars s WHERE s.deleted=0 AND NOT EXISTS (
    SELECT 1 FROM song_files f JOIN tracks t ON t.id=f.track_id WHERE f.song_id=s.song_id)
    LIMIT 1`) != null;

/**
 * Favorites with starred songs without a file among its songs (docs/spec.md, Favorites): both
 * kinds in the list's sort (Core's `sortFavoriteEntries`), each with when it was starred; with
 * [find], only the songs it finds. A song without a file lists as a playlist's YT Music entry,
 * its row id its song's id; one with no video to stream (an unsearched song) isn't listed, as
 * a playlist's isn't. Undefined when the starred songs all have a Library file, which SQLite
 * pages in its own order.
 */
const favoriteListing = (db: LibraryDatabase, find?: string) => {
  if (!hasFavoritesWithoutFile(db)) return undefined;
  const sort = readBrowseSort(db, "favorites") ?? defaultSongSort("favorites");
  const finds = find === undefined ? null : createFindMatcher(find);
  const entries: FavoriteEntry<FavoriteRow>[] = [];
  const songs: PlaylistSong[] = [];
  for (const entry of sortFavoriteEntries(listFavoriteEntries(db), sort)) {
    if (entry.source === "library") {
      const { track } = entry;
      if (finds !== null && !finds(track)) continue;
      entries.push(entry);
      songs.push({ trackId: track.id, starredAt: track.starredAt });
      continue;
    }
    const itemId = entry.source === "stream" ? songOfFavoriteId(db, entry.favoriteId) : null;
    if (entry.source !== "stream" || itemId === null) continue;
    const { song } = entry;
    if (finds !== null && !finds({ ...song, artist: joinArtists(song.artists) })) continue;
    entries.push(entry);
    songs.push({ itemId, song, favoriteId: entry.favoriteId, starredAt: entry.starredAt });
  }
  return { sort, entries, songs };
};

/**
 * Favorites' songs as its page shows them, favorites without a file in their places, for
 * starting playback and its menus; with [find], the ones its Find field finds. Undefined when
 * `browseTrackIds` gives the same (no favorite without a file).
 */
export const favoriteSongs = (db: LibraryDatabase, find?: string): PlaylistSong[] | undefined =>
  favoriteListing(db, find === undefined || !hasFindQuery(find) ? undefined : find)?.songs;

/**
 * The Playlists list's ids in its chosen order (`sortedPlaylistIds`); with a Find, only the
 * playlists it finds, each in its place.
 */
const playlistListIds = (db: LibraryDatabase, scope: BrowseScope): number[] => {
  const ids = sortedPlaylistIds(db);
  if (findOf(scope) === undefined) return ids;
  const found = new Set(
    db.all<{ id: number }>(sql`SELECT id FROM (${listing(db, scope).source})`).map((row) => row.id),
  );
  return ids.filter((id) => found.has(id));
};

/** The saved list an artist's Popular sort ranks by: YouTube Music's order of their songs. */
const popularSongs = (db: LibraryDatabase, artistId: number): readonly YtSong[] | null => {
  const name = db.get<{ name: string }>(sql`SELECT name FROM artists WHERE id=${artistId}`)?.name;
  if (name === undefined) return null;
  return artistPopularSongs(
    stepYtArtistSection<YtAlbumSong>(YT_ARTIST_SECTION_START, {
      type: "restored",
      saved: selectYtArtist<YtAlbumSong>(db, identityKey(name)),
    }),
  );
};

/**
 * [songs] (an artist's, in song name order) as Popular shows them (Core's `artistSongOrder`),
 * each with its rank in `order`. Other sorts read the ranks of a page of rows the same way: a
 * song's rank doesn't depend on the songs around it.
 */
const ranked = (songs: readonly BrowseRow[], popular: readonly YtSong[]): BrowseRow[] =>
  artistSongOrder(
    songs.map((track) => ({ source: "library" as const, track })),
    popular,
    { sort: "popular", online: false },
  ).flatMap((song) =>
    song.source !== "library"
      ? []
      : [song.popularRank === undefined ? song.track : { ...song.track, order: song.popularRank }],
  );

const playlistRows = (
  db: LibraryDatabase,
  songs: readonly PlaylistSong[],
  keepStreams?: (songs: readonly YtAlbumSong[]) => void,
): BrowseRow[] => {
  keepStreams?.(songs.flatMap((entry) => ("song" in entry ? [entry.song] : [])));
  const tracks = new Map(
    browseSongs(
      db,
      songs.flatMap((song) => ("trackId" in song ? [song.trackId] : [])),
    ).map((track) => [track.id, track]),
  );
  return songs.flatMap((song): BrowseRow[] => {
    const found =
      "trackId" in song ? tracks.get(song.trackId) : { ...ytRow(song.song), id: -song.itemId };
    if (found === undefined) return [];
    return [
      {
        ...found,
        ...(song.addedAt === undefined ? {} : { addedAt: song.addedAt }),
        ...(song.order === undefined ? {} : { order: song.order }),
        ...(song.starredAt === undefined ? {} : { starredAt: song.starredAt, favorite: true }),
      },
    ];
  });
};

/** SQLite limits the read before rows cross IPC. No whole-library materialisation. */
export const browseLibrary = (
  db: LibraryDatabase,
  scope: BrowseScope,
  offset: number,
  limit: number,
  keepStreams?: (songs: readonly YtAlbumSong[]) => void,
  language?: AppLanguage,
): BrowsePage => {
  if (scope.kind === "search") {
    const ids = searchSongIds(db, scope.query ?? "");
    return { items: browseSongs(db, ids.slice(offset, offset + limit)), offset, total: ids.length };
  }
  if (scope.kind === "genres") return genrePage(db, scope, offset, limit, language);
  const sort = readBrowseSort(db, scope.kind);
  const { source, order } = listing(db, scope, sort);
  const playlist = scope.kind === "playlist" ? scope.id : undefined;
  const ownSort = playlist === undefined ? undefined : playlistSongSort(db, playlist);
  const popular =
    scope.kind === "artist" && scope.id !== undefined ? popularSongs(db, scope.id) : null;
  let total: number;
  let items: BrowseRow[];
  const arranged =
    playlist !== undefined
      ? arrangedEntries(db, playlist, findOf(scope))
      : scope.kind === "favorites"
        ? favoriteSongs(db, findOf(scope))
        : undefined;
  if (scope.kind === "playlists") {
    // The Playlists list's order is Core's (`sortPlaylists`), not one SQLite has.
    const ids = playlistListIds(db, scope);
    total = ids.length;
    items = rowsById(db, source, ids.slice(offset, offset + limit));
  } else if (arranged !== undefined) {
    const sorted = arranged;
    total = sorted.length;
    items = playlistRows(db, sorted.slice(offset, offset + limit), keepStreams);
  } else if (popular !== null && sort?.key === "popular") {
    // Popular isn't an order SQLite has: the artist's songs are read whole and ranked.
    const songs = ranked(
      db.all<BrowseRow>(sql`SELECT * FROM (${source}) ORDER BY ${order}`).map(row),
      popular,
    );
    total = songs.length;
    items = songs.slice(offset, offset + limit);
  } else {
    const mixed = mixedEntries(db, scope);
    total = rowCount(db, source, mixed);
    const page = sql`LIMIT ${limit} OFFSET ${offset}`;
    items = mixed
      ? playlistRows(db, orderedEntries(db, mixed, page), keepStreams)
      : db.all<BrowseRow>(sql`SELECT * FROM (${source}) ORDER BY ${order} ${page}`).map(row);
    // A playlist in its own order: each row's place is where it shows.
    if (playlist !== undefined)
      items = items.map((item, index) => ({
        ...item,
        order: offset + index + 1,
        addedAt: (item as { entryAddedAt?: number }).entryAddedAt ?? item.addedAt,
      }));
    else if (popular !== null) {
      const ranks = new Map(ranked(items, popular).map((song) => [song.id, song.order]));
      items = items.map((item) => {
        const rank = ranks.get(item.id);
        return rank === undefined ? item : { ...item, order: rank };
      });
    }
  }
  const typed = playlist === undefined ? {} : typedReleaseDates(db);
  if (playlist !== undefined)
    items = items.map((item) => {
      const date = released(typed, item as BrowseRow & { releaseDate?: string | null });
      return date === undefined ? item : { ...item, released: date };
    });
  const parentKind = {
    album: "albums",
    artist: "artists",
    playlist: "playlists",
    genre: "genres",
  } as const;
  let hero: BrowseRow | undefined;
  if (scope.kind in parentKind) {
    const kind = parentKind[scope.kind as keyof typeof parentKind];
    const parent = kind === "genres" ? genresSource(language) : listing(db, { kind }).source;
    const value = db.get<BrowseRow>(sql`SELECT * FROM (${parent}) WHERE id=${scope.id}`);
    if (value) hero = row(value);
    if (scope.kind === "artist") {
      const name = hero?.title;
      // Read the credited artists at the same page boundary, in credit order.
      for (const item of items) {
        const names = db.all<{ name: string }>(
          sql`SELECT a.name FROM track_artists ta JOIN artists a ON a.id=ta.artist_id WHERE ta.track_id=${item.id} AND a.id<>${scope.id} ORDER BY ta.position`,
        );
        (item as { artist: string }).artist = names
          .map((a) => a.name)
          .filter((n) => n !== name)
          .join(", ");
      }
    }
  }
  const shown = ownSort ?? sort;
  // An album with several discs heads each one's songs (it lists them by disc and track).
  const discs =
    scope.kind === "album"
      ? albumDiscHeads(
          db
            .all<{ disc: number | null }>(sql`SELECT disc FROM (${source}) ORDER BY ${order}`)
            .map((song) => song.disc),
        )
      : [];
  return {
    items,
    offset,
    total,
    ...(hero ? { hero } : {}),
    ...(shown ? { sort: shown } : {}),
    ...(discs.length > 0 ? { discs } : {}),
    ...(scope.kind === "playlists" ? { listSort: playlistListSort(db) } : {}),
  };
};

export const browseLetter = (
  db: LibraryDatabase,
  scope: BrowseScope,
  letter: string,
  language?: AppLanguage,
): number | null => {
  if (scope.kind === "genres") return genreLetter(db, scope, letter, language);
  // The Playlists list files under its names only while it's sorted by them.
  if (scope.kind === "playlists" && playlistListSort(db) !== "name") return null;
  const sort = readBrowseSort(db, scope.kind);
  const spine =
    // A song list files under what it's sorted by; Popular and the dates have no letters.
    ["songs", "favorites", "artist", "genre"].includes(scope.kind)
      ? sort && songBrowseSpine(sort)
      : scope.kind === "album" || scope.kind === "playlist" || scope.kind === "search"
        ? undefined
        : sql`sort`;
  if (spine === undefined) return null;
  const favorites = scope.kind === "favorites" ? favoriteListing(db, findOf(scope)) : undefined;
  if (favorites !== undefined) {
    const keys = favoriteSpineKeys(favorites.entries, favorites.sort);
    if (keys === undefined) return null;
    const wanted = sortKey(letter).slice(0, 1);
    const at = keys.findIndex((key) =>
      favorites.sort.descending ? key.slice(0, 1) <= wanted : key.slice(0, 1) >= wanted,
    );
    return at === -1 ? 0 : at;
  }
  const { source, order } = listing(db, scope, sort);
  const comparison = sort?.descending ? sql`<=` : sql`>=`;
  return (
    db.get<{ position: number }>(sql`SELECT position FROM (
    SELECT ${spine} AS nameKey, row_number() OVER (ORDER BY ${order}) - 1 AS position FROM (${source})
    ) WHERE substr(nameKey,1,1) ${comparison} wave_sort_key(${letter}) ORDER BY position LIMIT 1`)
      ?.position ?? 0
  );
};

/** Only the keys of a page, in the same order as its displayed rows. */
export const browseRowIds = (
  db: LibraryDatabase,
  scope: BrowseScope,
  offset: number,
  limit: number,
  language?: AppLanguage,
): Page<number> => {
  if (scope.kind === "search") {
    const ids = searchSongIds(db, scope.query ?? "");
    return { items: ids.slice(offset, offset + limit), offset, total: ids.length };
  }
  if (scope.kind === "genres") {
    const { items, total } = genrePage(db, scope, offset, limit, language);
    return { items: items.map((item) => item.id), offset, total };
  }
  // A sorted playlist and an artist's Popular aren't orders SQLite has.
  const arranged = arrangedRowIds(db, scope);
  if (arranged !== undefined)
    return { items: arranged.slice(offset, offset + limit), offset, total: arranged.length };
  const page = sql`LIMIT ${limit} OFFSET ${offset}`;
  const { source, order } = listing(db, scope, readBrowseSort(db, scope.kind));
  const mixed = mixedEntries(db, scope);
  const query = mixed
    ? sql`SELECT CASE WHEN i.yt_song IS NULL THEN i.track_id ELSE -i.id END AS id
      ${mixed} ORDER BY i.order_key, i.sync_id ${page}`
    : sql`SELECT id FROM (${source}) ORDER BY ${order} ${page}`;
  return {
    items: db.all<{ id: number }>(query).map((row) => row.id),
    offset,
    total: rowCount(db, source, mixed),
  };
};

/**
 * The row ids of a page whose order SQLite can't give (a sorted playlist, an artist's Popular,
 * the Playlists list, Favorites with favorites without a file), as the page shows them: a streamed entry's is its entry id negated.
 * Undefined when the list's own query orders it.
 */
export const arrangedRowIds = (db: LibraryDatabase, scope: BrowseScope): number[] | undefined => {
  if (scope.kind === "playlists") return playlistListIds(db, scope);
  if (scope.kind === "favorites")
    return favoriteSongs(db, findOf(scope))?.map((entry) =>
      "trackId" in entry ? entry.trackId : -entry.itemId,
    );
  if (scope.id === undefined) return undefined;
  if (scope.kind === "playlist")
    return arrangedEntries(db, scope.id, findOf(scope))?.map((entry) =>
      "trackId" in entry ? entry.trackId : -entry.itemId,
    );
  if (scope.kind !== "artist") return undefined;
  const sort = readBrowseSort(db, "artist");
  const popular = sort?.key === "popular" ? popularSongs(db, scope.id) : null;
  if (popular === null) return undefined;
  const { source, order } = listing(db, scope, sort);
  return ranked(
    db.all<BrowseRow>(sql`SELECT * FROM (${source}) ORDER BY ${order}`).map(row),
    popular,
  ).map((song) => song.id);
};

/**
 * The ids of [scope]'s Library songs, in the order its list shows them; none for a list of lists.
 * A playlist's YT Music songs aren't among them (`playlistSongs` has those).
 */
export const browseTrackIds = (db: LibraryDatabase, scope: BrowseScope): string[] => {
  if (scope.kind === "genres" || ["albums", "artists", "playlists"].includes(scope.kind)) return [];
  if (scope.kind === "search") return searchSongIds(db, scope.query ?? "").map(String);
  // A streamed entry (a negative row id) is no Library song.
  const arranged = arrangedRowIds(db, scope);
  if (arranged !== undefined) return arranged.filter((id) => id > 0).map(String);
  const { source, order } = listing(db, scope, readBrowseSort(db, scope.kind));
  return db
    .all<{ id: number }>(sql`SELECT id FROM (${source}) ORDER BY ${order}`)
    .map((song) => String(song.id));
};

/**
 * An artist's Library songs in the order their Popular sort starts from, whatever sort their
 * table shows: the artist page ranks them so (docs/spec.md, "Artist songs").
 */
export const artistSongsForPopular = (db: LibraryDatabase, artistId: number): BrowseRow[] => {
  // An artist's default sort is Popular.
  const { source, order } = listing(db, { kind: "artist", id: artistId });
  return db.all<BrowseRow>(sql`SELECT * FROM (${source}) ORDER BY ${order}`).map(row);
};
