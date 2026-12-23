/**
 * Downloading a list of YT Music songs in one go (docs/spec.md, "YT Music ›
 * Downloads"): which of them join the download queue, where the list's
 * download stands and what its menu and page offer. Built from the list's
 * songs, the Library matches (`libraryFinder`) and the native download
 * journal, like the single-song `ytDownload*` functions. Each song still goes
 * through the single-song pipeline. A YT Music album (`ytAlbumDownload`) is
 * one such list. A page or menu shows a list's view (`ytPlaylistDownloadView`),
 * which prepares no download; the tap asks for the whole plan
 * (`ytPlaylistDownload`).
 */

import { catalogueOf, type AppLanguage } from "./localisation.ts";
import { listDownloadLine } from "./listDownloadProgress.ts";
import type { PlaylistItem } from "./playlistEntries.ts";
import type { YtSong } from "./ytMusic.ts";
import { downloadRecordingKey } from "./downloadRecording.ts";
import {
  isUnsearchedSongJob,
  unsearchedJobSong,
  unsearchedSongJob,
  type UnsearchedSongJob,
} from "./unsearchedDownload.ts";
import {
  ytDownloadSharedJob,
  ytDownloadStatuses,
  ytDownloadsFromJournal,
  type YtDownloadJournalJob,
  type YtDownloadStatus,
  type YtDownloads,
} from "./ytDownloads.ts";

/** Already on its way: queued, downloading or being saved. */
const onItsWay = (status: YtDownloadStatus | null): boolean =>
  status?.kind === "queued" || status?.kind === "downloading" || status?.kind === "saving";

/** What a list's download offers: Download, Retry Failed, Cancel. */
export type YtSongsDownloadAction = "download" | "retryFailed" | "cancel";

export type YtAlbumDownloadAction = "downloadAlbum" | "retryFailed" | "cancelAlbumDownload";

/** What each album entry says in the album's long-press menu, in English (`strings.downloads.albumActions`). */
export const YT_ALBUM_DOWNLOAD_ACTION_LABELS: { readonly [A in YtAlbumDownloadAction]: string } =
  catalogueOf("en").downloads.albumActions;

/** A song Download or Retry Failed adds to the queue, and the job it shares (null for a job of its own). */
export interface YtSongsDownloadRequest<S extends YtSong = YtSong> {
  readonly song: S;
  readonly sharedJob: string | null;
}

export type YtAlbumDownloadRequest<S extends YtSong = YtSong> = YtSongsDownloadRequest<S>;

/** Where a list's download stands, as its page and menu show it; [A] names its entries. */
export interface YtSongsDownload<A extends string = YtSongsDownloadAction> {
  /** The list-level entries its menu offers, in order; its page offers the first. */
  readonly actions: readonly A[];
  /** The page head's progress line ("Downloading · 3 of 10"); null with nothing on its way. */
  readonly line: string | null;
  /**
   * The list has songs and the Library has every one of them. A playlist only counts with YT
   * Music entries or songs a download saved in their place, where it would offer Download.
   */
  readonly downloaded: boolean;
}

/** The songs acting on a list's download takes: worked out for a tap, as each needs its recording's key. */
export interface YtSongsDownloadRequests<S extends YtSong = YtSong> {
  /** What Download adds to the queue, in list order. */
  readonly toDownload: readonly YtSongsDownloadRequest<S>[];
  /** What Retry Failed asks for again, in list order: songs whose download failed. */
  readonly toRetry: readonly YtSongsDownloadRequest<S>[];
  /** The video ids Cancel cancels: songs queued or downloading, not yet saving. */
  readonly toCancel: readonly string[];
}

/** Where an album's download stands. */
export type YtAlbumDownload = YtSongsDownload<YtAlbumDownloadAction>;

const cancellable = (status: YtDownloadStatus | null): boolean =>
  status?.kind === "queued" || status?.kind === "downloading";

/**
 * [songs] as they join the queue, in order, each sharing the unfinished job of
 * the same recording (`ytDownloadSharedJob`). Each song queued becomes a job of
 * its own (the journal names it after its video id), which a later song that is
 * the same recording shares.
 */
const requests = <S extends YtSong>(
  songs: readonly S[],
  jobs: readonly YtDownloadJournalJob<S>[],
): YtSongsDownloadRequest<S>[] => {
  // Only a job whose song has the same title and artist can be shared, so a
  // song is checked against those alone: a long playlist isn't quadratic.
  const ahead = new Map<string, YtDownloadJournalJob<S>[]>();
  const add = (job: YtDownloadJournalJob<S>): void => {
    const key = downloadRecordingKey(job.song);
    if (key === null) return;
    const same = ahead.get(key);
    if (same === undefined) ahead.set(key, [job]);
    else same.push(job);
  };
  jobs.forEach(add);
  return songs.map((song) => {
    const key = downloadRecordingKey(song);
    const sharedJob = key === null ? null : ytDownloadSharedJob(ahead.get(key) ?? [], song);
    if (sharedJob === null) add({ id: song.videoId, song, phase: "queued" });
    return { song, sharedJob };
  });
};

/** How a list's progress line reads. */
export interface YtSongsDownloadShown {
  /** The progress line's language; English when absent. */
  readonly language?: AppLanguage;
  /** Whether the list's own downloads are paused (#1475): its line then reads "Paused · N of M". */
  readonly paused?: boolean;
}

interface SongsDownloadInput<S extends YtSong> extends YtSongsDownloadShown {
  /** Whether the Library already has a song (`libraryFinder`). */
  readonly inLibrary: (song: S) => boolean;
  /** The download journal's snapshot. */
  readonly jobs: readonly YtDownloadJournalJob<S>[];
}

/** A list's download view, following the download journal's snapshots. */
export type YtSongsDownloadView<A extends string> = (
  jobs: readonly YtDownloadJournalJob[],
  shown?: YtSongsDownloadShown,
) => YtSongsDownload<A>;

/** A playlist's entry as its download reads it: a Library song by its file. */
type DownloadEntry<S extends YtSong> = PlaylistItem<S, { readonly path: string | null }>;

/**
 * Where downloading [entries] stands (`ytPlaylistDownloadView`), its entries
 * named as [names] says. A snapshot costs its jobs and a lookup by id per
 * song: whether the Library has a song is asked when first needed and kept,
 * and an unsearched song's id, which takes writing out what Spotify listed,
 * is built only once a job has its title.
 */
const listDownloadView = <S extends YtSong, A extends string>(
  entries: readonly DownloadEntry<S>[],
  inLibrary: (song: S | UnsearchedSongJob) => boolean,
  names: { readonly [K in YtSongsDownloadAction]: A },
): YtSongsDownloadView<A> => {
  const unsearched = new Map<number, UnsearchedSongJob>();
  const songAt = (
    entry: Exclude<DownloadEntry<S>, { source: "library" }>,
    index: number,
  ): S | UnsearchedSongJob => {
    if (entry.source === "stream") return entry.song;
    const known = unsearched.get(index);
    if (known !== undefined) return known;
    const job = unsearchedSongJob(entry.song);
    unsearched.set(index, job);
    return job;
  };
  const answers = new Map<number, boolean>();
  const inLibraryAt = (entry: Parameters<typeof songAt>[0], index: number): boolean => {
    const known = answers.get(index);
    if (known !== undefined) return known;
    const answer = inLibrary(songAt(entry, index));
    answers.set(index, answer);
    return answer;
  };
  // The unsearched songs seen on a job so far (an unsearched song can share another's), and their titles.
  const seen = new Set<string>();
  const titles = new Set<string>();

  return (jobs, { language = "en", paused = false } = {}) => {
    const downloads = ytDownloadsFromJournal(jobs);
    const statusOf = ytDownloadStatuses(downloads);
    const saved = savedPaths(downloads);
    for (const { song, relatedSongs = [] } of downloads.jobs)
      for (const on of [song, ...relatedSongs]) {
        if (!isUnsearchedSongJob(on.videoId) || seen.has(on.videoId)) continue;
        seen.add(on.videoId);
        const listed = unsearchedJobSong(on.videoId, on);
        if (listed !== null) titles.add(listed.title);
      }
    // The list's songs downloaded or asked for this session, and what each action would find.
    const statuses: YtDownloadStatus[] = [];
    let landed = 0;
    let download = false;
    let retry = false;
    let cancel = false;
    for (const [index, entry] of entries.entries()) {
      if (entry.source === "library") {
        if (entry.track.path !== null && saved.has(entry.track.path)) landed++;
        continue;
      }
      const status =
        entry.source === "stream" || titles.has(entry.song.title)
          ? statusOf(songAt(entry, index).videoId)
          : null;
      if (status !== null) statuses.push(status);
      else if (entry.source === "unavailable") continue;
      if (onItsWay(status)) cancel ||= cancellable(status);
      else if (status?.kind === "failed") retry ||= !inLibraryAt(entry, index);
      else download ||= !inLibraryAt(entry, index);
    }
    const actions: A[] = [];
    if (download) actions.push(names.download);
    // Failures are retried together once the batch has ended; each keeps its own Retry meanwhile.
    if (retry && !statuses.some(onItsWay)) actions.push(names.retryFailed);
    if (cancel) actions.push(names.cancel);
    // Downloaded: every entry is a Library song with a file, or a YT Music song the Library has.
    // Only in place of a Download the playlist would offer: it has YT Music entries, or songs a
    // download saved in place of theirs. A playlist of the Library's songs only offers neither.
    const downloaded =
      (landed > 0 || entries.some((entry) => entry.source === "stream")) &&
      entries.every((entry, index) =>
        entry.source === "library"
          ? entry.track.path !== null
          : entry.source === "stream" && inLibraryAt(entry, index),
      );
    return { actions, line: listDownloadLine(statuses, landed, language, paused), downloaded };
  };
};

/** The files the journal's downloads saved. */
const savedPaths = (downloads: YtDownloads): Set<string> =>
  new Set(downloads.jobs.flatMap(({ status }) => (status.kind === "done" ? [status.path] : [])));

/** What acting on the download of [songs] does. */
const songsRequests = <S extends YtSong>(
  songs: readonly S[],
  { inLibrary, jobs }: SongsDownloadInput<S>,
  downloads: YtDownloads,
): YtSongsDownloadRequests<S> => {
  const statusOf = ytDownloadStatuses(downloads);
  const statuses = songs.map((song) => statusOf(song.videoId));
  return {
    toDownload: requests(
      songs.filter((song, index) => {
        const status = statuses[index] ?? null;
        return !inLibrary(song) && !onItsWay(status) && status?.kind !== "failed";
      }),
      jobs,
    ),
    toRetry: requests(
      songs.filter((song, index) => statuses[index]?.kind === "failed" && !inLibrary(song)),
      jobs,
    ),
    toCancel: songs
      .filter((_, index) => cancellable(statuses[index] ?? null))
      .map((song) => song.videoId),
  };
};

const GENERIC_NAMES: { readonly [K in YtSongsDownloadAction]: K } = {
  download: "download",
  retryFailed: "retryFailed",
  cancel: "cancel",
};

/** `listDownloadView` of a list that is all YT Music [songs]. */
const songsDownloadView = <S extends YtSong, A extends string>(
  songs: readonly S[],
  inLibrary: (song: S) => boolean,
  names: { readonly [K in YtSongsDownloadAction]: A },
): YtSongsDownloadView<A> =>
  listDownloadView(
    songs.map((song): DownloadEntry<S> => ({ source: "stream", song })),
    // Every entry is one of [songs]: none is unsearched.
    (song) => inLibrary(song as S),
    names,
  );

/**
 * Where downloading [songs], any list of YT Music songs, stands: Download
 * queues those the Library doesn't have and that aren't on their way, Cancel
 * the ones still cancellable, Retry Failed the failures once the rest has ended.
 */
export const ytSongsDownload = <S extends YtSong>(
  songs: readonly S[],
  input: SongsDownloadInput<S>,
): YtSongsDownload & YtSongsDownloadRequests<S> => ({
  ...songsDownloadView(songs, input.inLibrary, GENERIC_NAMES)(input.jobs, input),
  ...songsRequests(songs, input, ytDownloadsFromJournal(input.jobs)),
});

const ALBUM_ACTIONS: { readonly [K in YtSongsDownloadAction]: YtAlbumDownloadAction } = {
  download: "downloadAlbum",
  retryFailed: "retryFailed",
  cancel: "cancelAlbumDownload",
};

/** Where downloading a YT Music album, its [songs], stands, as its page and menu show it. */
export const ytAlbumDownloadView = <S extends YtSong>(
  songs: readonly S[],
  inLibrary: (song: S) => boolean,
): YtSongsDownloadView<YtAlbumDownloadAction> => songsDownloadView(songs, inLibrary, ALBUM_ACTIONS);

/** Where downloading a YT Music album, its [songs], stands, and what acting on it does. */
export const ytAlbumDownload = <S extends YtSong>(
  songs: readonly S[],
  input: SongsDownloadInput<S>,
): YtAlbumDownload & YtSongsDownloadRequests<S> => ({
  ...ytAlbumDownloadView(songs, input.inLibrary)(input.jobs, input),
  ...songsRequests(songs, input, ytDownloadsFromJournal(input.jobs)),
});

export type YtPlaylistDownloadAction =
  "downloadPlaylist" | "retryFailed" | "cancelPlaylistDownload";

/** Where a playlist's download stands. */
export type YtPlaylistDownload = YtSongsDownload<YtPlaylistDownloadAction>;

const PLAYLIST_ACTIONS: { readonly [K in YtSongsDownloadAction]: YtPlaylistDownloadAction } = {
  download: "downloadPlaylist",
  retryFailed: "retryFailed",
  cancel: "cancelPlaylistDownload",
};

/**
 * The unsearched songs' jobs that the YT Music songs their searches found
 * share (an alias each), by the found song's video id.
 */
const unsearchedJobsFound = (downloads: YtDownloads): Map<string, string> => {
  const holders = new Map<string, string>();
  for (const { song, relatedSongs } of downloads.jobs) {
    if (!isUnsearchedSongJob(song.videoId)) continue;
    for (const found of relatedSongs ?? []) holders.set(found.videoId, song.videoId);
  }
  return holders;
};

/**
 * Asks [ask] about each of a playlist's YT Music songs a step at a time, and
 * keeps the answers: what `ytPlaylistDownloadView` takes as `inLibrary`, so working
 * out a long playlist's download never searches the Library on the way (#842).
 */
export function* playlistInLibrarySteps<S extends YtSong>(
  entries: readonly PlaylistItem<S, unknown>[],
  ask: (song: S | UnsearchedSongJob) => boolean,
): Generator<void, (song: Pick<YtSong, "videoId">) => boolean> {
  const inLibrary = new Set<string>();
  for (const entry of entries) {
    if (entry.source === "library") continue;
    const song = entry.source === "stream" ? entry.song : unsearchedSongJob(entry.song);
    if (ask(song)) inLibrary.add(song.videoId);
    yield;
  }
  return (song) => inLibrary.has(song.videoId);
}

/**
 * Where downloading a playlist holding [entries] stands, as its page and menu
 * show it: its YT Music and unsearched entries are the list, in playlist
 * order, an unsearched one as the job named after what Spotify listed
 * (`unsearchedSongJob`). An unavailable entry whose download's search found
 * nothing is still the list's while its job is in the journal, so its failed
 * row is retried with the rest; other unavailable entries and the Library's
 * songs have nothing to download. A Library song whose file a download saved
 * this session is an entry that has taken its place, and counts as saved.
 */
export const ytPlaylistDownloadView = <S extends YtSong>(
  entries: readonly DownloadEntry<S>[],
  inLibrary: (song: S | UnsearchedSongJob) => boolean,
): YtSongsDownloadView<YtPlaylistDownloadAction> =>
  listDownloadView(entries, inLibrary, PLAYLIST_ACTIONS);

/**
 * `ytPlaylistDownloadView` and what acting on it does. Cancel ends an
 * unsearched song's job too when the YT Music song its search found is on it.
 */
export const ytPlaylistDownload = <S extends YtSong>(
  entries: readonly DownloadEntry<S>[],
  input: SongsDownloadInput<S | UnsearchedSongJob>,
): YtPlaylistDownload & YtSongsDownloadRequests<S | UnsearchedSongJob> => {
  const downloads = ytDownloadsFromJournal(input.jobs);
  const statusOf = ytDownloadStatuses(downloads);
  const songs = entries.flatMap((entry): (S | UnsearchedSongJob)[] => {
    switch (entry.source) {
      case "stream":
        return [entry.song];
      case "unsearched":
        return [unsearchedSongJob(entry.song)];
      case "unavailable": {
        const job = unsearchedSongJob(entry.song);
        return statusOf(job.videoId) === null ? [] : [job];
      }
      case "library":
        return [];
    }
  });
  const asked = songsRequests(songs, input, downloads);
  const holders = unsearchedJobsFound(downloads);
  const toCancel = [
    ...new Set(
      asked.toCancel.flatMap((videoId) => {
        const holder = holders.get(videoId);
        return holder === undefined ? [videoId] : [videoId, holder];
      }),
    ),
  ];
  return {
    ...ytPlaylistDownloadView(entries, input.inLibrary)(input.jobs, input),
    ...asked,
    toCancel,
  };
};

/** What each playlist entry says in the playlist's long-press menu, in English (`strings.downloads.playlistActions`). */
export const YT_PLAYLIST_DOWNLOAD_ACTION_LABELS: {
  readonly [A in YtPlaylistDownloadAction]: string;
} = catalogueOf("en").downloads.playlistActions;

/** The generic entry each named one stands for. */
const GENERIC_ACTIONS: {
  readonly [A in YtAlbumDownloadAction | YtPlaylistDownloadAction]: YtSongsDownloadAction;
} = {
  downloadAlbum: "download",
  downloadPlaylist: "download",
  retryFailed: "retryFailed",
  cancelAlbumDownload: "cancel",
  cancelPlaylistDownload: "cancel",
};

/** What a list page's download button shows: an entry to act on, or that the list is downloaded. */
export interface YtListDownloadButtonState<A extends string> {
  readonly action: A | "downloaded";
  readonly label: string;
}

/**
 * A page's download button: [view]'s first entry, named short; Downloaded
 * (tinted, a tap only says so) once every song is downloaded; null when it
 * offers neither. Labels are in [language].
 */
const button = <A extends YtAlbumDownloadAction | YtPlaylistDownloadAction>(
  view: YtSongsDownload<A>,
  language: AppLanguage,
): YtListDownloadButtonState<A> | null => {
  const { buttons, downloaded } = catalogueOf(language).downloads;
  const action = view.actions[0];
  if (action !== undefined) return { action, label: buttons[GENERIC_ACTIONS[action]] };
  return view.downloaded ? { action: "downloaded", label: downloaded } : null;
};

/** The album page's download button: the album's first entry, Downloaded, or null. */
export const ytAlbumDownloadButton = (
  view: YtAlbumDownload,
  language: AppLanguage = "en",
): YtListDownloadButtonState<YtAlbumDownloadAction> | null => button(view, language);

/** The playlist page's download button: the playlist's first entry, Downloaded, or null. */
export const ytPlaylistDownloadButton = (
  view: YtPlaylistDownload,
  language: AppLanguage = "en",
): YtListDownloadButtonState<YtPlaylistDownloadAction> | null => button(view, language);

/**
 * A playlist's download entries in its long-press menu, the page's three-dots
 * menu among them: [view]'s entries, else Remove Downloads once every song is
 * downloaded and the Library has had its first read ([libraryRead]; before it,
 * every song counts as in it), or once every entry is a file here and one was
 * downloaded from YouTube Music, this session or before ([allDownloaded], the
 * playlist menu's fact); none when there is nothing to download.
 */
export const ytPlaylistMenuDownloads = (
  view: YtPlaylistDownload,
  libraryRead: boolean,
  allDownloaded = false,
): readonly (YtPlaylistDownloadAction | "removeDownloads")[] => {
  if (view.actions.length > 0) return view.actions;
  return allDownloaded || (view.downloaded && libraryRead) ? ["removeDownloads"] : [];
};
