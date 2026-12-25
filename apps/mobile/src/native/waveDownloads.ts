import type {
  DownloadFailurePlan,
  DownloadOrigin,
  DownloadRunNotice,
  DownloadSource,
  FoundBySearch,
  JournalChanges,
  ReceivedRecordingTags,
  YtDownloadJournalJob,
  YtDownloadTags,
} from "@wave/core";
import { NativeModule, requireNativeModule } from "expo";

import type { NativeSavedDownload } from "./waveYtDownloads";
import type { NativeYtSong } from "./waveYtMusic";

/** A job in the native download journal (`DurableDownloads`), as its snapshot reports it. */
export interface NativeDownloadJob extends YtDownloadJournalJob<NativeYtSong> {
  readonly generation: number;
  readonly policy: "mp3-320" | "youtube-m4a";
  readonly saved?: NativeSavedDownload;
  readonly tags?: YtDownloadTags;
  readonly audio?: LegacyMp3Audio | NativeYoutubeAudio;
  readonly receiptId?: string;
  /**
   * The YouTube Music video a job not named after one downloads (a missing
   * song's, `missing:<id>`), once its prepare answer named it.
   */
  readonly video?: string;
  /** Where the job's file goes, as the last prepare answer placed it. */
  readonly targetPath?: string;
  /** What the journal does when the job's source fails, as the last prepare answer planned it. */
  readonly failurePlan?: DownloadFailurePlan;
  /** When YouTube last refused the job's song, and served its stream (epoch ms): what Core's `ytThrottle` reads. */
  readonly refusedAt?: number;
  readonly servedAt?: number;
  /** The attempts the job's last try made (Core's `throttledFailures` reads it). */
  readonly attempts?: number;
}

/** The pause on YouTube downloads the journal keeps (Core's `YtThrottlePause`). */
interface NativeYoutubePause {
  readonly until: number;
  readonly level: number;
}

/** What a cancel or clearing failures took from the journal: how many songs, and its name for `restoreDownloads`. */
export interface NativeDownloadRemoval {
  readonly token: string;
  readonly count: number;
}

/** A decision the journal leased to JS; answered with `submitDecision` before [leaseUntil]. */
export interface NativeDownloadDecision extends NativeDownloadJob {
  readonly token: string;
  readonly decision: "prepare" | "confirm" | "publish" | "import";
  readonly leaseUntil: number;
  /** The job's budget, on the journal's own clock (it stands still while Wave is closed), not `Date.now()`'s. */
  readonly deadline: number;
}

/** An already received MP3 awaiting validation after an update. */
export interface LegacyMp3Audio {
  readonly partPath: string;
  readonly bytes: number;
  readonly bitrate: 320000;
  readonly mimeType: "audio/mpeg";
  readonly durationMs: number;
  readonly sampleRate: number;
  readonly provenance: "unknown";
  readonly receivedTags: ReceivedRecordingTags;
}

/** YouTube's M4A as it was served, complete (the announced length), with its length as played. */
export interface NativeYoutubeAudio {
  readonly partPath: string;
  readonly bytes: number;
  readonly mimeType: string;
  readonly itag: number;
  readonly bitrate: number;
  readonly durationMs: number;
  /** The video asked for, and what YouTube's answer said: its video, client, type and length. */
  readonly requested?: string;
  readonly resolved?: string | null;
  readonly client?: string | null;
  readonly videoType?: string | null;
  readonly announcedMs?: number | null;
}

declare class WaveDownloadsModule extends NativeModule<{
  onJobsChanged: () => void;
}> {
  enqueueJob(
    song: NativeYtSong & FoundBySearch,
    equivalentId: string | null,
    /** Core's `downloadSource`; null fails the job as `noSource` when it's prepared. */
    source: DownloadSource | null,
    /**
     * The playlist, album or Discover mix whose Download asks, null for a song asked for on its
     * own. A job keeps the first one it was asked from.
     */
    origin: DownloadOrigin | null,
  ): Promise<string>;
  /**
   * [enqueueJob] for many songs, in order, in one journal write: an album, a playlist, a
   * replacement run. The requests as JSON ([enqueueJobs] below makes it): a song's nulls sit too
   * deep for the bridge.
   */
  enqueueJobs(requests: string): Promise<string[]>;
  jobsSnapshot(): Promise<NativeDownloadJob[]>;
  /**
   * What changed in the journal since [revision], one it answered before (0 for everything):
   * each job changed since, and every id in order when the order changed. Core's
   * `applyJournalChanges` keeps the rest.
   */
  jobsChangedSince(revision: number): Promise<JournalChanges<NativeDownloadJob>>;
  /** Forgets an imported job Core found absent from the Library, if it hasn't been retried since. */
  forgetCompletedJob(id: string, generation: number): Promise<boolean>;
  resumeJobs(): Promise<void>;
  claimDecision(id: string): Promise<NativeDownloadDecision | null>;
  /**
   * Keeps a claimed decision's lease while JS still works on it (waiting for the search
   * allowance, say), up to the job's deadline; false once it ran out or was claimed again.
   */
  renewDecision(id: string, generation: number, token: string): Promise<boolean>;
  submitDecision(
    id: string,
    generation: number,
    token: string,
    decision: NativeDownloadDecision["decision"],
    /** The answer as JSON: the bridge can't pass a null nested in an object. */
    payload: string,
  ): Promise<boolean>;
  refreshDownloadPolicy(roots: readonly string[], excluded: readonly string[]): Promise<number>;
  /**
   * While YouTube limits downloads (Core's `ytThrottle`): no YouTube job starts until [until]
   * (epoch ms), and a new pause renews YouTube's visitor data and tokens. [level] is the backoff
   * kept across restarts; a pause already over only keeps it.
   */
  pauseYoutube(until: number, level: number): Promise<void>;
  /** The pause the journal keeps, or null when YouTube downloads aren't paused. */
  youtubePause(): Promise<NativeYoutubePause | null>;
  /**
   * The run for the download notification (Core's `downloadRunNotice`), about once a second;
   * null with no run or a one-song run, which keeps the per-song notification.
   */
  showDownloadRun(notice: DownloadRunNotice | null): void;
  cancelJob(id: string): Promise<void>;
  /**
   * Pause (Core's `pauseAllDownloads`): every song not downloaded yet stops at once, kept across
   * a restart; songs asked for meanwhile with `release` still download.
   */
  pauseDownloads(): Promise<void>;
  /** Resume (Core's `resumeAllDownloads`): everything paused goes on. */
  resumeDownloads(): Promise<void>;
  /**
   * Cancel All for the songs [ids] (Core's `downloadsToCancelAll`), which the alert counted. What
   * it took, null for nothing; an APK without `restoreDownloads` doesn't say.
   */
  cancelAllDownloads(ids: readonly string[]): Promise<NativeDownloadRemoval | null | undefined>;
  /**
   * Lets go of the requests for [videoIds]: a download nobody else asked for is cancelled, and a
   * shared one goes on for the others. What it took, null for nothing. Missing in older builds.
   */
  cancelDownloadRequests?(videoIds: readonly string[]): Promise<NativeDownloadRemoval | null>;
  /** Clears the failed jobs among [ids]: what it took, null for nothing. Missing in older builds. */
  clearFailedDownloads?(ids: readonly string[]): Promise<NativeDownloadRemoval | null>;
  /**
   * Undo of the removal [token], but for the jobs [leave] (Core's `downloadsAskedAgain`): how many
   * came back, or null when the journal doesn't know the removal. Missing in older builds.
   */
  restoreDownloads?(token: string, leave: readonly string[]): Promise<number | null>;
  /** Whether the owner paused downloads, as the journal keeps it. */
  downloadsPaused(): boolean;
  /**
   * A playlist's, album's or other group's Pause (Core's `pauseDownloadGroup`, #1475): its songs
   * not downloaded yet stop at once, kept across a restart. [key] is Core's `downloadGroupKey`.
   */
  pauseDownloadGroup(key: string): Promise<void>;
  /** The group's Resume (Core's `resumeDownloadGroup`). */
  resumeDownloadGroup(key: string): Promise<void>;
  /** The groups paused on their own, as the journal keeps them. */
  pausedDownloadGroups(): readonly string[];
  /**
   * Settings › Downloads' drag: the waiting jobs [ids] take the places they held, in this order,
   * so they start in it (Core's `moveQueuedJobs`); kept across a restart.
   */
  moveQueuedJobs(ids: readonly string[]): Promise<void>;
  /**
   * Download only on Wi-Fi (#1502), the synced switch: the journal keeps it, so the download
   * service follows it with Wave closed. Off, the songs waiting for Wi-Fi start on any network.
   */
  setDownloadWifiOnly(on: boolean): Promise<void>;
}

export const WaveDownloads = requireNativeModule<WaveDownloadsModule>("WaveDownloads");

/** One song asked for: [WaveDownloadsModule.enqueueJob]'s arguments. */
export interface JobRequest {
  readonly song: NativeYtSong;
  readonly equivalentId: string | null;
  readonly source: DownloadSource | null;
  readonly origin: DownloadOrigin | null;
  /** The owner asked for it (Core's `requestRunsWhilePaused`): it downloads while downloads are paused. */
  readonly release?: boolean;
  /** A list's Download (Core's `requestResumesGroup`): it resumes [origin]'s paused group. */
  readonly resumesGroup?: boolean;
}

/**
 * Asks for each of [requests], in order, in one journal write (a crash loses none of them, and a
 * run of hundreds isn't hundreds of synced writes). The jobs' ids.
 */
export const enqueueJobs = (requests: readonly JobRequest[]): Promise<string[]> =>
  requests.length === 0 ? Promise.resolve([]) : WaveDownloads.enqueueJobs(JSON.stringify(requests));
