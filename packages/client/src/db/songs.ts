/**
 * Songs (#2468; docs/spec.md, Track identity): the identity plays point at. A song holds its
 * aliases (`song_aliases`: its current Library files, videos, recording keys, recordings and
 * credits, Core's `songAliases`), its credit (`songs`, `song_artists`) and every Library file
 * it has had (`song_files`, which keeps a deleted file's song). Core decides which song a file,
 * stream or play belongs to (`linkSong`); this module looks the aliases up and applies what it
 * decides, one candidate at a time, so each costs one indexed lookup.
 *
 * Every play has its song (`play_events.song_id`): `recordPlay` and a pull link theirs, and a
 * play of a Library file takes its file's song by trigger (migration `0086_songs`), which also
 * covers imports and a play moved to another file. Linking only adds aliases and merges songs;
 * nothing here goes to the Wave account.
 */
import {
  albumKey,
  linkSong,
  RECORDING_LENGTH_TOLERANCE_MS,
  libraryMatches,
  recordingVersionMarkers,
  songAliases,
  snapshotSongRef,
  songCreditOf,
  titleAliasRange,
  splitCredit,
  videoAlias,
  takesSongCredit,
  identityKey,
  sortKey,
  ytSongArtist,
  type LibrarySongKey,
  type RecordingMatchSide,
  type SongAliasHit,
  type SongCandidate,
  type SongCreditSource,
  type SongLinking,
  type SongPlayTotals,
  type YtAlbumSong,
  UNKNOWN_ALBUM,
  UNKNOWN_SONG_TITLE,
} from "@wave/core";
import { sql, type SQL } from "drizzle-orm";

import { chunks } from "./chunks.ts";
import type { LibraryDatabase } from "./database.ts";
import { decodedRows } from "./offThreadReads.ts";
import { hasStars, mergeStars, starFiled } from "./stars.ts";
import { mergeSongItems, playSongFiles } from "./songItems.ts";

/** What a song shows: its credit, from its best source (Core's `takesSongCredit`). */
export interface SongCredit {
  readonly source: SongCreditSource;
  readonly title: string;
  /** The artist credit as shown. */
  readonly artist: string;
  readonly album: string | null;
  readonly albumArtist: string | null;
  /** Core's `albumKey` of the album it's on, when known. */
  readonly albumKey: string | null;
  readonly durationMs: number | null;
  readonly artworkHash: string | null;
  readonly artworkUrl: string | null;
  /**
   * The artists the credit names, in credit order; null for a file's, which its
   * `track_artists` name while it's in the Library (`keepLeavingCredits` keeps them as it goes).
   */
  readonly artists: readonly { readonly key: string; readonly name: string }[] | null;
}

/** The artists [names] are, each once, in order. */
export const creditArtists = (
  names: readonly string[],
): { readonly key: string; readonly name: string }[] => {
  const seen = new Set<string>();
  return names.flatMap((name) => {
    const key = identityKey(name);
    if (key === "" || seen.has(key)) return [];
    seen.add(key);
    return [{ key, name }];
  });
};

const known = (ms: number | null | undefined): number | null =>
  ms === null || ms === undefined || ms <= 0 ? null : ms;

/** An alias row found, with its song's credit as stored. */
interface StoredHit extends SongAliasHit {
  readonly source: SongCreditSource;
  readonly title: string;
  readonly artist: string;
  readonly album: string | null;
  readonly albumArtist: string | null;
  readonly albumKey: string | null;
  readonly artworkHash: string | null;
  readonly artworkUrl: string | null;
}

/** The alias rows [aliases] find, with each song's length and credit. */
const lookUp = (db: LibraryDatabase, aliases: readonly string[]): StoredHit[] =>
  aliases.length === 0
    ? []
    : db.all<StoredHit>(
        sql`SELECT a.song_id AS "songId", a.alias AS "alias", s.duration_ms AS "durationMs",
            s.credit_source AS "source", s.title AS "title", s.artist AS "artist",
            s.album AS "album", s.album_artist AS "albumArtist", s.album_key AS "albumKey",
            s.artwork_hash AS "artworkHash", s.artwork_url AS "artworkUrl"
          FROM song_aliases AS a JOIN songs AS s ON s.id = a.song_id
          WHERE a.alias IN (${sql.join(
            aliases.map((alias) => sql`${alias}`),
            sql`, `,
          )})`,
      );

/** Whether [credit] shows anything the song [stored] doesn't. */
const creditChanges = (stored: StoredHit, credit: SongCredit): boolean =>
  stored.source !== credit.source ||
  stored.title !== credit.title ||
  stored.artist !== credit.artist ||
  stored.album !== credit.album ||
  stored.albumArtist !== credit.albumArtist ||
  stored.albumKey !== credit.albumKey ||
  stored.artworkHash !== credit.artworkHash ||
  stored.artworkUrl !== credit.artworkUrl;

interface StoredCredit extends SongCredit {
  readonly id: number;
}

const readCredit = (db: LibraryDatabase, id: number): StoredCredit | undefined => {
  const row = db.all<Omit<StoredCredit, "artists"> & { artists: string }>(
    sql`SELECT id AS "id", credit_source AS "source", title AS "title", artist AS "artist",
        album AS "album", album_artist AS "albumArtist", album_key AS "albumKey",
        duration_ms AS "durationMs", artwork_hash AS "artworkHash", artwork_url AS "artworkUrl",
        (SELECT json_group_array(json_object('key', artist_key, 'name', name)) FROM
          (SELECT artist_key, name FROM song_artists WHERE song_id = songs.id ORDER BY position))
          AS "artists"
      FROM songs WHERE id = ${id}`,
  )[0];
  return row === undefined
    ? undefined
    : { ...row, artists: JSON.parse(row.artists) as StoredCredit["artists"] };
};

/** Whether the song [id] names its artists (`song_artists`). */
const hasArtists = (db: LibraryDatabase, id: number): boolean =>
  db.all(sql`SELECT 1 FROM song_artists WHERE song_id = ${id} LIMIT 1`).length > 0;

/** Writes [artists] as the artists of the song [id], in their order. */
export const writeSongArtists = (
  db: LibraryDatabase,
  id: number,
  artists: readonly { readonly key: string; readonly name: string }[],
): void => {
  db.run(sql`DELETE FROM song_artists WHERE song_id = ${id}`);
  if (artists.length === 0) return;
  db.run(
    sql`INSERT OR IGNORE INTO song_artists (song_id, position, artist_key, name) VALUES ${sql.join(
      artists.map((artist, position) => sql`(${id}, ${position}, ${artist.key}, ${artist.name})`),
      sql`, `,
    )}`,
  );
};

/** Gives the song [id] the credit [credit]; its length stays the first known. */
const writeCredit = (db: LibraryDatabase, id: number, credit: SongCredit): void => {
  // A file's credit names its artists by its own links: the song keeps what it had.
  db.run(sql`UPDATE songs SET credit_source = ${credit.source}, title = ${credit.title},
      artist = ${credit.artist}, album = ${credit.album}, album_artist = ${credit.albumArtist},
      album_key = ${credit.albumKey}, artwork_hash = ${credit.artworkHash},
      artwork_url = ${credit.artworkUrl},
      duration_ms = coalesce(duration_ms, ${known(credit.durationMs)})
    WHERE id = ${id}`);
  if (credit.artists !== null) writeSongArtists(db, id, credit.artists);
};

const insertSong = (db: LibraryDatabase, credit: SongCredit): number => {
  const { id } = db.get<{ id: number }>(
    sql`INSERT INTO songs (credit_source, title, artist, album, album_artist, album_key,
        duration_ms, artwork_hash, artwork_url)
      VALUES (${credit.source}, ${credit.title}, ${credit.artist}, ${credit.album},
        ${credit.albumArtist}, ${credit.albumKey}, ${known(credit.durationMs)},
        ${credit.artworkHash}, ${credit.artworkUrl})
      RETURNING id AS "id"`,
  )!;
  if (credit.artists !== null && credit.artists.length > 0)
    db.run(
      sql`INSERT OR IGNORE INTO song_artists (song_id, position, artist_key, name) VALUES ${sql.join(
        credit.artists.map(
          (artist, position) => sql`(${id}, ${position}, ${artist.key}, ${artist.name})`,
        ),
        sql`, `,
      )}`,
    );
  return id;
};

/**
 * Merges the songs [merged] into [into]: their aliases, files, plays, playlist items and stars
 * move over (one star, `mergeStars`), and the survivor keeps the best credit (Core's
 * `songCreditOf`, its own on a tie).
 */
export const mergeSongs = (
  db: LibraryDatabase,
  into: number,
  merged: readonly number[],
  now?: number,
): void => {
  const credits = [into, ...merged].flatMap((id) => readCredit(db, id) ?? []);
  const best = songCreditOf(credits);
  if (best !== null && best.id !== into) writeCredit(db, into, best);
  mergeStars(db, into, merged);
  for (const id of merged) {
    // A song whose file names its artists takes those a merged song kept for its deleted files.
    if (!hasArtists(db, into))
      db.run(sql`UPDATE song_artists SET song_id = ${into} WHERE song_id = ${id}`);
    db.run(sql`INSERT OR IGNORE INTO song_aliases (alias, song_id)
      SELECT alias, ${into} FROM song_aliases WHERE song_id = ${id}`);
    db.run(sql`DELETE FROM song_aliases WHERE song_id = ${id}`);
    db.run(sql`UPDATE song_files SET song_id = ${into} WHERE song_id = ${id}`);
    db.run(sql`UPDATE play_events SET song_id = ${into} WHERE song_id = ${id}`);
    db.run(sql`UPDATE songs SET duration_ms = coalesce(duration_ms,
        (SELECT duration_ms FROM songs WHERE id = ${id})) WHERE id = ${into}`);
    db.run(sql`DELETE FROM song_artists WHERE song_id = ${id}`);
    db.run(sql`DELETE FROM songs WHERE id = ${id}`);
  }
  // Their playlist items follow, each in its place (#2475).
  mergeSongItems(db, into, merged, now);
};

/**
 * The Library file the song [songId] (an SQL expression) shows as, or null: its lowest track id
 * still in the Library (a song may have several files, copies of one recording).
 */
export const songFileSql = (songId: SQL): SQL<number | null> =>
  sql`(SELECT min(f.track_id) FROM song_files AS f WHERE f.song_id = ${songId}
    AND EXISTS (SELECT 1 FROM tracks WHERE tracks.id = f.track_id))`;

/** The video the song [songId] (an SQL expression) was last streamed as, or null. */
export const songVideoSql = (songId: SQL): SQL<string | null> =>
  sql`(SELECT video_id FROM play_events WHERE song_id = ${songId} AND video_id IS NOT NULL
    ORDER BY started_at DESC LIMIT 1)`;

/**
 * When the song [songId] (an SQL expression) had its first counted play, or null. With
 * [importsFirst], a song with an imported play was heard before everything (0): an import's
 * dates are made up, but its plays came before Wave's own.
 */
export const firstPlaySql = (songId: SQL, importsFirst = false): SQL<number | null> => {
  const counted = sql`FROM play_events WHERE song_id = ${songId} AND counted AND NOT removed`;
  const first = sql<number | null>`(SELECT started_at ${counted} ORDER BY started_at LIMIT 1)`;
  return importsFirst
    ? sql`coalesce((SELECT 0 ${counted} AND imported_from IS NOT NULL LIMIT 1), ${first})`
    : first;
};

/**
 * Whether a song with [file] (`songFileSql`) and [source] (its `credit_source`) takes its
 * artists and album from Core's credit resolver, by the song its latest stream queued: a
 * streamed song with no file. A song with a file takes its file's; any other, those it keeps
 * (`song_artists`, `songs.album_key`).
 */
export const resolvesCredits = (file: number | null, source: SongCreditSource): boolean =>
  file === null && source === "stream";

/** `resolvesCredits` in SQL, of a song's [file] and [source] expressions. */
export const resolvesCreditsSql = (file: SQL, source: SQL): SQL =>
  sql`(${source} = 'stream' AND ${file} IS NULL)`;

/** A song's sums, as `songRankings` reads them by song id. */
export interface SongSums {
  readonly songId: number;
  readonly countedPlays: number;
  readonly listenedMs: number;
  readonly latestPlayAt: number;
}

/**
 * The songs [totals] sums (a statement of `SongSums` columns) as rankings show them (#2468):
 * by their file while they have one, else by the video they were streamed as, else (only other
 * phones' or deleted files' plays) by their song id, negated (Core's `snapshotSongRef`), which
 * `streamedSongsOf` shows with the credit and cover the song keeps (#2472).
 */
export const songRankings = (db: LibraryDatabase, totals: SQL): SongPlayTotals[] =>
  decodedRows(
    db,
    sql`WITH totals AS (${totals}),
        shown AS (SELECT totals.*, ${songFileSql(sql`totals."songId"`)} AS track_id FROM totals)
      SELECT shown."songId" AS "songId", shown.track_id AS "trackId",
        CASE WHEN shown.track_id IS NULL THEN ${songVideoSql(sql`shown."songId"`)} END AS "videoId",
        tracks.title_sort AS "titleSort", songs.title AS "title",
        shown."countedPlays", shown."listenedMs", shown."latestPlayAt"
      FROM shown LEFT JOIN tracks ON tracks.id = shown.track_id
      LEFT JOIN songs ON songs.id = shown."songId"`,
    songRanking,
  );

/** A song's row as `songRankings` reads it, as its ranking shows it. */
const songRanking = ({
  songId,
  trackId,
  videoId,
  titleSort,
  title,
  ...sums
}: SongSums & {
  readonly trackId: number | null;
  readonly videoId: string | null;
  readonly titleSort: string | null;
  readonly title: string | null;
}): SongPlayTotals => ({
  song: shownSong(songId, trackId, videoId),
  sortKey: trackId !== null ? (titleSort ?? "") : sortKey(title ?? ""),
  ...sums,
});

/** What a song shows as: its file, else the video it was last streamed as, else its own id. */
const shownSong = (
  songId: number,
  trackId: number | null,
  videoId: string | null,
): SongPlayTotals["song"] =>
  trackId !== null
    ? { kind: "library", id: trackId }
    : videoId !== null
      ? { kind: "yt", videoId }
      : snapshotSongRef(songId);

/** What each of the songs [ids] shows as (`songRankings`), by song id. */
export const shownSongs = (
  db: LibraryDatabase,
  ids: readonly number[],
): ReadonlyMap<number, SongPlayTotals["song"]> =>
  new Map(
    db
      .all<{ songId: number; trackId: number | null; videoId: string | null }>(
        sql`SELECT value AS "songId", ${songFileSql(sql`value`)} AS "trackId",
          ${songVideoSql(sql`value`)} AS "videoId"
        FROM json_each(${JSON.stringify(ids)})`,
      )
      .map(({ songId, trackId, videoId }) => [songId, shownSong(songId, trackId, videoId)]),
  );

/** What linking a candidate did: its song, and the songs merged into it. */
export interface LinkedSong {
  readonly songId: number;
  readonly merged: readonly number[];
}

/**
 * Links [candidate] to its song (Core's `linkSong`) and applies the result: a new song with
 * [credit], or the song it joins (taking [credit] when it's from a source as good or better),
 * the songs it merges moving into it. Its aliases are added. [beforeSongs] runs before a song is
 * added or merged away, never when the candidate joins one as it is (`linkToSongs`).
 */
export const linkToSong = (
  db: LibraryDatabase,
  candidate: SongCandidate,
  credit: SongCredit,
  beforeSongs?: () => void,
): LinkedSong => {
  const hits = lookUp(db, songAliases(candidate));
  const linking: SongLinking = linkSong(candidate, hits);
  if (linking.kind !== "join") beforeSongs?.();
  let songId: number;
  let merged: readonly number[] = [];
  if (linking.kind === "new") songId = insertSong(db, credit);
  else {
    songId = linking.songId;
    const stored = hits.find((hit) => hit.songId === songId);
    if (linking.kind === "merge") {
      merged = linking.merged;
      mergeSongs(db, songId, merged);
    }
    // A repeated play of a song it has writes nothing: its credit and aliases are there.
    if (linking.kind === "merge" || stored === undefined) {
      const source = db.all<{ source: SongCreditSource }>(
        sql`SELECT credit_source AS "source" FROM songs WHERE id = ${songId}`,
      )[0]?.source;
      if (takesSongCredit(source ?? null, credit.source)) writeCredit(db, songId, credit);
    } else if (takesSongCredit(stored.source, credit.source) && creditChanges(stored, credit))
      writeCredit(db, songId, credit);
    else if (stored.durationMs === null && known(credit.durationMs) !== null)
      db.run(sql`UPDATE songs SET duration_ms = ${known(credit.durationMs)} WHERE id = ${songId}`);
  }
  const held = new Set(hits.flatMap((hit) => (hit.songId === songId ? [hit.alias] : [])));
  const added = linking.aliases.filter((alias) => !held.has(alias));
  if (added.length > 0)
    db.run(
      sql`INSERT OR IGNORE INTO song_aliases (alias, song_id) VALUES ${sql.join(
        added.map((alias) => sql`(${alias}, ${songId})`),
        sql`, `,
      )}`,
    );
  return { songId, merged };
};

/** A song to link, with what a new song would be credited as. */
export interface SongLink {
  readonly candidate: SongCandidate;
  readonly credit: SongCredit;
}

/** Adds a song per credit of [credits], in order, and returns their ids: `insertSong` for many. */
const insertSongs = (db: LibraryDatabase, credits: readonly SongCredit[]): number[] => {
  const songs = credits.map((credit) => [
    credit.source,
    credit.title,
    credit.artist,
    credit.album,
    credit.albumArtist,
    credit.albumKey,
    known(credit.durationMs),
    credit.artworkHash,
    credit.artworkUrl,
  ]);
  // Rows take their ids in the order they go in; the statement may give them back in any.
  const ids = db
    .all<{ id: number }>(
      sql`INSERT INTO songs (credit_source, title, artist, album, album_artist, album_key,
          duration_ms, artwork_hash, artwork_url)
        SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'),
          json_extract(value, '$[2]'), json_extract(value, '$[3]'), json_extract(value, '$[4]'),
          json_extract(value, '$[5]'), json_extract(value, '$[6]'), json_extract(value, '$[7]'),
          json_extract(value, '$[8]')
        FROM json_each(${JSON.stringify(songs)}) ORDER BY key
        RETURNING id AS "id"`,
    )
    .map((row) => row.id)
    .sort((a, b) => a - b);
  const artists = credits.flatMap((credit, at) =>
    (credit.artists ?? []).map(({ key, name }, position) => [ids[at], position, key, name]),
  );
  if (artists.length > 0)
    db.run(sql`INSERT OR IGNORE INTO song_artists (song_id, position, artist_key, name)
      SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'),
        json_extract(value, '$[2]'), json_extract(value, '$[3]')
      FROM json_each(${JSON.stringify(artists)})`);
  return ids;
};

/**
 * Links [links] in order as `linkToSong` would one by one, with a fixed number of statements for
 * all those that make a new song, whatever their number: a backlog of thousands of streamed songs
 * is nearly all of those. The others (an alias a song already has, or one before them in [links]
 * offers) go through `linkToSong` in their turn. [linked] gets the songs of some links, by their
 * place in [links], before any later link can merge those songs away: write them there.
 */
export const linkToSongs = (
  db: LibraryDatabase,
  links: readonly SongLink[],
  linked: (songs: readonly { readonly at: number; readonly songId: number }[]) => void,
): void => {
  const offered = links.map(({ candidate }) => songAliases(candidate));
  // The aliases songs have, those the links joining one add as they go too.
  const taken = new Set(
    db
      .all<{ alias: string }>(
        sql`SELECT DISTINCT alias AS "alias" FROM song_aliases
          WHERE alias IN (SELECT value FROM json_each(${JSON.stringify(offered.flat())}))`,
      )
      .map((row) => row.alias),
  );
  // Links whose new song isn't written yet, the aliases those will have, and the songs joined
  // whose links [linked] hasn't had: all written before a song is added or merged away, so songs
  // take the ids they would one by one.
  let fresh: number[] = [];
  const freshAliases = new Set<string>();
  let songs: { at: number; songId: number }[] = [];
  const write = () => {
    if (fresh.length > 0) {
      const ids = insertSongs(
        db,
        fresh.map((at) => links[at]!.credit),
      );
      const aliases = fresh.flatMap((at, nth) => offered[at]!.map((alias) => [alias, ids[nth]]));
      if (aliases.length > 0)
        db.run(sql`INSERT OR IGNORE INTO song_aliases (alias, song_id)
          SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]')
          FROM json_each(${JSON.stringify(aliases)})`);
      songs.push(...fresh.map((at, nth) => ({ at, songId: ids[nth]! })));
    }
    for (const alias of freshAliases) taken.add(alias);
    fresh = [];
    freshAliases.clear();
    if (songs.length > 0) linked(songs);
    songs = [];
  };
  for (const [at, { candidate, credit }] of links.entries()) {
    const aliases = offered[at]!;
    if (aliases.some((alias) => freshAliases.has(alias))) write();
    if (aliases.some((alias) => taken.has(alias))) {
      const { songId } = linkToSong(db, candidate, credit, write);
      songs.push({ at, songId });
      for (const alias of aliases) taken.add(alias);
    } else {
      fresh.push(at);
      for (const alias of aliases) freshAliases.add(alias);
    }
  }
  write();
};

/** The songs [candidate] would be linked to (`linkToSong`), the one that stays first; writes nothing. */
export const songsMatching = (db: LibraryDatabase, candidate: SongCandidate): readonly number[] => {
  const linking = linkSong(candidate, lookUp(db, songAliases(candidate)));
  if (linking.kind === "new") return [];
  return linking.kind === "merge" ? [linking.songId, ...linking.merged] : [linking.songId];
};

type AlbumTitle = Pick<RecordingMatchSide, "title" | "album">;

const albumKnown = (album: string | null): string | null =>
  album === "" || album === UNKNOWN_ALBUM ? null : album;

/**
 * Whether [a] and [b] are marked as one version (Core's `recordingVersionMarkers`): by their titles,
 * and by their albums when both are known, so a live album's isn't the studio's.
 */
const sameVersion = (a: AlbumTitle, b: AlbumTitle): boolean => {
  const albums = albumKnown(a.album) !== null && albumKnown(b.album) !== null;
  const markers = ({ title, album }: AlbumTitle) =>
    recordingVersionMarkers(title, albums ? album : null).join();
  return markers(a) === markers(b);
};

/**
 * The songs that are [recording], whatever album each was heard on: its title, an artist and length
 * as a stream is matched to the Library (Core's `libraryMatches`), and the same version. Read by
 * the title's aliases, so the cost doesn't grow with the history. A recording or a song without a
 * length matches none: nothing tells its versions apart.
 */
export const songsOfRecording = (
  db: LibraryDatabase,
  recording: RecordingMatchSide,
): readonly number[] => {
  const range = titleAliasRange(recording.title);
  if (range === null || recording.durationMs <= 0) return [];
  const { title, credit, album, durationMs } = recording;
  // Many songs may share a title ("Intro"): only those of its length leave the database.
  const candidates = db.all<
    LibrarySongKey & { readonly id: number; readonly album: string | null }
  >(
    sql`SELECT id AS "id", title AS "title", artist AS "artist", album AS "album",
        duration_ms AS "durationMs"
      FROM songs WHERE duration_ms > 0
        AND duration_ms BETWEEN ${durationMs - RECORDING_LENGTH_TOLERANCE_MS}
          AND ${durationMs + RECORDING_LENGTH_TOLERANCE_MS}
        AND id IN (SELECT song_id FROM song_aliases
          WHERE alias >= ${range.from} AND alias < ${range.to}) ORDER BY id`,
  );
  return libraryMatches(candidates)({ title, artists: [credit], durationMs })
    .filter((each) => sameVersion(each, { title, album }))
    .map(({ id }) => id);
};

/**
 * Stores the video [videoId] on the song [songId] (#2472: a snapshot song's search found it),
 * so the song plays it from now on. When another song already has that video, the two are one
 * song and merge (Core's `linkSong`: the oldest survives, their plays add up). Returns the song
 * it is now.
 */
export const linkSongVideo = (db: LibraryDatabase, songId: number, videoId: string): number => {
  const alias = videoAlias(videoId);
  const hits = lookUp(db, [alias]);
  if (hits.some((hit) => hit.songId === songId) && hits.length === 1) return songId;
  const linking = linkSong({ videoIds: [videoId], durationMs: null }, [
    ...hits,
    { songId, alias, durationMs: null },
  ]);
  if (linking.kind === "new") return songId;
  if (linking.kind === "merge") mergeSongs(db, linking.songId, linking.merged);
  db.run(
    sql`INSERT OR IGNORE INTO song_aliases (alias, song_id) VALUES (${alias}, ${linking.songId})`,
  );
  return linking.songId;
};

/** A Library file as linking reads it. */
interface TrackRow {
  readonly id: number;
  readonly videoId: string | null;
  readonly recordingKey: string | null;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly albumArtist: string | null;
  readonly albumKey: string;
  readonly durationMs: number;
  readonly artworkHash: string | null;
}

const readTracks = (db: LibraryDatabase, ids: readonly number[]): TrackRow[] =>
  chunks(ids).flatMap((some) =>
    db.all<TrackRow>(
      sql`SELECT t.id AS "id", t.video_id AS "videoId", t.recording_key AS "recordingKey",
          t.title AS "title", coalesce(nullif(t.artist_credit, ''), ar.name, '') AS "artist",
          al.title AS "album", al.album_artist_credit AS "albumArtist", al.key AS "albumKey",
          t.duration_ms AS "durationMs", t.artwork_hash AS "artworkHash"
        FROM tracks AS t JOIN albums AS al ON al.id = t.album_id
        LEFT JOIN artists AS ar ON ar.id = t.artist_id
        WHERE t.id IN (${sql.join(
          some.map((id) => sql`${id}`),
          sql`, `,
        )})
        ORDER BY t.id`,
    ),
  );

const trackCredit = (track: TrackRow): SongCredit => ({
  source: "file",
  title: track.title,
  artist: track.artist,
  album: track.album,
  albumArtist: track.albumArtist,
  albumKey: track.albumKey,
  durationMs: track.durationMs,
  artworkHash: track.artworkHash,
  artworkUrl: null,
  artists: null,
});

/**
 * Links the Library files [ids] to their songs (Core's rules: a file keeps its own song, a
 * retagged one adds its new key, and a song its new key or video belongs to merges into it),
 * each taking the file's credit, and records each file's song (`song_files`); the songs'
 * playlist items that played no file play it (`playSongFiles`). Run it after a save, in its
 * transaction.
 */
export const linkFileSongs = (db: LibraryDatabase, ids: readonly number[]): void => {
  const stars = hasStars(db);
  const linked: number[] = [];
  for (const track of readTracks(db, [...new Set(ids)])) {
    const { songId } = linkToSong(
      db,
      {
        trackId: track.id,
        videoIds: track.videoId === null || track.videoId === "" ? [] : [track.videoId],
        recordingKey: track.recordingKey,
        title: track.title,
        artist: track.artist,
        album: track.album,
        albumArtist: track.albumArtist ?? track.artist,
        durationMs: track.durationMs,
      },
      trackCredit(track),
    );
    // Its plays recorded before it had a song, or under another one, follow (`song_file_plays`).
    db.run(sql`INSERT INTO song_files (track_id, song_id) VALUES (${track.id}, ${songId})
      ON CONFLICT (track_id) DO UPDATE SET song_id = excluded.song_id
      WHERE song_id IS NOT excluded.song_id`);
    // A starred song's file: its star goes up under the file's key (`starFiled`).
    if (stars && track.recordingKey !== null) starFiled(db, songId);
    linked.push(songId);
  }
  // A song downloaded again, or found as a file, plays it in every playlist holding it (#2475).
  playSongFiles(db, linked);
};

/** The songs [read] finds for [ids], given each chunk of them as an SQL list, each song once. */
export const songIdsFor = (
  db: LibraryDatabase,
  ids: readonly number[],
  read: (list: SQL) => SQL,
): number[] => [
  ...new Set(
    chunks(ids).flatMap((some) =>
      db
        .all<{ songId: number }>(
          read(
            sql.join(
              some.map((id) => sql`${id}`),
              sql`, `,
            ),
          ),
        )
        .map((row) => row.songId),
    ),
  ),
];

/** Those of the Library files [ids] that have no song yet. */
export const unlinkedTracks = (db: LibraryDatabase, ids: readonly number[]): number[] =>
  chunks([...new Set(ids)]).flatMap((some) =>
    db
      .all<{ id: number }>(
        sql`SELECT t.id AS "id" FROM tracks AS t WHERE t.id IN (${sql.join(
          some.map((id) => sql`${id}`),
          sql`, `,
        )}) AND NOT EXISTS (SELECT 1 FROM song_files WHERE track_id = t.id)`,
      )
      .map((row) => row.id),
  );

/** The song of the Library file [trackId], linking it first if it has none yet. */
export const songOfTrack = (db: LibraryDatabase, trackId: number): number | null => {
  const read = () =>
    db.all<{ songId: number }>(
      sql`SELECT song_id AS "songId" FROM song_files WHERE track_id = ${trackId}`,
    )[0]?.songId ?? null;
  const song = read();
  if (song !== null) return song;
  linkFileSongs(db, [trackId]);
  return read();
};

/** The songs of the Library files [trackIds], each once, linking those without one first. */
export const songsOfTracks = (db: LibraryDatabase, trackIds: readonly number[]): number[] => {
  const ids = [...new Set(trackIds)];
  const unlinked = unlinkedTracks(db, ids);
  if (unlinked.length > 0) linkFileSongs(db, unlinked);
  return songIdsFor(
    db,
    ids,
    (list) => sql`SELECT song_id AS "songId" FROM song_files WHERE track_id IN (${list})`,
  );
};

/**
 * Keeps the credit of the Library files [leaving] on their songs as the files leave: the
 * artists they were filed under and their album, which a song with no file left counts its
 * plays for. Run it just before they are deleted.
 */
export const keepLeavingCredits = (db: LibraryDatabase, leaving: readonly number[]): void => {
  for (const some of chunks(leaving)) {
    const ids = sql.join(
      some.map((id) => sql`${id}`),
      sql`, `,
    );
    db.run(sql`DELETE FROM song_artists WHERE song_id IN
      (SELECT song_id FROM song_files WHERE track_id IN (${ids}))`);
    db.run(sql`INSERT OR IGNORE INTO song_artists (song_id, position, artist_key, name)
      SELECT f.song_id, ta.position, a.key, a.name FROM song_files AS f
      JOIN track_artists AS ta ON ta.track_id = f.track_id
      JOIN artists AS a ON a.id = ta.artist_id
      WHERE f.track_id IN (${ids})`);
    db.run(sql`UPDATE songs SET album_key = (SELECT al.key FROM song_files AS f
        JOIN tracks AS t ON t.id = f.track_id JOIN albums AS al ON al.id = t.album_id
        WHERE f.song_id = songs.id AND f.track_id IN (${ids}) LIMIT 1)
      WHERE id IN (SELECT song_id FROM song_files WHERE track_id IN (${ids}))`);
  }
};

/** A play's song as a streamed song: its video, recording key and the song as queued. */
export const streamCandidate = (
  song: YtAlbumSong,
  recordingKey: string | null,
): { candidate: SongCandidate; credit: SongCredit } => ({
  candidate: {
    videoIds: [song.videoId],
    recordingKey,
    title: song.title,
    artist: ytSongArtist(song),
    album: song.album,
    albumArtist: song.artists[0] ?? null,
    durationMs: song.durationMs,
  },
  credit: {
    source: "stream",
    title: song.title,
    artist: ytSongArtist(song),
    album: song.album,
    albumArtist: song.artists[0] ?? null,
    albumKey: song.album === null ? null : albumKey(song.album, song.artists[0] ?? ""),
    durationMs: song.durationMs,
    artworkHash: null,
    artworkUrl: song.artworkUrl,
    artists: creditArtists(song.artists),
  },
});

/** A play's song as its snapshot shows it: what a pulled or deleted song's play kept. */
export const snapshotCandidate = (play: {
  readonly recordingKey: string | null;
  readonly title: string;
  readonly artist: string;
  readonly album: string | null;
  readonly durationMs: number | null;
  readonly artworkUrl?: string | null;
  readonly albumKey?: string | null;
  readonly artists?: SongCredit["artists"];
}): { candidate: SongCandidate; credit: SongCredit } => ({
  candidate: {
    recordingKey: play.recordingKey,
    title: play.title,
    artist: play.artist,
    album: play.album,
    durationMs: play.durationMs,
  },
  credit: {
    source: "play",
    title: play.title,
    artist: play.artist,
    album: play.album,
    albumArtist: null,
    albumKey: play.albumKey ?? null,
    durationMs: play.durationMs,
    artworkHash: null,
    artworkUrl: play.artworkUrl ?? null,
    artists: play.artists ?? creditArtists(splitCredit(play.artist)),
  },
});

/** The album key (Core's `albumKey`) a recording key (Core's `recordingKey`) starts with. */
export const albumKeyOfRecording = (recordingKey: string): string => {
  const [title = "", albumArtist = ""] = recordingKey.split("\u001f");
  return `${title === "" ? identityKey(UNKNOWN_ALBUM) : title}\u001f${albumArtist}`;
};

/** What deleted files' plays kept from before songs (migration `0086_songs`). */
export interface KeptCredits {
  /** Each deleted file's artists, in credit order. */
  readonly artists: ReadonlyMap<number, readonly { readonly key: string; readonly name: string }[]>;
  /** The keys of albums gone from the Library, by their old id. */
  readonly albums: ReadonlyMap<number, string>;
  /** The album each deleted file's play kept (`play_events.album_id`, gone since), by play id. */
  readonly playAlbums: ReadonlyMap<number, number>;
}

const NOTHING_KEPT: KeptCredits = { artists: new Map(), albums: new Map(), playAlbums: new Map() };

interface UnlinkedPlay {
  readonly id: number;
  readonly trackId: number | null;
  readonly videoId: string | null;
  readonly recordingKey: string | null;
  readonly durationMs: number | null;
  readonly snapshot: string | null;
  readonly streamedSong: string | null;
}

/** The group of plays [play] links with: its file's, its stream's or its recording's. */
const groupOf = (play: UnlinkedPlay): string =>
  play.trackId !== null
    ? `t:${play.trackId}`
    : play.videoId !== null
      ? `v:${play.videoId}\u001f${play.recordingKey ?? ""}`
      : `k:${play.recordingKey ?? ""}`;

const parsed = <A>(json: string | null): A | null => {
  if (json === null) return null;
  try {
    return JSON.parse(json) as A;
  } catch {
    return null;
  }
};

/** The song the plays of a group whose latest play is [latest] link to. */
const linkGroup = (db: LibraryDatabase, latest: UnlinkedPlay, kept: KeptCredits): LinkedSong => {
  if (latest.trackId !== null) {
    const held = fileSong(db, latest.trackId);
    if (held !== null) return { songId: held, merged: [] };
    // A Library file not linked yet: its own song.
    linkFileSongs(db, unlinkedTracks(db, [latest.trackId]));
    const linked = fileSong(db, latest.trackId);
    if (linked !== null) return { songId: linked, merged: [] };
  }
  const snapshot = parsed<{
    title?: string;
    artist?: string;
    album?: string | null;
    artworkUrl?: string | null;
  }>(latest.snapshot);
  const streamed = parsed<YtAlbumSong>(latest.streamedSong);
  let link: { candidate: SongCandidate; credit: SongCredit };
  if (latest.videoId !== null && streamed !== null && Array.isArray(streamed.artists))
    link = streamCandidate({ ...streamed, videoId: latest.videoId }, latest.recordingKey);
  else {
    const ofRecording =
      latest.recordingKey === null ? null : albumKeyOfRecording(latest.recordingKey);
    const albumId = kept.playAlbums.get(latest.id);
    const keyOfAlbum =
      albumId === undefined
        ? ofRecording
        : (db.all<{ key: string }>(sql`SELECT key AS "key" FROM albums WHERE id = ${albumId}`)[0]
            ?.key ??
          kept.albums.get(albumId) ??
          ofRecording);
    const artists = latest.trackId === null ? undefined : kept.artists.get(latest.trackId);
    const fromSnapshot = snapshotCandidate({
      recordingKey: latest.recordingKey,
      title: snapshot?.title ?? UNKNOWN_SONG_TITLE,
      artist: snapshot?.artist ?? "",
      album: snapshot?.album ?? null,
      durationMs: latest.durationMs,
      artworkUrl: snapshot?.artworkUrl ?? null,
      albumKey: keyOfAlbum,
      ...(artists === undefined || artists.length === 0 ? {} : { artists }),
    });
    link =
      latest.videoId === null
        ? fromSnapshot
        : {
            candidate: { ...fromSnapshot.candidate, videoIds: [latest.videoId] },
            credit: { ...fromSnapshot.credit, source: "stream" },
          };
  }
  const linked = linkToSong(db, link.candidate, link.credit);
  if (latest.trackId !== null) {
    // A deleted file's plays keep their song by the file, as a file's do, and count for the
    // artists it kept when the song names none (one whose file is in the Library).
    db.run(sql`INSERT INTO song_files (track_id, song_id) VALUES (${latest.trackId}, ${linked.songId})
      ON CONFLICT (track_id) DO NOTHING`);
    if (link.credit.artists !== null && !hasArtists(db, linked.songId))
      writeSongArtists(db, linked.songId, link.credit.artists);
  }
  return linked;
};

const fileSong = (db: LibraryDatabase, trackId: number): number | null =>
  db.all<{ songId: number }>(
    sql`SELECT song_id AS "songId" FROM song_files WHERE track_id = ${trackId}`,
  )[0]?.songId ?? null;

/** Plays without a song, as linking reads them; [where] narrows them. */
const unlinkedPlays = (db: LibraryDatabase, where: SQL, order: SQL, limit?: number) =>
  db.all<UnlinkedPlay>(
    sql`SELECT id AS "id", track_id AS "trackId", video_id AS "videoId",
        recording_key AS "recordingKey", duration_ms AS "durationMs", snapshot AS "snapshot", streamed_song AS "streamedSong"
      FROM play_events WHERE song_id IS NULL AND ${where} ORDER BY ${order}
      ${limit === undefined ? sql`` : sql`LIMIT ${limit}`}`,
  );

/** [plays] in their groups (`groupOf`), the first play of each its latest one, in link order. */
const grouped = (plays: readonly UnlinkedPlay[]) => {
  const groups = new Map<string, { latest: UnlinkedPlay; ids: number[] }>();
  for (const play of plays) {
    const key = groupOf(play);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, { latest: play, ids: [play.id] });
    else group.ids.push(play.id);
  }
  // Deleted files' plays first: they had a file's credit; then streams, then recordings.
  return [...groups.values()].sort(
    (a, b) => rank(a.latest) - rank(b.latest) || b.latest.id - a.latest.id,
  );
};

/** Gives the plays [ids] the song [songId]. */
const setSong = (db: LibraryDatabase, songId: number, ids: readonly number[]): void => {
  for (const some of chunks(ids))
    db.run(
      sql`UPDATE play_events SET song_id = ${songId} WHERE id IN (${sql.join(
        some.map((id) => sql`${id}`),
        sql`, `,
      )})`,
    );
};

/** Links [groups], following the merges each makes, and gives their plays their songs. */
const linkGroups = (
  db: LibraryDatabase,
  groups: readonly { latest: UnlinkedPlay; ids: number[] }[],
  kept: KeptCredits,
): void => {
  const mergedInto = new Map<number, number>();
  const resolve = (id: number): number => {
    let at = id;
    for (let next = mergedInto.get(at); next !== undefined; next = mergedInto.get(at)) at = next;
    return at;
  };
  const linked = groups.map(({ latest, ids }) => {
    const { songId, merged } = linkGroup(db, latest, kept);
    for (const id of merged) mergedInto.set(id, songId);
    return { songId, ids };
  });
  const bySong = new Map<number, number[]>();
  for (const { songId, ids } of linked) {
    const song = resolve(songId);
    bySong.set(song, [...(bySong.get(song) ?? []), ...ids]);
  }
  for (const [songId, ids] of bySong) setSong(db, songId, ids);
};

/**
 * Links every Library file and play without a song, and does nothing more once each has one
 * (a pass over the files and an indexed read of the plays): files first (each its own song, by
 * Core's rules), then the plays of those files, then the rest in groups (a deleted file's
 * plays, a stream's, a recording key's), each group linked once by its latest play. Plays
 * without a file keep their snapshot's credit, or [kept]'s artists and album for a deleted
 * file's. Bounded: one linking per file and group, and one write per song's plays.
 */
export const linkSongs = (db: LibraryDatabase, kept: KeptCredits = NOTHING_KEPT): void => {
  linkFileSongs(
    db,
    db
      .all<{ id: number }>(
        sql`SELECT id AS "id" FROM tracks
          WHERE NOT EXISTS (SELECT 1 FROM song_files WHERE track_id = tracks.id) ORDER BY id`,
      )
      .map((row) => row.id),
  );
  db.run(sql`UPDATE play_events
    SET song_id = (SELECT song_id FROM song_files WHERE track_id = play_events.track_id)
    WHERE song_id IS NULL AND track_id IS NOT NULL`);
  const plays = unlinkedPlays(db, sql`1`, sql`started_at DESC, id DESC`);
  if (plays.length > 0) linkGroups(db, grouped(plays), kept);
};

/** Plays one step of `linkSongsSteps` reads, and the groups of them it links a step. */
const UNLINKED_READ_AT_ONCE = 250;
const GROUPS_AT_ONCE = 5;

/**
 * `linkSongs`' plays as steps for work that runs in slices (#1450): the plays without a song a
 * few hundred a step, by id, their groups linked `GROUPS_AT_ONCE` a step, each in one
 * transaction. A sync runs it after its pull, which leaves the plays it brings to it.
 */
export function* linkSongsSteps(db: LibraryDatabase): Generator<void, void> {
  for (let after = 0; ;) {
    yield;
    const plays = unlinkedPlays(db, sql`id > ${after}`, sql`id`, UNLINKED_READ_AT_ONCE);
    // The latest first, so each group links by its latest play.
    const groups = grouped([...plays].reverse());
    for (let start = 0; start < groups.length; start += GROUPS_AT_ONCE) {
      yield;
      db.transaction((tx) =>
        linkGroups(tx, groups.slice(start, start + GROUPS_AT_ONCE), NOTHING_KEPT),
      );
    }
    if (plays.length < UNLINKED_READ_AT_ONCE) return;
    after = Math.max(...plays.map((play) => play.id));
  }
}

/** Which plays link first: a deleted file's, then a stream's, then a recording's. */
const rank = (play: UnlinkedPlay): number =>
  play.trackId !== null ? 0 : play.videoId !== null ? 1 : 2;
