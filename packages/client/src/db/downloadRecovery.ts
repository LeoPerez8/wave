/** Recovery reads recording candidates only for downloads without a surviving file identity. */
import {
  completedDownloadPath,
  finishSteps,
  missingSongTrackId,
  recordingMatchTitle,
  unmatchedDownloadSteps,
  type LibrarySongKey,
  type YtDownloadJournalJob,
} from "@wave/core";
import { sql } from "drizzle-orm";
import type { LibraryDatabase } from "./database.ts";
import { decodedValues } from "./offThreadReads.ts";

type RecoveryRow = number | LibrarySongKey;

const decode = ([index, title, artist, durationMs]: readonly unknown[]): RecoveryRow =>
  index === null
    ? { title: title as string, artist: artist as string, durationMs: durationMs as number }
    : (index as number);

/** Prepare before replay so a pass never re-decodes the journal or normalizes titles. */
export function* downloadRecoverySteps(jobs: readonly YtDownloadJournalJob[]) {
  const done: YtDownloadJournalJob[] = [];
  const entries: string[] = [];
  for (const job of jobs) {
    yield;
    const path = completedDownloadPath(job);
    if (path === null) continue;
    const titles = [recordingMatchTitle(job.song.title)];
    for (const song of job.aliases ?? []) {
      yield;
      titles.push(recordingMatchTitle(song.title));
    }
    done.push(job);
    entries.push(JSON.stringify([path, missingSongTrackId(job.id), titles]));
  }
  // Materialize the unmatched journal positions once. The title index is probed
  // only for their distinct titles, even when thousands of jobs share a title.
  const query = sql`WITH missing AS MATERIALIZED (
    SELECT j.key AS position, json_extract(j.value, '$[2]') AS titles
    FROM json_each(${"[" + entries.join(",") + "]"}) AS j
    WHERE NOT EXISTS (SELECT 1 FROM tracks WHERE path = json_extract(j.value, '$[0]'))
      AND NOT EXISTS (SELECT 1 FROM tracks WHERE id = json_extract(j.value, '$[1]') AND path IS NOT NULL)
  )
  SELECT position, NULL, NULL, NULL FROM missing
  UNION ALL
  SELECT NULL, title, artist_credit, duration_ms FROM tracks
  WHERE path IS NOT NULL AND match_title IN (
    SELECT t.value FROM missing AS m, json_each(m.titles) AS t
  )
  ORDER BY position`;
  return {
    read: (db: LibraryDatabase) => (done.length === 0 ? [] : decodedValues(db, query, decode)),
    *match(rows: readonly RecoveryRow[]): Generator<void, string[]> {
      const unmatched: YtDownloadJournalJob[] = [];
      const files: LibrarySongKey[] = [];
      for (const row of rows) {
        yield;
        if (typeof row === "number") unmatched.push(done[row]!);
        else files.push(row);
      }
      return yield* unmatchedDownloadSteps(unmatched, files);
    },
  };
}

export const selectDownloadsToForget = (
  db: LibraryDatabase,
  jobs: readonly YtDownloadJournalJob[],
): string[] => {
  const recovery = finishSteps(downloadRecoverySteps(jobs));
  return finishSteps(recovery.match(recovery.read(db)));
};
