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

/** The jobs of [jobs] that go on once [taken] is cancelled or cleared: what `downloadsAskedAgain` takes as older. */
export const downloadsThatStay = (
  jobs: readonly YtDownloadJournalJob[],
  taken: readonly string[],
): ReadonlySet<string> => {
  const gone = new Set(taken);
  return new Set(jobs.filter((job) => alive(job) && !gone.has(job.id)).map((job) => job.id));
};

/**
 * The jobs [taken] (cancelled or cleared) that Undo leaves alone, as their recording was asked for
 * again since under another result's id: a job of [jobs], the journal's now, that wasn't among
 * those that [stayed] (`downloadsThatStay`). Bringing them back would download the song twice. One
 * asked for again under its own id is the same job, which the journal tells by itself.
 */
export const downloadsAskedAgain = (
  jobs: readonly YtDownloadJournalJob[],
  taken: readonly string[],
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
  const gone = new Set(taken);
  return jobs
    .filter(
      (job) =>
        gone.has(job.id) &&
        !alive(job) &&
        songsOf(job).some((song) =>
          byRecording
            .get(downloadRecordingKey(song) ?? "")
            ?.some((asked) => sameDownloadRecording(asked, song)),
        ),
    )
    .map((job) => job.id);
};
