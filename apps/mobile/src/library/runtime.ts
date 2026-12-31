import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import { AppState } from "react-native";

import { freeTurn, freeTurnEffect, namedAsyncWork, whenFree } from "@/lib/backgroundWork";
import { namedWork, runSteps } from "@/lib/stepped";
import { appLog } from "@/log/appLog";
import * as MagicQueue from "@/playback/MagicQueue";
import * as PlaybackPersistence from "@/playback/PlaybackPersistence";
import * as PlayHistory from "@/playback/PlayHistory";
import * as TasteProfile from "@/playback/TasteProfile";
import * as Player from "@/playback/Player";
import * as Queue from "@/playback/Queue";
import * as Spotify from "@/spotify/Spotify";
import * as Stats from "@/stats/Stats";
import * as YtMusic from "@/ytmusic/YtMusic";
import * as WaveSync from "@/sync/WaveSync";
import { skipVoiceNotes, storeSkipVoiceNotes } from "@/settings/skipVoiceNotes";

import {
  chooseExcludedFolder,
  chooseFolder,
  excludeFolder,
  includeFolder,
  removeFolder,
  runFolderScan,
  runRescan,
  scanState,
  type ExclusionChoice,
  type FolderChoice,
} from "./LibraryScan";
import { clearArtistPhotos, downloadArtistPhotos, loadArtistPhotos } from "./artistPhotos";
import { publishLibraryChange } from "./libraryChanges";
import * as LibraryStore from "./LibraryStore";
import * as NativeScanner from "./NativeScanner";
import { PhoneGenres, phoneGenres } from "./phoneGenres";
import { lazyService } from "@/lib/lazyService";

/** Every app service, built once and shared by the whole app. */
const services = Layer.mergeAll(
  NativeScanner.layer,
  // The Magic Queue reads YouTube Music's radios.
  YtMusic.layer,
  // The queue reads play counts for Smart Shuffle, and artists, genres and albums for Even Shuffle.
  Queue.layer.pipe(Layer.provideMerge(Player.layer)),
).pipe(Layer.provideMerge(LibraryStore.layer));

export const appLayer = Layer.mergeAll(
  PlaybackPersistence.layer,
  PlayHistory.layer,
  MagicQueue.layer,
  TasteProfile.layer,
  Stats.layer,
  WaveSync.layer,
  // Settings › Accounts, From Spotify and sharing on Spotify.
  Spotify.layer,
  // Genres for songs without one, once "Fix songs online" is on (#2105).
  lazyService(PhoneGenres, () =>
    Effect.map(LibraryStore.LibraryStore, (store) => phoneGenres(store.startGenres)),
  ),
).pipe(Layer.provideMerge(services));

export const appRuntime = ManagedRuntime.make(appLayer);

/** The first Home cards need cached portraits even without a folder scan. */
export const restoreArtistPhotos = () => {
  void appRuntime.runPromiseExit(loadArtistPhotos);
};

/** Links the playlist entries no song has yet, in slices on free turns. */
const linkPlaylistItems = (store: LibraryStore.LibraryStore["Service"]) =>
  store.playlistItemSongsSteps.pipe(
    Effect.flatMap((steps) => runSteps(steps, freeTurnEffect)),
    namedWork("link playlist songs"),
    Effect.map((changed) => {
      if (changed) publishLibraryChange({ kind: "playlists" });
    }),
  );

/**
 * The Library's startup upkeep (`LibraryStore.startupUpkeep`): a startup job once the first
 * screen settles, named in the JS block log. A failure is logged; the next start tries again.
 */
export const runLibraryUpkeep = (): void =>
  void namedAsyncWork("Library upkeep", () =>
    appRuntime.runPromiseExit(
      Effect.flatMap(LibraryStore.LibraryStore, (store) =>
        Effect.andThen(
          store.startupUpkeep,
          Effect.andThen(
            store.keyFollowArtists(() => freeTurn("follow keys")),
            Effect.andThen(
              store.keyPlaylistMatchTitles(() => freeTurn("match titles")),
              linkPlaylistItems(store),
            ),
          ),
        ),
      ),
    ),
  ).then((exit) => {
    if (Exit.isFailure(exit))
      appLog("warn", "library", `Library upkeep failed: ${Cause.pretty(exit.cause)}`);
  });

let optimizeOnLeave: { remove: () => void } | null = null;

const optimize = (when: "opened" | "leaving"): void =>
  void appRuntime.runPromiseExit(
    Effect.flatMap(LibraryStore.LibraryStore, (store) => store.optimize(when)),
  );

/**
 * Lets SQLite gather the planner statistics it lacks, then refresh the ones each session's reads
 * made stale, whenever Wave goes to the background. The first run checks every table: on the
 * JS thread it held a 3,000-song Library's Home for 157 ms, so it waits for Wave to leave the
 * screen (#1434), or runs now with none shown. Statistics only guide the planner: a failed or
 * later run leaves every read as it was.
 */
export const optimizeLibraryDatabase = (): void => {
  let checked = false;
  const run = () => {
    optimize(checked ? "leaving" : "opened");
    checked = true;
  };
  if (AppState.currentState === "background") run();
  optimizeOnLeave ??= AppState.addEventListener("change", (state) => {
    if (state === "background") run();
  });
};

export type AppServices =
  LibraryStore.LibraryStore | NativeScanner.NativeScanner | Player.Player | Queue.Queue;

/** The scan running now, so a second request (pull to refresh) waits for it instead. */
let currentScan: Promise<void> | null = null;
let lastScanStartedAt = 0;

/** The scan running now, or null: an import waits for it before reading the Library (`libraryOnceScanned`). */
export const runningScan = (): Promise<void> | null => currentScan;

const startScan = (scan: Effect.Effect<unknown, never, AppServices>): Promise<void> => {
  if (currentScan !== null) return currentScan;
  lastScanStartedAt = Date.now();
  currentScan = appRuntime.runPromiseExit(scan).then((exit) => {
    currentScan = null;
    // New artists may have arrived; looking them up waits for the scan so it never competes with it.
    startArtistPhotoDownloads();
    // Scan failures are reported by the scan itself; this catches the services failing to start.
    if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
      const error = Cause.squash(exit.cause);
      scanState.set({
        status: "failed",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  });
  return currentScan;
};

/**
 * Runs [scan] once no other scan is running. Folder changes use this: the scan
 * running now (say, the rescan on returning from the folder picker) started
 * before the change and wouldn't include it.
 */
const startScanAfterCurrent = (scan: Effect.Effect<unknown, never, AppServices>): Promise<void> =>
  currentScan === null ? startScan(scan) : currentScan.then(() => startScanAfterCurrent(scan));

/** Coming back to Wave after this long rescans, so files copied meanwhile show up. */
const RESCAN_ON_RETURN_AFTER_MS = 60_000;
let rescanOnReturn: { remove: () => void } | null = null;

/** Rescans every music folder: incrementally, so only new, changed and removed files cost time. */
export const startRescan = (): Promise<void> => startScan(runRescan);

/**
 * Scans the library on launch (in full the first time, incrementally after)
 * and again whenever Wave comes back to the foreground a while later.
 * Safe to call repeatedly. Resolves once the launch scan is through.
 */
export const startInitialScan = (): Promise<void> => {
  const launchScan = startRescan();
  rescanOnReturn ??= AppState.addEventListener("change", (state) => {
    if (state === "active" && Date.now() - lastScanStartedAt >= RESCAN_ON_RETURN_AFTER_MS) {
      // Its first read (every indexed file) waits until the owner's first tap back is through.
      whenFree(() => void startRescan(), "rescan");
    }
  });
  return launchScan;
};

/** Opens the folder picker and, when a new folder is added, starts scanning it. */
export const chooseMusicFolder = async (): Promise<FolderChoice> => {
  const choice = await appRuntime.runPromise(chooseFolder);
  if (choice.kind === "added") void startScanAfterCurrent(runFolderScan(choice.path));
  return choice;
};

export const removeMusicFolder = (path: string): Promise<void> =>
  appRuntime.runPromise(removeFolder(path));

/**
 * Excludes the folder [path], or one picked with the folder picker, and rescans to drop its songs.
 */
export const excludeMusicFolder = async (path?: string): Promise<ExclusionChoice> => {
  const choice = await appRuntime.runPromise(
    path === undefined ? chooseExcludedFolder : excludeFolder(path),
  );
  if (choice.kind === "added") void startScanAfterCurrent(runRescan);
  return choice;
};

/**
 * Turns Skip voice notes and recordings [on] or off, then rescans: on, the
 * voice notes and recordings indexed leave the Library; off, they come back.
 */
export const setSkipVoiceNotes = (on: boolean): void => {
  if (on === skipVoiceNotes()) return;
  storeSkipVoiceNotes(on);
  void startScanAfterCurrent(runRescan);
};

/** Stops excluding a folder and rescans to bring its songs back. */
export const includeMusicFolder = async (path: string): Promise<void> => {
  await appRuntime.runPromise(includeFolder(path));
  void startScanAfterCurrent(runRescan);
};

/** The artist photo lookups running now, so they can be stopped. */
let photoDownloads: AbortController | null = null;
/** Asked to start while running: run once more when the current run ends. */
let photosAgain = false;

/**
 * Downloads the photos of artists that are due, in the background (see
 * `downloadArtistPhotos`); does nothing when Settings turned downloads off.
 * Safe to call repeatedly.
 */
export const startArtistPhotoDownloads = (): void => {
  if (photoDownloads !== null) {
    photosAgain = true;
    return;
  }
  const controller = new AbortController();
  photoDownloads = controller;
  void appRuntime.runPromiseExit(downloadArtistPhotos, { signal: controller.signal }).then(() => {
    if (photoDownloads !== controller) return;
    photoDownloads = null;
    if (photosAgain) {
      photosAgain = false;
      startArtistPhotoDownloads();
    }
  });
};

/** Stops every artist photo request at once (Settings turned downloads off). */
export const stopArtistPhotoDownloads = (): void => {
  photosAgain = false;
  photoDownloads?.abort();
  photoDownloads = null;
};

/** Deletes every downloaded artist photo; they're downloaded again later while downloads are on. */
export const clearArtistPhotoCache = (): Promise<void> => {
  stopArtistPhotoDownloads();
  return appRuntime.runPromise(clearArtistPhotos);
};
