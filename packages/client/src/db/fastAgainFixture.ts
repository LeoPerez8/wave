/** Shared real-SQLite Library and history for #579 benches and work-count tests. */
import { sql } from "drizzle-orm";

import { createPlaylist } from "./playlists.ts";
import {
  addLibrary,
  closeTestDatabase,
  openTestDatabase,
  openTestDatabaseImage,
  testDatabaseImage,
  type TestDatabase,
} from "./testDatabase.ts";

export const FAST_AGAIN_DESKTOP =
  "Desktop: Node + sql.js (WebAssembly SQLite), not Hermes or the phone's SQLite.";
export const FAST_AGAIN_SIZES = [1000, 12000, 50000] as const;
export type FastAgainSize = (typeof FAST_AGAIN_SIZES)[number];
const EVENTS = { 1000: 10000, 12000: 54000, 50000: 200000 } as const;

export interface FixtureArtist {
  readonly artistId: number;
  readonly songIds: readonly number[];
  readonly albumIds: readonly number[];
}

export interface FastAgainFixture {
  readonly db: TestDatabase;
  readonly size: FastAgainSize;
  readonly playEvents: number;
  readonly now: number;
  readonly targets: { readonly small: FixtureArtist; readonly large: FixtureArtist };
  readonly songIds: readonly number[];
  readonly albumId: number;
  readonly genreId: number;
  readonly playlistId: number;
  readonly close: () => void;
}

/**
 * Exactly `size` songs, size/10 albums and size/25 artists. Two artists own
 * 20 and 300 of those songs; the others share the remainder. One song in 50
 * is missing its file, as in #306. The history is deterministic, includes
 * skips, and spans 90 days. Seeding and migrations are outside measurements.
 */
export const createFastAgainFixture = (size: FastAgainSize = 1000): Promise<FastAgainFixture> =>
  seededFastAgainFixture(size, unseeded);

const unseeded = (): undefined => undefined;

/** What a seeded fixture's copies share: its image, and the fixture and seed's own values. */
interface Template<R> {
  readonly image: Uint8Array;
  readonly fixture: Omit<FastAgainFixture, "db" | "close">;
  readonly seeded: R;
}

/** The templates made in this process, by seed and size. */
const templates = new Map<(fixture: FastAgainFixture) => unknown, Map<number, Promise<unknown>>>();

/**
 * A copy of the `size` fixture after [seed] ran on it, with what [seed] returned as `seeded`.
 * The fixture is built and seeded once per process for each seed (by identity) and size;
 * each call opens its own copy of that database, so a test may write to it. [seed]'s value
 * is shared by the copies: keep it plain data.
 */
export const seededFastAgainFixture = async <R>(
  size: FastAgainSize,
  seed: (fixture: FastAgainFixture) => R,
): Promise<FastAgainFixture & { readonly seeded: R }> => {
  if (!FAST_AGAIN_SIZES.includes(size)) throw new Error(`unsupported Library size: ${size}`);
  let bySize = templates.get(seed);
  if (bySize === undefined) templates.set(seed, (bySize = new Map()));
  let made = bySize.get(size) as Promise<Template<R>> | undefined;
  if (made === undefined) {
    made = makeTemplate(size, seed);
    bySize.set(size, made);
    // A failed build isn't kept: the next call tries again and sees the error itself.
    made.catch(() => bySize.delete(size));
  }
  const template = await made;
  const db = await openTestDatabaseImage(template.image);
  return { ...template.fixture, seeded: template.seeded, db, close: () => closeTestDatabase(db) };
};

const makeTemplate = async <R>(
  size: FastAgainSize,
  seed: (fixture: FastAgainFixture) => R,
): Promise<Template<R>> => {
  const { db, close, ...fixture } = await buildFixture(size);
  try {
    const seeded = seed({ ...fixture, db, close });
    return { image: testDatabaseImage(db), fixture, seeded };
  } finally {
    close();
  }
};

const buildFixture = async (size: FastAgainSize): Promise<FastAgainFixture> => {
  const db = await openTestDatabase();
  try {
    addLibrary(db, { tracks: size, artists: size / 25, albums: size / 10 });
    const artists = db.all<{ id: number }>(
      sql`SELECT id FROM artists WHERE key LIKE 'library-artist-%' ORDER BY id`,
    );
    const albums = db.all<{ id: number }>(
      sql`SELECT id FROM albums WHERE key LIKE 'library-album-%' ORDER BY id`,
    );
    const small = artists[0]!.id;
    const large = artists[1]!.id;
    const other = artists[2]!.id;
    db.transaction((tx) => {
      // Give the targets complete ten-song albums, without changing the size.
      tx.run(sql`UPDATE albums SET album_artist_id = CASE
        WHEN id BETWEEN ${albums[0]!.id} AND ${albums[1]!.id} THEN ${small}
        WHEN id BETWEEN ${albums[2]!.id} AND ${albums[31]!.id} THEN ${large}
        WHEN album_artist_id IN (${small}, ${large}) THEN ${other}
        ELSE album_artist_id END
        WHERE key LIKE 'library-album-%'`);
      tx.run(sql`UPDATE albums SET album_artist_credit =
        (SELECT name FROM artists WHERE id = albums.album_artist_id)
        WHERE key LIKE 'library-album-%'`);
      tx.run(sql`UPDATE tracks SET
        artist_id = (SELECT album_artist_id FROM albums WHERE id = tracks.album_id),
        artist_credit = (SELECT album_artist_credit FROM albums WHERE id = tracks.album_id)`);
      tx.run(sql`DELETE FROM track_artists`);
      tx.run(sql`INSERT INTO track_artists (track_id, artist_id, position)
        SELECT id, artist_id, 0 FROM tracks`);
      tx.run(sql`DELETE FROM album_artists`);
      tx.run(sql`DELETE FROM albums WHERE id NOT IN (SELECT album_id FROM tracks)`);
      tx.run(sql`DELETE FROM artists WHERE id NOT IN (SELECT artist_id FROM tracks)`);
      tx.run(sql`INSERT INTO album_artists (album_id, artist_id, position)
        SELECT id, album_artist_id, 0 FROM albums`);
      tx.run(sql`UPDATE tracks SET video_id = printf('%011d', id) WHERE id % 20 = 0`);
    });
    const songIds = db.all<{ id: number }>(sql`SELECT id FROM tracks ORDER BY id`).map((r) => r.id);
    const now = Date.UTC(2026, 9, 1, 12);
    const playEvents = EVENTS[size];
    db.run(sql`WITH RECURSIVE n(x) AS (VALUES(0) UNION ALL
      SELECT x + 1 FROM n WHERE x < ${playEvents - 1})
      INSERT INTO play_events (track_id, started_at, listened_ms, duration_ms,
        end_reason, counted, source, recording_key, sync_id)
      SELECT ${songIds[0]!} + x % ${size},
        ${now} - (${playEvents} - x) * ${Math.floor((90 * 86400000) / playEvents)},
        CASE WHEN x % 5 = 0 THEN 5000 ELSE 180000 END, 180000,
        CASE WHEN x % 5 = 0 THEN 'skipped' ELSE 'completed' END,
        x % 5 <> 0, 'phone', 'library-recording-' || (x % ${size}),
        'fast-again-play-' || x FROM n`);
    db.run(sql`INSERT INTO favorites (track_id, added_at, changed_at, phone_id)
      SELECT id, ${now - 86400000}, ${now - 86400000}, 'desktop-fixture'
      FROM tracks WHERE id % 10 = 0`);
    const { playlistId } = createPlaylist(
      db,
      "Fast again playlist",
      songIds.slice(0, 50).map((trackId) => ({ source: "library" as const, trackId })),
      now,
    );
    const target = (artistId: number): FixtureArtist => ({
      artistId,
      songIds: db
        .all<{ id: number }>(sql`SELECT id FROM tracks WHERE artist_id = ${artistId} ORDER BY id`)
        .map((r) => r.id),
      albumIds: db
        .all<{ id: number }>(
          sql`SELECT id FROM albums WHERE album_artist_id = ${artistId} ORDER BY id`,
        )
        .map((r) => r.id),
    });
    return {
      db,
      size,
      playEvents,
      now,
      targets: { small: target(small), large: target(large) },
      songIds,
      albumId: albums[0]!.id,
      genreId: db.get<{ id: number }>(sql`SELECT id FROM genres ORDER BY id LIMIT 1`).id,
      playlistId,
      close: () => closeTestDatabase(db),
    };
  } catch (error) {
    closeTestDatabase(db);
    throw error;
  }
};

/**
 * Four counted plays of each of [videos] streamed songs the Library hasn't,
 * a minute apart back from [now]: each credits an online artist (seven songs
 * each) and a Library-named one, on an online album of eleven songs. For the
 * reads that resolve streamed songs (#1451).
 */
export const addStreamedPlays = (db: TestDatabase, videos: number, now: number): void => {
  db.run(sql`WITH RECURSIVE n(x) AS (VALUES(0) UNION ALL SELECT x + 1 FROM n WHERE x < ${videos * 4 - 1})
      INSERT INTO play_events (video_id, streamed_song, started_at, listened_ms, duration_ms,
        end_reason, counted, source, recording_key, sync_id)
      SELECT printf('v%010d', x % ${videos}),
        json_object('videoId', printf('v%010d', x % ${videos}), 'title', 'Streamed ' || (x % ${videos}),
          'artists', json_array('Online artist ' || (x % ${videos} / 7), 'Library artist ' || (x % 37)),
          'album', 'Online album ' || (x % ${videos} / 11), 'albumId', NULL, 'artworkUrl', NULL,
          'durationMs', 180000, 'explicit', json('false')),
        ${now} - x * 60000, 180000, 180000, 'completed', 1, 'phone',
        'online-recording-' || (x % ${videos}), 'fast-again-stream-' || x FROM n`);
  // Each video a streamed song of its own, as recording the plays links them (`linkToSong`).
  const base = db.get<{ n: number }>(sql`SELECT coalesce(max(id), 0) + 1 AS n FROM songs`).n;
  const missing = sql`WITH RECURSIVE n(x) AS (VALUES(0) UNION ALL SELECT x + 1 FROM n
      WHERE x < ${videos - 1})
    SELECT x FROM n WHERE NOT EXISTS (SELECT 1 FROM song_aliases
      WHERE alias = 'v:' || printf('v%010d', x))`;
  db.run(sql`INSERT INTO songs (id, credit_source, title, artist, album, duration_ms)
    SELECT ${base} + x, 'stream', 'Streamed ' || x, 'Online artist ' || (x / 7),
      'Online album ' || (x / 11), 180000 FROM (${missing})`);
  db.run(sql`INSERT INTO song_aliases (alias, song_id)
    SELECT 'k:online-recording-' || x, ${base} + x FROM (${missing})`);
  db.run(sql`INSERT INTO song_aliases (alias, song_id)
    SELECT 'v:' || printf('v%010d', x), ${base} + x FROM (${missing})`);
  db.run(sql`UPDATE play_events SET song_id = (SELECT song_id FROM song_aliases
      WHERE alias = 'v:' || play_events.video_id)
    WHERE song_id IS NULL AND video_id IS NOT NULL`);
};
