import { downloadRecordingKey, sameDownloadRecording } from "./downloadRecording.ts";
import type { YtDownloadJournalJob } from "./ytDownloads.ts";
import type { YtSong } from "./ytMusic.ts";

/** Waiting, downloading or downloaded: not failed, cancelled or left out of the Library. */
const alive = (job: YtDownloadJournalJob): boolean =>
  job.phase !== "failed" && job.phase !== "cancelled" && job.importFailure === undefined;

const songsOf = (job: YtDownloadJournalJob): readonly YtSong[] => [
  job.song,
  ...(job.aliases ?? []),
];

/** The jobs of [jobs], the journal's right after a cancel or a clear, that go on: what `downloadsAskedAgain` takes as older. */
export const downloadsThatStay = (jobs: readonly YtDownloadJournalJob[]): ReadonlySet<string> =>
  new Set(jobs.filter(alive).map((job) => job.id));

/**
 * The ended jobs of [jobs], the journal's now, that Undo leaves alone, as their recording was
 * asked for again since under another result's id: a job on its way that wasn't among those that
 * [stayed] (`downloadsThatStay`). Bringing them back would download the song twice. One
 * asked for again under its own id is the same job, which the journal tells by itself.
 */
export const downloadsAskedAgain = (
  jobs: readonly YtDownloadJournalJob[],
  stayed: ReadonlySet<string>,
): string[] => {
  const byRecording = new Map<string, YtSong[]>();
  for (const job of jobs) {
    if (!alive(job) || stayed.has(job.id)) continue;
    for (const song of songsOf(job)) {
      const key = downloadRecordingKey(song);
      if (key !== null) byRecording.set(key, [...(byRecording.get(key) ?? []), song]);
    }
  }
  if (byRecording.size === 0) return [];
  return jobs
    .filter(
      (job) =>
        !alive(job) &&
        songsOf(job).some((song) =>
          byRecording
            .get(downloadRecordingKey(song) ?? "")
            ?.some((asked) => sameDownloadRecording(asked, song)),
        ),
    )
    .map((job) => job.id);
};
