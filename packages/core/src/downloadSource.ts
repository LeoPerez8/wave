import { spotifyYtMatch } from "./spotifyImport.ts";
import type { YtDownloadFailure } from "./ytDownloads.ts";
import type { YtSong } from "./ytMusic.ts";
import { formatDuration } from "./time.ts";

/** A download's source: the file it saves comes from one of them. */
export type DownloadSource = "soulseek" | "youtube";

/** What a download's source depends on. */
export interface DownloadSourceSetup {
  /** YT Music is on in Settings. */
  readonly ytMusicOn: boolean;
  /** Accepted while older callers migrate. Neither option changes the source. */
  readonly bestQuality?: boolean;
  readonly video?: boolean;
}

/** Null leaves the request available for Retry after the listener enables YT Music. */
export const downloadSource = ({ ytMusicOn }: DownloadSourceSetup): DownloadSource | null =>
  ytMusicOn ? "youtube" : null;

/** Sent with the prepare answer so the journal can handle failures while JS sleeps. */
export interface DownloadFailurePlan {
  /** Failures retried after a pause while the job has attempts left. */
  readonly retry: readonly YtDownloadFailure[];
  /** Failures that end the download immediately. Other failures restart the stream. */
  readonly end: readonly YtDownloadFailure[];
  readonly exhausted: YtDownloadFailure;
  readonly rejected: YtDownloadFailure;
  readonly refused: DownloadRefusalPlan;
}

/**
 * A failure the native journal's transfer reports, which a failure plan matches: a job's own
 * failures, and YouTube refusing the song (`ytRefused`), which the journal handles itself
 * (`DownloadRefusalPlan`) and never keeps as a job's reason.
 */
export type NativeDownloadFailure = YtDownloadFailure | "ytRefused";

/**
 * What the journal does when YouTube refuses a song without a clear reason (an UNPLAYABLE
 * answer, a bot check, no answer at all), which a limit on the session looks like: the
 * transfer is tried again after each pause in turn, then the song is unavailable. Refusals
 * count apart from the job's other attempts, and none counts while YouTube is paused
 * (`ytThrottle`). A clear answer (removed, private, age-restricted) is `ytUnavailable`,
 * which ends the download at once.
 */
export interface DownloadRefusalPlan {
  /** The native failure a refusal comes as. */
  readonly failure: Exclude<NativeDownloadFailure, YtDownloadFailure>;
  /** The pause before each try again, in order. */
  readonly pausesMs: readonly number[];
  /** The failure once every try was refused. */
  readonly exhausted: YtDownloadFailure;
}

const YOUTUBE_REFUSED: DownloadRefusalPlan = {
  failure: "ytRefused",
  pausesMs: [30_000, 90_000, 240_000],
  exhausted: "ytUnavailable",
};

/** Retry transient outages and end the attempt on a definitive failure. */
export const downloadFailurePlan = (
  _source?: DownloadSource,
  _setup?: DownloadSourceSetup,
): DownloadFailurePlan => ({
  retry: ["offline"],
  end: ["storage", "noFolder", "noSource", "ytUnavailable"],
  exhausted: "failed",
  rejected: "ytUnavailable",
  refused: YOUTUBE_REFUSED,
});

/**
 * Whether the audio YouTube served, [durationMs] long as decoded on the
 * phone, is the song: as long as the song's length, within 2 s or 2% of it,
 * whichever is more. A song with
 * no known length takes any audio that has one.
 */
export const ytAudioMatches = (
  song: { readonly durationMs: number | null },
  durationMs: number,
): boolean => {
  if (!(durationMs > 0)) return false;
  if (song.durationMs === null || song.durationMs <= 0) return true;
  return Math.abs(durationMs - song.durationMs) <= Math.max(2_000, song.durationMs * 0.02);
};

/**
 * Why the audio YouTube served, [durationMs] long, isn't the song
 * (`ytAudioMatches`): the cause the confirm decision's rejection records, so
 * the failed download's row says it rather than an earlier source's failure.
 * Null when it is the song.
 */
// not UI text: the failure's cause, an internal error message kept on the job
export const ytAudioRejection = (
  song: { readonly durationMs: number | null },
  durationMs: number,
): string | null => {
  if (ytAudioMatches(song, durationMs)) return null;
  if (!(durationMs > 0) || song.durationMs === null) return "YouTube's audio has no length";
  return `YouTube's audio is ${formatDuration(durationMs)} long, but the song is ${formatDuration(song.durationMs)}`;
};

/**
 * The video a YouTube download of [song] asks for instead of its own: the
 * song's audio track among YT Music's Songs search [results] (which lists
 * audio tracks). YT Music's album pages may list a song under its music
 * video, whose audio runs longer or shorter than the album cut
 * (`ytAudioMatches` would turn it down). Null keeps the song's own video:
 * the search lists it, or nothing in it is the same recording by the rules
 * imports use (`spotifyYtMatch`), or there was no search.
 */
export const ytAudioTrack = (song: YtSong, results: readonly YtSong[] | null): string | null => {
  if (results === null || results.some((result) => result.videoId === song.videoId)) return null;
  return spotifyYtMatch(song, results)?.videoId ?? null;
};

/** What the app log says about one YouTube download once its audio is checked (`ytDownloadReport`). */
export interface YtDownloadReport {
  /** The video the song is listed under; null for a missing or unsearched song, which has none of its own. */
  readonly song: string | null;
  /** The video the download asked YouTube for (`ytAudioTrack`'s, or the song's). */
  readonly requested: string;
  /** The video YouTube's answer was for, the client that gave it and its type (`MUSIC_VIDEO_TYPE_…`). */
  readonly resolved: string | null;
  readonly client: string | null;
  readonly videoType: string | null;
  /** The length YouTube's answer gave the video. */
  readonly announcedMs: number | null;
  /** The length the audio is checked against (`ytAudioMatches`), and where it came from. */
  readonly expectedMs: number | null;
  readonly expectedFrom: "ytMusic" | "library" | "spotify";
  /** How long the downloaded file plays. */
  readonly measuredMs: number;
}

const EXPECTED_FROM: Record<YtDownloadReport["expectedFrom"], string> = {
  ytMusic: "YT Music's listing",
  library: "its Library track",
  spotify: "Spotify's listing",
};

// not UI text: lengths for the app log
const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

/**
 * The app log's line for a YouTube download whose audio was checked: the
 * videos asked for and served, the client, the video type and the three
 * lengths, which together tell a music video from the song's audio track.
 */
// not UI text: the app log's line
export const ytDownloadReport = (report: YtDownloadReport): string => {
  const type = report.videoType?.replace(/^MUSIC_VIDEO_TYPE_/u, "") ?? "unknown type";
  const of = report.song === null ? "" : ` of ${report.song}`;
  const served = report.resolved ?? "an unknown video";
  const client = report.client ?? "an unknown client";
  const announced = report.announcedMs === null ? "no length" : seconds(report.announcedMs);
  const expected =
    report.expectedMs === null
      ? "the song has no length"
      : `the song is ${seconds(report.expectedMs)}`;
  return (
    `YouTube download${of}: asked for ${report.requested}, served ${served} (${type}) by ${client}; ` +
    `YouTube says ${announced}, ${expected} (${EXPECTED_FROM[report.expectedFrom]}), ` +
    `the file plays ${seconds(report.measuredMs)}`
  );
};
