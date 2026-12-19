import { finishSteps, readPlaylistYtSong, type YtAlbumSong } from "@wave/core";
import { and, eq, getTableColumns, inArray, isNull, sql } from "drizzle-orm";
import type { ReleaseAnswer } from "@wave/core";
import { decodedValues } from "./offThreadReads.ts";
import type { LibraryDatabase } from "./database.ts";
import {
  playlistItems,
  playlists,
  releaseAnswers as releaseAnswerRows,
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
    .values({ key, ...answer, version: answer.version ?? null })
    .onConflictDoUpdate({
      target: releaseAnswerRows.key,
      set: { ...answer, version: answer.version ?? null },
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

/** One indexed query for every answer needed by a playlist. */
export const selectReleaseAnswers = (db: LibraryDatabase, keys: readonly string[]) => {
  if (keys.length === 0) return [];
  const answers: StoredReleaseAnswer[] = [];
  // SQLite builds differ on the host parameter limit; keep every statement comfortably below it.
  for (let offset = 0; offset < keys.length; offset += 500) {
    answers.push(
      ...releaseAnswerSelection(db)
        .where(inArray(releaseAnswerRows.key, keys.slice(offset, offset + 500)))
        .all()
        .map(toStoredReleaseAnswer),
    );
  }
  return answers;
};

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
    })
    .from(releaseAnswerRows);

const toStoredReleaseAnswer = ({
  key,
  date,
  source,
  retryAt,
  version,
}: {
  readonly key: string;
  readonly date: string | null;
  readonly source: ReleaseAnswer["source"];
  readonly retryAt: number | null;
  readonly version: number | null;
}): StoredReleaseAnswer => ({
  key,
  answer: { date, source, retryAt, ...(version === null ? {} : { version }) },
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
 * written there too; null when the song is gone.
 */
export const saveTypedReleaseDate = (
  db: LibraryDatabase,
  id: number,
  date: string | null,
): { readonly path: string | null } | null =>
  db
    .update(tracks)
    .set({ releaseDate: date })
    .where(eq(tracks.id, id))
    .returning({ path: tracks.path })
    .get() ?? null;

const storedVideoId = videoIdIn(playlistItems.ytSong);

/**
 * Distinct streamed YT Music songs held by live playlists that do not already have a dated
 * Library track with the same video id, read in one SQL query via `playlist_items_video_idx`
 * without opening every playlist.
 */
export const undatedStreamedPlaylistRows = (db: LibraryDatabase) =>
  decodedValues(
    db,
    sql`
    SELECT ${playlistItems.ytSong} AS ytSong
    FROM ${playlistItems}
    WHERE ${playlistItems.ytSong} IS NOT NULL
      AND NOT ${playlistItems.deleted}
      AND ${storedVideoId} IS NOT NULL AND ${storedVideoId} <> ''
      AND +${playlistItems.playlistId} IN (SELECT ${playlists.id} FROM ${playlists} WHERE NOT ${playlists.deleted})
      AND NOT EXISTS (
        SELECT 1 FROM ${tracks}
        WHERE ${tracks.videoId} = ${storedVideoId} AND ${tracks.releaseDate} IS NOT NULL
      )
    GROUP BY ${storedVideoId}
  `,
    decodePlaylistSong,
  );

const decodePlaylistSong = (row: readonly unknown[]) => readPlaylistYtSong(row[0] as string);

/** Skip a malformed entry without filtering every playlist again in each replay pass. */
export function* undatedStreamedPlaylistSteps(
  rows: readonly (YtAlbumSong | null)[],
): Generator<void, YtAlbumSong[]> {
  const songs: YtAlbumSong[] = [];
  for (const song of rows) {
    if (song !== null) songs.push(song);
    yield;
  }
  return songs;
}

export const selectUndatedStreamedPlaylistSongs = (db: LibraryDatabase): YtAlbumSong[] =>
  finishSteps(undatedStreamedPlaylistSteps(undatedStreamedPlaylistRows(db)));
