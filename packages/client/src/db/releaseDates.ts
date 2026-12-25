import {
  RELEASE_LOOKUP_VERSION,
  readPlaylistYtSong,
  type TypedReleaseHolds,
  type YtAlbumSong,
} from "@wave/core";
import { and, eq, getTableColumns, isNull, sql } from "drizzle-orm";
import type { ReleaseAnswer } from "@wave/core";
import { decodedValues } from "./offThreadReads.ts";
import type { LibraryDatabase } from "./database.ts";
import {
  playlistItems,
  playlists,
  releaseAnswers as releaseAnswerRows,
  releaseVideos,
  tracks,
  videoIdIn,
} from "./schema.ts";

export type StoredReleaseAnswer = { readonly key: string; readonly answer: ReleaseAnswer };

/** Persists one durable lookup answer. */
export const saveReleaseAnswer = (
  db: LibraryDatabase,
  key: string,
  answer: ReleaseAnswer,
): void => {
  db.insert(releaseAnswerRows)
    .values({ key, ...answer })
    .onConflictDoUpdate({
      target: releaseAnswerRows.key,
      set: { ...answer, version: answer.version ?? null, failures: answer.failures ?? null },
    })
    .run();
};

/** The release answers' columns, by the schema's own names, in the order an import writes them. */
const answerColumns = Object.entries(getTableColumns(releaseAnswerRows)) as [
  keyof typeof releaseAnswerRows.$inferInsert,
  (typeof releaseAnswerRows)["_"]["columns"][keyof typeof releaseAnswerRows.$inferInsert],
][];

/**
 * Persists imported legacy answers without replacing an answer already written after startup, in
 * one statement whatever their number: a first start after an update moves thousands, and a
 * statement built per answer held a weak phone's JS thread for seconds (#2397). Its columns come
 * from the schema, each answer as a JSON array in their order.
 */
export const importReleaseAnswers = (
  db: LibraryDatabase,
  answers: readonly StoredReleaseAnswer[],
): void => {
  if (answers.length === 0) return;
  const rows = JSON.stringify(
    answers.map(({ key, answer }) => {
      const row: typeof releaseAnswerRows.$inferInsert = {
        key,
        ...answer,
        version: answer.version ?? null,
      };
      return answerColumns.map(([name]) => row[name] ?? null);
    }),
  );
  db.run(sql`INSERT INTO ${releaseAnswerRows} (${sql.join(
    answerColumns.map(([, column]) => sql.identifier(column.name)),
    sql`, `,
  )})
    SELECT ${sql.join(
      answerColumns.map((_, index) => sql`json_extract(value, ${`$[${index}]`})`),
      sql`, `,
    )}
    FROM json_each(${rows})
    WHERE true ON CONFLICT (${sql.identifier(releaseAnswerRows.key.name)}) DO NOTHING`);
};

/**
 * The stored answers of [keys], in one statement whatever their number: a replayed read runs its
 * earlier statements again for each one after, so a statement per 500 keys made 20,000 keys cost
 * 40 passes, each longer than the last (#2735).
 */
export const selectReleaseAnswers = (
  db: LibraryDatabase,
  keys: readonly string[],
): StoredReleaseAnswer[] =>
  keys.length === 0
    ? []
    : decodedValues(
        db,
        sql`SELECT ${releaseAnswerRows.key}, ${releaseAnswerRows.date}, ${releaseAnswerRows.source},
          ${releaseAnswerRows.retryAt}, ${releaseAnswerRows.version}, ${releaseAnswerRows.failures}
        FROM ${releaseAnswerRows}
        WHERE ${releaseAnswerRows.key} IN (SELECT value FROM json_each(${JSON.stringify(keys)}))`,
        decodeAnswer,
      );

const decodeAnswer = ([key, date, source, retryAt, version, failures]: readonly unknown[]) =>
  toStoredReleaseAnswer({ key, date, source, retryAt, version, failures } as Parameters<
    typeof toStoredReleaseAnswer
  >[0]);

const MIGRATION_MARKER = "\0release-answer-migration-v1";
export const releaseAnswerMigrationComplete = (db: LibraryDatabase): boolean =>
  selectReleaseAnswer(db, MIGRATION_MARKER) !== undefined;
export const markReleaseAnswerMigrationComplete = (db: LibraryDatabase): void =>
  saveReleaseAnswer(db, MIGRATION_MARKER, { date: null, source: "unknown", retryAt: null });

const releaseAnswerSelection = (db: LibraryDatabase) =>
  db
    .select({
      key: releaseAnswerRows.key,
      date: releaseAnswerRows.date,
      source: releaseAnswerRows.source,
      retryAt: releaseAnswerRows.retryAt,
      version: releaseAnswerRows.version,
      failures: releaseAnswerRows.failures,
    })
    .from(releaseAnswerRows);

const toStoredReleaseAnswer = ({
  key,
  date,
  source,
  retryAt,
  version,
  failures,
}: {
  readonly key: string;
  readonly date: string | null;
  readonly source: ReleaseAnswer["source"];
  readonly retryAt: number | null;
  readonly version: number | null;
  readonly failures: number | null;
}): StoredReleaseAnswer => ({
  key,
  answer: {
    date,
    source,
    retryAt,
    ...(version === null ? {} : { version }),
    ...(failures === null ? {} : { failures }),
  },
});

export const selectReleaseAnswer = (
  db: LibraryDatabase,
  key: string,
): ReleaseAnswer | undefined => {
  const row = releaseAnswerSelection(db).where(eq(releaseAnswerRows.key, key)).get();
  return row ? toStoredReleaseAnswer(row).answer : undefined;
};

export const selectAllReleaseAnswers = (db: LibraryDatabase): StoredReleaseAnswer[] =>
  releaseAnswerSelection(db)
    .all()
    .filter(({ key }) => key !== MIGRATION_MARKER)
    .map(toStoredReleaseAnswer);

/** Removes a lookup answer after Clear. */
export const deleteReleaseAnswer = (db: LibraryDatabase, key: string): void => {
  db.delete(releaseAnswerRows).where(eq(releaseAnswerRows.key, key)).run();
};
/**
 * A tag or owner date always wins, including one saved while the request was running. Returns
 * the song's file (null for a missing song) when the date went in, so it's written there once;
 * null when the song had a date or is gone.
 */
export const saveReleaseDate = (
  db: LibraryDatabase,
  id: number,
  date: string,
): { readonly path: string | null } | null =>
  db
    .update(tracks)
    .set({ releaseDate: date })
    .where(and(eq(tracks.id, id), isNull(tracks.releaseDate)))
    .returning({ path: tracks.path })
    .get() ?? null;

/**
 * Keeps the owner's typed [date] as the song's, whatever it had (null clears it, so the lookup
 * can find one again). Returns the song's file (null for a missing song) for the date to be
 * written there too, and the date the index had `before`; null when the song is gone.
 */
export const saveTypedReleaseDate = (
  db: LibraryDatabase,
  id: number,
  date: string | null,
): { readonly path: string | null; readonly before: string | null } | null => {
  const song = db
    .select({ path: tracks.path, before: tracks.releaseDate })
    .from(tracks)
    .where(eq(tracks.id, id))
    .get();
  if (song === undefined) return null;
  db.update(tracks).set({ releaseDate: date }).where(eq(tracks.id, id)).run();
  return song;
};

const storedVideoId = videoIdIn(playlistItems.ytSong);

/**
 * Each undated streamed video of the live playlists, once, with the entry that stands for it: the
 * newest. Undated: no Library song of that video has a release date. Walks
 * `playlist_items_video_idx` alone, from [after].
 */
const undatedVideos = (after = "") => sql`
  SELECT ${storedVideoId} AS video, max(${playlistItems.id}) AS entry
  FROM ${playlistItems}
  WHERE ${playlistItems.ytSong} IS NOT NULL
    AND ${storedVideoId} > ${after}
    AND NOT ${playlistItems.deleted}
    AND +${playlistItems.playlistId} IN (SELECT ${playlists.id} FROM ${playlists} WHERE NOT ${playlists.deleted})
    AND NOT EXISTS (
      SELECT 1 FROM ${tracks}
      WHERE ${tracks.videoId} = ${storedVideoId} AND ${tracks.releaseDate} IS NOT NULL
    )
  GROUP BY ${storedVideoId}`;

/** A streamed video with no key for its present entry: [song] is null when it isn't readable. */
export interface UnkeyedReleaseVideo {
  readonly video: string;
  readonly entry: number;
  readonly song: YtAlbumSong | null;
}

const decodeUnkeyed = ([video, entry, song]: readonly unknown[]): UnkeyedReleaseVideo => ({
  video: video as string,
  entry: entry as number,
  song: readPlaylistYtSong(song as string),
});

/** Videos keyed in one turn. */
export const RELEASE_KEY_PAGE = 200;

/**
 * Up to `RELEASE_KEY_PAGE` undated streamed videos after [after] whose answer's key isn't kept
 * for their present entry. Core folds names into the key, which SQL can't, so the app keys them
 * once (`keepReleaseVideos`) and SQLite then finds the due ones by itself.
 */
export const selectUnkeyedReleaseVideos = (
  db: LibraryDatabase,
  after: string,
): UnkeyedReleaseVideo[] =>
  decodedValues(
    db,
    sql`SELECT u.video, u.entry, pi.yt_song
      FROM (${undatedVideos(after)}) u
      LEFT JOIN ${releaseVideos} r ON r.video_id = u.video
      JOIN playlist_items pi ON pi.id = u.entry
      WHERE r.entry_id IS NOT u.entry
      ORDER BY u.video LIMIT ${RELEASE_KEY_PAGE}`,
    decodeUnkeyed,
  );

/** Keeps each video's keys (null: an entry no lookup can ask about) for its entry, in one statement. */
export const keepReleaseVideos = (
  db: LibraryDatabase,
  rows: readonly (Pick<UnkeyedReleaseVideo, "video" | "entry"> & {
    readonly key: string | null;
    readonly typedKey: string | null;
  })[],
): void => {
  if (rows.length === 0) return;
  const values = JSON.stringify(
    rows.map(({ video, entry, key, typedKey }) => [video, entry, key, typedKey]),
  );
  db.run(sql`INSERT INTO ${releaseVideos} (video_id, entry_id, key, typed_key)
    SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'),
      json_extract(value, '$[3]')
    FROM json_each(${values})
    WHERE true ON CONFLICT (video_id) DO UPDATE SET entry_id = excluded.entry_id,
      key = excluded.key, typed_key = excluded.typed_key`);
};

/** Core's `releaseDue` of a stored answer [a], or of none. */
const answerDue = (now: number) => sql`(a.key IS NULL OR (a.retry_at IS NOT NULL
  AND (a.retry_at <= ${now} OR (a.source <> 'failed' AND coalesce(a.version, 1) < ${RELEASE_LOOKUP_VERSION}))))`;

const among = (keys: readonly string[]) =>
  sql`(SELECT value FROM json_each(${JSON.stringify(keys)}))`;

/** Whether the owner typed a date for keyed video [r]: no lookup replaces it. */
const typedHeld = (typed: TypedReleaseHolds) =>
  sql`(r.typed_key IN ${among(typed.songs)} OR r.key IN ${among(typed.anyAlbum)})`;

/** A streamed video a lookup may ask about now. One keyed since for another entry counts too. */
const videoDue = (now: number, typed: TypedReleaseHolds) =>
  sql`(r.entry_id IS NOT u.entry OR (r.key IS NOT NULL AND ${answerDue(now)} AND NOT ${typedHeld(typed)}))`;

const answeredVideos = (after?: string) => sql`(${undatedVideos(after)}) u
  LEFT JOIN ${releaseVideos} r ON r.video_id = u.video
  LEFT JOIN ${releaseAnswerRows} a ON a.key = r.key`;

/** Due streamed songs read at once: a first lookup's thousands never reach JS in one task. */
export const RELEASE_DUE_PAGE = 500;

interface DueVideo {
  readonly video: string;
  readonly song: YtAlbumSong | null;
}
const decodeDue = ([video, song]: readonly unknown[]): DueVideo => ({
  video: video as string,
  song: readPlaylistYtSong(song as string),
});

/** A page of the streamed songs due for a lookup, and what the rest wait for. */
export interface DueStreamedSongs {
  readonly songs: readonly YtAlbumSong[];
  /** The page's last video when more may follow it, else null. */
  readonly after: string | null;
  /** The earliest retry of the streamed songs not due yet, null for none. */
  readonly nextAt: number | null;
}

/**
 * The playlists' undated streamed songs due for a lookup at [now], after the video
 * [after], but those with a date the owner [typed].
 */
export const selectDueStreamedSongs = (
  db: LibraryDatabase,
  {
    now,
    after,
    typed,
  }: { readonly now: number; readonly after: string; readonly typed: TypedReleaseHolds },
): DueStreamedSongs => {
  const rows = decodedValues(
    db,
    sql`SELECT u.video, pi.yt_song FROM ${answeredVideos(after)}
      JOIN playlist_items pi ON pi.id = u.entry
      WHERE ${videoDue(now, typed)} ORDER BY u.video LIMIT ${RELEASE_DUE_PAGE}`,
    decodeDue,
  );
  const next = db.all<{ at: number | null }>(
    sql`SELECT min(a.retry_at) AS at FROM ${answeredVideos()}
      WHERE r.entry_id IS u.entry AND a.retry_at IS NOT NULL AND NOT ${answerDue(now)}
        AND NOT ${typedHeld(typed)}`,
  );
  return {
    songs: rows.flatMap(({ song }) => (song === null ? [] : [song])),
    after: rows.length < RELEASE_DUE_PAGE ? null : rows.at(-1)!.video,
    nextAt: next[0]?.at ?? null,
  };
};

/**
 * How many keys the playlists' undated streamed songs have besides [besides] (a JSON array of
 * keys), and how many of them aren't due at [now]: a lookup's progress counts them without
 * reading their songs.
 */
export const countStreamedReleaseKeys = (
  db: LibraryDatabase,
  {
    now,
    besides,
    typed,
  }: { readonly now: number; readonly besides: string; readonly typed: TypedReleaseHolds },
): { readonly total: number; readonly settled: number } =>
  db.all<{ total: number; settled: number }>(
    sql`SELECT count(DISTINCT r.key) AS total,
        count(DISTINCT r.key) - count(DISTINCT CASE WHEN ${videoDue(now, typed)} THEN r.key END) AS settled
      FROM ${answeredVideos()}
      WHERE r.key IS NOT NULL AND r.key NOT IN (SELECT value FROM json_each(${besides}))`,
  )[0] ?? { total: 0, settled: 0 };
