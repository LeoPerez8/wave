import { registerTimingBackground, timingBackgroundChanged } from "@/lib/timing";
/**
 * From YT Music's and From Spotify's Import (docs/spec.md, "Importing
 * playlists from a link"; one batch and one set of origins for both, a
 * Spotify source told apart by Core's `isSpotifyLibrarySource`):
 * each ticked playlist becomes a Wave playlist at once, empty and named by
 * Core (`planYtLibraryImport`: Keep Both's name on a clash, without asking).
 * Wave then reads them one at a time, in the picker's order, and fills each
 * as a YouTube Music link import does (`readYtPlaylist`, `planLinkImport`,
 * `finishPlaylistImport`), Liked Songs whole and the others up to the cap.
 * Nothing is searched; there's no notification and no service. Import &
 * Download keeps that choice on each playlist it made (Core's
 * `YtLibraryRead.download`), so once one is read and filled its downloads
 * are queued as its Download Playlist would queue them; a read that failed
 * loses it, so Try Again imports without downloading.
 * The batch is kept on the phone (Core's `writeYtLibraryBatch`), so the
 * playlists not read when Android stopped Wave are read once it starts again,
 * in the same order. Offline or with YT Music off the batch pauses, every
 * playlist still waiting, and goes on when Wave starts again, comes back to
 * the foreground or imports again. A read that fails otherwise leaves its
 * playlist empty, with a line and Try Again on its page. With Also add to Favorites on, Liked Songs'
 * read stars its songs the Library has (Core's `ytLibraryFavorites`), kept
 * in the batch so a resumed read or Try Again still stars; the others are
 * kept as favorites without a file, each star moved to the Library song once
 * a download or scan brings it in. A star downloads nothing (Import & Download
 * queues the songs as the playlist's). The star syncs
 * like any other, and the import never takes one away.
 *
 * Each playlist's origin (the YouTube Music playlist it came from) is kept
 * on this phone, unsynced: the picker marks those rows Imported, and ticking
 * one refreshes that playlist as Replace does. Deleting it forgets it.
 */
import {
  endYtLibraryRun,
  importLibraryIndexSteps,
  importPhaseTimer,
  importTimingsLogLine,
  isSpotifyLibrarySource,
  isYtLibraryReadQueued,
  liveYtLibraryOrigins,
  nextYtLibraryRead,
  planLinkImportWithIndexSteps,
  planYtLibraryImport,
  pruneYtLibraryBatch,
  readSpotifyAccountPlaylist,
  queueYtLibraryReads,
  readingProgress,
  readYtLibraryOrigins,
  writeYtLibraryOrigins,
  MATCHING_PROGRESS,
  ytLibraryFavoritesSteps,
  ytLibraryPauseLogLine,
  ytLibraryDownloadsQueued,
  ytLibraryDownloadsToQueue,
  ytLibraryReadDone,
  ytLibraryReadFailed,
  ytLibraryReadLogLine,
  ytLibraryReadView,
  type ImportLibraryIndex,
  type ImportPhaseTimer,
  type LinkedSource,
  type YtLibraryBatch,
  type YtLibraryOrigins,
  type YtLibraryPauseReason,
  type YtLibraryPicker,
  type YtLibraryRead,
  playlistDownloadOrigin,
} from "@wave/core";
import { startupTurn, startupTurnEffect } from "@/lib/backgroundWork";
import { namedWork, runSteps } from "@/lib/stepped";

/** Every turn a YT Music library import takes is logged under this name (#1447). */
const named = namedWork("YT Music library import");
import { resumeLibraryReads } from "./libraryImportResume";
import { dispatchLibraryFavorites, readImportDownloadInput } from "./startupJobs";

import * as Result from "effect/Result";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";

import type { PlaylistReplacement } from "@wave/client/db/playlists";
import { makeExternalStore } from "@wave/client/externalStore";
import { persistedSetting } from "@/lib/persistedSetting";
import { currentLocalisation } from "@/localisation/localisation";
import { appLog } from "@/log/appLog";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { showError } from "@/overlay/alert";
import { askSpotifyAccount } from "@/spotify/askSpotify";
import { askYtMusic } from "@/ytmusic/askYtMusic";
import { runYtPlaylistDownloadAction } from "@/ytmusic/YtDownloads";

import { setFavorites, setFavoritesWithoutFile } from "./favorites";
import { makeImportIndexCache } from "./importIndexCache";
import { endImportProgress, showImportProgress } from "./importProgress";
import { libraryVersion } from "./LibraryScan";
import { LibraryStore } from "./LibraryStore";

import { listLibrary } from "./playlistImports";
import { cancelPlaylistImport, settlePlaylistImport, startLinkImport } from "./playlistImports";
import {
  createPlaylist,
  currentPlaylists,
  replacePlaylistSongs,
  showReplaceUndo,
  undoablePlaylists,
} from "./playlists";
import { appRuntime } from "./runtime";
import { ytLibraryBatch, ytLibraryBatchPause } from "./ytLibraryBatchStore";

const LOG_TAG = "WaveImport";

/** Which YouTube Music playlist each playlist From YT Music made came from (this phone only). */
const origins = persistedSetting<YtLibraryOrigins>({
  key: "ytLibraryOrigins",
  read: readYtLibraryOrigins,
  write: (value) => (value.size === 0 ? null : writeYtLibraryOrigins(value)),
});

/**
 * The origins of the playlists that still exist, for the picker; those of
 * playlists deleted (here or on another phone) are forgotten, once Undo
 * can't bring them back. Should the
 * playlists not read, the kept ones stand: Import checks them again.
 */
export const currentYtLibraryOrigins = async (): Promise<YtLibraryOrigins> => {
  if (origins.get().size === 0) return origins.get();
  const playlists = await currentPlaylists().catch(() => null);
  if (playlists === null) return origins.get();
  const undoable = [...undoablePlaylists()].map((id) => ({ id }));
  const kept = liveYtLibraryOrigins(origins.get(), [...playlists, ...undoable]);
  if (kept.size !== origins.get().size) origins.set(kept);
  return liveYtLibraryOrigins(kept, playlists);
};

/**
 * After a delete, or Undo of a refresh: the [deleted] playlists leave the batch at once, whatever
 * their phase, so its line counts them done. One waiting, being read or
 * matched drops its read (whose answer then goes to nothing) and its
 * progress; one whose songs were being added already ended its link import
 * (`cancelPlaylistImport`).
 */
export const dropDeletedYtLibraryReads = (deleted: readonly number[]): void => {
  const gone = new Set(deleted);
  const current = ytLibraryBatch.get();
  const kept = current.reads.flatMap((read) =>
    gone.has(read.playlistId) ? [] : [read.playlistId],
  );
  const pruned = pruneYtLibraryBatch(current, kept);
  if (pruned !== current) {
    for (const id of deleted) endImportProgress(id);
    ytLibraryBatch.set(pruned);
  }
};

/** The batch, for a playlist page's line. */
export const useYtLibraryBatch = (): YtLibraryBatch => ytLibraryBatch.useValue();

/** The playlists Try Again is reading now. */
const readingAgain = makeExternalStore<ReadonlySet<number>>(new Set());

/** Whether Try Again is reading [playlistId] now. */
export const useReadingAgain = (playlistId: number): boolean =>
  useSyncExternalStore(readingAgain.subscribe, () => readingAgain.get().has(playlistId));

/** Whether the batch is reading its playlists now. */
let reading = false;
registerTimingBackground("libraryImport", () =>
  reading || readingAgain.get().size > 0 ? "import" : null,
);
readingAgain.subscribe(timingBackgroundChanged);

/**
 * Import & Download, once [playlistId] is filled: its downloads join the
 * queue as its Download Playlist would queue them, the songs the Library
 * doesn't have, in playlist order. A playlist deleted meanwhile queues nothing.
 */
const downloadPlaylist = async (read: YtLibraryRead): Promise<void> => {
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  const preparing = LibraryStore.use((store) =>
    readImportDownloadInput(store, read.playlistId, startupTurnEffect, () =>
      isYtLibraryReadQueued(ytLibraryBatch.get(), read),
    ),
  );
  const prepared = await appRuntime.runPromise(preparing.pipe(named));
  if (prepared === null) return;
  const { detail, inLibrary } = prepared;
  runYtPlaylistDownloadAction(
    "downloadPlaylist",
    detail.items,
    inLibrary,
    playlistDownloadOrigin(detail.playlist),
  );
};

/**
 * Queues filled [read]'s downloads (`downloadPlaylist`), then lets it leave
 * the batch: until then it's kept, so Wave stopping in between still queues
 * them as the batch resumes (Core's `ytLibraryDownloadsToQueue`).
 */
const queueDownloads = async (read: YtLibraryRead): Promise<void> => {
  await downloadPlaylist(read).catch((error: unknown) => {
    const why = error instanceof Error ? error.message : String(error);
    appLog("warn", LOG_TAG, `Import of "${read.name}" couldn't queue its downloads: ${why}`);
  });
  ytLibraryBatch.set(ytLibraryDownloadsQueued(ytLibraryBatch.get(), read));
};

type SourceRead =
  | { readonly ok: true; readonly source: LinkedSource<NativeYtSong> }
  | { readonly ok: false; readonly reason: string };

/**
 * [read]'s playlist as its service gives it: a From Spotify read as the
 * signed-in Spotify account, whole (Core's `readSpotifyAccountPlaylist`),
 * any other from YouTube Music, up to the cap unless it's Liked Songs.
 */
const readSource = async (read: YtLibraryRead): Promise<SourceRead> => {
  // Each page moves its playlist's "Reading N of M", while the read is still the batch's.
  const readSoFar = (done: number, total: number | null): void => {
    if (isYtLibraryReadQueued(ytLibraryBatch.get(), read))
      showImportProgress(read.playlistId, readingProgress(read, done, total));
  };
  readSoFar(0, null);
  // A page arriving for the batch's read: whatever paused the batch is gone.
  const onPage = (done: number, total: number | null): void => {
    if (read.state === "waiting") ytLibraryBatchPause.set(null);
    readSoFar(done, total);
  };
  if (isSpotifyLibrarySource(read.source)) {
    const answer = await readSpotifyAccountPlaylist(
      read.source,
      async (request) => {
        await startupTurn("YT Music library import");
        return askSpotifyAccount((spotify) =>
          request.kind === "likedSongs"
            ? spotify.likedSongs(request.offset)
            : spotify.playlist(request.uri, request.offset),
        );
      },
      onPage,
    );
    if (!answer.ok) return answer;
    // Typed whole, not narrowed to Spotify's side, so the plan's songs are YT Music's as the app reads them.
    const source: LinkedSource<NativeYtSong> = { service: "spotify", playlist: answer.playlist };
    return { ok: true, source };
  }
  const answer = await askYtMusic((ytMusic) =>
    ytMusic.playlist(read.source, {
      uncapped: !read.capped,
      // Rows read, a video listed again included, as the source counts them.
      onPage: (playlist) => onPage(playlist.songs.length + playlist.repeats.length, null),
    }),
  );
  return Result.isSuccess(answer)
    ? { ok: true, source: { service: "ytMusic", playlist: answer.success } }
    : { ok: false, reason: answer.failure.reason };
};

/** The Library indexed for matching, shared by the playlists read while it stays as it was. */
const libraryIndex = makeImportIndexCache<ImportLibraryIndex>(() => libraryVersion.get());

/** Lists and indexes the Library on free turns, timing each as [timer]'s phase. */
const buildLibraryIndex = async (timer: ImportPhaseTimer): Promise<ImportLibraryIndex> => {
  const library = await listLibrary();
  timer.mark("listing");
  return appRuntime.runPromise(
    runSteps(importLibraryIndexSteps(library), startupTurnEffect).pipe(named),
  );
};

/** Once no import reads, the index (the whole Library's keys) goes. */
const dropIdleLibraryIndex = (): void => {
  if (!reading && readingAgain.get().size === 0) libraryIndex.clear();
};

/** When each playlist was queued this run, for its waiting time in the log. */
const queuedAt = new Map<number, number>();
/** When the batch started reading this time: a playlist queued before Wave started waited from then. */
let readingSince: number | null = null;

/**
 * Reads [read]'s playlist and gives its Wave playlist the songs, as a link
 * import does (whose line goes to the app log), starring the Library's songs
 * when it was asked to. A read whose playlist was refreshed or deleted
 * meanwhile gives its answer to nothing (Core's `isYtLibraryReadQueued`).
 * Offline, with YT Music off or signed out of Spotify, nothing changes and
 * it resolves the reason: the batch pauses there. Any other failure leaves the playlist empty, marks
 * it failed and says so in the log.
 */
const fill = async (read: YtLibraryRead): Promise<YtLibraryPauseReason | null> => {
  let reason: string;
  // Each phase's time goes to the app log once the songs are in (#759).
  const timer = importPhaseTimer(
    () => performance.now(),
    queuedAt.get(read.playlistId) ?? readingSince ?? performance.now(),
  );
  try {
    await startupTurn("YT Music library import");
    // A deletion/refresh while waiting for a turn must not send the stale source request.
    if (!isYtLibraryReadQueued(ytLibraryBatch.get(), read)) return null;
    timer.mark("waiting");
    const answer = await readSource(read);
    if (answer.ok) {
      if (!isYtLibraryReadQueued(ytLibraryBatch.get(), read)) return null;
      timer.mark("reading");
      showImportProgress(read.playlistId, MATCHING_PROGRESS);
      await startupTurn("YT Music library import");
      // Listed and indexed once for the playlists after it, while the Library stays as it was.
      let built = false;
      const index = await libraryIndex.current(() => {
        built = true;
        return buildLibraryIndex(timer);
      });
      // Another playlist's build (a Try Again read joining the batch's) times its own listing:
      // the wait for it is one phase here.
      timer.mark(built ? "indexing" : "joining");
      const plan = await appRuntime.runPromise(
        runSteps(planLinkImportWithIndexSteps(answer.source, index), startupTurnEffect).pipe(named),
      );
      if (!isYtLibraryReadQueued(ytLibraryBatch.get(), read)) return null;
      timer.mark("matching");
      // Before it leaves the batch: Wave stopped in between stars again, which changes nothing.
      const favorites = await appRuntime.runPromise(
        runSteps(ytLibraryFavoritesSteps(read, plan), startupTurnEffect).pipe(named),
      );
      await startupTurn("YT Music library import");
      if (!isYtLibraryReadQueued(ytLibraryBatch.get(), read)) return null;
      // Favoriting never downloads: the liked songs are only starred.
      const dispatched = await dispatchLibraryFavorites(favorites, {
        turn: () => startupTurn("YT Music library import"),
        current: () => isYtLibraryReadQueued(ytLibraryBatch.get(), read),
        star: async (ids) => void (await setFavorites(ids, true)),
        starWithoutFile: async (starred) => void (await setFavoritesWithoutFile(starred, true)),
      });
      if (!dispatched) return null;
      // Checked again with no wait before the link import starts: a refresh from here on
      // empties the playlist and ends that import.
      if (!isYtLibraryReadQueued(ytLibraryBatch.get(), read)) return null;
      timer.mark("starring");
      // Read: the link import, kept on its own, gives it its songs from here. Import &
      // Download's read stays, filled, until its downloads are queued.
      ytLibraryBatch.set(ytLibraryReadDone(ytLibraryBatch.get(), read));
      queuedAt.delete(read.playlistId);
      await startLinkImport(plan, { playlistId: read.playlistId, name: read.name });
      timer.mark("adding");
      appLog("info", LOG_TAG, importTimingsLogLine(read.name, plan.songs.length, timer.timings()));
      if (read.download) await queueDownloads(read);
      return null;
    }
    reason = answer.reason;
  } catch (error) {
    reason = error instanceof Error ? error.message : String(error);
  }
  const failure = ytLibraryReadFailed(ytLibraryBatch.get(), read, reason);
  if (failure.pausedBy !== null) return failure.pausedBy;
  if (isYtLibraryReadQueued(ytLibraryBatch.get(), read)) {
    appLog("warn", LOG_TAG, ytLibraryReadLogLine(read, reason));
    // Its page says "Couldn't read it online" instead.
    endImportProgress(read.playlistId);
  }
  queuedAt.delete(read.playlistId);
  ytLibraryBatch.set(failure.batch);
  return null;
};

/**
 * Drops the playlists deleted meanwhile, here or on another phone. A batch
 * that changed while the playlists were read (an Import queued one made
 * since) is left for the next turn.
 */
const prune = async (): Promise<void> => {
  const before = ytLibraryBatch.get();
  const playlists = await currentPlaylists();
  const pruned = pruneYtLibraryBatch(
    before,
    playlists.map((playlist) => playlist.id),
  );
  if (ytLibraryBatch.get() === before) ytLibraryBatch.set(pruned);
};

/**
 * Reads the waiting playlists one at a time, in order, until none is left,
 * or until a read finds Wave offline or YT Music off: the batch then waits
 * for its next turn (Wave starting again, coming back to the foreground, or
 * another Import). The playlists deleted are dropped as they are deleted here
 * (`dropDeletedYtLibraryReads`), and those deleted on another phone as it
 * starts; a read under way when its playlist goes answers nothing. First, the
 * playlists Import & Download filled before Wave stopped queue their downloads.
 */
const readBatch = async (): Promise<void> => {
  const left = ytLibraryBatch.get();
  if (reading) return;
  if (nextYtLibraryRead(left) === undefined && ytLibraryDownloadsToQueue(left).length === 0) {
    endRun();
    return;
  }
  reading = true;
  readingSince = performance.now();
  timingBackgroundChanged();
  try {
    await resumeLibraryReads({
      turn: () => startupTurn("YT Music library import"),
      batch: ytLibraryBatch.get,
      prune,
      settle: settlePlaylistImport,
      download: queueDownloads,
      fill: async (read) => {
        const pausedBy = await fill(read);
        // Read, or failed on its own: the batch got on.
        if (pausedBy === null) ytLibraryBatchPause.set(null);
        return pausedBy;
      },
      paused: (read, reason) => {
        ytLibraryBatchPause.set(reason);
        appLog("info", LOG_TAG, ytLibraryPauseLogLine(read, reason));
      },
    });
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    appLog("warn", LOG_TAG, `The YouTube Music import's batch stopped: ${why}`);
  } finally {
    reading = false;
    readingSince = null;
    dropIdleLibraryIndex();
    endRun();
  }
};

/**
 * With none of the batch's playlists waiting, its run ends (Core's
 * `endYtLibraryRun`): the line at the top of Playlists goes, and isn't
 * paused any more.
 */
const endRun = (): void => {
  const current = ytLibraryBatch.get();
  if (nextYtLibraryRead(current) !== undefined) return;
  ytLibraryBatchPause.set(null);
  const ended = endYtLibraryRun(current);
  if (ended !== current) ytLibraryBatch.set(ended);
};

/**
 * The playlist an earlier import made, emptied for a fresh copy as Replace
 * empties it. A link import still filling it would add its songs to the new
 * ones, so it ends. The songs it takes out join [replacements].
 */
const emptyPlaylist = async (
  playlistId: number,
  name: string,
  replacements: PlaylistReplacement[],
): Promise<{ readonly playlistId: number; readonly name: string }> => {
  cancelPlaylistImport(playlistId);
  const replacement = await replacePlaylistSongs(playlistId, []);
  if (replacement !== null) replacements.push(replacement);
  return { playlistId, name };
};

/**
 * Import in the From YT Music picker: makes a playlist of each ticked row
 * now, in its order, or empties the one an earlier import made, each kept in
 * the batch as it's made, then reads them in the background. Import &
 * Download ([download]) also queues each one's downloads once it's read.
 * Resolves true once the playlists exist, false when one couldn't be made and that alert has
 * closed, with one Undo for all those emptied.
 */
export const importYtLibrary = async (
  picker: YtLibraryPicker,
  { download }: { readonly download: boolean },
): Promise<boolean> => {
  const replacements: PlaylistReplacement[] = [];
  let failed: { readonly error: unknown } | null = null;
  try {
    await makeYtLibraryPlaylists(picker, download, replacements);
  } catch (error) {
    failed = { error };
  }
  // The playlists queued before one that couldn't be made are read all the same.
  void readBatch();
  if (failed !== null)
    await showError(currentLocalisation().strings.imports.couldntImportPlaylists, failed.error);
  // Once the alert is closed, so Undo's time isn't spent under it.
  showReplaceUndo(replacements, (ids) => {
    dropDeletedYtLibraryReads(ids);
    ids.forEach(cancelPlaylistImport);
  });
  return failed === null;
};

/** Makes or empties each ticked row's playlist, in order, queuing each as it's made. */
const makeYtLibraryPlaylists = async (
  picker: YtLibraryPicker,
  download: boolean,
  replacements: PlaylistReplacement[],
): Promise<void> => {
  const items = planYtLibraryImport(picker, await currentPlaylists());
  for (const item of items) {
    const made =
      item.replaces === null
        ? await createPlaylist(item.name)
        : await emptyPlaylist(item.replaces, item.name, replacements);
    // A refreshed playlist starts again from Waiting.
    endImportProgress(made.playlistId);
    queuedAt.set(made.playlistId, performance.now());
    ytLibraryBatch.set(
      queueYtLibraryReads(ytLibraryBatch.get(), [
        {
          source: item.playlistId,
          playlistId: made.playlistId,
          name: made.name,
          capped: !item.uncapped,
          favorites: item.favorites,
          download,
          expected: item.expected,
        },
      ]),
    );
    origins.set(new Map(origins.get()).set(item.playlistId, made.playlistId));
  }
};

/** Whether the batch goes on each time Wave comes back to the foreground. */
let followingForeground = false;

/**
 * Once Wave starts with all-files access: the playlists a batch hadn't read
 * when Android stopped Wave, or when it paused offline or with YT Music off,
 * are read, in the same order, and again each time Wave comes back to the
 * foreground. Safe to call repeatedly.
 */
export const resumeYtLibraryImport = (): void => {
  if (!followingForeground) {
    followingForeground = true;
    AppState.addEventListener("change", (state) => {
      if (state === "active") void readBatch();
    });
  }
  void readBatch();
};

/**
 * Try Again on [playlistId]'s page: reads it again now and fills it as the
 * batch would have; a failure leaves the line as it was.
 */
export const readYtLibraryPlaylistAgain = async (playlistId: number): Promise<void> => {
  const view = ytLibraryReadView(ytLibraryBatch.get(), playlistId);
  if (view === null || readingAgain.get().has(playlistId)) return;
  readingAgain.set(new Set([...readingAgain.get(), playlistId]));
  try {
    // Offline or with YT Music off the line stays, and the log says why.
    const pausedBy = await fill(view.read);
    if (pausedBy !== null) appLog("warn", LOG_TAG, ytLibraryReadLogLine(view.read, pausedBy));
  } finally {
    readingAgain.set(new Set([...readingAgain.get()].filter((id) => id !== playlistId)));
    dropIdleLibraryIndex();
  }
};
