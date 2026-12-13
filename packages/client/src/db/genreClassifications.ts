/**
 * Genre classifications per recording on this device (spec #2100, ticket #2104): each source's
 * cached answer, the decision Core made from them, and the copies (Library songs and streams) of
 * each recording. Only a confirmed decision reaches the places Wave reads a genre: written to a
 * Library copy without a genre of its own, and read for a stream beside its Deezer answer.
 * Provisional decisions are kept for hints and shown nowhere yet. This device only, never synced,
 * and no music file is written.
 */
import {
  UNKNOWN_ALBUM,
  genreStyle,
  identityKey,
  readStoredGenres,
  shownGenresOf,
  sortKey,
  storedGenres,
  type GenreDecision,
  type GenreRecording,
  type GenrePassCandidate,
  type GenreSourceAnswer,
  type KnownSong,
} from "@wave/core";
import { eq, sql, type SQL } from "drizzle-orm";
import type { LibraryDatabase } from "./database.ts";
import { genreClassifications, genreCopies, genreSourceAnswers } from "./schema.ts";

/** A Library song's copy name. */
export const trackGenreCopy = (trackId: number): string => `track:${trackId}`;
/** A stream's copy name. */
export const videoGenreCopy = (videoId: string): string => `video:${videoId}`;

/** A recording's stored classification. */
export type StoredGenreClassification = typeof genreClassifications.$inferSelect;

/** Every cached source answer for [recording]. */
export const genreAnswers = (db: LibraryDatabase, recording: string): GenreSourceAnswer[] =>
  db
    .select({ answer: genreSourceAnswers.answer })
    .from(genreSourceAnswers)
    .where(eq(genreSourceAnswers.recording, recording))
    .all()
    .map((row) => row.answer);

/** Keeps [answer] for [recording], replacing the source's earlier one. */
export const keepGenreAnswer = (
  db: LibraryDatabase,
  recording: string,
  answer: GenreSourceAnswer,
): void => {
  const row = {
    recording,
    source: answer.source,
    version: answer.version,
    answer,
    checkedAt: answer.checkedAt,
  };
  db.insert(genreSourceAnswers)
    .values(row)
    .onConflictDoUpdate({
      target: [genreSourceAnswers.recording, genreSourceAnswers.source],
      set: { version: row.version, answer: row.answer, checkedAt: row.checkedAt },
    })
    .run();
};

/** [recording]'s stored classification, or null. */
export const genreClassification = (
  db: LibraryDatabase,
  recording: string,
): StoredGenreClassification | null =>
  db
    .select()
    .from(genreClassifications)
    .where(eq(genreClassifications.recording, recording))
    .get() ?? null;

/** The recording [copy] was classified under, or null. */
export const recordingOfCopy = (db: LibraryDatabase, copy: string): string | null =>
  db
    .select({ recording: genreCopies.recording })
    .from(genreCopies)
    .where(eq(genreCopies.copy, copy))
    .get()?.recording ?? null;

/**
 * Moves [copy] to the recording [key] when it was classified under another key (Core's
 * `genreRecordingKey` changed): the new key takes the old one's cached answers and its
 * classification, kept at its older rules so it is decided again, and its written genres
 * (`shown`) so they aren't read as a file tag. The old key's rows go once no copy is left on it.
 */
export const moveGenreCopy = (db: LibraryDatabase, copy: string, key: string): void => {
  const old = recordingOfCopy(db, copy);
  if (old === null || old === key) return;
  db.transaction((tx) => {
    tx.run(sql`INSERT INTO genre_source_answers (recording, source, version, answer, checked_at)
      SELECT ${key}, source, version, answer, checked_at FROM genre_source_answers
      WHERE recording = ${old}
      ON CONFLICT (recording, source) DO NOTHING`);
    tx.run(sql`INSERT INTO genre_classifications
        (recording, rules, outcome, reason, genres, style, evidence, shown, decided_at)
      SELECT ${key}, rules, outcome, reason, genres, style, evidence, shown, decided_at
      FROM genre_classifications WHERE recording = ${old}
      ON CONFLICT (recording) DO NOTHING`);
    tx.run(sql`UPDATE genre_copies SET recording = ${key} WHERE copy = ${copy}`);
    if (
      tx.get<{ n: number }>(sql`SELECT count(*) AS n FROM genre_copies WHERE recording = ${old}`)
        .n === 0
    ) {
      tx.run(sql`DELETE FROM genre_source_answers WHERE recording = ${old}`);
      tx.run(sql`DELETE FROM genre_classifications WHERE recording = ${old}`);
    }
  });
};

const sameGenres = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((genre, at) => identityKey(genre) === identityKey(b[at]!));

/** A Library song's genres as the Library files them: its genre, then each tag value. */
const trackGenres = (db: LibraryDatabase, trackId: number): string[] | null => {
  const row = db.get<{ genre: string | null; genres: string | null } | undefined>(
    sql`SELECT g.name AS genre, t.genres FROM tracks t LEFT JOIN genres g ON g.id = t.genre_id
      WHERE t.id = ${trackId}`,
  );
  if (row === undefined) return null;
  const values = readStoredGenres(row.genres);
  return values.length > 0 ? values : row.genre === null ? [] : [row.genre];
};

/**
 * The genre tag of the Library song [trackId], under [recording]: its own genres, unless they
 * are the confirmed ones a classification wrote (`shown`), which aren't a tag.
 */
export const trackGenreTag = (
  db: LibraryDatabase,
  trackId: number,
  recording: string,
): string[] => {
  const genres = trackGenres(db, trackId) ?? [];
  const shown = genreClassification(db, recording)?.shown ?? null;
  return shown !== null && sameGenres(genres, shown) ? [] : genres;
};

/** Files the Library song [trackId] under [genres] (none: no genre), as a scan would. */
const fileTrackUnder = (db: LibraryDatabase, trackId: number, genres: readonly string[]): void => {
  const before = db.get<{ genreId: number | null } | undefined>(
    sql`SELECT genre_id AS "genreId" FROM tracks WHERE id = ${trackId}`,
  );
  const [first] = genres;
  let genreId: number | null = null;
  if (first !== undefined) {
    db.run(sql`INSERT INTO genres (key, name, sort)
      VALUES (${identityKey(first)}, ${first}, ${sortKey(first)})
      ON CONFLICT (key) DO NOTHING`);
    genreId =
      db.get<{ id: number }>(sql`SELECT id FROM genres WHERE key = ${identityKey(first)}`)?.id ??
      null;
  }
  db.run(sql`UPDATE tracks SET genre_id = ${genreId}, genres = ${storedGenres([...genres])}
    WHERE id = ${trackId}`);
  const old = before?.genreId ?? null;
  if (old !== null && old !== genreId)
    db.run(sql`DELETE FROM genres WHERE id = ${old}
      AND NOT EXISTS (SELECT 1 FROM tracks WHERE tracks.genre_id = ${old})`);
};

/**
 * Keeps [decision] as [recording]'s classification at [version], made at [now], and links
 * [copies] to it. Its confirmed genres (`shownGenresOf`) are written to each Library copy without
 * a genre of its own, or with the ones an earlier decision wrote; once a decision no longer
 * confirms them, they are taken off again. A file tag and the listener's choice are never touched.
 */
export const keepGenreClassification = (
  db: LibraryDatabase,
  recording: string,
  copies: readonly string[],
  decision: GenreDecision,
  version: string,
  now: number,
): void => {
  db.transaction((tx) => {
    const before = genreClassification(tx, recording);
    for (const copy of copies)
      tx.insert(genreCopies)
        .values({ copy, recording })
        .onConflictDoUpdate({ target: genreCopies.copy, set: { recording } })
        .run();
    const linked = tx
      .select({ copy: genreCopies.copy })
      .from(genreCopies)
      .where(eq(genreCopies.recording, recording))
      .all()
      .flatMap((row) => (row.copy.startsWith("track:") ? [Number(row.copy.slice(6))] : []));
    const shown = shownGenresOf(decision);
    let kept: string[] | null = null;
    for (const trackId of linked) {
      const own = trackGenres(tx, trackId);
      if (own === null) continue;
      const ours = before?.shown != null && sameGenres(own, before.shown);
      if (own.length > 0 && !ours) continue;
      if (shown.length > 0) {
        if (!ours || !sameGenres(own, shown)) fileTrackUnder(tx, trackId, shown);
        kept = [...shown];
      } else if (ours) fileTrackUnder(tx, trackId, []);
    }
    const style = decision.genres.map((genre) => genreStyle(genre)).find((found) => found != null);
    const row = {
      recording,
      rules: version,
      outcome: decision.outcome,
      reason: decision.reason,
      genres: [...decision.genres],
      style: style?.name ?? null,
      evidence: [...decision.evidence],
      shown: kept,
      decidedAt: now,
    };
    tx.insert(genreClassifications)
      .values(row)
      .onConflictDoUpdate({ target: genreClassifications.recording, set: row })
      .run();
  });
};

/** The most Library songs a recording's genre hints read. */
const KNOWN_SONGS = 500;

/**
 * The Library songs credited to any of [artists] (as the Library keys an artist's name), with the
 * genres it files them under (a file tag, the listener's choice or a confirmed classification):
 * what a recording's genre hints read (`KnownSong`).
 */
export const knownSongsBy = (db: LibraryDatabase, artists: readonly string[]): KnownSong[] => {
  if (artists.length === 0) return [];
  const keys = JSON.stringify([...new Set(artists.map(identityKey))]);
  return db
    .all<{ title: string; credit: string; genre: string | null; genres: string | null }>(
      sql`SELECT t.title, t.artist_credit AS credit, g.name AS genre, t.genres FROM tracks t
        LEFT JOIN genres g ON g.id = t.genre_id
        WHERE t.id IN (SELECT ta.track_id FROM track_artists ta
          JOIN artists a ON a.id = ta.artist_id
          WHERE a.key IN (SELECT value FROM json_each(${keys})))
        LIMIT ${KNOWN_SONGS}`,
    )
    .map((row) => {
      const values = readStoredGenres(row.genres);
      return {
        title: row.title,
        credit: row.credit,
        genres: values.length > 0 ? values : row.genre === null ? [] : [row.genre],
      };
    });
};

/** Every artist name in the Library, for telling which ones a derived work's title names. */
export const libraryArtistNames = (db: LibraryDatabase): string[] =>
  db.all<{ name: string }>(sql`SELECT name FROM artists`).map((row) => row.name);

/** A copy the background pass may classify: what it is, its recording and its plays. */
export interface PendingGenreCopy extends GenrePassCandidate {
  readonly copy: string;
  readonly recording: GenreRecording;
}

/**
 * Library songs with a file and no genre of their own (or only one a classification wrote) whose
 * classification isn't current at [version], and those a reread file took the written genres
 * off, leaving out [skip]'s copies: the background pass's Library work, with each song's counted
 * plays.
 */
export const pendingGenreTracks = (
  db: LibraryDatabase,
  version: string,
  skip: readonly string[] = [],
): PendingGenreCopy[] =>
  db
    .all<{
      id: number;
      title: string;
      credit: string;
      album: string;
      durationMs: number;
      countedPlays: number | null;
      lastCountedAt: number | null;
    }>(
      sql`SELECT t.id, t.title, t.artist_credit AS credit, a.title AS album,
        t.duration_ms AS "durationMs", p.counted_plays AS "countedPlays",
        p.last_counted_at AS "lastCountedAt"
      FROM tracks t
      JOIN albums a ON a.id = t.album_id
      LEFT JOIN play_totals p ON p.track_id = t.id
      LEFT JOIN genre_copies c ON c.copy = 'track:' || t.id
      LEFT JOIN genre_classifications g ON g.recording = c.recording
      WHERE t.path IS NOT NULL
        AND (((t.genre_id IS NULL OR g.shown IS NOT NULL)
            AND (g.rules IS NULL OR g.rules != ${version}))
          -- A reread file took off the confirmed genres a classification wrote: written again.
          OR (t.genre_id IS NULL AND g.shown IS NOT NULL))
        AND 'track:' || t.id NOT IN (SELECT value FROM json_each(${JSON.stringify(skip)}))`,
    )
    .map((row) => ({
      copy: trackGenreCopy(row.id),
      recording: {
        title: row.title,
        credit: row.credit,
        album: row.album === UNKNOWN_ALBUM ? null : row.album,
        durationMs: row.durationMs,
      },
      countedPlays: row.countedPlays ?? 0,
      lastCountedAt: row.lastCountedAt,
    }));

/**
 * Streams with a counted play whose classification isn't current at [version], leaving out
 * [skip]'s copies, with their counted plays. Their songs are read apart (`streamedSongsOf`).
 */
export const pendingGenreStreams = (
  db: LibraryDatabase,
  version: string,
  skip: readonly string[] = [],
): {
  readonly videoId: string;
  readonly countedPlays: number;
  readonly lastCountedAt: number | null;
}[] =>
  db.all(
    sql`SELECT e.video_id AS "videoId", count(*) AS "countedPlays",
        max(e.started_at) AS "lastCountedAt"
      FROM play_events e
      LEFT JOIN genre_copies c ON c.copy = 'video:' || e.video_id
      LEFT JOIN genre_classifications g ON g.recording = c.recording
      WHERE e.video_id IS NOT NULL AND e.counted = 1
        AND (g.rules IS NULL OR g.rules != ${version})
        AND 'video:' || e.video_id NOT IN (SELECT value FROM json_each(${JSON.stringify(skip)}))
      GROUP BY e.video_id`,
  );

/**
 * The confirmed genres of the streams [videoIds] (`shownGenresOf`), by video id: what Stats reads
 * for a stream Deezer's streamed answer gave nothing for. A provisional one is left out.
 */
export const confirmedStreamGenres = (
  db: LibraryDatabase,
  videoIds: readonly string[],
): Map<string, string[]> => {
  if (videoIds.length === 0) return new Map();
  const rows = db.all<{ copy: string; genres: string }>(
    sql`SELECT c.copy, g.genres FROM genre_copies c
      JOIN genre_classifications g ON g.recording = c.recording
      WHERE g.outcome = 'confirmed' AND g.reason NOT IN ('manualPrimary', 'fileTag')
        AND c.copy IN (SELECT 'video:' || value FROM json_each(${JSON.stringify(videoIds)}))`,
  );
  return new Map(
    rows.flatMap((row) => {
      const genres = JSON.parse(row.genres) as unknown;
      return Array.isArray(genres) && genres.length > 0
        ? [[row.copy.slice(6), genres.filter((genre) => typeof genre === "string")] as const]
        : [];
    }),
  );
};

/**
 * The genre hints of the Library song whose id is [trackId] (a column or a value), as a SQL
 * expression: its provisional classification's genres (a JSON array), or null.
 */
export const trackGenreHintsColumn = (trackId: SQL): SQL =>
  sql`(SELECT g.genres FROM genre_copies c
    JOIN genre_classifications g ON g.recording = c.recording
    WHERE c.copy = 'track:' || ${trackId} AND g.outcome = 'provisional')`;

/** Genre hints as `trackGenreHintsColumn` reads them: each string of its array, none for null. */
export const readGenreHints = (stored: string | null): string[] => {
  if (stored === null) return [];
  const genres = JSON.parse(stored) as unknown;
  return Array.isArray(genres)
    ? genres.filter((genre): genre is string => typeof genre === "string")
    : [];
};

/**
 * The genre hints of the Library songs [trackIds] (a provisional classification's genres), by
 * song: what Magic Queue and the Genre mixes weigh at reduced weight (Core's `GENRE_HINT_WEIGHT`).
 * Stats and the Library's genre never read them.
 */
export const trackGenreHints = (
  db: LibraryDatabase,
  trackIds: readonly number[],
): Map<number, string[]> => {
  if (trackIds.length === 0) return new Map();
  const rows = db.all<{ id: number; hints: string | null }>(
    sql`SELECT value AS id, ${trackGenreHintsColumn(sql`value`)} AS hints
      FROM json_each(${JSON.stringify(trackIds)})`,
  );
  return new Map(
    rows.flatMap((row) => {
      const hints = readGenreHints(row.hints);
      return hints.length > 0 ? [[row.id, hints] as const] : [];
    }),
  );
};
