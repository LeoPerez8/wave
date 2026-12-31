import { countedGenreSongIds, readPlaylistYtSong } from "@wave/core";
import {
  albumPlayTotalsSteps,
  artistPlayTotalsSteps,
  finishSteps,
  rankEntityPlaysSteps,
  topEntityPlaysSteps,
  recentlyPlayedAlbums,
  streamedCreditResolverSteps,
  sortKey,
  type ArtistFirstPlay,
  type ArtistStatsInput,
  type CreditedPlayTotals,
  type EntityPlayTotals,
  type KeptSong,
  type KeptSongs,
  type PlayedAlbumKey,
  type PlayedArtistKey,
  type PlaySums,
  type RecapSongGenre,
  type SongPlayTotals,
  type StatsWindow,
  type YtAlbumSong,
} from "@wave/core";
import { sql, type SQL } from "drizzle-orm";

import type { AlbumRow, ArtistRow } from "../types.ts";
import { selectAlbums } from "./albums.ts";
import { selectArtists } from "./artists.ts";
import { keptArtistFirstPlays, keptPlayedTotals, keptTotalsSettled } from "./keptPlayTotals.ts";
import { readCredits } from "./credits.ts";
import { readPart } from "./offThreadReads.ts";
import { libraryCreditRows, playedLibrary } from "./playedLibrary.ts";
import * as schema from "./schema.ts";
import type { LibraryDatabase } from "./database.ts";
import { firstPlaySql, resolvesCreditsSql, songFileSql, songVideoSql } from "./songs.ts";
import {
  artistFirstPlays,
  artistPlays,
  songGenres,
  songPlayTotals,
  streamedTrack,
  summedCreditedPlayTotals,
  type ArtistPlays,
} from "./stats.ts";
import {
  streamedSongRows,
  streamedSongsOf,
  streamedSongsSteps,
  type StreamedSongRows,
} from "./streamedSongs.ts";

export type OnlineAlbum = PlayedAlbumKey & {
  readonly id: string;
  readonly online: true;
  readonly albumArtist: string;
};
export type OnlineArtist = PlayedArtistKey & {
  readonly id: string;
  readonly online: true;
  readonly thumbPath: null;
  readonly artworkPath: null;
};
export type PlayedAlbum = AlbumRow | OnlineAlbum;
export type PlayedArtist = ArtistRow | OnlineArtist;
export type PlayedEntityTotal<A> = EntityPlayTotals & { readonly item: A };
export interface PlayedEntityLimits {
  readonly albums?: number;
  readonly artists?: number;
}
export interface PlayedEntityTotals {
  readonly albums: readonly PlayedEntityTotal<PlayedAlbum>[];
  readonly artists: readonly PlayedEntityTotal<PlayedArtist>[];
}

/**
 * A streamed song with no file (`resolvesCredits`), whose artists and album are Core's: its
 * plays, every one of the song's (#2468), and the video it was last streamed as.
 */
export interface StreamedListeningTotal {
  readonly songId: number;
  readonly videoId: string;
  readonly countedPlays: number;
  readonly listenedMs: number;
  readonly countedListenedMs: number;
  readonly latestPlayAt: number;
  readonly lastPlayedAt: number;
}

/**
 * The streamed songs with no file and their plays: all time from the kept song totals, a
 * window from its plays (all time up to [window.to] reads the totals, summing again only a song
 * played after it).
 */
export const streamedListeningTotals = (
  db: LibraryDatabase,
  window?: StatsWindow,
): StreamedListeningTotal[] => db.all<StreamedListeningTotal>(streamedTotalsQuery(window));

/**
 * The statement `streamedListeningTotals` reads: the songs `resolvesCredits` (streamed, no file)
 * by their partial index (`songs_stream_idx`), each one's totals by its key, never every song.
 */
const streamedTotalsQuery = (window?: StatsWindow, among?: SQL) => {
  const aggregate = (
    from: SQL,
    where: SQL,
  ) => sql`SELECT e.song_id, sum(e.counted) AS counted_plays,
    sum(e.listened_ms) AS listened_ms,
    sum(CASE WHEN e.counted THEN e.listened_ms ELSE 0 END) AS counted_listened_ms,
    max(e.started_at) AS last_played_at, max(CASE WHEN e.counted THEN e.started_at END) AS last_counted_at
    FROM ${from} WHERE NOT e.removed AND ${where} GROUP BY e.song_id`;
  const kept = sql`SELECT t.song_id, t.counted_plays, t.listened_ms, t.counted_listened_ms,
    t.last_played_at, t.last_counted_at FROM streams CROSS JOIN song_totals AS t
    ON t.song_id = streams.song_id`;
  const sums =
    window === undefined
      ? kept
      : window.from !== null
        ? aggregate(
            sql`play_events AS e`,
            sql`e.started_at BETWEEN ${window.from} AND ${window.to}
              AND e.song_id IN (SELECT song_id FROM streams)`,
          )
        : sql`${kept} WHERE t.last_played_at <= ${window.to} UNION ALL ${aggregate(
            sql`streams CROSS JOIN song_totals AS kept ON kept.song_id = streams.song_id
              CROSS JOIN play_events AS e ON e.song_id = kept.song_id`,
            sql`kept.last_played_at > ${window.to} AND e.started_at <= ${window.to}`,
          )}`;
  return sql`WITH streams AS (
      SELECT songs.id AS song_id FROM songs WHERE songs.credit_source = 'stream'
        AND ${resolvesCreditsSql(songFileSql(sql`songs.id`), sql`songs.credit_source`)}
        ${among === undefined ? sql`` : sql`AND songs.id IN (${among})`}),
    sums AS (${sums}),
    streamed AS (SELECT sums.*, ${songVideoSql(sql`sums.song_id`)} AS video_id FROM sums)
    SELECT song_id AS "songId", video_id AS "videoId", counted_plays AS "countedPlays",
      listened_ms AS "listenedMs", counted_listened_ms AS "countedListenedMs",
      coalesce(last_counted_at, 0) AS "latestPlayAt", last_played_at AS "lastPlayedAt"
    FROM streamed WHERE video_id IS NOT NULL`;
};

/** [entry]'s plays as Stats sums them, the time over its counted plays. */
const countedSums = (entry: StreamedListeningTotal): PlaySums => ({
  countedPlays: entry.countedPlays,
  listenedMs: entry.countedListenedMs,
  latestPlayAt: entry.latestPlayAt,
});

/** A streamed song's credited [artist] as Stats lists them: their Library row, or an online artist. */
const playedArtist = (
  artist: PlayedArtistKey,
  artistRows: ReadonlyMap<number, ArtistRow>,
): PlayedArtist | undefined =>
  typeof artist.id === "number"
    ? artistRows.get(artist.id)
    : { ...artist, id: artist.id, online: true, thumbPath: null, artworkPath: null };

/**
 * Stats and Home's album/artist totals share one resolution of every streamed
 * song: read from the kept totals (`keptPlayedTotals`), or summed from the
 * history while those still settle.
 */
export const playedEntityTotals = (
  db: LibraryDatabase,
  window: StatsWindow,
  limits?: PlayedEntityLimits,
): PlayedEntityTotals =>
  finishSteps(
    playedTotalsSteps(
      playedTotalsRead(
        db,
        window,
        limits?.albums === undefined || limits.albums > 0,
        limits?.artists,
        limits?.albums,
      ),
    ),
  );

/**
 * Each played artist's totals as `playedEntityTotals` counts them, without
 * reading or summing albums: for a reader that needs artists alone.
 */
export const playedArtistTotals = (
  db: LibraryDatabase,
  window: StatsWindow,
  limit?: number,
): readonly PlayedEntityTotal<PlayedArtist>[] =>
  finishSteps(playedTotalsSteps(playedTotalsRead(db, window, false, limit))).artists;

/**
 * Each album's and artist's totals over [window] summed from the plays, as
 * every read did before the kept totals (#1349); without [withAlbums], no
 * albums. What the kept totals are checked against, and read while they settle.
 */
export const summedPlayedTotals = (
  db: LibraryDatabase,
  window: StatsWindow,
  withAlbums: boolean,
): PlayedEntityTotals => finishSteps(playedTotalsSteps(summedTotalsRows(db, window, withAlbums)));

/**
 * The rows the summed totals are worked out from (`summedPlayedTotals`):
 * statements and their rows only, the working out left to `playedTotalsSteps`.
 */
export interface SummedTotalsRows {
  readonly kept?: undefined;
  readonly withAlbums: boolean;
  /** The songs' plays by album and credited artist, of the songs whose credit is their own. */
  readonly credits: readonly CreditedPlayTotals[];
  /** The streamed songs with no file with counted plays in the window, which Core credits. */
  readonly streams: readonly StreamedListeningTotal[];
  /** What [streams]' songs are made from (`streamedSongsSteps`). */
  readonly songRows: StreamedSongRows;
  /** What the credit resolver matches against: the Library's artists, albums and stored credits. */
  readonly artists: readonly ArtistRow[];
  readonly albums: readonly AlbumRow[];
  readonly creditRows: readonly { readonly credit: string; readonly stored: string | null }[];
}

/**
 * What `playedTotalsSteps` works the totals out from: the kept totals once
 * they settle, else the rows to sum them from. A read for the read replay
 * (`replayRead`), which callers may share: nothing that reads it changes it.
 */
export type PlayedTotalsRead =
  | {
      readonly kept: PlayedEntityTotals;
      readonly artistLimit?: number;
      readonly albumLimit?: number;
    }
  | (SummedTotalsRows & { readonly artistLimit?: number; readonly albumLimit?: number });

/** Each album's and artist's totals over [window] as one read (`PlayedTotalsRead`). */
export const playedTotalsRead = (
  db: LibraryDatabase,
  window: StatsWindow,
  withAlbums: boolean,
  artistLimit?: number,
  albumLimit?: number,
): PlayedTotalsRead => {
  const includeAlbums = withAlbums && (albumLimit === undefined || albumLimit > 0);
  const kept = keptPlayedTotals(db, window, includeAlbums, artistLimit, albumLimit);
  return kept === null
    ? { ...summedTotalsRows(db, window, includeAlbums), artistLimit, albumLimit }
    : { kept, artistLimit, albumLimit };
};

/** What the summed totals over [window] are worked out from; with [songs] (a statement of song ids), only theirs. */
export const summedTotalsRows = (
  db: LibraryDatabase,
  window: StatsWindow,
  withAlbums: boolean,
  songs?: SQL,
): SummedTotalsRows => {
  const credits = summedCreditedPlayTotals(db, window, songs);
  // Statements only, each the same however many plays: a replayed read runs this whole in
  // every pass, so work on the rows waits for `playedTotalsSteps` (#1451). The streams' own
  // statement picks their songs, not a list of them made here.
  const counted = sql`SELECT * FROM (${streamedTotalsQuery(window)}) WHERE "countedPlays" > 0
    ${songs === undefined ? sql`` : sql`AND "songId" IN (${songs})`}`;
  const streams = db.all<StreamedListeningTotal>(counted);
  const songRows = streamedSongRows(db, sql`SELECT "videoId" FROM (${counted})`);
  const artists = selectArtists(db, {});
  const albums = withAlbums ? selectAlbums(db, undefined) : [];
  const creditRows = libraryCreditRows(db);
  return { withAlbums, credits, streams, songRows, artists, albums, creditRows };
};

/**
 * The album and artist totals from [read], worked out a step at a time: a
 * step per stored credit, Library row, credited total, streamed song (each
 * resolved on its own step) and ranked entry, so work that runs in slices
 * (the read replay's) never sums the whole history at once. [read] is left as
 * it is, for callers sharing one read.
 */
export function* playedTotalsSteps(read: PlayedTotalsRead): Generator<void, PlayedEntityTotals> {
  if (read.kept !== undefined) return read.kept;
  const { withAlbums } = read;
  const songs = yield* streamedSongsSteps(read.streams, read.songRows);
  const credits: string[] = [];
  for (const { credit, stored } of read.creditRows) {
    credits.push(...readCredits(credit, stored));
    yield;
  }
  const library = yield* streamedCreditResolverSteps({
    artists: read.artists,
    albums: read.albums,
    credits,
    releases: songs.values(),
  });
  const artists = new Map<number | string, PlayedEntityTotal<PlayedArtist>>();
  const albums = new Map<number | string, PlayedEntityTotal<PlayedAlbum>>();
  const artistRows = new Map<number, ArtistRow>();
  for (const row of read.artists) {
    artistRows.set(row.id, row);
    yield;
  }
  const albumRows = new Map<number, AlbumRow>();
  for (const row of read.albums) {
    albumRows.set(row.id, row);
    yield;
  }
  const add = <A extends { readonly id: number | string }>(
    entries: Map<number | string, PlayedEntityTotal<A>>,
    item: A | undefined,
    key: string,
    totals: Pick<EntityPlayTotals, "countedPlays" | "listenedMs" | "latestPlayAt">,
  ) => {
    if (item === undefined) return;
    const previous = entries.get(item.id);
    entries.set(item.id, {
      ...totals,
      id: item.id,
      item,
      sortKey: key,
      countedPlays: (previous?.countedPlays ?? 0) + totals.countedPlays,
      listenedMs: (previous?.listenedMs ?? 0) + totals.listenedMs,
      latestPlayAt: Math.max(previous?.latestPlayAt ?? 0, totals.latestPlayAt),
    });
  };
  if (withAlbums) {
    const albumTotals = yield* albumPlayTotalsSteps(read.credits);
    for (const totals of albumTotals) {
      add(albums, albumRows.get(totals.id), totals.sortKey, totals);
      yield;
    }
  }
  const artistTotals = yield* artistPlayTotalsSteps(read.credits);
  for (const totals of artistTotals) {
    add(artists, artistRows.get(totals.id), totals.sortKey, totals);
    yield;
  }
  // Each streamed song with no file: its artists and album as Core resolves its stream.
  for (const entry of read.streams) {
    const song = songs.get(entry.videoId);
    if (song === undefined) continue;
    const totals = countedSums(entry);
    const resolved = library.resolve(song);
    for (const artist of resolved.artists)
      add(artists, playedArtist(artist, artistRows), sortKey(artist.name), totals);
    const album = resolved.album;
    if (withAlbums && album !== null)
      add(
        albums,
        typeof album.id === "number"
          ? albumRows.get(album.id)
          : { ...album, id: album.id, online: true, albumArtist: album.artists.join(", ") },
        sortKey(album.title),
        totals,
      );
    yield;
  }
  return {
    albums: withAlbums ? yield* rankedTotals(albums.values(), read.albumLimit) : [],
    artists: yield* rankedTotals(artists.values(), read.artistLimit),
  };
}

function* rankedTotals<A extends EntityPlayTotals>(
  entries: Iterable<A>,
  limit = Infinity,
): Generator<void, A[]> {
  if (limit <= 0) return [];
  return Number.isFinite(limit)
    ? yield* topEntityPlaysSteps(entries, Math.floor(limit))
    : yield* rankEntityPlaysSteps(entries, Infinity);
}

/**
 * What the owner keeps, for Core's `followSuggestions` to rank a light
 * listener's suggestions by: every Library song with the artists its credit
 * names, then each playlist's songs (`t:<track id>`, or `yt:<video id>` for a
 * YT Music entry the Library has no song of, credited as a streamed song is),
 * and Favorites as one more playlist. A YT Music entry is the Library song its
 * video id is now (`streamedTrack`), so a playlist holding both counts it once.
 * Deleted playlists and entries are left out.
 */
export const keptArtistSongs = (db: LibraryDatabase): KeptSongs<PlayedArtist> => {
  const library = playedLibrary(db, [], false);
  const artistRows = new Map(library.artists.map((row) => [row.id, row]));
  const trackArtists = new Map<number, KeptSong<PlayedArtist>["artists"][number][]>();
  for (const link of db.all<{ trackId: number; artistId: number }>(
    sql`SELECT track_id AS "trackId", artist_id AS "artistId" FROM track_artists
      ORDER BY track_id, position`,
  )) {
    const artist = artistRows.get(link.artistId);
    if (artist === undefined) continue;
    const artists = trackArtists.get(link.trackId) ?? [];
    artists.push({ name: artist.name, item: artist });
    trackArtists.set(link.trackId, artists);
  }
  const track = (trackId: number): KeptSong<PlayedArtist> => ({
    id: `t:${trackId}`,
    artists: trackArtists.get(trackId) ?? [],
  });
  const streamed = (stored: string): KeptSong<PlayedArtist> | null => {
    const song = readPlaylistYtSong(stored);
    if (song === null) return null;
    return {
      id: `yt:${song.videoId}`,
      artists: library.resolve(song).artists.flatMap((artist) => {
        const item = playedArtist(artist, artistRows);
        return item === undefined ? [] : [{ name: artist.name, item }];
      }),
    };
  };
  const playlists = new Map<number, KeptSong<PlayedArtist>[]>();
  for (const entry of db.all<{ playlistId: number; trackId: number | null; ytSong: string | null }>(
    sql`SELECT playlist_items.playlist_id AS "playlistId",
      coalesce(playlist_items.track_id,
        ${streamedTrack(schema.videoIdIn(schema.playlistItems.ytSong), sql`NULL`)}) AS "trackId",
      playlist_items.yt_song AS "ytSong"
    FROM playlist_items JOIN playlists ON playlists.id = playlist_items.playlist_id
    WHERE NOT playlist_items.deleted AND NOT playlists.deleted`,
  )) {
    const song =
      entry.trackId !== null
        ? track(entry.trackId)
        : entry.ytSong === null
          ? null
          : streamed(entry.ytSong);
    if (song === null) continue;
    const songs = playlists.get(entry.playlistId) ?? [];
    songs.push(song);
    playlists.set(entry.playlistId, songs);
  }
  const favorites = db
    .all<{ trackId: number }>(sql`SELECT track_id AS "trackId" FROM favorites WHERE NOT deleted`)
    .map((row) => track(row.trackId));
  return {
    library: [...trackArtists.keys()].map(track),
    playlists: [...playlists.values(), favorites],
  };
};

/**
 * Home's Recently played resolves this many streamed songs per album it
 * shows, then this many times more until they settle the shelf.
 */
const STREAM_PAGE_GROWTH = 4;

interface StreamedAlbum {
  readonly entry: StreamedListeningTotal;
  readonly album: number | OnlineAlbum;
}

/** Each of [streams] with the album [credited] gives it (none leaves it out), a stream per step. */
function* albumsOfStreamsSteps(
  streams: readonly StreamedListeningTotal[],
  credited: (entry: StreamedListeningTotal) => StreamedAlbum[],
): Generator<void, StreamedAlbum[]> {
  const albums: StreamedAlbum[] = [];
  for (const entry of streams) {
    yield;
    albums.push(...credited(entry));
  }
  return albums;
}

const albumsOfStreams = (
  streams: readonly StreamedListeningTotal[],
  credited: (entry: StreamedListeningTotal) => StreamedAlbum[],
): StreamedAlbum[] => finishSteps(albumsOfStreamsSteps(streams, credited));

/** Whether resolving [songs] needs every streamed song's release id: one names its album without. */
const needsReleases = (songs: ReadonlyMap<string, YtAlbumSong>) =>
  [...songs.values()].some((song) => song.albumId == null && song.album !== null);

type Resolve = ReturnType<typeof playedLibrary>["resolve"];

/** [entry]'s album as [resolve] credits its [song] (none: no album). */
const creditedAlbum = (
  entry: StreamedListeningTotal,
  song: YtAlbumSong | undefined,
  resolve: Resolve | undefined,
): StreamedAlbum[] => {
  const resolved = song === undefined || resolve === undefined ? null : resolve(song).album;
  if (resolved === null) return [];
  if (typeof resolved.id === "string") {
    const album = { ...resolved, id: resolved.id, online: true as const };
    return [{ entry, album: { ...album, albumArtist: resolved.artists.join(", ") } }];
  }
  return [{ entry, album: resolved.id }];
};

/**
 * The album of each of [streams] (streamed songs with no file) it has one for: the album its
 * credits name (a Library album's id or an online album). [resolver] gives the credit resolver,
 * knowing every streamed song's release id when asked with `true`, for a song that names its
 * album without one.
 */
const streamedAlbums = (
  db: LibraryDatabase,
  streams: readonly StreamedListeningTotal[],
  resolver: (releases: boolean) => Resolve,
): StreamedAlbum[] => {
  if (keptTotalsSettled(db)) return keptStreamedAlbums(db, streams);
  const songs = streamedSongsOf(
    db,
    streams.map((entry) => entry.videoId),
  );
  const resolve = streams.length === 0 ? undefined : resolver(needsReleases(songs));
  return albumsOfStreams(streams, (entry) =>
    creditedAlbum(entry, songs.get(entry.videoId), resolve),
  );
};

/**
 * `streamedAlbums` from the kept credits (#1349): each streamed song's album
 * as Core credited it when it was settled, an online one named by its latest
 * played song, without building Core's resolver from the whole Library.
 */
const keptStreamedAlbums = (
  db: LibraryDatabase,
  streams: readonly StreamedListeningTotal[],
): StreamedAlbum[] => {
  const albums = new Map<number, number | OnlineAlbum>();
  if (streams.length > 0)
    for (const row of db.all<{ songId: number; entity: string; item: string | null }>(sql`
      SELECT CAST(substr(play_credits.song, 3) AS integer) AS "songId", play_credits.entity,
        played_entities.item
      FROM play_credits
      LEFT JOIN played_entities ON played_entities.kind = 'album'
        AND played_entities.entity = play_credits.entity
      WHERE play_credits.kind = 'album' AND play_credits.song IN
        (SELECT 's:' || value FROM json_each(${JSON.stringify(streams.map((entry) => entry.songId))}))`))
      albums.set(
        row.songId,
        /^\d+$/u.test(row.entity) ? Number(row.entity) : (JSON.parse(row.item!) as OnlineAlbum),
      );
  return albumsOfStreams(streams, (entry) => {
    const album = albums.get(entry.songId);
    return album === undefined ? [] : [{ entry, album }];
  });
};

/**
 * Merge the already-settled Library shelf [local] with the albums of the
 * songs streamed ([streams]), counted or not, as Core's `recentlyPlayedAlbums`
 * orders them. Only the latest streamed songs are resolved, a page at a time,
 * until they settle the shelf; an online album shows its latest played song's details.
 */
export const recentlyPlayedEntities = (
  db: LibraryDatabase,
  local: readonly AlbumRow[],
  limit: number,
  streams: readonly StreamedListeningTotal[],
): PlayedAlbum[] => {
  if (streams.length === 0) return [...local];
  let library: { readonly releases: boolean; readonly resolve: Resolve } | undefined;
  const resolver = (releases: boolean) => {
    if (library === undefined || (releases && !library.releases))
      library = {
        releases,
        // A song without its release id takes the one another streamed song of its album has.
        resolve: playedLibrary(
          db,
          releases
            ? streamedSongsOf(
                db,
                streams.map((entry) => entry.videoId),
              ).values()
            : [],
        ).resolve,
      };
    return library.resolve;
  };
  return finishSteps(
    recentlyPlayedEntitiesSteps(
      local,
      limit,
      streams,
      localLatestPlays(db, local),
      function* (page) {
        yield;
        return streamedAlbums(db, page, resolver);
      },
      (missing) =>
        selectAlbums(
          db,
          sql`${schema.albums.id} IN (SELECT value FROM json_each(${JSON.stringify(missing)}))`,
        ),
    ),
  );
};

/** When a song of each of the [local] albums was last played, by album. */
const localLatestPlays = (db: LibraryDatabase, local: readonly AlbumRow[]) =>
  db.all<{ albumId: number | string; lastPlayedAt: number }>(sql`
    SELECT tracks.album_id AS "albumId", max(song_totals.last_played_at) AS "lastPlayedAt"
    FROM tracks JOIN song_files ON song_files.track_id = tracks.id
    JOIN song_totals ON song_totals.song_id = song_files.song_id
    WHERE tracks.album_id IN (${sql.join([sql`NULL`, ...local.map((album) => sql`${album.id}`)], sql`, `)})
    GROUP BY tracks.album_id`);

/**
 * `recentlyPlayedEntities`' merge, a step per page of streams: [latestPlays] is when [local]'s
 * albums were last played (`localLatestPlays`), [pageAlbums] gives the albums of a page of
 * streams and [albumRows] the Library's rows of the albums they name. What it's given is left
 * as it is.
 */
function* recentlyPlayedEntitiesSteps(
  local: readonly AlbumRow[],
  limit: number,
  streams: readonly StreamedListeningTotal[],
  latestPlays: readonly { readonly albumId: number | string; readonly lastPlayedAt: number }[],
  pageAlbums: (page: readonly StreamedListeningTotal[]) => Generator<void, StreamedAlbum[]>,
  albumRows: (ids: readonly number[]) => readonly AlbumRow[],
): Generator<void, PlayedAlbum[]> {
  const rows = new Map<number | string, PlayedAlbum>(local.map((album) => [album.id, album]));
  const latest = [...latestPlays];
  // Latest played first; on a tie, the totals written last.
  const newest = streams
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => b.entry.lastPlayedAt - a.entry.lastPlayedAt || b.index - a.index)
    .map(({ entry }) => entry);
  for (let read = 0, page = limit * STREAM_PAGE_GROWTH; ; page *= STREAM_PAGE_GROWTH) {
    yield;
    const albums = yield* pageAlbums(newest.slice(read, page));
    read = Math.min(page, newest.length);
    const missing = [
      ...new Set(
        albums.flatMap(({ album }) =>
          typeof album === "number" && !rows.has(album) ? [album] : [],
        ),
      ),
    ];
    if (missing.length > 0) for (const row of albumRows(missing)) rows.set(row.id, row);
    for (const { entry, album } of albums) {
      const id = typeof album === "number" ? album : album.id;
      // Songs come latest played first: the first one met gives an online album's details.
      if (typeof album !== "number" && !rows.has(id)) rows.set(id, album);
      if (rows.has(id)) latest.push({ albumId: id, lastPlayedAt: entry.lastPlayedAt });
    }
    const complete = read === newest.length;
    // Songs not resolved yet were played at or before the last one resolved.
    const boundary = complete ? -Infinity : newest[read - 1]!.lastPlayedAt;
    const settling = latest
      .filter((song) => song.lastPlayedAt >= boundary)
      .sort((a, b) => b.lastPlayedAt - a.lastPlayedAt);
    const ids = recentlyPlayedAlbums(settling, limit, complete);
    if (ids !== null) return ids.flatMap((id) => rows.get(id) ?? []);
  }
}

export interface PlayedArtistSongs extends ArtistPlays {
  readonly streamedListening: NonNullable<ArtistStatsInput["streamedListening"]>;
  readonly streamedSongPlays: readonly SongPlayTotals[];
}

/**
 * What `playedArtistSongsSteps` works [artistId]'s listening out from, statements only, the
 * same ones however many songs were streamed (#1452): a replayed read runs each in every pass,
 * and the steps after it build the Library-wide credit resolver.
 */
export interface PlayedArtistSongsRows {
  readonly base: ArtistPlays;
  /** The kept credits already selected just this artist. */
  readonly credited?: boolean;
  readonly streams: readonly StreamedListeningTotal[];
  /** Its read up to [now], when a stream was played after [now]; otherwise null. */
  readonly upToNow: readonly StreamedListeningTotal[] | null;
  /** What the streams' songs are made from (`streamedSongsSteps`). */
  readonly songRows: StreamedSongRows;
  /** What the credit resolver matches against: the Library's artists, albums and stored credits. */
  readonly artists: readonly ArtistRow[];
  readonly albums: readonly AlbumRow[];
  readonly creditRows: readonly { readonly credit: string; readonly stored: string | null }[];
}

/** What `playedArtistSongs` reads of [artistId]'s listening, statements only. */
export const playedArtistSongsRead = (
  db: LibraryDatabase,
  artistId: number,
  now: number,
): PlayedArtistSongsRows => {
  const base = artistPlays(db, artistId, now);
  const credited = keptTotalsSettled(db);
  const among = credited
    ? sql`SELECT CAST(substr(song, 3) AS integer) FROM play_credits
    WHERE kind = 'artist' AND entity = ${String(artistId)}`
    : undefined;
  const streamed = streamedTotalsQuery(undefined, among);
  const streams = db.all<StreamedListeningTotal>(streamed);
  if (streams.length === 0)
    return {
      base,
      streams,
      upToNow: null,
      songRows: { kept: [], snapshots: [] },
      artists: [],
      albums: [],
      creditRows: [],
    };
  return {
    base,
    credited,
    streams,
    // Read when any stream ran past [now]: the steps use it only when one of the artist's did.
    upToNow: streams.some((entry) => entry.lastPlayedAt > now)
      ? db.all<StreamedListeningTotal>(streamedTotalsQuery({ from: null, to: now }, among))
      : null,
    // The streams' own statement picks their songs, not a list made here.
    songRows: streamedSongRows(db, sql`SELECT "videoId" FROM (${streamed})`),
    artists: credited ? [] : selectArtists(db, {}),
    albums: credited ? [] : selectAlbums(db, undefined),
    creditRows: credited ? [] : libraryCreditRows(db),
  };
};

/**
 * `playedArtistSongs` for [artistId] from [rows] (`playedArtistSongsRead`), worked out a step
 * at a time: the credit resolver a credit, artist or album per step, the streams and merged
 * plays one per step (#1452). [rows] is left as it is.
 */
export function* playedArtistSongsSteps(
  rows: PlayedArtistSongsRows,
  artistId: number,
  now: number,
): Generator<void, PlayedArtistSongs> {
  const { base, streams } = rows;
  if (streams.length === 0) return { ...base, streamedListening: [], streamedSongPlays: [] };
  const songs = yield* streamedSongsSteps(streams, rows.songRows);
  const credits: string[] = [];
  for (const { credit, stored } of rows.creditRows) {
    credits.push(...readCredits(credit, stored));
    yield;
  }
  const library = rows.credited
    ? null
    : yield* streamedCreditResolverSteps({
        artists: rows.artists,
        albums: rows.albums,
        credits,
        releases: [],
      });
  // The streamed songs with no file Core credits to the artist; the rest are in [base].
  const credited = (entry: StreamedListeningTotal): boolean => {
    if (library === null) return true;
    const song = songs.get(entry.videoId);
    return (
      song !== undefined && library.resolve(song).artists.some((artist) => artist.id === artistId)
    );
  };
  function* creditedOf(entries: readonly StreamedListeningTotal[]) {
    const kept: StreamedListeningTotal[] = [];
    for (const entry of entries) {
      if (credited(entry)) kept.push(entry);
      yield;
    }
    return kept;
  }
  const theirs = yield* creditedOf(streams);
  const upToNow =
    rows.upToNow !== null && theirs.some((entry) => entry.lastPlayedAt > now)
      ? yield* creditedOf(rows.upToNow)
      : theirs;
  return {
    ...base,
    // Listening sums every play's time and takes the latest play, skipped ones included.
    streamedListening: theirs.map((entry) => ({
      countedPlays: entry.countedPlays,
      listenedMs: entry.listenedMs,
      lastPlayedAt: entry.lastPlayedAt,
    })),
    streamedSongPlays: upToNow
      .filter((entry) => entry.countedPlays > 0)
      .map((entry) => ({
        song: { kind: "yt" as const, videoId: entry.videoId },
        sortKey: sortKey(songs.get(entry.videoId)?.title ?? ""),
        ...countedSums(entry),
      })),
  };
}

/**
 * Keep the artist's indexed Library read; add per-video summaries without
 * scanning their events. The all-time streamed totals are the plays up to
 * [now] as well, unless one started after [now] (a phone whose clock ran ahead).
 */
export const playedArtistSongs = (
  db: LibraryDatabase,
  artistId: number,
  now: number,
): PlayedArtistSongs =>
  finishSteps(playedArtistSongsSteps(playedArtistSongsRead(db, artistId, now), artistId, now));

/**
 * When each of the artists [ids] (a Library artist's id, or an online one's) had their first
 * counted play ever, credited as `playedEntityTotals` credits them (a song by its own credit,
 * a streamed song with no file as Core resolves it), in no order; an artist never played isn't
 * listed. From the kept credits, or the history while those settle. With [importsFirst], an
 * artist with an imported play was heard before everything (`firstPlaySql`).
 */
export const playedArtistFirstPlays = (
  db: LibraryDatabase,
  ids: readonly (number | string)[],
  importsFirst = false,
): ArtistFirstPlay[] =>
  keptArtistFirstPlays(db, ids, importsFirst) ?? summedArtistFirstPlays(db, ids, importsFirst);

/**
 * `playedArtistFirstPlays` with every streamed song resolved again: what the kept credits are
 * checked against, and read while they settle. Reads each streamed song's first play through
 * the plays' song index.
 */
export const summedArtistFirstPlays = (
  db: LibraryDatabase,
  ids: readonly (number | string)[],
  importsFirst = false,
): ArtistFirstPlay[] => {
  const wanted = new Set(ids);
  const firsts = new Map<number | string, number>();
  const played = (id: number | string, at: number) => {
    const first = firsts.get(id);
    if (wanted.has(id) && (first === undefined || at < first)) firsts.set(id, at);
  };
  const library = ids.filter((id): id is number => typeof id === "number");
  for (const first of library.length === 0 ? [] : artistFirstPlays(db, library, importsFirst))
    played(first.id, first.firstPlayAt);
  const streams = db.all<{ videoId: string; firstPlayAt: number }>(sql`
    WITH streamed AS (${streamedTotalsQuery()})
    SELECT "videoId", ${firstPlaySql(sql`streamed."songId"`, importsFirst)} AS "firstPlayAt"
    FROM streamed WHERE "countedPlays" > 0`);
  if (streams.length === 0) return [...firsts].map(([id, firstPlayAt]) => ({ id, firstPlayAt }));
  const songs = streamedSongsOf(
    db,
    streams.map((entry) => entry.videoId),
  );
  const resolve = playedLibrary(db, songs.values()).resolve;
  for (const entry of streams) {
    const song = songs.get(entry.videoId);
    if (song === undefined) continue;
    for (const artist of resolve(song).artists) played(artist.id, entry.firstPlayAt);
  }
  return [...firsts].map(([id, firstPlayAt]) => ({ id, firstPlayAt }));
};

/**
 * What a Recap of [window] is computed from (Core's `recap`), streamed plays
 * included and credited as Stats credits them: each song's counted plays (a
 * Library song by its id, a streamed song the Library hasn't by its video
 * id), each album's and artist's (their rows with them), the genres of the
 * Library's songs and known streamed songs, and the artists' first plays.
 */
export interface RecapPlays {
  readonly songs: readonly EntityPlayTotals[];
  readonly artists: readonly PlayedEntityTotal<PlayedArtist>[];
  readonly albums: readonly PlayedEntityTotal<PlayedAlbum>[];
  readonly songGenres: readonly RecapSongGenre[];
  readonly artistFirstPlays: readonly ArtistFirstPlay[];
}

export const recapPlays = (
  db: LibraryDatabase,
  window: StatsWindow,
  includeStreamedGenres = true,
): RecapPlays => {
  const songs = readPart("songs", () =>
    songPlayTotals(db, window).map(({ song, ...totals }) => ({
      ...totals,
      id: song.kind === "library" ? song.id : song.videoId,
    })),
  );
  const { albums, artists } = readPart("albums and artists", () => playedEntityTotals(db, window));
  return {
    songs,
    artists,
    albums,
    songGenres: readPart("genres", () =>
      songGenres(db, countedGenreSongIds(songs), includeStreamedGenres),
    ),
    artistFirstPlays:
      artists.length === 0
        ? []
        : playedArtistFirstPlays(
            db,
            artists.map((artist) => artist.id),
          ),
  };
};
