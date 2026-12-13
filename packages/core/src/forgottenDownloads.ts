import { missingSongTrackId } from "./missingSongDownload.ts";
import { completedDownloadPath, type YtDownloadJournalJob } from "./ytDownloads.ts";
import { libraryFinderSteps, type LibrarySongKey } from "./ytMusic.ts";
import { finishSteps } from "./buildSteps.ts";

interface DownloadedLibrarySong extends LibrarySongKey {
  readonly id: number;
  readonly path: string | null;
}

/**
 * Finished downloads whose files are no longer in the Library. A moved song
 * keeps its status through the Library's recording match; a missing song has
 * no file. Null means the Library hasn't been read yet.
 */
export const ytDownloadsToForget = (
  jobs: readonly YtDownloadJournalJob[],
  library: readonly DownloadedLibrarySong[] | null,
): string[] => {
  if (library === null || jobs.length === 0) return [];
  const files = library.filter((song) => song.path !== null);
  const paths = new Set(files.map((song) => song.path));
  const trackIds = new Set(files.map((song) => song.id));
  const unmatched = jobs.filter((job) => {
    const path = completedDownloadPath(job);
    if (path === null || paths.has(path)) return false;
    const trackId = missingSongTrackId(job.id);
    return trackId === null || !trackIds.has(trackId);
  });
  return finishSteps(unmatchedDownloadSteps(unmatched, files));
};

/** Only completed jobs whose path and track id are both gone need recording matches. */
export function* unmatchedDownloadSteps(
  jobs: readonly YtDownloadJournalJob[],
  files: readonly LibrarySongKey[],
): Generator<void, string[]> {
  if (jobs.length === 0) return [];
  const find = yield* libraryFinderSteps(files);
  const forgotten: string[] = [];
  jobsLoop: for (const job of jobs) {
    yield;
    if (find(job.song) !== null) continue;
    for (const alias of job.aliases ?? []) {
      yield;
      if (find(alias) !== null) continue jobsLoop;
    }
    forgotten.push(job.id);
  }
  return forgotten;
}
