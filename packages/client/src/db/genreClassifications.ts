/**
 * Genre classifications per recording on this device (spec #2100, ticket #2104): each source's
 * cached answer, the decision Core made from them, and the copies (Library songs and streams) of
 * each recording. Only a confirmed decision reaches the places Wave reads a genre: written to a
 * Library copy without a genre of its own, and read for a stream beside its Deezer answer.
 * Provisional decisions are kept for hints. What a Library song has beside its own genre is kept
 * apart, per song (`track_genre_decisions`). This device only, never synced, and no music file is
 * written.
 */
import {
  UNKNOWN_ALBUM,
  funkGenre,
  genreStyle,
  identityKey,
  readStoredGenres,
  shownGenresOf,
  sortKey,
  storedGenres,
  type BesideGenre,
  type CatalogueArtist,
  type GenreDecision,
  type GenreRecording,
  type GenrePassCandidate,
  type GenreSourceAnswer,
  type KnownSong,
  type PreciseGenre,
  type ProvenArtist,
} from "@wave/core";
import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import type { LibraryDatabase } from "./database.ts";
import {
  genreArtistAnswers,
  genreClassifications,
  genreCopies,
  genreSourceAnswers,
  trackGenreDecisions,
} from "./schema.ts";
import { noteFunkGenres } from "./funkGenres.ts";
import { dropUnusedGenres } from "./unusedGenres.ts";

/** A Library song's copy name. */
export const trackGenreCopy = (trackId: number): string => `track:${trackId}`;
/** A stream's copy name. */
export const videoGenreCopy = (videoId: string): string => `video:${videoId}`;

/** Forgets which recordings the Library songs [trackIds], now gone, were classified under. */
export const forgetTrackGenreCopies = (db: LibraryDatabase, trackIds: readonly number[]): void => {
  db.delete(genreCopies)
    .where(inArray(genreCopies.copy, trackIds.map(trackGenreCopy)))
    .run();
};

/** What a copy name (`trackGenreCopy`, `videoGenreCopy`) names; null for anything else. */
export const parseGenreCopy = (
  copy: string,
): { readonly trackId: number } | { readonly videoId: string } | null => {
  if (copy.startsWith("track:")) {
    const trackId = Number(copy.slice("track:".length));
    return Number.isInteger(trackId) ? { trackId } : null;
  }
  if (copy.startsWith("video:") && copy.length > "video:".length)
    return { videoId: copy.slice("video:".length) };
  return null;
};

/** The Library songs and streams [copies] name, apart. */
export const genreCopiesApart = (
  copies: Iterable<string>,
): { readonly trackIds: number[]; readonly videoIds: string[] } => {
  const trackIds: number[] = [];
  const videoIds: string[] = [];
  for (const copy of copies) {
    const parsed = parseGenreCopy(copy);
    if (parsed === null) continue;
    if ("trackId" in parsed) trackIds.push(parsed.trackId);
    else videoIds.push(parsed.videoId);
  }
  return { trackIds, videoIds };
};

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

/**
 * Keeps [answer] for [recording], by the lead artist [artist] (Core's `genreArtistKey`), replacing
 * the source's earlier one.
 */
export const keepGenreAnswer = (
  db: LibraryDatabase,
  recording: string,
  answer: GenreSourceAnswer,
  artist: string | null = null,
): void => {
  const row = {
    artist,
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
      set: { version: row.version, answer: row.answer, checkedAt: row.checkedAt, artist },
    })
    .run();
};

/** The catalogue artist an answer's match proved, as SQL reads it from the stored answer. */
const provenArtistId = sql`json_extract(answer, '$.finding.artist.id')`;

/** The artist ids the matches of [artist]'s recordings other than [recording] proved. */
export const provenArtistsNamed = (
  db: LibraryDatabase,
  artist: string,
  recording: string,
): ProvenArtist[] =>
  db.all(sql`SELECT DISTINCT source AS catalogue, ${provenArtistId} AS id,
      json_extract(answer, '$.finding.artist.name') AS name
    FROM genre_source_answers
    WHERE artist = ${artist} AND recording != ${recording}
      AND source IN ('deezer', 'apple') AND ${provenArtistId} IS NOT NULL`);

/**
 * Marks every decision on [artist]'s songs and streams (Core's `genreArtistKey`) as [version], so
 * the pass makes them again: what is known of the artist changed. Gives their copies.
 */
export const reopenArtistClassifications = (
  db: LibraryDatabase,
  artist: string,
  version: string,
): string[] => {
  const copies = db.all<{ copy: string }>(sql`SELECT 'track:' || track_id AS copy
      FROM track_genre_decisions WHERE artist = ${artist}
    UNION ALL SELECT c.copy FROM genre_classifications g
      JOIN genre_copies c ON c.recording = g.recording AND c.copy LIKE 'video:%'
      WHERE g.artist = ${artist}`);
  for (const table of [genreClassifications, trackGenreDecisions])
    db.run(sql`UPDATE ${table} SET rules = ${version} WHERE artist = ${artist}`);
  return copies.map(({ copy }) => copy);
};

const artistAnswerRow = (artist: CatalogueArtist, source: string) =>
  and(
    eq(genreArtistAnswers.catalogue, artist.catalogue),
    eq(genreArtistAnswers.artistId, artist.id),
    eq(genreArtistAnswers.source, source),
  );

/** [source]'s cached answer about [artist], or null. */
export const genreArtistAnswer = (
  db: LibraryDatabase,
  artist: CatalogueArtist,
  source: string,
): GenreSourceAnswer | null =>
  db
    .select({ answer: genreArtistAnswers.answer })
    .from(genreArtistAnswers)
    .where(artistAnswerRow(artist, source))
    .get()?.answer ?? null;

/** Keeps [answer] about [artist], replacing the source's earlier one. */
export const keepGenreArtistAnswer = (
  db: LibraryDatabase,
  artist: CatalogueArtist,
  answer: GenreSourceAnswer,
): void => {
  db.insert(genreArtistAnswers)
    .values({ catalogue: artist.catalogue, artistId: artist.id, source: answer.source, answer })
    .onConflictDoUpdate({
      target: [
        genreArtistAnswers.catalogue,
        genreArtistAnswers.artistId,
        genreArtistAnswers.source,
      ],
      set: { answer },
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

/** Every copy classified under [recording]. */
const copiesOfRecording = (db: LibraryDatabase, recording: string): string[] =>
  db
    .select({ copy: genreCopies.copy })
    .from(genreCopies)
    .where(eq(genreCopies.recording, recording))
    .all()
    .map((row) => row.copy);

/**
 * The recording [copy] is linked to, or null. A Library song with a tag of its own isn't linked, so
 * the genres of a linked one are none or the ones a classification wrote, or a newer tag.
 */
export const recordingOfCopy = (db: LibraryDatabase, copy: string): string | null =>
  db
    .select({ recording: genreCopies.recording })
    .from(genreCopies)
    .where(eq(genreCopies.copy, copy))
    .get()?.recording ?? null;

/**
 * The genres of the Library song [trackId], as Library › Genres files it (`genre_order`): its own,
 * then the one beside it. A tag's other values follow. One is probable when only a guess says it:
 * the genre beside it that nothing confirmed, or Brazilian funk no tag of its own names (#2855).
 */
export const trackListedGenres = (
  db: LibraryDatabase,
  trackId: number,
): readonly { readonly name: string; readonly probable: boolean }[] => {
  const track = db.get<{ genre: string | null; genres: string | null; beside: string | null }>(
    sql`SELECT g.name AS genre, t.genres, (SELECT json_array(k.name, d.confirmed)
        FROM track_genre_decisions d JOIN genres k ON k.key = d.genre_key
        WHERE d.track_id = t.id AND d.own IS coalesce(t.genres, g.name)) AS beside
      FROM tracks t LEFT JOIN genres g ON g.id = t.genre_id WHERE t.id = ${trackId}`,
  );
  if (track == null) return [];
  const filed = db
    .all<{ name: string }>(
      sql`SELECT g.name FROM genre_order o JOIN genres g ON g.id = o.genre_id
        WHERE o.id = ${trackId} ORDER BY g.name IS NOT ${track.genre}, g.sort`,
    )
    .map(({ name }) => name);
  const tag = ownGenresOf(track.genre, track.genres);
  const [beside, confirmed] =
    track.beside === null ? [null, 0] : (JSON.parse(track.beside) as [string, number]);
  const namesFunk = tag.some((name) => funkGenre(name)?.brazilian === true);
  // A store's name for either funk that the song left for Brazilian funk says nothing more.
  const refiled = track.genre !== null && !filed.includes(track.genre);
  const others = tag.filter(
    (name) =>
      name !== track.genre &&
      !filed.includes(name) &&
      !(refiled && funkGenre(name)?.ambiguous === true),
  );
  return [
    ...filed.map((name) => ({
      name,
      probable: name === beside ? confirmed !== 1 : !tag.includes(name) && !namesFunk,
    })),
    ...others.map((name) => ({ name, probable: false })),
  ];
};

/** What the genre pass decided for the Library song [trackId], or null. */
export const trackGenreDecision = (
  db: LibraryDatabase,
  trackId: number,
): typeof trackGenreDecisions.$inferSelect | null =>
  db.select().from(trackGenreDecisions).where(eq(trackGenreDecisions.trackId, trackId)).get() ??
  null;

/** A Library song's own genres as SQL compares them: the tag's values, else its genre. */
export const ownGenresSql = (trackId: SQL): SQL =>
  sql`(SELECT coalesce(own_track.genres, own_genre.name) FROM tracks own_track
    LEFT JOIN genres own_genre ON own_genre.id = own_track.genre_id
    WHERE own_track.id = ${trackId})`;

/** Adds the genre named [name], if new. Its id. */
const genreNamed = (db: LibraryDatabase, name: string): number => {
  noteFunkGenres(db, [name]);
  db.run(sql`INSERT INTO genres (key, name, sort)
    VALUES (${identityKey(name)}, ${name}, ${sortKey(name)})
    ON CONFLICT (key) DO NOTHING`);
  return db.get<{ id: number }>(sql`SELECT id FROM genres WHERE key = ${identityKey(name)}`)!.id;
};

/** What is decided for a Library song: its recording, the rules, and the genre beside its own. */
export interface TrackGenreDecision {
  readonly recording: string;
  readonly rules: string;
  readonly beside: PreciseGenre | null;
  readonly replacesTag?: boolean;
  /** What Library Health offers in the tag's place; none by default. */
  readonly offer?: string | null;
  /** Its lead artist (Core's `genreArtistKey`), whose genres reopen it. */
  readonly artist?: string | null;
}

/** Keeps [decision] for the song [trackId]; whether the genre beside its own or its offer changed. */
const keepBeside = (
  db: LibraryDatabase,
  trackId: number,
  {
    recording,
    rules,
    beside,
    replacesTag = false,
    offer = null,
    artist = null,
  }: TrackGenreDecision,
  own: string | null = db.get<{ own: string | null }>(
    sql`SELECT ${ownGenresSql(sql`${trackId}`)} AS own`,
  )?.own ?? null,
): boolean => {
  const row = {
    recording,
    rules,
    own,
    genreKey: beside === null ? null : identityKey(beside.genre),
    genre: beside?.genre ?? null,
    confirmed: beside?.confirmed ?? false,
    origin: beside?.origin ?? null,
    replacesTag,
    offer,
    artist,
  };
  const stored = trackGenreDecision(db, trackId);
  // A row about other genres than the song has now said nothing.
  const before = stored?.own === own ? stored : null;
  // First, so the song is listed under it as the decision is kept (`genre_order`'s triggers).
  if (beside !== null) genreNamed(db, beside.genre);
  // A retry can change the evidence without changing what the Library shows.
  if (
    before !== null &&
    before.recording === row.recording &&
    before.rules === row.rules &&
    before.genreKey === row.genreKey &&
    before.genre === row.genre &&
    before.confirmed === row.confirmed &&
    before.origin === row.origin &&
    before.replacesTag === row.replacesTag &&
    before.offer === row.offer &&
    before.artist === row.artist
  )
    return false;
  db.insert(trackGenreDecisions)
    .values({ trackId, ...row })
    .onConflictDoUpdate({ target: trackGenreDecisions.trackId, set: row })
    .run();
  const former = stored?.genreKey ?? null;
  if (former !== null && former !== row.genreKey) dropUnusedGenres(db, sql`key = ${former}`);
  const kept = before?.genre ?? null;
  return (
    kept !== row.genre ||
    (before?.offer ?? null) !== offer ||
    (kept !== null &&
      (before!.confirmed !== row.confirmed || before!.replacesTag !== row.replacesTag))
  );
};

/**
 * Keeps what is decided for the Library song [trackId], whose file has a genre tag of its own. The
 * tag stays as it is, and the song is linked to no recording, whose classification is about the
 * copies without a tag. Gives whether the genre beside the tag or its offer
 * changed.
 */
export const keepTaggedTrackDecision = (
  db: LibraryDatabase,
  trackId: number,
  decision: TrackGenreDecision,
): boolean =>
  db.transaction((tx) => {
    // The song may have lost its tag or been deleted during classification.
    const track = tx.get<{ own: string | null }>(
      sql`SELECT coalesce(t.genres, g.name) AS own FROM tracks t
        LEFT JOIN genres g ON g.id = t.genre_id WHERE t.id = ${trackId}`,
    );
    if (track == null) return false;
    forgetTrackGenreCopies(tx, [trackId]);
    return keepBeside(tx, trackId, decision, track.own);
  });

/** The recording [copy] was classified under, linked to it or not, or null. */
const classifiedRecording = (db: LibraryDatabase, copy: string): string | null => {
  const linked = recordingOfCopy(db, copy);
  const parsed = parseGenreCopy(copy);
  if (linked !== null || parsed === null || !("trackId" in parsed)) return linked;
  return trackGenreDecision(db, parsed.trackId)?.recording ?? null;
};

/**
 * Moves [copy] to the recording [key] when it was classified under another key (Core's
 * `genreRecordingKey` changed): the new key takes the old one's cached answers and its
 * classification, kept at its older rules so it is decided again, and its written genres
 * (`shown`) so they aren't read as a file tag. The old key's rows go once no copy is left on it.
 */
export const moveGenreCopy = (db: LibraryDatabase, copy: string, key: string): void => {
  const old = classifiedRecording(db, copy);
  if (old === null || old === key) return;
  db.transaction((tx) => {
    tx.run(sql`INSERT INTO genre_source_answers
        (recording, source, version, answer, checked_at, artist)
      SELECT ${key}, source, version, answer, checked_at, artist FROM genre_source_answers
      WHERE recording = ${old}
      ON CONFLICT (recording, source) DO NOTHING`);
    tx.run(sql`INSERT INTO genre_classifications
        (recording, rules, outcome, reason, genres, style, evidence, shown, decided_at, artist)
      SELECT ${key}, rules, outcome, reason, genres, style, evidence, shown, decided_at, artist
      FROM genre_classifications WHERE recording = ${old}
      ON CONFLICT (recording) DO NOTHING`);
    tx.run(sql`UPDATE genre_copies SET recording = ${key} WHERE copy = ${copy}`);
    const parsed = parseGenreCopy(copy);
    if (parsed !== null && "trackId" in parsed)
      tx.run(sql`UPDATE track_genre_decisions SET recording = ${key}
        WHERE track_id = ${parsed.trackId}`);
    if (
      tx.get<{ n: number }>(sql`SELECT (SELECT count(*) FROM genre_copies WHERE recording = ${old})
        + (SELECT count(*) FROM track_genre_decisions WHERE recording = ${old}) AS n`)!.n === 0
    ) {
      tx.run(sql`DELETE FROM genre_source_answers WHERE recording = ${old}`);
      tx.run(sql`DELETE FROM genre_classifications WHERE recording = ${old}`);
    }
  });
};

/** Whether [a] and [b] are the same genres in the same order, as the Library keys their names. */
export const sameGenres = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((genre, at) => identityKey(genre) === identityKey(b[at]!));

/** A song's own genres: its tag's values ([stored]), else the one it is filed under ([genre]). */
const ownGenresOf = (genre: string | null, stored: string | null): string[] => {
  const values = readStoredGenres(stored);
  return values.length > 0 ? values : genre === null ? [] : [genre];
};

/** A Library song's genres as the Library files them: its genre, then each tag value. */
export const trackGenres = (db: LibraryDatabase, trackId: number): string[] | null => {
  const row = db.get<{ genre: string | null; genres: string | null }>(
    sql`SELECT g.name AS genre, t.genres FROM tracks t LEFT JOIN genres g ON g.id = t.genre_id
      WHERE t.id = ${trackId}`,
  );
  return row == null ? null : ownGenresOf(row.genre, row.genres);
};

/**
 * The genre tag of the Library song [trackId], under [recording]: its own genres, unless it is
 * linked to it and they are the confirmed ones a classification wrote (`shown`), which aren't a tag.
 */
export const trackGenreTag = (
  db: LibraryDatabase,
  trackId: number,
  recording: string,
): string[] => {
  const genres = trackGenres(db, trackId) ?? [];
  if (genres.length === 0 || recordingOfCopy(db, trackGenreCopy(trackId)) !== recording)
    return genres;
  const shown = genreClassification(db, recording)?.shown ?? null;
  return shown !== null && sameGenres(genres, shown) ? [] : genres;
};

/** Files the Library song [trackId] under [genres] (none: no genre), as a scan would. */
const fileTrackUnder = (db: LibraryDatabase, trackId: number, genres: readonly string[]): void => {
  const before = db.get<{ genreId: number | null }>(
    sql`SELECT genre_id AS "genreId" FROM tracks WHERE id = ${trackId}`,
  );
  noteFunkGenres(db, genres);
  const [first] = genres;
  const genreId = first === undefined ? null : genreNamed(db, first);
  db.run(sql`UPDATE tracks SET genre_id = ${genreId}, genres = ${storedGenres([...genres])}
    WHERE id = ${trackId}`);
  const old = before?.genreId ?? null;
  if (old !== null && old !== genreId) dropUnusedGenres(db, sql`id = ${old}`);
};

/** What Magic Queue and the Genre mixes read of a classification: its hints. */
const hintsOf = (
  stored: { readonly outcome: string; readonly genres: readonly string[] } | null,
) => (stored?.outcome === "provisional" ? stored.genres : []);

/** What Stats and the mixes read of a classification for a stream: its confirmed genres. */
const confirmedOf = (
  stored: {
    readonly outcome: string;
    readonly reason: string;
    readonly genres: readonly string[];
  } | null,
) =>
  stored?.outcome === "confirmed" &&
  stored.reason !== "manualPrimary" &&
  stored.reason !== "fileTag"
    ? stored.genres
    : [];

/** Whether [stored] already says what [row] does, whenever each was decided. */
const sameClassification = (
  stored: StoredGenreClassification | null,
  { decidedAt: _, ...row }: StoredGenreClassification,
): boolean => {
  if (stored === null) return false;
  const text = (values: Omit<StoredGenreClassification, "decidedAt">) =>
    JSON.stringify([
      values.rules,
      values.outcome,
      values.reason,
      values.genres,
      values.style,
      values.evidence,
      values.shown,
      values.artist,
    ]);
  return text(stored) === text(row);
};

/**
 * Keeps [decision] as [recording]'s classification at [version], made at [now], and links
 * [copies] to it. Its confirmed genres (`shownGenresOf`) are written to each Library copy without
 * a genre of its own, or with the ones an earlier decision wrote; once a decision no longer
 * confirms them, they are taken off again. A file tag and the listener's choice are never touched.
 * [beside], the genre those copies have beside their own, is kept per song, and [artist], their lead
 * artist (Core's `genreArtistKey`), with both.
 * A row that would only change its time isn't written.
 * Gives every copy of the recording when what the Library and the mixes read of it changed (a
 * written genre, a stream's confirmed genres or a hint), else the Library copies whose genre beside
 * their own changed.
 */
export const keepGenreClassification = (
  db: LibraryDatabase,
  recording: string,
  copies: readonly string[],
  decision: GenreDecision,
  version: string,
  now: number,
  beside: PreciseGenre | null = null,
  artist: string | null = null,
): string[] =>
  db.transaction((tx) => {
    const before = genreClassification(tx, recording);
    for (const copy of copies)
      if (recordingOfCopy(tx, copy) !== recording)
        tx.insert(genreCopies)
          .values({ copy, recording })
          .onConflictDoUpdate({ target: genreCopies.copy, set: { recording } })
          .run();
    const linked = copiesOfRecording(tx, recording);
    const shown = shownGenresOf(decision);
    let kept: string[] | null = null;
    let written = false;
    const besideChanged: string[] = [];
    for (const trackId of genreCopiesApart(linked).trackIds) {
      const own = trackGenres(tx, trackId);
      if (own === null) {
        // Deleted while its classification was under way.
        forgetTrackGenreCopies(tx, [trackId]);
        continue;
      }
      const ours = before?.shown != null && sameGenres(own, before.shown);
      if (own.length > 0 && !ours) continue;
      if (shown.length > 0) {
        if (!ours || !sameGenres(own, shown)) {
          fileTrackUnder(tx, trackId, shown);
          written = true;
        }
        kept = [...shown];
      } else if (ours) {
        fileTrackUnder(tx, trackId, []);
        written = true;
      }
      if (keepBeside(tx, trackId, { recording, rules: version, beside, artist }))
        besideChanged.push(trackGenreCopy(trackId));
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
      artist,
    };
    if (!sameClassification(before, row))
      tx.insert(genreClassifications)
        .values(row)
        .onConflictDoUpdate({ target: genreClassifications.recording, set: row })
        .run();
    const changed =
      written ||
      !sameGenres(hintsOf(before), hintsOf(row)) ||
      !sameGenres(confirmedOf(before), confirmedOf(row));
    return changed ? linked : besideChanged;
  });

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
  /** Its year; null when unknown. */
  readonly year: number | null;
  /** As `GenreCopy.fromLibrary`. */
  readonly fromLibrary?: boolean;
}

/** A Library song as the genre reads select it. */
interface GenreTrackRow {
  readonly id: number;
  readonly title: string;
  readonly credit: string;
  readonly album: string;
  readonly durationMs: number;
  readonly year: number | null;
}

const trackCopyOf = (row: GenreTrackRow) => ({
  copy: trackGenreCopy(row.id),
  recording: {
    title: row.title,
    credit: row.credit,
    album: row.album === UNKNOWN_ALBUM ? null : row.album,
    durationMs: row.durationMs,
  },
  year: row.year,
  fromLibrary: true,
});

/** Which Library songs aren't decided, joined to their counted plays. */
const pendingTracksSql = (version: string): SQL => sql`tracks t
  LEFT JOIN song_files f ON f.track_id = t.id
  LEFT JOIN song_totals p ON p.song_id = f.song_id
  LEFT JOIN genres g ON g.id = t.genre_id
  LEFT JOIN track_genre_decisions d ON d.track_id = t.id
  JOIN albums a ON a.id = t.album_id
  WHERE t.path IS NOT NULL
    AND (d.rules IS NULL OR d.rules != ${version} OR d.own IS NOT coalesce(t.genres, g.name))`;

const PENDING_TRACK_ORDER = sql`ORDER BY coalesce(p.counted_plays, 0) DESC,
  coalesce(p.last_counted_at, -1) DESC, t.id`;

/** A Library song the background pass may classify. */
export interface PendingGenreTrack extends PendingGenreCopy {
  readonly trackId: number;
  /** Its own genres are the ones its last decision was made with. */
  readonly sameOwn: boolean;
}

/** Library songs by id, both ends included; null for no end. */
export interface GenreTrackRange {
  readonly from: number;
  readonly to: number | null;
}

/** The next [count] Library songs from the id [from], as a range to read at once. */
export const genreTrackRange = (
  db: LibraryDatabase,
  from: number,
  count: number,
): GenreTrackRange => ({
  from,
  to:
    db.get<{ id: number }>(
      sql`SELECT id FROM tracks WHERE id >= ${from} ORDER BY id LIMIT 1 OFFSET ${count - 1}`,
    )?.id ?? null,
});

/**
 * Library songs with a file that aren't decided at [version], or whose own genres aren't the ones
 * they were decided with (a new tag, or a reread file that took the written genres off): the
 * background pass's Library work with their own genres, most counted plays first, then the most
 * recently played (Core's `genrePassOrder` orders it). Only those [where] says, when given: a
 * range of ids, or the ids themselves.
 */
export const pendingGenreTracks = (
  db: LibraryDatabase,
  version: string,
  where?: GenreTrackRange | readonly number[],
): PendingGenreTrack[] => {
  const only =
    where === undefined
      ? sql``
      : "from" in where
        ? sql`AND t.id >= ${where.from} ${where.to === null ? sql`` : sql`AND t.id <= ${where.to}`}`
        : sql`AND t.id IN (SELECT value FROM json_each(${JSON.stringify(where)}))`;
  return db
    .all<
      GenreTrackRow &
        GenrePassCandidate & { genre: string | null; genres: string | null; sameOwn: number }
    >(
      sql`SELECT t.id, t.title, t.artist_credit AS credit, a.title AS album,
        t.duration_ms AS "durationMs", t.year, coalesce(p.counted_plays, 0) AS "countedPlays",
        p.last_counted_at AS "lastCountedAt", g.name AS genre, t.genres,
        (d.track_id IS NOT NULL AND d.own IS coalesce(t.genres, g.name)) AS "sameOwn"
      FROM ${pendingTracksSql(version)} ${only} ${PENDING_TRACK_ORDER}`,
    )
    .map((row) => ({
      ...trackCopyOf(row),
      trackId: row.id,
      countedPlays: row.countedPlays,
      lastCountedAt: row.lastCountedAt,
      ownGenres: ownGenresOf(row.genre, row.genres),
      sameOwn: row.sameOwn === 1,
    }));
};

/**
 * The copies to classify of the songs [trackIds], in the pass's order, without those decided or
 * gone since `pendingGenreTracks` read them.
 */
export const pendingGenreCopies = (
  db: LibraryDatabase,
  version: string,
  trackIds: readonly number[],
): PendingGenreCopy[] =>
  db
    .all<GenreTrackRow & GenrePassCandidate>(
      sql`SELECT t.id, t.title, t.artist_credit AS credit, a.title AS album,
        t.duration_ms AS "durationMs", t.year, coalesce(p.counted_plays, 0) AS "countedPlays",
        p.last_counted_at AS "lastCountedAt"
      FROM ${pendingTracksSql(version)}
        AND t.id IN (SELECT value FROM json_each(${JSON.stringify(trackIds)}))
      ${PENDING_TRACK_ORDER}`,
    )
    .map((row) => ({
      ...trackCopyOf(row),
      countedPlays: row.countedPlays,
      lastCountedAt: row.lastCountedAt,
    }));

const genreTrackWhere = (
  db: LibraryDatabase,
  where: SQL,
): Omit<PendingGenreCopy, keyof GenrePassCandidate> | null => {
  const row = db.get<GenreTrackRow>(sql`SELECT t.id, t.title, t.artist_credit AS credit,
      a.title AS album, t.duration_ms AS "durationMs", t.year
    FROM tracks t JOIN albums a ON a.id = t.album_id WHERE ${where}`);
  return row == null ? null : trackCopyOf(row);
};

/** The Library song at [path] as a copy to classify, or null. */
export const genreTrackAt = (db: LibraryDatabase, path: string) =>
  genreTrackWhere(db, sql`t.path = ${path}`);

/** The Library song [trackId] as a copy to classify, with a file or not, or null. */
export const genreTrack = (db: LibraryDatabase, trackId: number) =>
  genreTrackWhere(db, sql`t.id = ${trackId}`);

/** A radio's streams already decided with the current genre rules, including known misses. */
export const currentGenreVideos = (
  db: LibraryDatabase,
  videoIds: readonly string[],
  version: string,
): ReadonlySet<string> =>
  new Set(
    db
      .all<{ videoId: string }>(
        sql`SELECT j.value AS videoId FROM json_each(${JSON.stringify(videoIds)}) j
          JOIN genre_copies c ON c.copy = 'video:' || j.value
          JOIN genre_classifications g ON g.recording = c.recording
          WHERE g.rules = ${version}`,
      )
      .map(({ videoId }) => videoId),
  );

/** A stream the background pass may classify, its song read apart (`streamedSongsOf`). */
export interface PendingGenreStream extends GenrePassCandidate {
  readonly videoId: string;
}

/**
 * Streams with a counted play whose classification isn't current at [version], with their
 * counted plays, in the pass's order (most counted plays first, then the most recently played).
 * Only [videoIds], when given.
 */
export const pendingGenreStreams = (
  db: LibraryDatabase,
  version: string,
  videoIds?: readonly string[],
): PendingGenreStream[] =>
  db.all(
    sql`SELECT e.video_id AS "videoId", count(*) AS "countedPlays",
        max(e.started_at) AS "lastCountedAt"
      FROM play_events e
      LEFT JOIN genre_copies c ON c.copy = 'video:' || e.video_id
      LEFT JOIN genre_classifications g ON g.recording = c.recording
      WHERE e.video_id IS NOT NULL AND e.counted = 1 AND NOT e.removed
        AND (g.rules IS NULL OR g.rules != ${version})
        ${
          videoIds === undefined
            ? sql``
            : sql`AND e.video_id IN (SELECT value FROM json_each(${JSON.stringify(videoIds)}))`
        }
      GROUP BY e.video_id
      ORDER BY "countedPlays" DESC, "lastCountedAt" DESC, e.video_id`,
  );

/**
 * The stream of the latest counted play, when its classification isn't current at [version]: what
 * a counted stream classifies while the app is in use.
 */
export const latestPendingGenreStream = (
  db: LibraryDatabase,
  version: string,
): PendingGenreStream | null => {
  const latest = db.get<{ videoId: string | null }>(
    sql`SELECT video_id AS "videoId" FROM play_events WHERE counted = 1 AND NOT removed
      ORDER BY started_at DESC, id DESC LIMIT 1`,
  );
  if (latest?.videoId == null) return null;
  return (
    db.get<PendingGenreStream>(
      sql`SELECT e.video_id AS "videoId", count(*) AS "countedPlays",
          max(e.started_at) AS "lastCountedAt"
        FROM play_events e
        LEFT JOIN genre_copies c ON c.copy = 'video:' || e.video_id
        LEFT JOIN genre_classifications g ON g.recording = c.recording
        WHERE e.video_id = ${latest.videoId} AND e.counted = 1 AND NOT e.removed
          AND (g.rules IS NULL OR g.rules != ${version})
        GROUP BY e.video_id`,
    ) ?? null
  );
};

/**
 * The confirmed genres of the streams [videoIds] (`shownGenresOf`), by video id: what Stats reads
 * for a stream Deezer's streamed answer gave nothing for. A provisional one is left out.
 */
export const confirmedStreamGenres = (
  db: LibraryDatabase,
  videoIds: readonly string[],
): Map<string, string[]> =>
  videoClassificationGenres(
    db,
    videoIds,
    sql`g.outcome = 'confirmed' AND g.reason NOT IN ('manualPrimary', 'fileTag')`,
  );

/** The genres of the classifications of the streams [videoIds] that [where] keeps, by video id. */
const videoClassificationGenres = (
  db: LibraryDatabase,
  videoIds: readonly string[],
  where: SQL,
): Map<string, string[]> => {
  if (videoIds.length === 0) return new Map();
  const rows = db.all<{ copy: string; genres: string }>(
    sql`SELECT c.copy, g.genres FROM genre_copies c
      JOIN genre_classifications g ON g.recording = c.recording
      WHERE ${where}
        AND c.copy IN (SELECT 'video:' || value FROM json_each(${JSON.stringify(videoIds)}))`,
  );
  return new Map(
    rows.flatMap((row) => {
      const genres = readGenreHints(row.genres);
      const parsed = parseGenreCopy(row.copy);
      return parsed !== null && "videoId" in parsed && genres.length > 0
        ? [[parsed.videoId, genres] as const]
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
 * The precise genre beside the tag of the Library song whose id is [trackId] (a column or a value),
 * as a SQL expression `readBesideGenre` reads; null for none. A row decided for other genres than
 * the song has now is stale and isn't read; an untagged song's probable genre is its hint instead
 * (`trackGenreHintsColumn`).
 */
export const besideGenreColumn = (trackId: SQL): SQL =>
  sql`(SELECT json_array(d.genre, d.confirmed, d.replaces_tag) FROM track_genre_decisions d
    WHERE d.track_id = ${trackId} AND d.genre IS NOT NULL AND d.own = ${ownGenresSql(trackId)})`;

/** A `besideGenreColumn` value as Core reads it. */
export const readBesideGenre = (stored: string | null): BesideGenre | null => {
  if (stored === null) return null;
  const [genre, confirmed, replacesTag] = JSON.parse(stored) as [string, number, number];
  return { genre, confirmed: confirmed === 1, replacesTag: replacesTag === 1 };
};

/** [songs] with the precise genre each has beside its tag, in one read: for what ranks and picks. */
export const withBesideGenres = <S extends { readonly id: number }>(
  db: LibraryDatabase,
  songs: readonly S[],
): (S & { readonly besideGenre?: BesideGenre })[] => {
  if (songs.length === 0) return [];
  const rows = db.all<{ id: number; beside: string }>(
    sql`SELECT * FROM (SELECT value AS id, ${besideGenreColumn(sql`value`)} AS beside
      FROM json_each(${JSON.stringify(songs.map((song) => song.id))})) WHERE beside IS NOT NULL`,
  );
  const besides = new Map(rows.map((row) => [row.id, readBesideGenre(row.beside)]));
  return songs.map((song) => {
    const besideGenre = besides.get(song.id);
    return besideGenre == null ? song : { ...song, besideGenre };
  });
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

/**
 * The genre hints of the streams [videoIds] (a provisional classification's genres), by video
 * id: what the Genre mixes weigh for a stream nothing else names a family for. Stats never reads
 * them.
 */
export const streamGenreHints = (
  db: LibraryDatabase,
  videoIds: readonly string[],
): Map<string, string[]> => videoClassificationGenres(db, videoIds, sql`g.outcome = 'provisional'`);
