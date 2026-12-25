import { applyDownloadWifiOnly } from "@/settings/downloadWifiOnly";

import { recordingSearch } from "./recordingSearch";
/**
 * Core picks a source and a failure plan for the native journal.
 */
import {
  YT_DOWNLOADS_NONE,
  applyJournalChanges,
  STAR_ASKED_SETTING,
  SYNCED_STARS_SETTING,
  starOnlyDownloadsToCancel,
  downloadFailureAnswer,
  downloadJobKind,
  downloadedVideoType,
  downloadTagWriteOrigin,
  downloadFailurePlan,
  downloadSource,
  downloadStorageFull,
  failedDownloadCount,
  failedDownloads,
  isWithin,
  missingSongJob,
  missingSongJobId,
  missingSongLookup,
  missingSongSearch,
  missingSongTags,
  missingSongVideo,
  missingSongsDownload,
  failedReplacementFiles,
  moveQueuedJobs,
  NO_BETTER_COPY_FOUND,
  noBetterCopies,
  QUALITY_ORIGINS,
  qualityDowngradeVideo,
  qualityJobId,
  qualityReplacementJob,
  qualityReplacementTags,
  qualityReplacementTarget,
  queuedDownloads,
  settledDownloadFailures,
  throttledFailures,
  throttledFailuresLine,
  receivedRecordingMatches,
  settleUnsearched,
  unsearchedDownload,
  unsearchedJobSong,
  type AppLanguage,
  ytAlbumDownloadView,
  ytAudioRejection,
  ytAudioTrack,
  ytDownloadDestination,
  ytDownloadHas,
  ytDownloadLookup,
  ytDownloadReport,
  ytDownloadSharedJob,
  ytDownloadStatus,
  ytDownloadTags,
  ytDownloadsFromJournal,
  ytPlaylistDownload,
  ytPlaylistDownloadView,
  ytSongsDownload,
  type DownloadFailurePlan,
  type VideoType,
  type DownloadOrigin,
  type DownloadSource,
  type FailedDownload,
  type FailedDownloadsInput,
  type MissingSongJob,
  type MissingSongVideo,
  type MissingSongsDownload,
  type MissingSongsDownloadAction,
  type MissingTrack,
  type PlaylistItem,
  type QualityDirection,
  type QueuedDownload,
  type QueuedDownloadCounts,
  type ReplacedTrack,
  type UnsearchedSong,
  type YtAlbumDownload,
  ytDownloadAwaitsAnswer,
  ytDownloadUnfinished,
  type YtAlbumSong,
  type YtAlbumDownloadAction,
  type YtPlaylistDownload,
  type YtPlaylistDownloadAction,
  type YtSongsDownload,
  type YtSongsDownloadView,
  type YtDownloadFailure,
  type YtDownloadStatus,
  type YtDownloadTags,
  type YtDownloads,
  type YtSong,
  type YtSongSearch,
  requestRunsWhilePaused,
  requestResumesGroup,
  downloadGroupControls,
  type DownloadGroupControls,
  type DownloadRequest,
  downloadGroupKey,
  favoritesDownload,
  favoritesDownloadView,
  FAVORITES_ORIGIN,
  type FavoritesDownloadEntry,
} from "@wave/core";
import * as Cause from "effect/Cause";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import { Storage } from "expo-sqlite/kv-store";
import { useCallback, useMemo, useSyncExternalStore } from "react";

import { appLog } from "@/log/appLog";

import { askForNotifications } from "@/lib/askForNotifications";
import { freeTurn } from "@/lib/backgroundWork";
import { namedWork } from "@/lib/stepped";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { showError, showMessage } from "@/overlay/alert";
import { showUndoToast } from "@/overlay/undoToast";
import {
  downloadEntriesLinked,
  libraryEditsVersion,
  libraryVersion,
  songsFilledIn,
  songsLanded,
  toIndexedArtwork,
  toIndexedTrack,
} from "@/library/LibraryScan";
import {
  publishDownloadedRecording,
  publishSavedStars,
  publishYtSongSignal,
} from "@/library/libraryChanges";
import { LibraryStore } from "@/library/LibraryStore";

import { useLoadedMissingSongs, useMissingSongs } from "@/library/hooks";
import { refreshDownloadPolicy } from "@/library/downloadPolicy";
import { finishFileDeletions } from "@/library/fileDeletions";
import { replacementJournalRead } from "@/library/replacementDuplicates";
import { fillInLyricsAndGenre, lookUpLyricsAndGenre } from "@/library/lyricsAndGenre";
import { downloadReleaseDate } from "@/library/releaseAnswers";
import { streamedReleaseSong } from "@/library/releaseSong";
import { appRuntime } from "@/library/runtime";
import { settleUnsearchedSong } from "@/library/unsearchedEntries";
import { missingSongCover } from "@wave/client/artworkLookup";
import { makeExternalStore } from "@wave/client/externalStore";
import { useSightedStore } from "@/lib/screenSight";
import { equalToDepth, useStoreSelector } from "@/lib/storeSelector";
import { WaveNative } from "@/native/waveNative";
import {
  WaveDownloads,
  enqueueJobs,
  type JobRequest,
  type NativeDownloadDecision,
  type NativeDownloadJob,
  type NativeYoutubeAudio,
} from "@/native/waveDownloads";
import type { NativeYtSong } from "@/native/waveYtMusic";
import {
  WaveYtDownloads,
  ytDownloadErrorCode,
  type NativeSavedDownload,
  type NativeYtWatchSong,
} from "@/native/waveYtDownloads";
import { ytMusicEnabled } from "@/settings/ytMusic";

import { readYtAlbum } from "./albumPages";
import {
  downloadsPausedByOwner,
  failedJobsNow,
  journal,
  ownerPause,
  pausedDownloadGroups,
  queuedCountsNow,
  type OwnerPause,
} from "./downloadJournal";
import { followDownloadRuns } from "./downloadRun";
import { createDownloadRecovery } from "./downloadRecovery";
import { createDownloadRemovals } from "./downloadRemovals";
import { currentLibraryFinderInSlices, useLoadedLibraryFinder } from "./libraryFinder";
import { createOwnerPauseRequests } from "./ownerPauseRequests";
import { followYoutubeThrottle } from "./youtubeThrottle";
import type { YtMusicError } from "./YtMusic";

class DownloadFailed extends Data.TaggedError("DownloadFailed")<{
  readonly reason: YtDownloadFailure;
  readonly cause?: unknown;
}> {}

const failure = (cause: unknown): DownloadFailed => {
  const code = ytDownloadErrorCode(cause);
  return new DownloadFailed({
    reason:
      code === "ERR_YT_OFFLINE" ? "offline" : code === "ERR_YT_STORAGE" ? "storage" : "failed",
    cause,
  });
};
/** The Library's database failing a download: storage only when the phone is full (Core's `downloadStorageFull`). */
const libraryFailure = (cause: unknown): DownloadFailed =>
  new DownloadFailed({ reason: downloadStorageFull(cause) ? "storage" : "failed", cause });
const native = <A>(call: () => Promise<A>): Effect.Effect<A, DownloadFailed> =>
  Effect.tryPromise({ try: call, catch: failure });
const optional = <A>(effect: Effect.Effect<A, unknown>): Effect.Effect<A | null> =>
  effect.pipe(
    Effect.timeout("3 seconds"),
    Effect.orElseSucceed(() => null),
  );

/** The first-release date a playlist's lookup found for [song], for its file's tags. */
const releaseDateOf = (song: YtSong): string | null =>
  downloadReleaseDate(streamedReleaseSong(song));

/**
 * Optional metadata cannot fail or indefinitely hold up valid audio acquisition. The watch page
 * is asked for at most once (for the album, then YT Music's lyrics), and YT Music's lyrics only
 * when LRCLIB has none. Lyrics the Lyrics view found for the song's video are reused, with no
 * lyrics request at all (Core's `ytDownloadHas`, `ytDownloadTags`).
 */
const metadata = (song: NativeYtSong) =>
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    const saved = yield* optional(store.savedLyrics(song.videoId));
    const has = ytDownloadHas(saved);
    let watchPage: Promise<NativeYtWatchSong> | undefined;
    const watch = () => native(() => (watchPage ??= WaveYtDownloads.watchSong(song.videoId)));
    const album = yield* optional(
      Effect.gen(function* () {
        const albumId = song.albumId ?? (yield* watch()).albumId;
        return albumId === null ? null : yield* native(() => readYtAlbum(albumId));
      }),
    );
    const lookup = ytDownloadLookup(song, album);
    const found = lookup === null ? null : yield* optional(lookUpLyricsAndGenre(lookup, has));
    const lyrics =
      has.hasLyrics || (found !== null && found.lyrics !== null)
        ? null
        : yield* optional(
            Effect.gen(function* () {
              const { lyricsBrowseId } = yield* watch();
              return lyricsBrowseId === null
                ? null
                : yield* native(() => WaveYtDownloads.lyrics(lyricsBrowseId));
            }),
          );
    return {
      ...ytDownloadTags(song, album, found, lyrics, saved),
      releaseDate: releaseDateOf(song),
    };
  });

interface PrepareAnswer {
  readonly source: DownloadSource;
  /**
   * The video YouTube Music downloads instead of the job's own: a missing song's, or a
   * song's audio track (`audioTrack`).
   */
  readonly video?: string;
  readonly tags: YtDownloadTags;
  readonly targetPath: string;
  readonly failurePlan: DownloadFailurePlan;
}

/** The source a download is asked for with; the prepare decision decides again when it starts. */
const requestedSource = () => downloadSource({ ytMusicOn: ytMusicEnabled() });
const downloadSetup = Effect.gen(function* () {
  const store = yield* LibraryStore;
  const [roots, excludedFolders] = yield* Effect.all([store.listRoots, store.excludedFolders]).pipe(
    Effect.mapError(libraryFailure),
  );
  if (roots.length === 0) return yield* new DownloadFailed({ reason: "noFolder" });
  const source = requestedSource();
  if (source === null) return yield* new DownloadFailed({ reason: "noSource" });
  return { roots, excludedFolders, source };
});

const prepareDownload = (song: NativeYtSong) =>
  Effect.gen(function* () {
    const { roots, excludedFolders, source } = yield* downloadSetup;
    const [tags, video] = yield* Effect.all([metadata(song), audioTrack(song)], {
      concurrency: "unbounded",
    });
    const target = ytDownloadDestination(roots, excludedFolders, tags, source);
    if (target === null) return yield* new DownloadFailed({ reason: "noFolder" });
    return {
      source,
      ...(video === undefined ? {} : { video }),
      tags,
      targetPath: target.path,
      failurePlan: downloadFailurePlan(),
    } satisfies PrepareAnswer;
  });

/**
 * The video a YouTube download of [song] asks for in place of its own: its audio track, from a
 * YT Music Songs search (Core's `ytAudioTrack`). YT Music's album pages may list a song under
 * its music video, whose audio isn't the album cut's length. Undefined keeps the song's own
 * video, as a search that fails does: the length check still judges what it serves.
 */
const audioTrack = (song: YtSong) =>
  song.videoType === "MUSIC_VIDEO_TYPE_OMV"
    ? Effect.succeed(undefined)
    : Effect.gen(function* () {
        const page = yield* recordingSearch("download", song).pipe(
          Effect.orElseSucceed(() => null),
        );
        return ytAudioTrack(song, page?.songs ?? null) ?? undefined;
      });

/** A YT Music search's failure as a download's. */
const searchFailure = (error: YtMusicError): DownloadFailed =>
  new DownloadFailed({
    reason:
      error.reason === "offline" ? "offline" : error.reason === "disabled" ? "noSource" : "failed",
    cause: error,
  });

/**
 * [video], a missing song's own video, with its cover (`missingSongCover`): its album's when it
 * came without one, and none when YouTube Music doesn't answer in time.
 */
const withCover = (video: MissingSongVideo | null) =>
  video === null
    ? Effect.succeed(video)
    : optional(native(() => missingSongCover(video, WaveYtDownloads.watchSong, readYtAlbum))).pipe(
        Effect.map((artworkUrl) => ({ ...video, artworkUrl })),
      );

/** Recover the original video or match the recording and retain the missing Track. */
const prepareMissingSong = (trackId: number) =>
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    const [roots, excludedFolders, tracks] = yield* Effect.all([
      store.listRoots,
      store.excludedFolders,
      store.missingSongs([trackId]),
    ]).pipe(Effect.mapError(libraryFailure));
    const track = tracks[0];
    // Gone, or filled in since (a scan found its file): there's nothing left to download.
    if (track === undefined) return yield* new DownloadFailed({ reason: "failed" });
    if (roots.length === 0) return yield* new DownloadFailed({ reason: "noFolder" });
    const job = missingSongJob(track);
    const ytMusicOn = ytMusicEnabled();
    const source = downloadSource({ ytMusicOn });
    if (source === null) return yield* new DownloadFailed({ reason: "noSource" });
    const search = missingSongSearch(job);
    const findVideo =
      search === null
        ? withCover(missingSongVideo(job, null))
        : recordingSearch("download", job).pipe(
            Effect.map((page) => missingSongVideo(job, page.songs)),
            Effect.mapError(searchFailure),
          );
    const lookup = missingSongLookup(job);
    const findTags =
      lookup === null ? Effect.succeed(null) : optional(lookUpLyricsAndGenre(lookup));
    const [video, found] = yield* Effect.all([findVideo, findTags], { concurrency: "unbounded" });
    if (video === null) return yield* new DownloadFailed({ reason: "notFound" });
    const tags = missingSongTags(job, found, video.artworkUrl);
    const target = ytDownloadDestination(roots, excludedFolders, tags, source);
    if (target === null) return yield* new DownloadFailed({ reason: "noFolder" });
    return {
      source,
      video: video.videoId,
      tags,
      targetPath: target.path,
      failurePlan: downloadFailurePlan(),
    } satisfies PrepareAnswer;
  });

/**
 * Puts the YT Music song [found] for unsearched job [jobId] on that job (an alias), so the
 * playlist entry it settles into shows the job's progress and isn't asked for again; a song
 * another job already holds keeps that job.
 */
const shareUnsearchedJob = async (jobId: string, found: NativeYtSong): Promise<void> => {
  const jobs = await WaveDownloads.jobsSnapshot();
  const held = jobs.some(
    (job) =>
      job.id === found.videoId || job.aliases?.some((alias) => alias.videoId === found.videoId),
  );
  if (!held) await WaveDownloads.enqueueJob(found, jobId, null, null);
  await refresh();
};

/**
 * The YouTube Music video unsearched song [song] (job [jobId]) downloads: one Songs search for
 * it, with downloads' turn in the search allowance, settles it as playing's does (Core's
 * `settleUnsearched`, the app's `settleUnsearchedSong`), and Core's `unsearchedDownload` says
 * what the download does with it. Found, the video is the search's result, the song's audio
 * track, so no second search is made; it comes with the song to tag it as. Not found (the entry
 * is unavailable now) or a failed search (it stays unsearched) fails the download.
 */
const unsearchedVideo = (jobId: string, song: UnsearchedSong) =>
  Effect.gen(function* () {
    const answer = yield* recordingSearch("download", song).pipe(
      Effect.map((page): YtSongSearch<YtAlbumSong> => ({ ok: true, songs: page.songs })),
      Effect.catch((error) =>
        Effect.succeed<YtSongSearch<YtAlbumSong>>({ ok: false, reason: error.reason }),
      ),
    );
    const step = unsearchedDownload(song, settleUnsearched(song, answer));
    // The job takes the song found before the entry becomes it, so it's never asked for twice.
    if (step.kind === "download") yield* native(() => shareUnsearchedJob(jobId, step.found));
    yield* Effect.tryPromise({
      try: () => settleUnsearchedSong(song, answer),
      catch: libraryFailure,
    });
    if (step.kind === "fail") return yield* new DownloadFailed({ reason: step.failure });
    return { video: step.video, song: step.song };
  });

/** Resolve a listing before scheduling its audio track. */
const prepareUnsearchedSong = (claim: NativeDownloadDecision, song: UnsearchedSong) =>
  Effect.gen(function* () {
    const { roots, excludedFolders, source } = yield* downloadSetup;
    const found = yield* unsearchedVideo(claim.id, song);
    const tags = yield* metadata(found.song);
    const target = ytDownloadDestination(roots, excludedFolders, tags, source);
    if (target === null) return yield* new DownloadFailed({ reason: "noFolder" });
    return {
      source,
      video: found.video,
      tags,
      targetPath: target.path,
      failurePlan: downloadFailurePlan(),
    } satisfies PrepareAnswer;
  });

/** A file's lyrics as the Lyrics view reads them; none when they can't be read. */
const fileLyrics = (path: string) =>
  Effect.tryPromise(() => WaveNative.readLyrics(path)).pipe(
    Effect.orElseSucceed(() => ({ embedded: null, sidecar: null })),
  );

/** Only space-saving replacements can start. */
const prepareQualityReplacement = (direction: QualityDirection, trackId: number) =>
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    const track = yield* store.replacedTrack(trackId).pipe(Effect.mapError(libraryFailure));
    if (track === null) return yield* new DownloadFailed({ reason: NO_BETTER_COPY_FOUND });
    if (direction === "downgrade") return yield* prepareQualityDowngrade(track);
    return yield* new DownloadFailed({ reason: "noSource" });
  });

/**
 * `prepareQualityReplacement` freeing space for [track] (job `downgrade:<id>`): YouTube Music's
 * copy, found as a listing's song is (a Songs search for its title and artists, matched by
 * title, artists and length: Core's `qualityDowngradeSearch`, `qualityDowngradeVideo`) and
 * downloaded as the usual M4A beside the MP3, with its tags, cover and lyrics. No match fails it
 * as Core's `NO_BETTER_COPY_FOUND`: the song keeps its MP3 and isn't offered again. YT Music
 * turned off since has no source, which isn't the song's.
 */
const prepareQualityDowngrade = (track: ReplacedTrack) =>
  Effect.gen(function* () {
    if (!ytMusicEnabled()) return yield* new DownloadFailed({ reason: "noSource" });
    const job = qualityReplacementJob("downgrade", track);
    const [page, lyrics] = yield* Effect.all(
      [
        recordingSearch("download", job).pipe(Effect.mapError(searchFailure)),
        fileLyrics(track.path),
      ],
      { concurrency: "unbounded" },
    );
    const video = qualityDowngradeVideo(job, page.songs);
    if (video === null) return yield* new DownloadFailed({ reason: NO_BETTER_COPY_FOUND });
    return {
      source: "youtube",
      video,
      tags: qualityReplacementTags(track, lyrics),
      targetPath: qualityReplacementTarget(track.path, "youtube").targetPath,
      failurePlan: downloadFailurePlan(),
    } satisfies PrepareAnswer;
  });

/** Recheck current folders both before publication and before recovered completion import. */
const downloadPathIncluded = (path: string) =>
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    const [roots, excluded] = yield* Effect.all([store.listRoots, store.excludedFolders]).pipe(
      Effect.mapError(libraryFailure),
    );
    return (
      roots.some((root) => isWithin(path, root.path)) &&
      !excluded.some((folder) => isWithin(path, folder))
    );
  });

/**
 * Downloads landed so far this process. A landing reaches `libraryVersion` only with the run's
 * others (`songsLanded`), so what reads the Library to reconcile downloads follows both
 * (`downloadLibraryVersion`).
 */
let landedCount = 0;

/**
 * The Tracks each imported file (by path) landed, until its fill-in is done (`answerJob`): they
 * wait for it, so the song and its fill-in reach the lists as one change (`songsFilledIn`).
 */
const awaitingFillIn = new Map<string, readonly number[]>();

const countAndLand = (path: string, trackIds: readonly number[], last: boolean): void => {
  landedCount++;
  awaitingFillIn.set(path, trackIds);
  songsLanded(trackIds, { last, fillIn: true });
};

/** Landed Tracks whose playlist entries the next link takes, and that link's end. */
let unlinked: number[] = [];
let nextLink: Promise<void> | null = null;
let linkRunning: Promise<void> = Promise.resolve();

/**
 * Links playlists' entries to landed Tracks [trackIds] (`linkDownloadedEntries`), one link at a
 * time: the songs that land while one runs share the next, so a run's downloads don't each read
 * every streamed entry at once. Resolves when their link is done; a failed one leaves those
 * entries streaming, the songs saved.
 */
const linkLanded = (trackIds: readonly number[]): Promise<void> => {
  if (trackIds.length === 0) return Promise.resolve();
  unlinked.push(...trackIds);
  if (nextLink !== null) return nextLink;
  const link = linkRunning
    .then(async () => {
      nextLink = null;
      const ids = unlinked;
      unlinked = [];
      const changed = await appRuntime.runPromise(
        LibraryStore.use((store) => store.linkDownloadedEntries(ids)).pipe(
          Effect.orElseSucceed(() => 0),
        ),
      );
      if (changed > 0) downloadEntriesLinked();
    })
    .catch(() => undefined);
  nextLink = link;
  linkRunning = link;
  return link;
};

/** The Library as downloads' reconciliation knows it: every edit and every landing changes it. */
const downloadLibraryVersion = (): string => `${libraryVersion.get()}:${landedCount}`;

/**
 * Transactional upsert preserves ids, favorites, playlists and history on
 * repeated delivery. A song downloaded from YouTube Music keeps its
 * [video] on its Track, its id and kind. A missing song's
 * download fills in its Track ([fills]), so its places, star and plays stay.
 * Any download of a liked song a favorite without a file waits for stars it
 * (`saveBatch` settles it). The song lands with the run's others
 * (`songsLanded`), at once when it's the run's [last].
 */
const importDownload = (
  saved: NativeSavedDownload,
  video: DownloadedVideo,
  fills: number | null = null,
  last = false,
) =>
  Effect.gen(function* () {
    if (!(yield* downloadPathIncluded(saved.path)))
      return yield* new DownloadFailed({ reason: "noFolder" });
    const store = yield* LibraryStore;
    // With every entry keyed, the save links playlists' entries in its transaction, reading only
    // those with its song's match title (#1661). Entries from before match titles are linked
    // after it, off the JS thread: read in the save, every streamed entry held the thread for
    // seconds on the weak phone (#1650).
    const keyed = yield* store.playlistEntriesKeyed.pipe(Effect.orElseSucceed(() => false));
    const { starred, trackIds } = yield* store
      .saveBatch(
        [{ ...toIndexedTrack(saved.track), ...video, ...(fills === null ? {} : { fills }) }],
        saved.artwork === null ? [] : [toIndexedArtwork(saved.artwork)],
        [],
        { linkEntries: keyed },
      )
      .pipe(Effect.mapError(libraryFailure));
    countAndLand(saved.path, trackIds, last);
    publishDownloadedRecording(toIndexedTrack(saved.track));
    // A liked song a favorite without a file was waiting for has its star.
    publishSavedStars(starred);
    // The import is answered once playlists' YT Music entries the song is have become it: a
    // process gone before then has the journal ask again, and the link runs again.
    if (!keyed) yield* Effect.promise(() => linkLanded(trackIds));
    return saved.path;
  });

/**
 * A quality replacement's file takes over Track [trackId] in place (the store's
 * `replaceTrackFile`): the same Track id, favorites, plays, playlist entries and recording key.
 * Only then is the old file deleted (recorded with the swap: `finishFileDeletions`), unless the
 * new one took its very path. A Track removed
 * meanwhile takes its new file with it. YouTube Music's copy carries its [video]. The Track
 * lands as an import does (`songsLanded`).
 */
const importQualityReplacement = (
  saved: NativeSavedDownload,
  trackId: number,
  video: DownloadedVideo,
  last = false,
) =>
  Effect.gen(function* () {
    if (!(yield* downloadPathIncluded(saved.path)))
      return yield* new DownloadFailed({ reason: "noFolder" });
    const store = yield* LibraryStore;
    const replaced = yield* store
      .replaceTrackFile(
        trackId,
        { ...toIndexedTrack(saved.track), ...(video.videoId === null ? {} : video) },
        saved.artwork === null ? [] : [toIndexedArtwork(saved.artwork)],
      )
      .pipe(Effect.mapError(libraryFailure));
    // The swap recorded the old file's deletion (or the new file's, the Track gone): finished
    // now, and by the next launch if Wave dies first. A replayed import whose Track already has
    // the new file finds the old one still recorded. The media scanner sees the old file go with
    // the new one, once its fill-in is done (`fillInLyricsAndGenre`). Only other runs' leftovers
    // it finishes get a line: its own deletion is the usual end of a replacement.
    yield* finishFileDeletions("import", {
      scanWith: saved.path,
      own: replaced.kind === "replaced" ? replaced.oldPath : saved.path,
    });
    countAndLand(saved.path, replaced.kind === "gone" ? [] : [trackId], last);
    if (replaced.kind === "replaced") {
      publishSavedStars(replaced.starred);
      publishDownloadedRecording(toIndexedTrack(saved.track));
    }
    return saved.path;
  });

const downloads = makeExternalStore<YtDownloads<NativeYtSong>>(YT_DOWNLOADS_NONE);

/** The video a download saved, and its kind: what its Track keeps (`IndexedTrack.videoType`). */
interface DownloadedVideo {
  readonly videoId: string | null;
  readonly videoType: VideoType | null;
}

/**
 * [claim]'s video [videoId] with its kind, as YouTube said of the video it served (the audio's
 * `videoType`) or the song lists it (Core's `downloadedVideoType`).
 */
const downloadedVideo = (
  claim: NativeDownloadDecision,
  videoId: string | null,
): DownloadedVideo => ({
  videoId,
  videoType: downloadedVideoType(
    videoId,
    claim.song,
    claim.audio !== undefined && "videoType" in claim.audio ? claim.audio.videoType : null,
  ),
});

/** Re-reads folder policy so a publication never lands outside the current Library folders. */
const publicationTarget = (claim: NativeDownloadDecision) =>
  Effect.gen(function* () {
    const { roots, excludedFolders, revision } = yield* refreshDownloadPolicy;
    const replacement = downloadJobKind(claim.id);
    if (replacement.kind === "quality") {
      // Beside the file it replaces, as it is now (a scan may have moved it), or over it.
      const store = yield* LibraryStore;
      const track = yield* store
        .replacedTrack(replacement.trackId)
        .pipe(Effect.mapError(libraryFailure));
      if (track === null) return yield* new DownloadFailed({ reason: NO_BETTER_COPY_FOUND });
      const { targetPath, replaces } = qualityReplacementTarget(
        track.path,
        claim.source === "youtube" ? "youtube" : "mp3",
      );
      return { targetPath, revision, ...(replaces === null ? {} : { replaces }) };
    }
    if (claim.tags === undefined) return yield* new DownloadFailed({ reason: "failed" });
    // A completed legacy MP3 keeps its original format.
    const target = ytDownloadDestination(
      roots,
      excludedFolders,
      claim.tags,
      claim.source === "youtube" ? "youtube" : "mp3",
    );
    if (target === null) return yield* new DownloadFailed({ reason: "noFolder" });
    return { targetPath: target.path, revision };
  });

/** What the log says about [claim]'s YouTube download once its [audio] is checked (Core's `ytDownloadReport`). */
const youtubeReport = (claim: NativeDownloadDecision, audio: NativeYoutubeAudio): string => {
  // A missing song's job has no video of its own: its length is its Track's, as a quality
  // replacement's is. Nor has an unsearched song's: its length is what Spotify listed.
  const { kind } = downloadJobKind(claim.id);
  const missing = kind === "missing" || kind === "quality";
  const unsearched = kind === "unsearched";
  return ytDownloadReport({
    song: missing || unsearched ? null : claim.song.videoId,
    requested: audio.requested ?? claim.video ?? claim.song.videoId,
    resolved: audio.resolved ?? null,
    client: audio.client ?? null,
    videoType: audio.videoType ?? null,
    announcedMs: audio.announcedMs ?? null,
    expectedMs: claim.song.durationMs,
    expectedFrom: missing ? "library" : unsearched ? "spotify" : "ytMusic",
    measuredMs: audio.durationMs,
  });
};

/**
 * Drops the lyrics the Lyrics view saved for [claim]'s song, by its own video and the one its
 * download named, once its file is in the Library. Never fails: a copy left over is harmless.
 */
const forgetLyricsSavedFor = (claim: NativeDownloadDecision) =>
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    const videoIds = [...new Set([claim.song.videoId, claim.video ?? claim.song.videoId])];
    yield* store.forgetSavedLyrics(videoIds);
  }).pipe(Effect.ignore);

/** The answer to one decision the native journal leased to JS. */
const answer = (claim: NativeDownloadDecision) =>
  Effect.gen(function* () {
    switch (claim.decision) {
      case "prepare": {
        const job = downloadJobKind(claim.id);
        if (job.kind === "missing") return yield* prepareMissingSong(job.trackId);
        if (job.kind === "quality")
          return yield* prepareQualityReplacement(job.direction, job.trackId);
        const unsearched = unsearchedJobSong(claim.id, claim.song);
        return unsearched === null
          ? yield* prepareDownload(claim.song)
          : yield* prepareUnsearchedSong(claim, unsearched);
      }
      case "confirm": {
        if (claim.audio === undefined) return yield* new DownloadFailed({ reason: "failed" });
        if (!("receivedTags" in claim.audio)) {
          // YouTube's M4A arrived complete; it's the song when it plays as long.
          // A rejection says so as its cause, which the failed download's row shows.
          const { durationMs } = claim.audio;
          const rejection = ytAudioRejection(claim.song, durationMs);
          appLog(
            rejection === null ? "info" : "warn",
            "downloads",
            youtubeReport(claim, claim.audio),
          );
          if (rejection === null) return { receiptId: claim.receiptId, acceptable: true };
          return { receiptId: claim.receiptId, acceptable: false, cause: rejection };
        }
        const { receivedTags, durationMs } = claim.audio;
        const acceptable = receivedRecordingMatches(claim.song, receivedTags, durationMs);
        if (!acceptable)
          console.warn("[wave] a received file isn't the recording", { receivedTags, durationMs });
        return { receiptId: claim.receiptId, acceptable };
      }
      case "publish":
        return yield* publicationTarget(claim);
      case "import": {
        if (claim.saved === undefined) return yield* new DownloadFailed({ reason: "failed" });
        yield* refreshDownloadPolicy;
        // A quality replacement's file takes over its Track in place; YouTube Music's copy
        // gives it the video it came from, as any YouTube download has.
        const job = downloadJobKind(claim.id);
        const last = lastOfRun(claim.id);
        if (job.kind === "quality") {
          const video = downloadedVideo(
            claim,
            claim.source === "youtube" ? (claim.video ?? null) : null,
          );
          return { path: yield* importQualityReplacement(claim.saved, job.trackId, video, last) };
        }
        // A missing song's job is named after its Track, an unsearched song's after what Spotify
        // listed: their video is the one prepare named.
        const fills = job.kind === "missing" ? job.trackId : null;
        const ownVideo = job.kind === "song";
        const videoId =
          claim.source !== "youtube"
            ? null
            : (claim.video ?? (ownVideo ? claim.song.videoId : null));
        const path = yield* importDownload(
          claim.saved,
          downloadedVideo(claim, videoId),
          fills,
          last,
        );
        // The file carries the song's lyrics now: what the Lyrics view saved for it isn't needed.
        yield* forgetLyricsSavedFor(claim);
        return { path };
      }
    }
  }).pipe(
    Effect.catchCause((cause) => {
      // An interrupted answer isn't one: the lease expires and the journal asks again.
      if (Cause.hasInterruptsOnly(cause)) return Effect.failCause(cause);
      // Anything unexpected (a defect too) fails as itself, never as storage, and says what it was.
      const error = Cause.squash(cause);
      const decided = error instanceof DownloadFailed;
      if (!decided) console.warn(`[wave] the ${claim.decision} decision failed`, error);
      return Effect.succeed(
        downloadFailureAnswer(
          claim.decision,
          decided ? error.reason : "failed",
          decided ? error.cause : error,
          {
            // A job's first prepare holds no plan yet: it gets its source's, to try again by.
            failurePlan: claim.failurePlan ?? downloadFailurePlan(),
            tags: claim.tags,
          },
        ),
      );
    }),
  );

/** A download as Fix Song sees it: what its file says once tagged and saved. */
const downloadedSong = ({ path, track }: NativeSavedDownload) => {
  // The track number, year and explicit flag as the index reads them ("3/12" is 3).
  const { trackNumber, year, explicit } = toIndexedTrack(track);
  return {
    path,
    title: track.title ?? "",
    artist: track.artist ?? "",
    album: track.album ?? "",
    durationMs: track.durationMs,
    hasLyrics: track.hasLyrics,
    genre: track.genre,
    trackNumber,
    year,
    explicit,
    // A file saved without a cover (its cover couldn't be fetched) gets Deezer's.
    ...(track.artworkHash === null ? { thumbPath: null } : {}),
  };
};

/**
 * How often a decision still being worked on renews its lease: well inside the journal's 45 s,
 * so a prepare waiting for the YouTube Music search allowance keeps it.
 */
const RENEW_EVERY_MS = 20_000;

const answering = new Set<string>();
/**
 * Claims and answers [id]'s pending decision, renewing its lease while the answer is worked
 * out; an unanswered lease (JS gone) expires natively and is offered again.
 */
const answerJob = async (id: string): Promise<void> => {
  if (answering.has(id)) return;
  answering.add(id);
  let renewing: ReturnType<typeof setInterval> | undefined;
  try {
    const claim = await WaveDownloads.claimDecision(id);
    if (claim === null) return;
    renewing = setInterval(() => {
      WaveDownloads.renewDecision(claim.id, claim.generation, claim.token).catch(() => {});
    }, RENEW_EVERY_MS);
    const payload = await appRuntime.runPromise(answer(claim).pipe(namedWork("Download decision")));
    clearInterval(renewing);
    const accepted = await WaveDownloads.submitDecision(
      claim.id,
      claim.generation,
      claim.token,
      claim.decision,
      JSON.stringify(payload),
    );
    if (claim.decision === "import" && claim.saved !== undefined) {
      const { path } = claim.saved;
      const landedIds = awaitingFillIn.get(path) ?? [];
      awaitingFillIn.delete(path);
      if (accepted && "path" in payload)
        void appRuntime.runPromise(
          fillInLyricsAndGenre(
            downloadedSong(claim.saved),
            downloadTagWriteOrigin(claim.id),
            landedIds,
          ),
        );
      // No fill-in follows: the song goes with its run's change now.
      else songsFilledIn(landedIds, { wrote: false });
    }
  } catch {
    // JS or the bridge went away mid-answer: the native lease expires and replays the decision.
  } finally {
    clearInterval(renewing);
    answering.delete(id);
  }
};

/** Whether job [id], being imported, is the last of its run: nothing else is on its way. */
const lastOfRun = (id: string): boolean =>
  followed.every((job) => job.id === id || !ytDownloadUnfinished(job));

/**
 * The journal as JS follows it, and the journal revision that is at: each refresh asks only for
 * what changed since (Core's `applyJournalChanges`), so a big queue isn't copied over the bridge
 * and compared whole for every bit of progress.
 */
let followed: readonly NativeDownloadJob[] = [];
let followedRevision = 0;
/** The jobs rows were last given; an unchanged journal keeps the same list and doesn't re-render them. */
let shown: readonly NativeDownloadJob[] | null = null;
/** A slow re-read while downloads are unfinished, in case an event was missed. */
let poll: ReturnType<typeof setInterval> | null = null;

let refreshing = false;
let refreshAgain = false;
/** Reconcile after the run finishes, and on Library edits (not landings) during it. */
const recoverDownloads = createDownloadRecovery<NativeDownloadJob>({
  version: downloadLibraryVersion,
  edits: () => String(libraryEditsVersion()),
  read: (jobs) => {
    // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service.
    return appRuntime.runPromise(LibraryStore.use((store) => store.downloadsToForget(jobs)));
  },
  forget: (id, generation) => WaveDownloads.forgetCompletedJob(id, generation),
});

const forgetDeletedDownloads = async (
  jobs: readonly NativeDownloadJob[],
): Promise<readonly NativeDownloadJob[]> => {
  const version = downloadLibraryVersion();
  const recovered = await recoverDownloads(jobs, jobs.some(ytDownloadUnfinished));
  if (version !== downloadLibraryVersion()) refreshAgain = true;
  return recovered;
};

/** The replacement jobs (Core's `qualityJobId`) already recorded as having no better copy this launch. */
const recordedNoBetterCopyJobs = new Set<string>();
const noBetterCopyListeners = new Set<() => void>();
/**
 * The writes recording them, in order, each saying whether it was written: settled replacements
 * are forgotten only after, and only when it was.
 */
let recordingNoBetterCopies = Promise.resolve(true);

/**
 * Records the songs the journal's replacements found no better copy of (Core's
 * `noBetterCopies`), each once a launch: they keep their files and aren't offered again.
 * Resolves to whether the latest write went through. One that fails is tried again at the next
 * refresh, the journal keeping the failure meanwhile (`forgetSettledFailures` leaves it).
 */
const rememberNoBetterCopies = (jobs: readonly NativeDownloadJob[]): Promise<boolean> => {
  const fresh = noBetterCopies(jobs).filter(
    (song) => !recordedNoBetterCopyJobs.has(qualityJobId(song.direction, song.trackId)),
  );
  if (fresh.length === 0) return recordingNoBetterCopies;
  for (const song of fresh)
    recordedNoBetterCopyJobs.add(qualityJobId(song.direction, song.trackId));
  recordingNoBetterCopies = recordingNoBetterCopies
    .then(() =>
      appRuntime.runPromise(
        Effect.gen(function* () {
          const store = yield* LibraryStore;
          yield* store.rememberNoBetterCopies(fresh);
        }),
      ),
    )
    .then(
      () => {
        for (const listener of noBetterCopyListeners) listener();
        return true;
      },
      () => {
        for (const song of fresh)
          recordedNoBetterCopyJobs.delete(qualityJobId(song.direction, song.trackId));
        return false;
      },
    );
  return recordingNoBetterCopies;
};

/** The failed replacements' new files already recorded for deletion this launch. */
const removedReplacementFiles = new Set<string>();

/**
 * Removes the new files failed replacements left in the Library's folders (Core's
 * `failedReplacementFiles`), each once a launch: the song keeps its old file, and a scan
 * mustn't make the new one a second song. Recorded first (a file a Track holds is never
 * deleted), then deleted; a Retry downloads the song again.
 */
const removeFailedReplacementFiles = (jobs: readonly NativeDownloadJob[]): void => {
  const fresh = failedReplacementFiles(jobs).filter((path) => !removedReplacementFiles.has(path));
  if (fresh.length === 0) return;
  for (const path of fresh) removedReplacementFiles.add(path);
  void appRuntime
    .runPromise(
      Effect.gen(function* () {
        const store = yield* LibraryStore;
        yield* store.recordFileDeletions(fresh);
        yield* finishFileDeletions("failedReplacement");
      }).pipe(namedWork("Failed replacement files")),
    )
    .catch(() => {
      for (const path of fresh) removedReplacementFiles.delete(path);
    });
};

/** Calls [listener] once songs were recorded as having no better copy; returns how to stop. */
export const onNoBetterCopies = (listener: () => void): (() => void) => {
  noBetterCopyListeners.add(listener);
  return () => noBetterCopyListeners.delete(listener);
};

/** Mirrors the journal into the rows and answers what it waits on; coalesces overlapping calls. */
const refresh = async (): Promise<void> => {
  if (refreshing) {
    refreshAgain = true;
    return;
  }
  refreshing = true;
  try {
    do {
      refreshAgain = false;
      const changes = await WaveDownloads.jobsChangedSince(followedRevision);
      const snapshotJobs = applyJournalChanges(followed, changes);
      followed = snapshotJobs;
      followedRevision = changes.revision;
      // A pause or resume moves the journal's revision, so it's read here; one still on its way
      // keeps what the owner pressed.
      if (!ownerPauses.pending()) {
        downloadsPausedByOwner.set(WaveDownloads.downloadsPaused());
        showPausedGroups(WaveDownloads.pausedDownloadGroups());
      }
      // YouTube refusing songs in a burst pauses its downloads (Core's `ytThrottle`).
      void followYoutubeThrottle(snapshotJobs);
      // A failed Library read keeps the journal intact and mustn't hide new progress or decisions.
      const jobs = await forgetDeletedDownloads(snapshotJobs).catch(() => snapshotJobs);
      if (jobs !== shown) {
        shown = jobs;
        downloads.set(ytDownloadsFromJournal(jobs));
        journal.set(jobs);
      }
      for (const job of jobs) if (ytDownloadAwaitsAnswer(job)) void answerJob(job.id);
      void rememberNoBetterCopies(jobs);
      removeFailedReplacementFiles(jobs);
      replacementJournalRead(jobs);
      const active = jobs.some(ytDownloadUnfinished);
      // The run is over (its last songs answered in one poll, or it ended in a failure or a
      // cancel): what landed reaches the lists now, with any fill-in still on its way.
      if (!active) songsLanded([], { last: true });
      if (active && poll === null) poll = setInterval(refreshQuietly, 5_000);
      if (!active && poll !== null) {
        clearInterval(poll);
        poll = null;
      }
    } while (refreshAgain);
  } finally {
    refreshing = false;
  }
};
const refreshQuietly = (): void => {
  void refresh().catch(() => undefined);
};

/** A failure Settings › Downloads lists until it settles: the download's, or the import's. */
const hasFailed = (job: NativeDownloadJob): boolean =>
  job.phase === "failed" || job.importFailure !== undefined;

let requests = Promise.resolve();

/** The owner's Pause and Resume, which reach the journal at once rather than behind [requests]. */
const ownerPauses = createOwnerPauseRequests({
  native: {
    pauseAll: () => WaveDownloads.pauseDownloads(),
    resumeAll: () => WaveDownloads.resumeDownloads(),
    pauseGroup: (key) => WaveDownloads.pauseDownloadGroup(key),
    resumeGroup: (key) => WaveDownloads.resumeDownloadGroup(key),
  },
  queue: (work) => {
    requests = requests.then(work).catch(() => undefined);
  },
  landed: () => refresh(),
});

/**
 * The resume's own work after `startup downloads` (#1453): each step starts on a free turn of
 * its own and builds the Library finder in slices, so none holds the thread at startup.
 */
const RESUME_WORK = "downloads resume";

let forgotSettled = false;
/**
 * Has the journal forget the failures that settled another way since (Core's
 * `settledDownloadFailures`): Settings › Downloads no longer lists them, and the
 * journal would otherwise keep them, and rewrite them on every change, for good.
 * Once a launch, and only while some download has failed.
 */
const forgetSettledFailures = (): void => {
  if (forgotSettled) return;
  forgotSettled = true;
  requests = requests
    .then(async () => {
      await freeTurn(RESUME_WORK);
      const jobs = await WaveDownloads.jobsSnapshot();
      if (!jobs.some(hasFailed)) return;
      // A replacement with no better copy settles here once what it found is recorded: while
      // that can't be written, the journal keeps it, so the song isn't offered again.
      const recorded = await rememberNoBetterCopies(jobs);
      const find = await currentLibraryFinderInSlices(RESUME_WORK);
      const missing = await appRuntime.runPromise(
        Effect.gen(function* () {
          const store = yield* LibraryStore;
          return yield* store.missingSongs();
        }),
      );
      const settled = settledDownloadFailures(jobs, {
        inLibrary: (song) => find(song) !== null,
        missingTrackIds: new Set(missing.map((track) => track.id)),
      }).filter((id) => recorded || downloadJobKind(id).kind !== "quality");
      for (const videoId of settled) await WaveDownloads.cancelJob(videoId);
      if (settled.length > 0) await refresh();
    })
    .catch(() => undefined);
};

/** Set on this phone once the songs YouTube's Oct 18 limit failed went back to the queue. */
const THROTTLED_REQUEUE_KEY = "downloads.throttledFailuresRequeued";

/**
 * Once an install, after the update that tells YouTube refusing a song from saying it's
 * unavailable: asks again for the songs that failed as unavailable at their first attempt and
 * were never tried again (Core's `throttledFailures`), as Retry would, so they follow the pause
 * and try-again rules, and logs how many. Waits for YT Music to be on; a read or a request that
 * fails leaves it for the next launch.
 */
const requeueThrottledFailures = (): void => {
  if (Storage.getItemSync(THROTTLED_REQUEUE_KEY) !== null || !ytMusicEnabled()) return;
  requests = requests
    .then(async () => {
      await freeTurn(RESUME_WORK);
      if (Storage.getItemSync(THROTTLED_REQUEUE_KEY) !== null) return;
      const jobs = await WaveDownloads.jobsSnapshot();
      const find = await currentLibraryFinderInSlices(RESUME_WORK);
      const missing = await appRuntime.runPromise(
        Effect.flatMap(LibraryStore, (store) => store.missingSongs()),
      );
      const failed = throttledFailures(jobs, {
        inLibrary: (song) => find(song) !== null,
        missingTrackIds: new Set(missing.map((track) => track.id)),
      });
      const asked = failed.length === 0 ? [] : await retryRequests(failed);
      if (asked.length > 0) await enqueueJobs(asked);
      Storage.setItemSync(THROTTLED_REQUEUE_KEY, String(Date.now()));
      appLog("info", "downloads", throttledFailuresLine(asked.length));
      if (asked.length > 0) await refresh();
    })
    .catch(() => undefined);
};

/**
 * Once, on the first start after favoriting stopped downloading: cancels each download only a
 * star asked for that is still waiting or failed (Core's `starOnlyDownloadsToCancel`), lets the
 * ones downloading or saving finish, and clears what stars' downloads were kept under. A read
 * that fails leaves it for the next launch. [then] runs after the cancels, failed or not, so
 * resuming the journal can't start a download they cancel.
 */
const cancelStarOnlyDownloads = (then: () => void): void => {
  const stored = Storage.getItemSync(STAR_ASKED_SETTING);
  if (stored === null && Storage.getItemSync(SYNCED_STARS_SETTING) === null) {
    then();
    return;
  }
  requests = requests
    .then(async () => {
      try {
        const state = ytDownloadsFromJournal(await WaveDownloads.jobsSnapshot());
        const cancelled = starOnlyDownloadsToCancel(stored, (id) => ytDownloadStatus(state, id));
        for (const id of cancelled) await WaveDownloads.cancelJob(id);
        Storage.removeItemSync(STAR_ASKED_SETTING);
        Storage.removeItemSync(SYNCED_STARS_SETTING);
        if (cancelled.length > 0) await refresh();
      } finally {
        then();
      }
    })
    .catch(() => undefined);
};

let attached = false;
/**
 * Follows the native journal. The app and the headless task (started by the
 * download service after process recreation) share this; the app also asks
 * the service to resume work the journal still holds, and has it forget the
 * failures that settled since.
 */
export const startDownloads = (resume = false): void => {
  if (!attached) {
    attached = true;
    applyDownloadWifiOnly();
    followDownloadRuns();
    WaveDownloads.addListener("onJobsChanged", refreshQuietly);
    libraryVersion.subscribe(refreshQuietly);
  }
  // Replays anything that changed before the listener was attached, e.g. while JS was starting.
  refreshQuietly();
  if (resume) {
    cancelStarOnlyDownloads(() => void WaveDownloads.resumeJobs().catch(() => undefined));
    forgetSettledFailures();
    requeueThrottledFailures();
  }
};

/** A YT Music [song] asked for, to [enqueueJobs]. */
const songRequest = (
  song: NativeYtSong,
  equivalentId: string | null,
  source: DownloadSource | null,
  origin: DownloadOrigin | null,
): JobRequest => ({ song, equivalentId, source, origin });

/**
 * [requests] as the owner's [request] asks for them: a song's, a list's or a star's download while
 * downloads are paused (Core's `requestRunsWhilePaused`), and the rest stays paused.
 */
const askedBy = (requests: readonly JobRequest[], request: DownloadRequest): JobRequest[] =>
  requests.map((asked) => ({
    ...asked,
    release: requestRunsWhilePaused(request),
    // A list's Download resumes the list's group if it was paused (#1475).
    resumesGroup: requestResumesGroup(request),
  }));

export const downloadYtSong = (song: NativeYtSong): void => {
  publishYtSongSignal("download", [song.videoId]);
  askForNotifications();
  startDownloads();
  // One at a time, so a second tap sees the first one's job in the journal.
  requests = requests
    .then(async () => {
      const shared = ytDownloadSharedJob(await WaveDownloads.jobsSnapshot(), song);
      await enqueueJobs(askedBy([songRequest(song, shared, requestedSource(), null)], "song"));
      await refresh();
    })
    .catch(() => undefined);
};

/** How long a download asked for may take to show in the journal before it counts as not started. */
const START_WAIT_MS = 60_000;

/**
 * Downloads [song] from YouTube Music's audio track (Library Health's swap, #2478), as every
 * download does, and waits for it to land: the path the Library holds it
 * at once imported, or null when it failed, was cancelled or never started.
 */
export const downloadYtSongAndWait = (song: NativeYtSong): Promise<string | null> =>
  new Promise((resolve) => {
    // A job of [song] the journal already held (an old one, done or failed) doesn't answer:
    // only the one this asks for, seen on its way first.
    let seen = false;
    let stop: (() => void) | null = null;
    const end = (path: string | null): void => {
      clearTimeout(timer);
      stop?.();
      resolve(path);
    };
    const check = (): void => {
      const status = ytDownloadStatus(downloads.get(), song.videoId);
      if (status === null || status.kind === "failed") {
        if (seen) end(null);
      } else if (status.kind === "done") {
        if (seen) end(status.path);
      } else seen = true;
    };
    const timer = setTimeout(() => {
      if (seen) return;
      const status = ytDownloadStatus(downloads.get(), song.videoId);
      end(status?.kind === "done" ? status.path : null);
    }, START_WAIT_MS);
    stop = downloads.subscribe(check);
    downloadYtSong(song);
  });

export const cancelYtDownload = (videoId: string): void => {
  void WaveDownloads.cancelJob(videoId)
    .then(refresh)
    .catch(() => undefined);
};
export const useYtDownloadStatus = (videoId: string): YtDownloadStatus | null =>
  useSyncExternalStore(downloads.subscribe, () => ytDownloadStatus(downloads.get(), videoId));

/**
 * Where a YT Music song's download stands in [jobs]: the ones a caller follows, else the stored
 * ones now, unfollowed (for a row's swipe).
 */
export const ytDownloadStatusNow = (
  videoId: string,
  jobs: YtDownloads = downloads.get(),
): YtDownloadStatus | null => ytDownloadStatus(jobs, videoId);

/** Whether the Library already has a song (Core's `libraryFinder`). */
type InLibrary = (song: NativeYtSong) => boolean;

/**
 * Download Album / Download Playlist: every song of the list the Library
 * doesn't have joins the queue, in list order, sharing jobs already on their
 * way (Core's `ytSongsDownload`, decided on a fresh snapshot of the journal).
 * Each goes through the single-song pipeline, remembering [origin], the album or mix it's from.
 */
const downloadYtSongs = (
  songs: readonly NativeYtSong[],
  inLibrary: InLibrary,
  origin: DownloadOrigin | null,
): void => {
  publishYtSongSignal(
    "download",
    songs.map((song) => song.videoId),
  );
  askForNotifications();
  startDownloads();
  requests = requests
    .then(async () => {
      const jobs = await WaveDownloads.jobsSnapshot();
      const source = requestedSource();
      await enqueueJobs(
        askedBy(
          ytSongsDownload(songs, { inLibrary, jobs }).toDownload.map(({ song, sharedJob }) =>
            songRequest(song, sharedJob, source, origin),
          ),
          "list",
        ),
      );
      await refresh();
    })
    .catch(() => undefined);
};

/**
 * Retry Failed: asks again for each of the list's songs whose download
 * failed, in list order, sharing jobs already on their way as Download does.
 */
const retryYtSongs = (
  songs: readonly NativeYtSong[],
  inLibrary: InLibrary,
  origin: DownloadOrigin | null,
): void => {
  askForNotifications();
  startDownloads();
  requests = requests
    .then(async () => {
      const jobs = await WaveDownloads.jobsSnapshot();
      const source = requestedSource();
      await enqueueJobs(
        ytSongsDownload(songs, { inLibrary, jobs }).toRetry.map(({ song, sharedJob }) =>
          songRequest(song, sharedJob, source, origin),
        ),
      );
      await refresh();
    })
    .catch(() => undefined);
};

/** Cancel Album / Playlist Download: the list's songs leave the jobs that aren't saving yet. */
const cancelYtSongs = (songs: readonly NativeYtSong[], inLibrary: InLibrary): void => {
  requests = requests
    .then(async () => {
      const jobs = await WaveDownloads.jobsSnapshot();
      for (const videoId of ytSongsDownload(songs, { inLibrary, jobs }).toCancel)
        await WaveDownloads.cancelJob(videoId);
      await refresh();
    })
    .catch(() => undefined);
};

/** An album's or a playlist's download entry (Core's `ytAlbumDownloadView`, `ytPlaylistDownloadView`). */
export type YtListDownloadAction = YtAlbumDownloadAction | YtPlaylistDownloadAction;

/**
 * Runs an album's or a playlist's download entry on its YT Music [songs]; the songs it queues
 * remember [origin], the album, playlist or mix they're from (Settings › Downloads groups them).
 */
export const runYtDownloadAction = (
  action: YtListDownloadAction,
  songs: readonly NativeYtSong[],
  inLibrary: InLibrary,
  origin: DownloadOrigin | null,
): void => {
  switch (action) {
    case "downloadAlbum":
    case "downloadPlaylist":
      downloadYtSongs(songs, inLibrary, origin);
      return;
    case "retryFailed":
      retryYtSongs(songs, inLibrary, origin);
      return;
    case "cancelAlbumDownload":
    case "cancelPlaylistDownload":
      cancelYtSongs(songs, inLibrary);
      return;
  }
};

/**
 * A list's download view, equal while it shows the same (its line and entries): the
 * journal changes with every bit of progress, which the list's page doesn't show (#1423).
 */
const sameListDownload = equalToDepth(2);

/** What the owner paused (#1474, #1475): every download, and the groups paused on their own. */
export const useOwnerPause = (): OwnerPause =>
  useSyncExternalStore(ownerPause.subscribe, ownerPause.get);

/**
 * Whether the group [key] (Core's `downloadGroupKey`; null: none) is paused, on its own or by
 * the global Pause (#1475), as its progress line says.
 */
const useDownloadGroupPaused = (key: string | null): boolean => {
  const pause = useOwnerPause();
  return key !== null && (pause.all || pause.groups.includes(key));
};

/** A list's download [view] following the journal, its line in [language]. */
const useListDownload = <A extends string>(
  view: YtSongsDownloadView<A>,
  language: AppLanguage,
  paused: boolean,
): YtSongsDownload<A> => {
  const select = useCallback(
    (jobs: readonly NativeDownloadJob[]) => view(jobs, { language, paused }),
    [view, language, paused],
  );
  return useStoreSelector(journal, select, sameListDownload);
};

/**
 * Where a YT Music album's download stands (Core's `ytAlbumDownloadView`), from
 * its [songs], the Library ([inLibrary]) and the journal, following both. Its
 * line says Paused while its [group] (Core's `downloadGroupKey`) is paused.
 */
export const useYtAlbumDownload = (
  songs: readonly NativeYtSong[],
  inLibrary: InLibrary,
  group: string | null = null,
): YtAlbumDownload => {
  const { language } = useLocalisation();
  const paused = useDownloadGroupPaused(group);
  const view = useMemo(() => ytAlbumDownloadView(songs, inLibrary), [songs, inLibrary]);
  return useListDownload(view, language, paused);
};

/**
 * A playlist's entry: a Library song (its file), a YT Music song, an unsearched song, or an
 * unavailable song.
 */
type PlaylistEntry = PlaylistItem<NativeYtSong, { readonly path: string | null }>;

/**
 * Download Playlist, Retry Failed and Cancel Playlist Download on the playlist holding
 * [entries], decided on a fresh snapshot of the journal (Core's `ytPlaylistDownload`): its YT
 * Music and unsearched entries join the queue in playlist order, an unsearched one as the job
 * named after what Spotify listed, which searches it when it's prepared. Each goes through the
 * single-song pipeline, remembering [origin], the playlist.
 */
export const runYtPlaylistDownloadAction = (
  action: YtPlaylistDownloadAction,
  entries: readonly PlaylistEntry[],
  inLibrary: InLibrary,
  origin: DownloadOrigin | null,
): void => {
  if (action !== "cancelPlaylistDownload") {
    askForNotifications();
    startDownloads();
  }
  requests = requests
    .then(async () => {
      const jobs = await WaveDownloads.jobsSnapshot();
      const download = ytPlaylistDownload(entries, { inLibrary, jobs });
      if (action === "cancelPlaylistDownload") {
        for (const videoId of download.toCancel) await WaveDownloads.cancelJob(videoId);
      } else {
        const source = requestedSource();
        const asked = action === "downloadPlaylist" ? download.toDownload : download.toRetry;
        await enqueueJobs(
          askedBy(
            asked.map(({ song, sharedJob }) => songRequest(song, sharedJob, source, origin)),
            action === "downloadPlaylist" ? "list" : "retry",
          ),
        );
      }
      await refresh();
    })
    .catch(() => undefined);
};

/**
 * Where a playlist's download stands (Core's `ytPlaylistDownloadView`), from its
 * [entries], the Library ([inLibrary]) and the journal, following both. Its
 * line says Paused while its [group] (Core's `downloadGroupKey`) is paused.
 */
export const useYtPlaylistDownload = (
  entries: readonly PlaylistEntry[],
  inLibrary: InLibrary,
  group: string | null = null,
): YtPlaylistDownload => {
  const { language } = useLocalisation();
  const paused = useDownloadGroupPaused(group);
  const view = useMemo(() => ytPlaylistDownloadView(entries, inLibrary), [entries, inLibrary]);
  return useListDownload(view, language, paused);
};

/**
 * The Favorites screen's Download, Retry Failed and Cancel on the favorites [entries], decided on
 * a fresh snapshot of the journal (Core's `favoritesDownload`): the favorites without a file join
 * the queue as a playlist's YT Music and unsearched entries do, then the starred missing songs as
 * missing songs, filling in their Tracks; all under the Favorites group.
 */
export const runFavoritesDownloadAction = (
  action: YtPlaylistDownloadAction,
  entries: readonly FavoritesDownloadEntry<NativeYtSong>[],
  inLibrary: InLibrary,
): void => {
  if (action !== "cancelPlaylistDownload") {
    askForNotifications();
    startDownloads();
  }
  requests = requests
    .then(async () => {
      const jobs = await WaveDownloads.jobsSnapshot();
      const download = favoritesDownload(entries, { inLibrary, jobs });
      if (action === "cancelPlaylistDownload") {
        for (const id of download.toCancel) await WaveDownloads.cancelJob(id);
      } else {
        const retry = action === "retryFailed";
        const source = requestedSource();
        const asked = retry ? download.toRetry : download.toDownload;
        await enqueueJobs(
          askedBy(
            asked.map(({ song, sharedJob }) =>
              songRequest(song, sharedJob, source, FAVORITES_ORIGIN),
            ),
            retry ? "retry" : "list",
          ),
        );
        const trackIds = retry ? download.missingToRetry : download.missingToDownload;
        if (trackIds.length > 0)
          await enqueueMissingSongs(
            inOrder(await missingSongJobs(trackIds), trackIds),
            retry ? "retry" : "list",
            FAVORITES_ORIGIN,
          );
      }
      await refresh();
    })
    .catch(() => undefined);
};

/**
 * Where the Favorites Download stands (Core's `favoritesDownloadView`), from the favorites
 * [entries], the Library ([inLibrary]) and the journal, following both. Its line says Paused
 * while the Favorites group is paused.
 */
export const useFavoritesDownload = (
  entries: readonly FavoritesDownloadEntry<NativeYtSong>[],
  inLibrary: InLibrary,
): YtPlaylistDownload => {
  const { language } = useLocalisation();
  const paused = useDownloadGroupPaused(downloadGroupKey(FAVORITES_ORIGIN));
  const view = useMemo(() => favoritesDownloadView(entries, inLibrary), [entries, inLibrary]);
  return useListDownload(view, language, paused);
};

/**
 * What the journal holds of missing song [job]: a YT Music song named after its Track. Its
 * Track's tags stay in the Library, read again when the job is prepared.
 */
const journalSong = (job: MissingSongJob): NativeYtSong => ({
  videoId: job.videoId,
  title: job.title,
  artists: job.artists,
  album: job.album,
  durationMs: job.durationMs,
  artworkUrl: null,
  explicit: false,
  albumId: null,
});

/**
 * Asks the journal for missing song [job], from the source Core picks for it now, remembering
 * [origin] (a Library album's Download Missing Songs; none for a song on its own).
 */
const missingSongRequest = (
  job: MissingSongJob,
  ytMusicOn: boolean,
  origin: DownloadOrigin | null = null,
): JobRequest => ({
  song: journalSong(job),
  equivalentId: null,
  source: downloadSource({ ytMusicOn }),
  origin,
});

/** Asks the journal for missing songs [jobs], in order, each from the source Core picks for it. */
const enqueueMissingSongs = async (
  jobs: readonly MissingSongJob[],
  request: DownloadRequest,
  origin: DownloadOrigin | null = null,
): Promise<void> => {
  const ytMusicOn = ytMusicEnabled();
  await enqueueJobs(
    askedBy(
      jobs.map((job) => missingSongRequest(job, ytMusicOn, origin)),
      request,
    ),
  );
};

/** The missing songs as they are now ([trackIds] only, when given), as download jobs. */
const missingSongJobs = (trackIds?: readonly number[]): Promise<MissingSongJob[]> =>
  appRuntime
    // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
    .runPromise(LibraryStore.use((store) => store.missingSongs(trackIds)))
    .then((tracks) => tracks.map(missingSongJob));

/**
 * A missing song's Download (its tap or its menu entry) and Retry: asks for each of the songs
 * [trackIds] that is still missing. Its file fills in the same Track.
 */
export const downloadMissingSongs = (trackIds: readonly number[]): void => {
  askForNotifications();
  startDownloads();
  requests = requests
    .then(async () => {
      await enqueueMissingSongs(await missingSongJobs(trackIds), "song");
      await refresh();
    })
    .catch(() => undefined);
};

/** A missing song's Cancel Download: it stays missing. */
export const cancelMissingSongDownload = (trackId: number): void =>
  cancelYtDownload(missingSongJobId(trackId));

/**
 * Where missing song [trackId]'s download stands, following the journal; null when not asked
 * for, or for no song ([trackId] null).
 */
export const useMissingSongDownloadStatus = (trackId: number | null): YtDownloadStatus | null =>
  useSyncExternalStore(downloads.subscribe, () =>
    trackId === null ? null : ytDownloadStatus(downloads.get(), missingSongJobId(trackId)),
  );

/**
 * Where missing song [trackId]'s download stands in [jobs]: the ones a caller follows, else the
 * stored ones now, unfollowed (for a row's swipe).
 */
export const missingSongDownloadStatusNow = (
  trackId: number,
  jobs: YtDownloads = downloads.get(),
): YtDownloadStatus | null => ytDownloadStatus(jobs, missingSongJobId(trackId));

/**
 * Where the downloads of missing songs [trackIds] stand, each null when not asked for,
 * following the journal.
 */
export const useMissingSongDownloadStatuses = (
  trackIds: readonly number[],
): readonly (YtDownloadStatus | null)[] => {
  const state = useSyncExternalStore(downloads.subscribe, downloads.get);
  return useMemo(
    () => trackIds.map((id) => ytDownloadStatus(state, missingSongJobId(id))),
    [state, trackIds],
  );
};

/** [jobs] in the order of [trackIds], the Tracks they fill in. */
const inOrder = (
  jobs: readonly MissingSongJob[],
  trackIds: readonly number[],
): MissingSongJob[] => {
  const place = new Map(trackIds.map((id, index) => [id, index]));
  return [...jobs].sort(
    (a, b) => (place.get(a.missing.trackId) ?? 0) - (place.get(b.missing.trackId) ?? 0),
  );
};

/**
 * Settings › Wave Account's Download All, Retry Failed and Cancel, decided on the missing songs
 * and the journal as they are now (Core's `missingSongsDownload`). With [trackIds] (an album's
 * Download Missing Songs, Retry Failed and Cancel Download), only those songs, in that order,
 * and the songs it queues remember [origin], the album.
 */
export const runMissingSongsDownloadAction = (
  action: MissingSongsDownloadAction,
  trackIds?: readonly number[],
  origin: DownloadOrigin | null = null,
): void => {
  if (action !== "cancel") {
    askForNotifications();
    startDownloads();
  }
  requests = requests
    .then(async () => {
      const [found, jobs] = await Promise.all([
        missingSongJobs(trackIds),
        WaveDownloads.jobsSnapshot(),
      ]);
      const missing = trackIds === undefined ? found : inOrder(found, trackIds);
      const download = missingSongsDownload(missing, jobs);
      switch (action) {
        case "downloadAll":
          await enqueueMissingSongs(download.toDownload, "list", origin);
          break;
        case "retryFailed":
          await enqueueMissingSongs(download.toRetry, "retry", origin);
          break;
        case "cancel":
          for (const id of download.toCancel) await WaveDownloads.cancelJob(id);
          break;
      }
      await refresh();
    })
    .catch(() => undefined);
};

/** Queue confirmed space-saving replacements in order. */
const enqueueQualityReplacements = async (
  direction: QualityDirection,
  trackIds: readonly number[],
): Promise<void> => {
  await enqueueJobs(await qualityReplacementRequests(direction, trackIds));
};

/** What [enqueueQualityReplacements] asks the journal for. */
const qualityReplacementRequests = async (
  direction: QualityDirection,
  trackIds: readonly number[],
): Promise<JobRequest[]> => {
  if (direction !== "downgrade") return [];
  const tracks = await appRuntime.runPromise(
    Effect.gen(function* () {
      // An earlier run's old files still recorded go first.
      yield* finishFileDeletions("replacementRun");
      const store = yield* LibraryStore;
      return yield* Effect.forEach(trackIds, (id) => store.replacedTrack(id));
    }).pipe(namedWork("Quality replacements")),
  );
  const source: DownloadSource = "youtube";
  return tracks.flatMap((track) => {
    if (track === null) return [];
    const job = qualityReplacementJob(direction, track);
    return [
      {
        song: { ...job, albumId: null },
        equivalentId: null,
        source,
        origin: QUALITY_ORIGINS[direction],
      },
    ];
  });
};

/**
 * A quality replacement run's Replace: the songs [trackIds] (Core's `QualityOffer.trackIds`)
 * join the download queue under its group, in order.
 */
export const runQualityReplacements = (
  direction: QualityDirection,
  trackIds: readonly number[],
): Promise<void> => {
  if (trackIds.length === 0) return Promise.resolve();
  askForNotifications();
  startDownloads();
  const pending = requests.then(async () => {
    if (!ytMusicEnabled()) return;
    await enqueueQualityReplacements(direction, trackIds);
    await refresh();
  });
  requests = pending.catch(() => undefined);
  return pending;
};

/** The download journal as JS last followed it. */
export const downloadJournal = (): readonly NativeDownloadJob[] => journal.get();

/** Where downloading the missing songs stands (Core's `missingSongsDownload`), following both. */
export const useMissingSongsDownload = (): MissingSongsDownload<MissingSongJob> => {
  const missing: readonly MissingTrack[] = useMissingSongs();
  const { strings } = useLocalisation();
  const songs = useMemo(() => missing.map(missingSongJob), [missing]);
  const select = useCallback(
    (jobs: readonly NativeDownloadJob[]) => missingSongsDownload(songs, jobs, strings),
    [songs, strings],
  );
  return useStoreSelector(journal, select, sameListDownload);
};

/** Whether any download is queued or downloading (Core's `queuedDownloads`), as the journal last said. */
export const downloadsOnTheirWay = (): boolean => queuedDownloads(journal.get()).length > 0;

/** Calls [listener] whenever the journal changes; returns how to stop. */
export const onDownloadsChanged = (listener: () => void): (() => void) =>
  journal.subscribe(listener);

/**
 * Settings › Downloads' Pause, as the notification's (Core's `pauseAllDownloads`): every song not
 * downloaded yet stops at once, and a song already downloaded finishes saving. Kept across
 * restarts; a song, list or star asked for meanwhile downloads anyway.
 */
export const pauseDownloads = (): void => {
  downloadsPausedByOwner.set(true);
  ownerPauses.pauseAll();
};

/** Resume (Core's `resumeAllDownloads`): everything paused goes on, songs stopped mid-download from the start. */
export const resumeDownloads = (): void => {
  downloadsPausedByOwner.set(false);
  // It resumes every paused playlist and album too (#1475).
  pausedDownloadGroups.set([]);
  ownerPauses.resumeAll();
};

/** [groups] as the journal said, kept as they were while they name the same groups. */
const showPausedGroups = (groups: readonly string[]): void => {
  const shown = pausedDownloadGroups.get();
  if (groups.length !== shown.length || groups.some((key) => !shown.includes(key)))
    pausedDownloadGroups.set([...groups]);
};

/**
 * A playlist's, album's or other group's Pause (Core's `pauseDownloadGroup`, #1475), from its page,
 * its menu or its header in Settings › Downloads: its songs not downloaded yet stop at once, and
 * the others go on. [key] is Core's `downloadGroupKey`. Kept across restarts.
 */
export const pauseDownloadGroup = (key: string): void => {
  if (!pausedDownloadGroups.get().includes(key))
    pausedDownloadGroups.set([...pausedDownloadGroups.get(), key]);
  ownerPauses.pauseGroup(key);
};

/** The group's Resume (Core's `resumeDownloadGroup`): its songs go on. */
export const resumeDownloadGroup = (key: string): void => {
  pausedDownloadGroups.set(pausedDownloadGroups.get().filter((paused) => paused !== key));
  ownerPauses.resumeGroup(key);
};

/**
 * The group [key]'s Cancel (Core's `downloadGroupControls`), read from the journal when it's
 * pressed: what it takes, or null when none of its songs is waiting or downloading any more.
 */
export const downloadGroupControlsNow = (key: string): DownloadGroupControls | null => {
  const { all, groups } = ownerPause.get();
  return downloadGroupControls({ all, released: [], groups }, journal.get(), key);
};

/** Cancelling and clearing downloads, each with Undo (#2831). */
const removals = createDownloadRemovals({
  native: WaveDownloads,
  queue: (work) => {
    requests = requests.then(work).catch(() => undefined);
  },
  jobs: journal.get,
  landed: () => refresh(),
  showUndoToast: (text, undo) => void showUndoToast(text(currentLocalisation().strings), undo),
  couldntRestore: (error) => {
    const { couldntRestore, couldntRestoreMessage } = currentLocalisation().strings.downloads.run;
    void (error === undefined
      ? showMessage(couldntRestore, couldntRestoreMessage)
      : showError(couldntRestore, error));
  },
});

/**
 * Cancel All, once its alert was answered: the songs [ids] (Core's `downloadsToCancelAll`) leave,
 * for every requester, with Undo. Downloaded and failed songs stay.
 */
export const cancelAllDownloads = (ids: readonly string[]): void => {
  removals.cancelAll(ids);
};

/**
 * Settings › Downloads' Cancel on a song on its way: as its menu's Cancel Download, and every
 * video asked for on the job lets go of it, so a shared job ends too.
 */
export const cancelQueuedDownload = ({ cancel }: QueuedDownload<NativeYtSong>): void => {
  if (cancel === null) return;
  requests = requests
    .then(async () => {
      for (const videoId of cancel) await WaveDownloads.cancelJob(videoId);
      await refresh();
    })
    .catch(() => undefined);
};

/**
 * Settings › Downloads' drag: the waiting jobs [ids] start in this order (Core's
 * `moveDownloadGroup` / `moveDownloadInGroup`). The list shows it at once (Core's
 * `moveQueuedJobs`, as the journal will do it), then follows the journal's own order again.
 */
export const moveQueuedDownloads = (ids: readonly string[]): void => {
  if (ids.length === 0) return;
  journal.set(moveQueuedJobs(journal.get(), ids));
  requests = requests
    .then(() => WaveDownloads.moveQueuedJobs(ids))
    .catch(() => undefined)
    .then(async () => {
      // Shown again from the journal even when the move changed nothing there.
      shown = null;
      await refresh();
    })
    .catch(() => undefined);
};

/**
 * Settings › Downloads' failed songs (Core's `failedDownloads`), following the journal, the
 * Library (a song downloaded some other way leaves the list) and its missing songs (one filled
 * in or taken out leaves too).
 */
export const useFailedDownloads = (): readonly FailedDownload<NativeYtSong>[] => {
  const failed = useSyncExternalStore(journal.subscribe, failedJobsNow);
  const input = useFailedDownloadsInput(failed.length > 0);
  const { strings } = useLocalisation();
  return useMemo(() => failedDownloads(failed, { ...input, strings }), [failed, input, strings]);
};

/**
 * What tells whether a failure settled another way: the Library (read for the finder only
 * while [active], some download having failed) and its missing songs.
 */
const useFailedDownloadsInput = (active: boolean): FailedDownloadsInput<NativeYtSong> => {
  const find = useLoadedLibraryFinder(active);
  const missing = useLoadedMissingSongs();
  return useMemo(
    () => ({
      // Nothing has settled until the Library is read.
      inLibrary: (song: NativeYtSong) => find !== null && find(song) !== null,
      missingTrackIds: missing === null ? null : new Set(missing.map((track) => track.id)),
    }),
    [find, missing],
  );
};

/**
 * The Settings row's counts (Core's `failedDownloadCount`, `queuedDownloadCounts`): how many songs
 * failed, and how many are downloading, saving and waiting, without building either list.
 */
export const useDownloadCounts = (): { failed: number; queued: QueuedDownloadCounts } => {
  const failedJobsList = useSyncExternalStore(journal.subscribe, failedJobsNow);
  const queued = useSyncExternalStore(journal.subscribe, queuedCountsNow);
  const input = useFailedDownloadsInput(failedJobsList.length > 0);
  const failed = useMemo(() => failedDownloadCount(failedJobsList, input), [failedJobsList, input]);
  return useMemo(() => ({ failed, queued }), [failed, queued]);
};

/**
 * Settings › Downloads' Retry and Retry All: asks again for each of [failed], in order, from
 * the source Core picks now; a missing song only while it's still missing.
 */
export const retryFailedDownloads = (failed: readonly FailedDownload<NativeYtSong>[]): void => {
  askForNotifications();
  startDownloads();
  requests = requests
    .then(async () => {
      await enqueueJobs(await retryRequests(failed));
      await refresh();
    })
    .catch(() => undefined);
};

/** What Retry asks the journal for again, for each of [failed] (`retryFailedDownloads`). */
const retryRequests = async (
  failed: readonly FailedDownload<NativeYtSong>[],
): Promise<JobRequest[]> => {
  const trackIds = failed.flatMap(({ retry }) =>
    retry?.kind === "missingSong" ? [retry.trackId] : [],
  );
  const missing = new Map(
    (trackIds.length === 0 ? [] : await missingSongJobs(trackIds)).map((job) => [
      job.missing.trackId,
      job,
    ]),
  );
  const ytMusicOn = ytMusicEnabled();
  const asked: JobRequest[] = [];
  for (const { retry } of failed) {
    if (retry === null) continue;
    if (retry.kind === "quality") {
      asked.push(...(await qualityReplacementRequests(retry.direction, [retry.trackId])));
    } else if (retry.kind === "song") {
      // Asked with no origin, the job keeps the one it was first asked from.
      asked.push(songRequest(retry.song, null, downloadSource({ ytMusicOn }), null));
    } else {
      const job = missing.get(retry.trackId);
      if (job !== undefined) asked.push(missingSongRequest(job, ytMusicOn));
    }
  }
  return asked;
};

/**
 * Settings › Downloads' Clear All and each row's trash button: [failed] leave the list and the
 * journal, a shared job for everyone who asked, with Undo.
 */
export const clearFailedDownloads = (failed: readonly FailedDownload<NativeYtSong>[]): void => {
  removals.clearFailed(failed);
};

/**
 * One journal subscription per song list, shared by local missing and remote
 * rows. A list out of sight doesn't follow download progress (`useSightedStore`).
 */
export const useSongListDownloads = () => useSightedStore(downloads.subscribe, downloads.get);
