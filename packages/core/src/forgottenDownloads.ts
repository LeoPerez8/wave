import { missingSongTrackId } from "./missingSongDownload.ts";
import { ytDownloadsFromJournal, type YtDownloadJournalJob } from "./ytDownloads.ts";
import { libraryFinder, type LibrarySongKey } from "./ytMusic.ts";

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
  const active = jobs.filter((job) => job.phase !== "cancelled");
  if (active.length === 0) return [];
  const statuses = ytDownloadsFromJournal(active).jobs;
  const files = library.filter((song) => song.path !== null);
  const paths = new Set(files.map((song) => song.path));
  const trackIds = new Set(files.map((song) => song.id));
  let find: ReturnType<typeof libraryFinder> | null = null;
  const forgotten: string[] = [];
  for (let i = 0; i < active.length; i++) {
    const job = active[i]!;
    const status = statuses[i]?.status;
    if (status?.kind !== "done") continue;
    if (paths.has(status.path)) continue;
    const trackId = missingSongTrackId(job.id);
    if (trackId !== null && trackIds.has(trackId)) continue;
    find ??= libraryFinder(files);
    if (![job.song, ...(job.aliases ?? [])].some((song) => find!(song) !== null)) {
      forgotten.push(job.id);
    }
  }
  return forgotten;
};
