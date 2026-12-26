/**
 * Play history and the Home tab's sections, as queries over the library
 * database. Kept free of Expo so the store tests run them against a real
 * SQLite in plain Node (`testDatabase.ts`); `LibraryStore` calls them.
 */
import {
  finishSteps,
  dislikeKeys,
  favoriteSongs,
  isDisliked,
  rankMostPlayed,
  recentlyPlayedAlbums,
  parseTrackId,
  recordingKey,
  snapshotSongVideoId,
  ytSongArtist,
  type MixedSong,
  type YtAlbumSong,
  type PlayEvent,
  UNKNOWN_SONG_TITLE,
  UNKNOWN_ARTIST,
  identityKey,
} from "@wave/core";
import { and, desc, eq, inArray, isNotNull, isNull, max, sql, type SQL } from "drizzle-orm";

import type { AlbumRow, SongRow } from "../types.ts";
import { settlePlayWrite } from "./keptPlayTotals.ts";
import type { LibraryDatabase } from "./database.ts";
import { removeDislikes } from "./dislikes.ts";
import * as schema from "./schema.ts";
import { selectStreamedFavorites } from "./favoritesWithoutFile.ts";
import {
  linkToSong,
  songFileSql,
  songOfTrack,
  songsOfTracks,
  songVideoSql,
  streamCandidate,
} from "./songs.ts";
import { starSongs, type UnstarredSong } from "./stars.ts";
import { playRecordingKey } from "./sync.ts";
import { selectAlbums } from "./albums.ts";
import { streamedSongsOf } from "./streamedSongs.ts";
import {
  recentlyPlayedEntities,
  streamedListeningTotals,
  type PlayedAlbum,
} from "./playedEntities.ts";
import {
  recentlyPlayedRead,
  recentlyPlayedSteps,
  type RecentlyPlayedEntry,
} from "./recentlyPlayed.ts";
import { BY_TITLE, inScope, songColumns, songRows, type TrackScope } from "./tracks.ts";

/**
 * A Most Played song with its number of counted plays: a Library song (its
 * streamed plays included), or a streamed song the Library hasn't.
 */
export type MostPlayedRow = MixedSong<YtAlbumSong, SongRow> & { readonly playCount: number };

/** A starred song, with when it was starred (Favorites can be sorted by it). */
export interface FavoriteRow extends SongRow {
  readonly starredAt: number;
}

export interface HomeSections {
  /** Albums by when their newest song entered the library, newest first. */
  readonly recentlyAdded: readonly AlbumRow[];
  /** Where the owner played from (Recently played's cards), the latest played first. */
  readonly recentlyPlayed: readonly RecentlyPlayedEntry[];
  /** Songs by counted plays (Core's rule), then by their latest counted play, then latest added. */
  readonly mostPlayed: readonly MostPlayedRow[];
  /**
   * Starred songs, the most recently starred first: Library songs, and the
   * favorites without a file that stream (a YT Music song).
   */
  readonly favorites: readonly HomeFavoriteRow[];
}

/** A Home Favorites song: a starred Library song, or a favorite without a file that streams. */
export type HomeFavoriteRow = MixedSong<YtAlbumSong, SongRow>;

/** How many albums each Home shelf shows. */
const SHELF = 12;
/** How many songs each Home list shows. */
const LIST = 10;
/** Recently played's See all reads this many songs per album it shows, then this many times more until settled. */
const PAGE_GROWTH = 4;

/** What can change about a play while it goes on. */
const progress = (play: PlayEvent) => ({
  listenedMs: Math.round(play.listenedMs),
  durationMs: play.durationMs === null ? null : Math.round(play.durationMs),
  endReason: play.endReason,
  counted: play.counted,
});

/**
 * Records a play as it starts, with its song's recording key, as the play
 * going on now (`ongoing`: the one before, if it never ended, is over, unless
 * it's [overlapping], still fading out in a crossfade and ended on its own);
 * returns its row id, to update it as it goes on.
 */
export const recordPlay = (
  db: LibraryDatabase,
  play: PlayEvent,
  overlapping = false,
  streamedSong?: YtAlbumSong,
): number =>
  db.transaction((tx) => {
    const { playEvents } = schema;
    if (!overlapping)
      tx.update(playEvents).set({ ongoing: false }).where(eq(playEvents.ongoing, true)).run();
    const ref = parseTrackId(play.trackId);
    const videoId = ref?.kind === "yt" ? ref.videoId : null;
    if (videoId !== null && streamedSong?.videoId !== videoId)
      throw new Error("Streamed play needs its queued song");
    // Only what the snapshot keeps, not every `songColumns` one.
    const { tracks, artists, albums, artwork } = schema;
    const song =
      videoId === null
        ? tx
            .select({
              title: tracks.title,
              artist: tracks.artistCredit,
              album: albums.title,
              artworkPath: artwork.path,
              thumbPath: artwork.thumbPath,
            })
            .from(tracks)
            .innerJoin(artists, eq(tracks.artistId, artists.id))
            .innerJoin(albums, eq(tracks.albumId, albums.id))
            .leftJoin(artwork, eq(tracks.artworkHash, artwork.hash))
            .where(eq(tracks.id, Number(play.trackId)))
            .get()
        : undefined;
    const streamedKey =
      videoId === null
        ? null
        : recordingKey({
            title: streamedSong!.title,
            album: streamedSong!.album,
            albumArtist: streamedSong!.artists[0] ?? "",
            discNumber: null,
            trackNumber: null,
          });
    // The play's song: its file's, or the one its stream links to (Core's rules).
    const songId =
      videoId === null
        ? songOfTrack(tx, Number(play.trackId))
        : (() => {
            const { candidate, credit } = streamCandidate(streamedSong!, streamedKey);
            return linkToSong(tx, candidate, credit).songId;
          })();
    const id = tx
      .insert(playEvents)
      .values({
        trackId: videoId === null ? Number(play.trackId) : null,
        videoId,
        streamedSong: videoId === null ? null : streamedSong,
        songId,
        recordingKey: videoId === null ? playRecordingKey(Number(play.trackId)) : streamedKey,
        startedAt: play.startedAt,
        snapshot:
          videoId !== null
            ? {
                title: streamedSong!.title,
                artist: ytSongArtist(streamedSong!),
                album: streamedSong!.album,
                artworkPath: null,
                thumbPath: null,
                artworkUrl: streamedSong!.artworkUrl,
              }
            : {
                title: song?.title ?? UNKNOWN_SONG_TITLE,
                artist: song?.artist ?? "",
                album: song?.album ?? null,
                artworkPath: song?.artworkPath ?? null,
                thumbPath: song?.thumbPath ?? null,
              },
        contextType: play.context?.kind ?? null,
        contextId: play.context?.id ?? null,
        source: play.source,
        ongoing: true,
        ...progress(play),
      })
      .returning({ id: playEvents.id })
      .get().id;
    // The kept totals (#1349) count and credit the play's song within the write when they can.
    settlePlayWrite(tx);
    return id;
  });

/**
 * Brings a recorded play up to date: listened time, length, how it ended (so far), counted. One
 * removed from Listening History stays removed.
 */
export const updatePlay = (db: LibraryDatabase, id: number, play: PlayEvent): void =>
  db.transaction((tx) => {
    tx.update(schema.playEvents).set(progress(play)).where(eq(schema.playEvents.id, id)).run();
    settlePlayWrite(tx);
  });

/**
 * Records how a play ended: it no longer changes, so it can go to the Wave account. Returns
 * whether the owner removed it from Listening History meanwhile: its end then teaches nothing.
 */
export const endPlay = (db: LibraryDatabase, id: number, play: PlayEvent): boolean =>
  db.transaction((tx) => {
    const ended = tx
      .update(schema.playEvents)
      .set({ ...progress(play), ongoing: false })
      .where(eq(schema.playEvents.id, id))
      .returning({ removed: schema.playEvents.removed })
      .all();
    settlePlayWrite(tx);
    return ended.some((row) => row.removed);
  });

/** The ids of the song a queue's [trackId] plays, as a subquery; null for no song's id. */
export const songsOfTrack = (trackId: string): SQL | null => {
  const ref = parseTrackId(trackId);
  if (ref === null) return null;
  return ref.kind === "library"
    ? sql`SELECT song_id FROM song_files WHERE track_id = ${ref.id}`
    : sql`SELECT song_id FROM song_aliases WHERE alias = ${`v:${ref.videoId}`}`;
};

/**
 * Whether [play]'s song (#2468: its file and its videos are one) had a counted play that started
 * before it. By when they started, so the answer is the same however late it's read: once [play]
 * itself counts, or after later plays.
 */
export const songPlayedBefore = (
  db: LibraryDatabase,
  play: Pick<PlayEvent, "trackId" | "startedAt">,
): boolean => {
  const songs = songsOfTrack(play.trackId);
  if (songs === null) return false;
  return (
    db.all(sql`SELECT 1 FROM play_events
      WHERE song_id IN (${songs}) AND started_at < ${play.startedAt} AND counted = 1
        AND NOT removed LIMIT 1`).length > 0
  );
};

/**
 * The first artist [play]'s song credits, by key, and whether a song crediting them had a counted
 * play that started before it; null for a song with no known artist.
 */
export const artistPlayedBefore = (
  db: LibraryDatabase,
  play: Pick<PlayEvent, "trackId" | "startedAt">,
): { readonly key: string; readonly played: boolean } | null => {
  const songs = songsOfTrack(play.trackId);
  if (songs === null) return null;
  // A song with a file goes by its file's credit, any other by the one it keeps (`songCredits.ts`).
  const [artist] = db.all<{ key: string; played: number }>(sql`
    WITH credited AS (
      SELECT ar.key, 0 AS kept, ta.position FROM song_files f
        JOIN track_artists ta ON ta.track_id = f.track_id JOIN artists ar ON ar.id = ta.artist_id
        WHERE f.song_id IN (${songs})
      UNION ALL SELECT artist_key, 1, position FROM song_artists WHERE song_id IN (${songs})
      ORDER BY 2, 3 LIMIT 1),
    theirs AS (
      SELECT f.song_id FROM artists ar JOIN track_artists ta ON ta.artist_id = ar.id
        JOIN song_files f ON f.track_id = ta.track_id WHERE ar.key = (SELECT key FROM credited)
      UNION SELECT song_id FROM song_artists WHERE artist_key = (SELECT key FROM credited))
    SELECT key, EXISTS (
      SELECT 1 FROM theirs t CROSS JOIN play_events e ON e.song_id = t.song_id
      WHERE e.started_at < ${play.startedAt} AND e.counted = 1 AND NOT e.removed) AS played
    FROM credited`);
  // Files with no artist tag share one name: no artist to tell.
  if (artist === undefined || artist.key === identityKey(UNKNOWN_ARTIST)) return null;
  return { key: artist.key, played: artist.played === 1 };
};

/** A recorded play with its row id. */
export interface RecordedPlay {
  readonly id: number;
  readonly play: PlayEvent;
}

/**
 * The play going on, as it was last brought up to date; `PlayHistory` picks
 * it back up when JS restarts while the player kept going.
 */
export const latestPlay = (db: LibraryDatabase): RecordedPlay | null => {
  const row = db
    .select()
    .from(schema.playEvents)
    // Imported plays (BlackPlayer's) and plays from the Wave account never went on in this player.
    .where(and(isNull(schema.playEvents.importedFrom), eq(schema.playEvents.ongoing, true)))
    .orderBy(desc(schema.playEvents.id))
    .limit(1)
    .get();
  if (row === undefined) return null;
  return {
    id: row.id,
    play: {
      trackId: row.videoId === null ? String(row.trackId) : `yt:${row.videoId}`,
      context:
        row.contextType === null ? null : { kind: row.contextType, id: row.contextId ?? null },
      startedAt: row.startedAt,
      listenedMs: row.listenedMs,
      durationMs: row.durationMs,
      endReason: row.endReason,
      counted: row.counted,
      source: row.source,
    },
  };
};

/** Albums by id with Tracks in [scope], with their track count and length, in the order of `ids`. */
const albumsInOrder = (
  db: LibraryDatabase,
  ids: readonly number[],
  scope: TrackScope,
): AlbumRow[] => {
  if (ids.length === 0) return [];
  const rows = selectAlbums(db, inArray(schema.albums.id, [...ids]), undefined, scope);
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.flatMap((id) => byId.get(id) ?? []);
};

const recentlyAddedAlbums = (db: LibraryDatabase, scope: TrackScope, limit = SHELF): AlbumRow[] => {
  const { tracks } = schema;
  const ids = db
    .select({ id: tracks.albumId })
    .from(tracks)
    .groupBy(tracks.albumId)
    .orderBy(desc(max(tracks.addedAt)), desc(tracks.albumId))
    .limit(limit)
    .all()
    .map((row) => row.id);
  return albumsInOrder(db, ids, scope);
};

/**
 * Albums of the songs played, the latest played first (Core's
 * `recentlyPlayedAlbums`): played songs read by their latest play through
 * `song_totals`, a page at a time, until the page settles the list. The
 * desktop's Recently played and its See all; the phone's shelf shows where
 * the owner played from instead (`recentlyPlayedEntries`).
 */
export const recentlyPlayedAlbumShelf = (
  db: LibraryDatabase,
  scope: TrackScope = "library",
  limit = SHELF,
): PlayedAlbum[] => {
  const local = recentlyPlayedLocal(db, scope, limit);
  return scope === "files"
    ? local
    : recentlyPlayedEntities(db, local, limit, streamedListeningTotals(db));
};

/** Recently played's Library albums (its songs' files'), before the streamed songs are merged in. */
const recentlyPlayedLocal = (db: LibraryDatabase, scope: TrackScope, limit: number): AlbumRow[] => {
  for (let page = Math.min(limit, SHELF) * PAGE_GROWTH; ; page *= PAGE_GROWTH) {
    const read = db.all<{ albumId: number | null; lastPlayedAt: number }>(
      sql`WITH latest AS (
          SELECT song_id, last_played_at FROM song_totals ORDER BY last_played_at DESC LIMIT ${page})
        SELECT tracks.album_id AS "albumId", latest.last_played_at AS "lastPlayedAt" FROM latest
        LEFT JOIN tracks ON tracks.id = ${songFileSql(sql`latest.song_id`)}
        ORDER BY latest.last_played_at DESC`,
    );
    const songs = read.flatMap((song) =>
      song.albumId === null ? [] : [{ albumId: song.albumId, lastPlayedAt: song.lastPlayedAt }],
    );
    const ids = recentlyPlayedAlbums(songs, limit, read.length < page);
    if (ids !== null) return albumsInOrder(db, ids, scope);
  }
};

/** A song of Most played as `song_totals` ranks it, and what it shows as. */
interface MostPlayedSong {
  readonly songId: number;
  readonly countedPlays: number;
  readonly lastCountedAt: number | null;
  readonly trackId: number | null;
  readonly videoId: string | null;
  /** 1 when its file is on this phone (SQLite's boolean), else 0 or null. */
  readonly onDevice: number | null;
}

/**
 * Songs by counted plays, then by their latest counted play (Core's `rankMostPlayed`): the top
 * of `song_totals`, every play of a song counted once (its files, past and present, and its
 * streams), read in that order until the list is full. A song shows as its file, else (in the
 * Library's scope) its stream, else as its song keeps it, which a tap searches YouTube Music
 * for (#2472). With [scope] "files", only songs with a file.
 */
const mostPlayedRead = (db: LibraryDatabase, scope: TrackScope) => {
  let top: MostPlayedSong[] = [];
  for (let page = LIST; ; page *= PAGE_GROWTH) {
    // A full tie goes to the latest song, as to the latest added file (`rankMostPlayed`).
    const read = db.all<MostPlayedSong>(
      sql`WITH top AS (
          SELECT song_id, counted_plays, last_counted_at FROM song_totals
          WHERE counted_plays > 0 ORDER BY counted_plays DESC, last_counted_at DESC, song_id DESC LIMIT ${page}),
        shown AS (SELECT top.*, ${songFileSql(sql`top.song_id`)} AS track_id FROM top)
        SELECT song_id AS "songId", counted_plays AS "countedPlays",
          last_counted_at AS "lastCountedAt", track_id AS "trackId",
          CASE WHEN track_id IS NULL THEN ${songVideoSql(sql`shown.song_id`)} END AS "videoId",
          (SELECT tracks.path IS NOT NULL FROM tracks WHERE tracks.id = shown.track_id)
            AS "onDevice"
        FROM shown`,
    );
    top = read.filter((song) =>
      song.trackId !== null ? scope === "library" || song.onDevice === 1 : scope === "library",
    );
    if (top.length >= LIST || read.length < page) break;
  }
  const files = top.flatMap((song) => (song.trackId === null ? [] : [song.trackId]));
  const rows = new Map<number, SongRow>(
    (files.length === 0
      ? []
      : songRows(
          db,
          scope,
          sql`WHERE tracks.id IN (SELECT value FROM json_each(${JSON.stringify(files)}))`,
        )
    ).map((row) => [row.id, row]),
  );
  const ranked = rankMostPlayed(
    top.flatMap((song) =>
      song.trackId !== null && rows.has(song.trackId) ? [{ ...song, id: song.trackId }] : [],
    ),
    // A song with neither file nor video shows as its song keeps it (Core's `snapshotSongVideoId`).
    top.flatMap((song) =>
      song.trackId === null
        ? [{ ...song, videoId: song.videoId ?? snapshotSongVideoId(song.songId), trackId: null }]
        : [],
    ),
    LIST,
  );
  const songs = streamedSongsOf(
    db,
    ranked.flatMap(({ song }) => (song.kind === "yt" ? [song.videoId] : [])),
  );
  return { ranked, rows, songs };
};

function* mostPlayedSteps({
  ranked,
  rows,
  songs,
}: ReturnType<typeof mostPlayedRead>): Generator<void, MostPlayedRow[]> {
  const result: MostPlayedRow[] = [];
  for (const { song, countedPlays } of ranked) {
    if (song.kind === "library") {
      const track = rows.get(song.id);
      if (track !== undefined) result.push({ source: "library", track, playCount: countedPlays });
    } else {
      const streamedSong = songs.get(song.videoId);
      if (streamedSong !== undefined)
        result.push({ source: "stream", song: streamedSong, playCount: countedPlays });
    }
    yield;
  }
  return result;
}

/**
 * The starred song's first Library file stands for it: a song with two copies is listed
 * once (the `favorites` view has a row per file).
 */
const FIRST_FILE = sql`NOT EXISTS (SELECT 1 FROM song_files AS other
  JOIN tracks AS other_track ON other_track.id = other.track_id
  WHERE other.song_id = ${schema.favorites.songId} AND other.track_id < ${schema.favorites.trackId})`;

const recentFavorites = (db: LibraryDatabase, scope: TrackScope): FavoriteRow[] => {
  const { favorites, tracks, artists, albums, artwork } = schema;
  return db
    .select({ ...songColumns, starredAt: favorites.addedAt })
    .from(favorites)
    .innerJoin(tracks, inScope(eq(favorites.trackId, tracks.id), scope))
    .innerJoin(artists, eq(tracks.artistId, artists.id))
    .innerJoin(albums, eq(tracks.albumId, albums.id))
    .leftJoin(artwork, eq(tracks.artworkHash, artwork.hash))
    .where(and(eq(favorites.deleted, false), FIRST_FILE))
    .orderBy(desc(favorites.addedAt), desc(favorites.trackId))
    .limit(LIST)
    .all();
};

/** The newest starred songs without a file that stream, up to [LIST], as Favorites lists them. */
const recentStreamedFavorites = (
  db: LibraryDatabase,
): { readonly song: YtAlbumSong; readonly starredAt: number }[] =>
  selectStreamedFavorites(db, LIST).flatMap((favorite) =>
    favorite.song.source === "stream"
      ? [{ song: favorite.song.song, starredAt: favorite.addedAt }]
      : [],
  );

/**
 * Home's Favorites: the [LIST] most recently starred songs. In [scope]
 * "files" (Android Auto) only Library songs with a file; otherwise the
 * starred songs without a file that stream too, a Library song first on the
 * same star date.
 */
const recentFavoriteSongs = (db: LibraryDatabase, scope: TrackScope): HomeFavoriteRow[] => {
  const library = recentFavorites(db, scope);
  const streamed = scope === "files" ? [] : recentStreamedFavorites(db);
  const rows: HomeFavoriteRow[] = [];
  let l = 0;
  let s = 0;
  while (rows.length < LIST && (l < library.length || s < streamed.length)) {
    const track = library[l];
    const stream = streamed[s];
    if (track !== undefined && (stream === undefined || track.starredAt >= stream.starredAt)) {
      const { starredAt: _starredAt, ...song } = track;
      rows.push({ source: "library", track: song });
      l += 1;
    } else if (stream !== undefined) {
      rows.push({ source: "stream", song: stream.song });
      s += 1;
    }
  }
  return rows;
};

/**
 * Library › Favorites: the starred songs with a Library file, each once (by its first file),
 * with when each was starred, the most recent first.
 */
export const listFavorites = (db: LibraryDatabase): FavoriteRow[] => {
  const { favorites, tracks, artists, albums, artwork } = schema;
  return db
    .select({ ...songColumns, starredAt: favorites.addedAt })
    .from(favorites)
    .innerJoin(tracks, eq(favorites.trackId, tracks.id))
    .innerJoin(artists, eq(tracks.artistId, artists.id))
    .innerJoin(albums, eq(tracks.albumId, albums.id))
    .leftJoin(artwork, eq(tracks.artworkHash, artwork.hash))
    .where(and(eq(favorites.deleted, false), FIRST_FILE))
    .orderBy(desc(favorites.addedAt), ...BY_TITLE)
    .all();
};

/** The ids of every starred track (unstarred ones, tombstones, aren't). */
export const selectFavoriteTrackIds = (db: LibraryDatabase): number[] =>
  db
    .select({ trackId: schema.favorites.trackId })
    .from(schema.favorites)
    .where(eq(schema.favorites.deleted, false))
    .all()
    .map((row) => row.trackId);

/**
 * The recording key (Core's `recordingKey`) of every song ever played, each
 * once, including songs whose files have since left the Library. Discover
 * mixes leave them out.
 */
export const playedRecordingKeys = (db: LibraryDatabase): string[] =>
  db
    .selectDistinct({ key: schema.playEvents.recordingKey })
    .from(schema.playEvents)
    .where(
      and(
        isNotNull(schema.playEvents.recordingKey),
        isNotNull(schema.playEvents.trackId),
        eq(schema.playEvents.removed, false),
      ),
    )
    .all()
    .flatMap((row) => (row.key === null ? [] : [row.key]));

/** SQLite caps the variables in one statement; batches stay well under it. */
const BATCH = 500;

/**
 * The stars alone, as [setFavorites] writes them, in [tx]: on the songs of the tracks
 * [trackIds] (`stars.ts`), so every file of a starred song is starred. Returns the stars an
 * unstar took off.
 */
export const writeFavorites = (
  tx: LibraryDatabase,
  trackIds: readonly number[],
  on: boolean,
  now: number,
  addedAt: number = now,
): UnstarredSong[] => starSongs(tx, songsOfTracks(tx, trackIds), on, now, addedAt);

/** What `setFavorites` changed besides the stars asked for. */
export interface FavoritesSet {
  /** The keys of the dislikes a star removed. */
  readonly undisliked: readonly string[];
  /** The stars an unstar took off, for Undo (`restoreStars`). */
  readonly unstarred: readonly UnstarredSong[];
}

/**
 * Removes the dislikes of the tracks just starred, in [tx]: a favorite isn't
 * disliked (Core's `favoriteSongs`). A track's dislike is kept under its id
 * or, set while the song was streamed, under its video. Returns the keys of
 * the dislikes removed.
 */
const removeStarredDislikes = (
  tx: LibraryDatabase,
  trackIds: readonly number[],
  now: number,
): string[] => {
  const { dislikes, tracks } = schema;
  const disliked = new Set(
    tx
      .select({ key: dislikes.songKey })
      .from(dislikes)
      .where(eq(dislikes.deleted, false))
      .all()
      .map((row) => row.key),
  );
  if (disliked.size === 0) return [];
  const videos = new Map<number, string | null>();
  for (let start = 0; start < trackIds.length; start += BATCH) {
    const rows = tx
      .select({ id: tracks.id, videoId: tracks.videoId })
      .from(tracks)
      .where(inArray(tracks.id, trackIds.slice(start, start + BATCH)))
      .all();
    for (const row of rows) videos.set(row.id, row.videoId);
  }
  const { changes } = favoriteSongs(
    trackIds.map((id) => {
      const song = { id, videoId: videos.get(id) };
      return { song, favorite: false, disliked: isDisliked(disliked, song) };
    }),
    true,
  );
  const keys = [
    ...new Set(changes.removeDislike.flatMap(dislikeKeys).filter((key) => disliked.has(key))),
  ];
  removeDislikes(tx, keys, now);
  return keys;
};

/**
 * Stars ([on]) or unstars the songs of many tracks in one transaction (`writeFavorites`),
 * stamping each star that changes (`changeStamp`). Songs starred already keep when they were
 * starred; unstarring leaves the star as a tombstone, and starring again brings it back,
 * starred at [addedAt]. A star removes its song's dislike, whoever sets it (a menu, an
 * import); unstarring leaves the dislikes alone.
 */
export const setFavorites = (
  db: LibraryDatabase,
  trackIds: readonly number[],
  on: boolean,
  now: number,
  addedAt: number = now,
): FavoritesSet =>
  db.transaction((tx) => {
    const unstarred = writeFavorites(tx, trackIds, on, now, addedAt);
    return { undisliked: on ? removeStarredDislikes(tx, trackIds, now) : [], unstarred };
  });

/** Home's sections that follow plays: they change as songs are played, nothing else does. */
export type HomePlays = Pick<HomeSections, "recentlyPlayed" | "mostPlayed">;

/** Recently Added, which only songs entering or leaving the library change. */
export const homeAdded = (
  db: LibraryDatabase,
  scope: TrackScope = "library",
): Pick<HomeSections, "recentlyAdded"> => ({ recentlyAdded: recentlyAddedAlbums(db, scope) });

/**
 * Recently played, from the plays (`recentlyPlayedEntries`), and Most Played,
 * from the songs' totals (`song_totals`).
 */
export const homePlays = (db: LibraryDatabase, scope: TrackScope = "library"): HomePlays =>
  finishSteps(homePlaysSteps(homePlaysRead(db, scope)));

export interface HomePlaysRead {
  readonly recent: ReturnType<typeof recentlyPlayedRead>;
  readonly most: ReturnType<typeof mostPlayedRead>;
}

/** The shelf rows and their lookups, ready to assemble a card per step. */
export const homePlaysRead = (
  db: LibraryDatabase,
  scope: TrackScope = "library",
): HomePlaysRead => ({
  recent: recentlyPlayedRead(db, scope),
  most: mostPlayedRead(db, scope),
});

export function* homePlaysSteps(read: HomePlaysRead): Generator<void, HomePlays> {
  return {
    recentlyPlayed: yield* recentlyPlayedSteps(read.recent),
    mostPlayed: yield* mostPlayedSteps(read.most),
  };
}

/** How many albums a desktop shelf's See all list may hold. */
const SEE_ALL = 1_000;

/** Recently added's See all: its shelf's order, past the 12 it shows. */
export const recentlyAddedList = (db: LibraryDatabase): AlbumRow[] =>
  recentlyAddedAlbums(db, "library", SEE_ALL);

/** Recently played's See all on the desktop: its albums, past the 12 it shows, streamed ones included. */
export const recentlyPlayedList = (db: LibraryDatabase): PlayedAlbum[] =>
  recentlyPlayedAlbumShelf(db, "library", SEE_ALL);

/** Favorites, which stars change. */
export const homeFavorites = (
  db: LibraryDatabase,
  scope: TrackScope = "library",
): Pick<HomeSections, "favorites"> => ({ favorites: recentFavoriteSongs(db, scope) });

/** The Home tab's sections, of the Tracks in [scope] (Android Auto's Home: those with a file). */
export const homeSections = (db: LibraryDatabase, scope: TrackScope = "library"): HomeSections => ({
  ...homeAdded(db, scope),
  ...homePlays(db, scope),
  ...homeFavorites(db, scope),
});
