/**
 * Normalize Volume's values in the Library: what each song's loudness tags
 * say (Core's `gainTags`, kept by the scan) and, for a file without tags,
 * Wave's own measurement of it, for the gains the player gets with the queue
 * and for the Library's typical gain.
 *
 * A measurement is kept with the size and modified time of the file it was
 * made of (`measuredSizeBytes`, `measuredModifiedAt`); a file Wave couldn't
 * measure has them without a loudness. The scan's save drops all of it when
 * it sees the file change (`saveBatch`), so what's here describes the file
 * the Track has now. Measurements stay on this phone and never sync.
 */
import { knownGain, type AlbumLoudness, type SongLoudness } from "@wave/core";
import { and, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";

import { keepBeatEdge, measuredEdge } from "./beatEdges.ts";
import { decodedValues } from "./offThreadReads.ts";
import { chunks } from "./chunks.ts";
import type { LibraryDatabase } from "./database.ts";
import * as schema from "./schema.ts";

const t = schema.tracks;

/** A song with a file and a value of its own: its tags', or else Wave's measurement. */
const hasValue = and(
  isNotNull(t.path),
  or(isNotNull(t.tagTrackGain), isNotNull(t.measuredLoudness)),
);

const loudnessColumns = {
  trackGainDb: t.tagTrackGain,
  trackPeak: t.tagTrackPeak,
  measuredLoudness: t.measuredLoudness,
  measuredPeak: t.measuredPeak,
};

interface LoudnessRow {
  readonly trackGainDb: number | null;
  readonly trackPeak: number | null;
  readonly measuredLoudness: number | null;
  readonly measuredPeak: number | null;
}

/** A row's value: its tags' when it has them (they win), else its measurement. */
const songLoudness = (row: LoudnessRow): SongLoudness =>
  row.trackGainDb !== null
    ? { trackGainDb: row.trackGainDb, trackPeak: row.trackPeak }
    : { measuredLoudness: row.measuredLoudness, measuredPeak: row.measuredPeak };

/**
 * What's known of the loudness of the songs [ids] (Core's `SongLoudness`), by
 * Track id: those with a file and a value; the others are left out.
 */
export const selectSongLoudness = (
  db: LibraryDatabase,
  ids: readonly number[],
): Map<number, SongLoudness> =>
  new Map(
    chunks([...new Set(ids)]).flatMap((some) =>
      db
        .select({ id: t.id, ...loudnessColumns })
        .from(t)
        .where(and(hasValue, inArray(t.id, some)))
        .all()
        .map(({ id, ...row }) => [id, songLoudness(row)] as const),
    ),
  );

/**
 * The gain every Library song with a value plays at (Core's `knownGain`),
 * whose median is the typical gain (`typicalGain`). Missing songs, which have
 * no file, aren't counted.
 */
export const selectLibraryGains = (db: LibraryDatabase): number[] =>
  decodedValues(
    db,
    sql`SELECT ${t.tagTrackGain}, ${t.tagTrackPeak}, ${t.measuredLoudness}, ${t.measuredPeak}
    FROM tracks WHERE ${hasValue}`,
    libraryGain,
  ).filter((gain) => gain !== undefined);

const libraryGain = (row: readonly unknown[]) =>
  knownGain(
    songLoudness({
      trackGainDb: row[0] as number | null,
      trackPeak: row[1] as number | null,
      measuredLoudness: row[2] as number | null,
      measuredPeak: row[3] as number | null,
    }),
  )?.gainDb;

/** A Library file to measure, as the scan last saw it. */
export interface SongToMeasure {
  readonly id: number;
  readonly path: string;
  readonly sizeBytes: number;
  readonly modifiedAt: number;
  /** Charging job only. Bits match LibrarySong: loudness 1, head 2, tail 4. */
  readonly tasks?: number;
}

/**
 * What measuring a file gave: its integrated loudness in LUFS and its sample
 * peak (0–1 full scale), or null when it couldn't be decoded.
 */
export type SongMeasurement = { readonly loudness: number; readonly peak: number } | null;

/** A Library file without tags not measured, or tried, as it is now, that the scan has read. */
const toMeasure = and(
  isNotNull(t.path),
  ne(t.modifiedAt, 0),
  isNull(t.tagTrackGain),
  isNull(t.measuredSizeBytes),
);

const toMeasureColumns = {
  id: t.id,
  path: t.path,
  sizeBytes: t.sizeBytes,
  modifiedAt: t.modifiedAt,
};

/**
 * The songs among [ids], in their order, that Wave should measure: Library
 * files without tags that haven't been measured, or tried, as they are now. A
 * file the scan was asked to read again (a migration's `modified_at = 0`)
 * waits until it has, as its tags may give it a value.
 */
export const selectSongsToMeasure = (
  db: LibraryDatabase,
  ids: readonly number[],
): SongToMeasure[] => {
  const wanted = [...new Set(ids)];
  const found = new Map<number, SongToMeasure>();
  for (const some of chunks(wanted)) {
    const rows = db
      .select(toMeasureColumns)
      .from(t)
      .where(and(inArray(t.id, some), toMeasure))
      .all();
    for (const { path, ...row } of rows) if (path !== null) found.set(row.id, { ...row, path });
  }
  return wanted.flatMap((id) => {
    const song = found.get(id);
    return song === undefined ? [] : [song];
  });
};

/**
 * Keeps what measuring [song] gave ([measurement]; null: it couldn't be
 * measured) with the file's size and modified time. False, keeping nothing,
 * when the Track no longer has that file as it was, or has tags now.
 */
export const saveMeasurement = (
  db: LibraryDatabase,
  song: SongToMeasure,
  measurement: SongMeasurement,
): boolean =>
  db
    .update(t)
    .set({
      measuredLoudness: measurement?.loudness ?? null,
      measuredPeak: measurement?.peak ?? null,
      measuredSizeBytes: song.sizeBytes,
      measuredModifiedAt: song.modifiedAt,
    })
    .where(
      and(
        eq(t.id, song.id),
        eq(t.path, song.path),
        eq(t.sizeBytes, song.sizeBytes),
        eq(t.modifiedAt, song.modifiedAt),
        isNull(t.tagTrackGain),
      ),
    )
    .returning({ id: t.id })
    .all().length > 0;

/**
 * All Library songs filed under the local album [id] (the Library's album:
 * its title together with its album artist), in disc and track order. A
 * missing song (no file) and a file Wave couldn't measure are marked, so they
 * neither hold album gain back nor count in it (Core's `albumGain`). Reads
 * fresh values after measurements without publishing a Library change.
 */
export const selectAlbumLoudness = (db: LibraryDatabase, id: number): AlbumLoudness | null => {
  const rows = db
    .select({
      id: t.id,
      path: t.path,
      durationMs: t.durationMs,
      ...loudnessColumns,
      measuredSizeBytes: t.measuredSizeBytes,
      albumGainDb: t.tagAlbumGain,
      albumPeak: t.tagAlbumPeak,
    })
    .from(t)
    .where(eq(t.albumId, id))
    .orderBy(t.discNumber, t.trackNumber, t.id)
    .all();
  if (rows.length === 0) return null;
  return {
    id: String(id),
    songs: rows.map(
      ({ path, id, durationMs, measuredSizeBytes, albumGainDb, albumPeak, ...row }) => {
        if (path === null) return { id, durationMs, missing: true };
        // Tried as the file is now (a fingerprint), without a loudness: unmeasurable.
        const unmeasurable =
          row.trackGainDb === null && measuredSizeBytes !== null && row.measuredLoudness === null;
        return {
          id,
          durationMs,
          ...songLoudness(row),
          albumGainDb,
          albumPeak,
          ...(unmeasurable ? { unmeasurable } : {}),
        };
      },
    ),
  };
};

/**
 * Every Library file Wave should measure, oldest first: what the charging job
 * works through (`selectSongsToMeasure` reads the same for the queue's songs).
 * An end kept as [failed] is left out, as this native build would fail again. It is asked for once
 * more with the song's loudness ([normalize]: that is being measured), whose read of the whole file
 * can give an end its own window can't. [m4aMethod] is the version of M4A ends alone: raising it
 * measures those again and no other file (#3455). An older APK gives none, and repeats nothing.
 */
export const selectLibraryToMeasure = (
  db: LibraryDatabase,
  method?: number,
  failed?: string,
  normalize = false,
  m4aMethod = method,
): SongToMeasure[] => {
  if (method !== undefined) {
    const settled = sql`(${measuredEdge(sql`e.result`)} OR (e.result = ${failed ?? ""}
      AND NOT (${Number(normalize)} AND ${toMeasure})))`;
    // The same rule as native's `BeatEdge.methodFor`; SQLite's LIKE ignores case.
    const wanted = sql`CASE WHEN ${t.path} LIKE '%.m4a' THEN ${m4aMethod} ELSE ${method} END`;
    const missing = (tail: number) => sql`NOT EXISTS (SELECT 1 FROM beat_edges AS e
      WHERE e.track_id = ${t.id} AND e.tail = ${tail} AND e.method = ${wanted}
      AND e.size_bytes = ${t.sizeBytes} AND e.modified_at = ${t.modifiedAt} AND ${settled})`;
    const tasks = sql<number>`(CASE WHEN ${toMeasure} THEN 1 ELSE 0 END
      + CASE WHEN ${missing(0)} THEN 2 ELSE 0 END
      + CASE WHEN ${missing(1)} THEN 4 ELSE 0 END)`.as("tasks");
    return db
      .select({ ...toMeasureColumns, tasks })
      .from(t)
      .where(and(isNotNull(t.path), ne(t.modifiedAt, 0), sql`tasks != 0`))
      .orderBy(t.id)
      .all()
      .flatMap(({ path, ...row }) => (path === null ? [] : [{ ...row, path }]));
  }
  return db
    .select(toMeasureColumns)
    .from(t)
    .where(toMeasure)
    .orderBy(t.id)
    .all()
    .flatMap(({ path, ...row }) => (path === null ? [] : [{ ...row, path }]));
};

export interface MeasuredEdges {
  readonly method: number;
  readonly head?: string;
  readonly tail?: string;
}

/** A file the charging job measured, and what that gave. */
export interface MeasuredSong {
  readonly song: SongToMeasure;
  /** Undefined when only Smart Crossfade was requested. */
  readonly measurement: SongMeasurement | undefined;
  readonly edges?: MeasuredEdges;
}

/**
 * Keeps what the charging job measured, in one transaction (`saveMeasurement`
 * for each); the Track ids kept, leaving out files that changed since.
 */
export const saveMeasurements = (
  db: LibraryDatabase,
  measured: readonly MeasuredSong[],
): number[] =>
  db.transaction((tx) =>
    measured.flatMap(({ song, measurement, edges }) => {
      if (edges) {
        for (const tail of [false, true]) {
          const result = tail ? edges.tail : edges.head;
          if (result)
            keepBeatEdge(
              tx,
              { ...song, trackId: song.id, tail, method: edges.method, result: null },
              result,
            );
        }
      }
      return measurement !== undefined && saveMeasurement(tx, song, measurement) ? [song.id] : [];
    }),
  );
