/**
 * The candidate catalog as the library database keeps it
 * (`schema.candidateSongs`, `schema.candidateRadios`): what a radio or an
 * artist page adds and what leaves are Core's (`catalogSeen`,
 * `catalogLeaving`); this reads the songs a page brings again, writes what
 * Core says and deletes what leaves, in SQL by Core's rule. Kept free of Expo for the store tests.
 */
import {
  CATALOG_MOST,
  CATALOG_UNSEEN_MS,
  catalogSeen,
  readPlaylistYtSong,
  type CatalogLeaving,
  writePlaylistYtSong,
  type CatalogPage,
  type CatalogRadio,
  type CatalogSong,
  type RadioCount,
} from "@wave/core";
import { sql } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import * as schema from "./schema.ts";

/** Adds one candidate radio to the song's grouped radio list. */
const addRadio = (
  radios: Map<string, CatalogRadio[]>,
  row: {
    readonly videoId: string;
    readonly seedKey: string;
    readonly seedName: string;
    readonly lastSeenAt: number;
  },
): void => {
  const radio = { seed: row.seedKey, seedName: row.seedName, lastSeenAt: row.lastSeenAt };
  const of = radios.get(row.videoId);
  if (of === undefined) radios.set(row.videoId, [radio]);
  else of.push(radio);
};

/** Every catalog song's radios, by video id. */
const allRadios = (db: LibraryDatabase): Map<string, CatalogRadio[]> => {
  const radios = new Map<string, CatalogRadio[]>();
  for (const row of db.select().from(schema.candidateRadios).all()) addRadio(radios, row);
  return radios;
};

/** [values] as one JSON array, the parameter `json_each` reads a statement's rows from. */
const jsonRows = (values: readonly unknown[]): string => JSON.stringify(values);

/**
 * What the catalog has of [videoIds] (`catalogSeen`'s known songs), by video
 * id, with their radios: one statement per table, reading only those songs
 * (#1581). One that can't be read is left out.
 */
const knownCandidates = (
  db: LibraryDatabase,
  videoIds: readonly string[],
): Map<string, CatalogSong> => {
  const known = new Map<string, CatalogSong>();
  if (videoIds.length === 0) return known;
  const rows = db.all<{ videoId: string; song: string; firstSeenAt: number; lastSeenAt: number }>(
    sql`SELECT video_id AS videoId, song, first_seen_at AS firstSeenAt, last_seen_at AS lastSeenAt
      FROM candidate_songs WHERE video_id IN (SELECT value FROM json_each(${jsonRows(videoIds)}))`,
  );
  if (rows.length === 0) return known;
  const radios = new Map<string, CatalogRadio[]>();
  const radioRows = db.all<{
    videoId: string;
    seedKey: string;
    seedName: string;
    lastSeenAt: number;
  }>(
    sql`SELECT video_id AS videoId, seed_key AS seedKey, seed_name AS seedName,
        last_seen_at AS lastSeenAt
      FROM candidate_radios
      WHERE video_id IN (SELECT value FROM json_each(${jsonRows(rows.map((row) => row.videoId))}))
      ORDER BY rowid`,
  );
  for (const row of radioRows) addRadio(radios, row);
  for (const row of rows) {
    const song = readPlaylistYtSong(row.song);
    if (song === null) continue;
    const { firstSeenAt, lastSeenAt } = row;
    known.set(row.videoId, {
      song,
      firstSeenAt,
      lastSeenAt,
      radios: radios.get(row.videoId) ?? [],
    });
  }
  return known;
};

/**
 * Writes [seen] over what the catalog had of its songs: one statement per
 * table, its rows read from a JSON parameter (#1581).
 */
const writeCandidates = (db: LibraryDatabase, seen: readonly CatalogSong[]): void => {
  if (seen.length === 0) return;
  const songs = seen.map(({ song, firstSeenAt, lastSeenAt }) => [
    song.videoId,
    writePlaylistYtSong(song),
    firstSeenAt,
    lastSeenAt,
  ]);
  // `WHERE true` tells SQLite the upsert's ON CONFLICT isn't a join's ON.
  db.run(
    sql`INSERT INTO candidate_songs (video_id, song, first_seen_at, last_seen_at)
      SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'),
        json_extract(value, '$[2]'), json_extract(value, '$[3]')
      FROM json_each(${jsonRows(songs)}) WHERE true
      ON CONFLICT (video_id) DO UPDATE SET song = excluded.song,
        first_seen_at = excluded.first_seen_at, last_seen_at = excluded.last_seen_at`,
  );
  const radios = seen.flatMap(({ song, radios: of }) =>
    of.map((radio) => [song.videoId, radio.seed, radio.seedName, radio.lastSeenAt]),
  );
  if (radios.length === 0) return;
  db.run(
    sql`INSERT INTO candidate_radios (video_id, seed_key, seed_name, last_seen_at)
      SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'),
        json_extract(value, '$[2]'), json_extract(value, '$[3]')
      FROM json_each(${jsonRows(radios)}) WHERE true
      ON CONFLICT (video_id, seed_key) DO UPDATE SET seed_name = excluded.seed_name,
        last_seen_at = excluded.last_seen_at`,
  );
};

/**
 * Deletes what leaves the catalog at [now], as Core's `catalogLeaving`
 * decides it, in SQL on the last-seen indexes, no song read into JS (#1581):
 * every song unseen for `CATALOG_UNSEEN_MS` and every radio that long gone,
 * then, past `CATALOG_MOST` songs, the least recently seen (ties by video
 * id). A song's radios go with it (ON DELETE CASCADE).
 */
export const pruneCandidates = (db: LibraryDatabase, now: number): CatalogLeaving => {
  const seenBefore = now - CATALOG_UNSEEN_MS;
  // The songs that leave are returned, so a kept catalog can take them out too (#1587).
  const gone = db.all<{ videoId: string }>(
    sql`DELETE FROM candidate_songs WHERE last_seen_at <= ${seenBefore} RETURNING video_id AS videoId`,
  );
  db.run(sql`DELETE FROM candidate_radios WHERE last_seen_at <= ${seenBefore}`);
  const [held] = db.all<{ songs: number }>(sql`SELECT count(*) AS songs FROM candidate_songs`);
  const over = (held?.songs ?? 0) - CATALOG_MOST;
  if (over > 0)
    gone.push(
      ...db.all<{ videoId: string }>(
        sql`DELETE FROM candidate_songs WHERE video_id IN (
          SELECT video_id FROM candidate_songs ORDER BY last_seen_at, video_id LIMIT ${over})
          RETURNING video_id AS videoId`,
      ),
    );
  return { songs: gone.map((row) => row.videoId), radiosSeenBefore: seenBefore };
};

/** What an add wrote: the songs it wrote, then what left the catalog (none when it didn't prune). */
export interface CandidatesAdded {
  readonly written: readonly string[];
  readonly leaving: CatalogLeaving;
}

/**
 * Adds what [page] brought at [now] to the catalog, in one transaction: its
 * songs as Core merges them with what the catalog had of them
 * (`catalogSeen`), every seed artist's radio in one pass, then, unless told
 * not to ([prune], the caller's `catalogPruneDue`), takes out what leaves
 * (`pruneCandidates`).
 */
export const addCandidates = (
  db: LibraryDatabase,
  page: CatalogPage,
  now: number,
  { prune = true }: { readonly prune?: boolean } = {},
): CandidatesAdded =>
  db.transaction((tx) => {
    const ids = [...new Set(page.songs.map((song) => song.videoId))];
    const seen = catalogSeen(knownCandidates(tx, ids), page, now);
    writeCandidates(tx, seen);
    return {
      written: seen.map((entry) => entry.song.videoId),
      leaving: prune ? pruneCandidates(tx, now) : { songs: [], radiosSeenBefore: -Infinity },
    };
  });

/** The whole catalog: every song with its radios; one that can't be read is left out. */
export const selectCandidateCatalog = (db: LibraryDatabase): CatalogSong[] => {
  const radios = allRadios(db);
  return db
    .select()
    .from(schema.candidateSongs)
    .all()
    .flatMap((row) => {
      const song = readPlaylistYtSong(row.song);
      if (song === null) return [];
      const { firstSeenAt, lastSeenAt } = row;
      return [{ song, firstSeenAt, lastSeenAt, radios: radios.get(row.videoId) ?? [] }];
    });
};

/**
 * How many radios brought each of [videoIds] (Core's `RadioCount`), grouped
 * in one statement on the radios' primary key: a ranking's popularity for
 * the songs it ranks, without reading the catalog (#1582). Songs no radio
 * brought have no row.
 */
export const candidateRadioCounts = (
  db: LibraryDatabase,
  videoIds: readonly string[],
): RadioCount[] =>
  videoIds.length === 0
    ? []
    : db.all<RadioCount>(
        sql`SELECT video_id AS videoId, count(*) AS radios FROM candidate_radios
          WHERE video_id IN (SELECT value FROM json_each(${JSON.stringify(videoIds)}))
          GROUP BY video_id`,
      );
