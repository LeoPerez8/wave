/** Download recovery reads file identities and recording candidates, never all song rows. */
import {
  missingSongTrackId,
  recordingMatchTitle,
  ytDownloadsFromJournal,
  ytDownloadsToForget,
  type YtDownloadJournalJob,
} from "@wave/core";
import { and, inArray, isNotNull } from "drizzle-orm";
import { chunks } from "./chunks.ts";
import type { LibraryDatabase } from "./database.ts";
import { tracks } from "./schema.ts";

export const selectDownloadsToForget = (
  db: LibraryDatabase,
  jobs: readonly YtDownloadJournalJob[],
): string[] => {
  const completed = jobs.filter((job) => job.phase === "completed" && job.acknowledged === true);
  if (completed.length === 0) return [];
  const statuses = ytDownloadsFromJournal(completed).jobs;
  const done: { readonly job: YtDownloadJournalJob; readonly path: string }[] = [];
  for (let i = 0; i < completed.length; i++) {
    const status = statuses[i]?.status;
    if (status?.kind === "done") done.push({ job: completed[i]!, path: status.path });
  }
  if (done.length === 0) return [];

  const foundPaths = new Set<string>();
  const paths = [...new Set(done.map((entry) => entry.path))];
  for (const some of chunks<string>(paths)) {
    const rows = db
      .select({ path: tracks.path })
      .from(tracks)
      .where(and(isNotNull(tracks.path), inArray(tracks.path, some)))
      .all();
    for (const row of rows) if (row.path !== null) foundPaths.add(row.path);
  }

  const missingPath = done.filter((entry) => !foundPaths.has(entry.path));
  if (missingPath.length === 0) return [];

  const ids = [
    ...new Set(
      missingPath.flatMap(({ job }) => {
        const id = missingSongTrackId(job.id);
        return id === null ? [] : [id];
      }),
    ),
  ];
  const foundIds = new Set<number>();
  for (const some of chunks<number>(ids)) {
    const rows = db
      .select({ id: tracks.id })
      .from(tracks)
      .where(and(isNotNull(tracks.path), inArray(tracks.id, some)))
      .all();
    for (const row of rows) foundIds.add(row.id);
  }

  const unmatched = missingPath.filter(({ job }) => {
    const id = missingSongTrackId(job.id);
    return id === null || !foundIds.has(id);
  });
  if (unmatched.length === 0) return [];

  const titles = [
    ...new Set(
      unmatched.flatMap(({ job }) =>
        [job.song, ...(job.aliases ?? [])].map((song) => recordingMatchTitle(song.title)),
      ),
    ),
  ];
  const found = new Map<
    number,
    { id: number; path: string | null; title: string; artist: string; durationMs: number }
  >();
  for (const some of chunks<string>(titles)) {
    const rows = db
      .select({
        id: tracks.id,
        path: tracks.path,
        title: tracks.title,
        artist: tracks.artistCredit,
        durationMs: tracks.durationMs,
      })
      .from(tracks)
      .where(and(isNotNull(tracks.path), inArray(tracks.matchTitle, some)))
      .all();
    for (const row of rows) found.set(row.id, row);
  }
  return ytDownloadsToForget(
    unmatched.map(({ job }) => job),
    [...found.values()],
  );
};
