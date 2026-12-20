/**
 * Library Health's Playlists section (docs/spec.md, Library Health › Playlists): Core's counts
 * of the playlists' entries (`playlistHealth`) kept in memory with every row its lists show, and
 * the buttons behind them. Counting reads the index only (`listPlaylistHealthRows`), on a free
 * turn: at startup, then once the playlists (or the songs their entries play) have been quiet
 * for a moment after a change. The page and each list draw from memory and open at once
 * (#1599). Search Again hands the entries to the background fill, Find searches another version
 * of each recording, Download is a playlist menu's Download, and Remove and Keep One take
 * entries to the playlist's Graveyard as Remove from Playlist does.
 */
import {
  downloadVideoGone,
  onlineOnlyPlaylists,
  otherVersionOf,
  playlistDownloadOrigin,
  playlistHealth,
  playlistHealthEntry,
  repeatsToRemove,
  repeatsToRemoveByPlaylist,
  tryAgainNotice,
  type OnlineOnlyPlaylist,
  type PlaylistHealth,
  type PlaylistHealthItem,
  type RepeatedGroup,
} from "@wave/core";
import { makeExternalStore } from "@wave/client/externalStore";
import * as Effect from "effect/Effect";
import { useSyncExternalStore } from "react";

import { whenFree } from "@/lib/backgroundWork";
import { appLog } from "@/log/appLog";
import { currentLocalisation } from "@/localisation/localisation";
import { showError } from "@/overlay/alert";
import { showToast } from "@/overlay/toast";
import { ytMusicEnabled } from "@/settings/ytMusic";
import { searchRecordingInTurn } from "@/ytmusic/askYtMusic";
import { journal } from "@/ytmusic/downloadJournal";
import { knownLibraryFinder } from "@/ytmusic/libraryFinder";
import { runYtPlaylistDownloadAction } from "@/ytmusic/YtDownloads";

import { playlistOpened } from "./backgroundFill";
import { answerVideos, goneVideoIds, videoGone } from "./goneVideos";
import { playlistQuery } from "./hooks";
import { onLibraryChange } from "./libraryChanges";
import { LibraryStore } from "./LibraryStore";
import { playlistsChanged, removeEntriesQuietly, removePlaylistItems } from "./playlists";
import { appRuntime } from "./runtime";
import { libraryQueryResult } from "./sharedQueries";

const TAG = "LibraryHealth";

/** A playlist entry as the section holds it, with what its lists and buttons need. */
export interface PlaylistHealthFile extends PlaylistHealthItem {
  readonly syncId: string;
  readonly playlistName: string;
  /** Its stored song as read, which Find's write checks it still holds. */
  readonly ytSong: string | null;
}

/** The count: not read yet, or read with every row the lists show. */
export type PlaylistHealthState =
  | { readonly status: "counting" }
  | {
      readonly status: "ready";
      readonly items: readonly PlaylistHealthFile[];
      readonly byId: ReadonlyMap<number, PlaylistHealthFile>;
      readonly health: PlaylistHealth;
      /** Only Play Online's rows, one per playlist. */
      readonly onlineOnly: readonly OnlineOnlyPlaylist[];
    };

/** The count as the page and its lists read it; the canvas sets it for what the snapshot lacks. */
export const playlistHealthStore = makeExternalStore<PlaylistHealthState>({ status: "counting" });

export const usePlaylistHealth = (): PlaylistHealthState =>
  useSyncExternalStore(playlistHealthStore.subscribe, playlistHealthStore.get);

/** [items] counted, with what the lists show of them, all worked out now: off the tap path. */
const stateOf = (items: readonly PlaylistHealthFile[]): PlaylistHealthState => {
  const health = playlistHealth(items);
  return {
    status: "ready",
    items,
    byId: new Map(items.map((item) => [item.id, item])),
    health,
    onlineOnly: onlineOnlyPlaylists(items, health.ids.onlineOnly),
  };
};

/** Counts [items] as the section's entries; the canvas sets what the snapshot lacks. */
export const setPlaylistHealthItems = (items: readonly PlaylistHealthFile[]): void =>
  playlistHealthStore.set(stateOf(items));

/** The section's entries with [ids], in the order given; those gone since are left out. */
export const playlistHealthFiles = (
  state: PlaylistHealthState,
  ids: readonly number[],
): PlaylistHealthFile[] =>
  state.status !== "ready" ? [] : ids.flatMap((id) => state.byId.get(id) ?? []);

const run = <A>(use: (store: LibraryStore["Service"]) => Effect.Effect<A, unknown>): Promise<A> =>
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  appRuntime.runPromise(LibraryStore.use(use));

let stale = true;
let counting: Promise<void> | null = null;
let countAgain = false;

/** Counts the playlists from the index now; one count at a time (one asked meanwhile follows). */
export const countPlaylistHealth = (): Promise<void> => {
  if (counting !== null) {
    countAgain = true;
    return counting;
  }
  counting = (async () => {
    do {
      countAgain = false;
      stale = false;
      try {
        const started = performance.now();
        const rows = await run((store) => store.listPlaylistHealthRows);
        const readMs = performance.now() - started;
        const items = rows.flatMap((row): PlaylistHealthFile[] => {
          const item = playlistHealthEntry(row);
          return item === null
            ? []
            : [{ ...item, syncId: row.syncId, playlistName: row.playlistName, ytSong: row.ytSong }];
        });
        const next = stateOf(items);
        goneVideoIds.set(
          new Set(
            items.flatMap((item) =>
              item.videoGone === true && item.song !== null ? [item.song.videoId] : [],
            ),
          ),
        );
        playlistHealthStore.set(next);
        // not UI text: the app log's timing line
        appLog(
          "info",
          TAG,
          `Counted ${items.length} playlist entries in ${Math.round(performance.now() - started)} ms: index read ${Math.round(readMs)} ms`,
        );
      } catch (error) {
        stale = true;
        appLog("warn", TAG, `Couldn't count the playlists: ${String(error)}`);
      }
    } while (countAgain);
    counting = null;
  })();
  return counting;
};

/** Playlist changes come in bursts (an import, the background fill): a count waits this long after the last. */
const QUIET_MS = 2000;
let timer: ReturnType<typeof setTimeout> | null = null;

/** Counts again once the playlists have been quiet [QUIET_MS], on a free turn. */
const countLater = (): void => {
  stale = true;
  if (timer !== null) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    whenFree(() => void countPlaylistHealth(), "playlistHealth");
  }, QUIET_MS);
};

/** The failed download jobs already looked at for a gone video, by id and generation. */
let seenFailures = new Set<string>();

/**
 * A download YouTube said is gone marks the entries holding its video. Only the journal's
 * failed jobs are remembered, so a job tried again and failing again is looked at again.
 */
const followDownloads = (): void => {
  const seen = new Set<string>();
  for (const job of journal.get()) {
    const video = downloadVideoGone(job);
    if (video === null) continue;
    const key = `${job.id}\u001f${job.generation}`;
    seen.add(key);
    if (!seenFailures.has(key)) videoGone(video);
  }
  seenFailures = seen;
};

/** The videos a mark or an unmark is being written for, so each is written once. */
const writing = new Set<string>();

/**
 * Writes what YouTube answered of [videoId] on every live entry holding it: the mark that it's
 * gone, or its removal (stamped, so it syncs); memory follows once entries changed.
 */
const writeVideoAnswer = (videoId: string, gone: boolean): void => {
  if (writing.has(videoId)) return;
  writing.add(videoId);
  run((store) => (gone ? store.markVideoGone(videoId) : store.unmarkVideoGone(videoId)))
    .then(({ changed, playlistIds }) => {
      if (changed > 0)
        goneVideoIds.update((ids) => {
          const next = new Set(ids);
          if (gone) next.add(videoId);
          else next.delete(videoId);
          return next;
        });
      if (playlistIds.length > 0) playlistsChanged(playlistIds);
    })
    .catch((error: unknown) => appLog("warn", TAG, `Couldn't mark a gone video: ${String(error)}`))
    .finally(() => writing.delete(videoId));
};

let following = false;

/**
 * Follows the playlists from startup: counts now, on a free turn, then again after the
 * playlists, or the songs their entries play, change. A download that fails on a video YouTube
 * says is gone marks its entries.
 */
export const followPlaylistHealth = (): void => {
  if (following) return;
  following = true;
  answerVideos(writeVideoAnswer);
  onLibraryChange((change) => {
    if (change.kind === "playlists" || (change.kind === "tracks" && change.scanned !== true))
      countLater();
  });
  journal.subscribe(followDownloads);
  followDownloads();
  whenFree(() => void countPlaylistHealth(), "playlistHealth");
};

/** The page opens: counts again, off the tap path, only when nothing is in memory or it's stale. */
export const ensurePlaylistHealth = (): void => {
  followPlaylistHealth();
  if (
    counting === null &&
    timer === null &&
    (stale || playlistHealthStore.get().status !== "ready")
  )
    whenFree(() => void countPlaylistHealth(), "playlistHealth");
};

/** The count without [ids]: what Remove and Keep One take out leaves the lists at once. */
const without = (ids: readonly number[]): void => {
  const state = playlistHealthStore.get();
  if (state.status !== "ready") return;
  const gone = new Set(ids);
  playlistHealthStore.set(stateOf(state.items.filter((item) => !gone.has(item.id))));
};

/** Remove on an entry: out of its playlist, to its Graveyard, with Remove from Playlist's toast and Undo. */
export const removeEntry = (id: number): void => {
  const state = playlistHealthStore.get();
  const item = state.status === "ready" ? state.byId.get(id) : undefined;
  if (item === undefined) return;
  without([id]);
  removePlaylistItems(item.playlistId, [id]).catch((error: unknown) =>
    showError(currentLocalisation().strings.library.couldntRemoveSong, error),
  );
};

/**
 * Keep One: of each song held more than once, the first entry stays and the others go to their
 * playlist's Graveyard, as Remove from Playlist does; a toast says how many went.
 */
export const keepOne = (groups: readonly RepeatedGroup[]): void => {
  const ids = repeatsToRemove(groups);
  if (ids.length === 0) return;
  without(ids);
  const text = currentLocalisation().strings;
  // Said at once, as the repeats leave the list; the writes go on off the tap.
  void showToast(text.libraryHealth.playlists.repeatsRemoved(ids.length));
  removeEntriesQuietly(repeatsToRemoveByPlaylist(groups)).catch((error: unknown) =>
    showError(text.library.couldntRemoveSong, error),
  );
};

/**
 * Search Again on entries an import couldn't find: each is unsearched again, and the background
 * fill searches its playlist next, settling each as it settles any.
 */
export const searchEntriesAgain = (ids: readonly number[]): void => {
  if (ids.length === 0 || !ytMusicEnabled()) return;
  run((store) => store.searchEntriesAgain(ids))
    .then(({ playlistIds }) => {
      if (playlistIds.length === 0) return;
      for (const playlistId of playlistIds) playlistOpened(playlistId, true);
      playlistsChanged(playlistIds);
    })
    .catch((error: unknown) =>
      showError(currentLocalisation().strings.library.unavailable.couldntSave, error),
    );
};

let finding = false;

/**
 * Find on entries whose video left YouTube: one recording search each, in the shared allowance
 * with Try Again's priority, whose first result that is the same recording and another video
 * takes the entry's place (Core's `otherVersionOf`). A notice says how many were found.
 */
export const findOtherVersions = (ids: readonly number[]): void => {
  const items = playlistHealthFiles(playlistHealthStore.get(), ids).filter(
    (item) => item.song !== null && item.ytSong !== null,
  );
  if (items.length === 0 || finding || !ytMusicEnabled()) return;
  finding = true;
  void (async () => {
    let found = 0;
    let failed = 0;
    const playlistIds = new Set<number>();
    try {
      for (const item of items) {
        if (item.song === null || item.ytSong === null) continue;
        const answer = await searchRecordingInTurn("tryAgain", item.song);
        const other = otherVersionOf(item.song, answer ?? { ok: false, reason: "failed" });
        if (other.kind === "failed") {
          failed += 1;
          continue;
        }
        if (other.kind === "notFound") continue;
        const { ytSong } = item;
        const written = await run((store) => store.replaceGoneEntry(item.id, ytSong, other.song));
        found += written.changed;
        for (const playlistId of written.playlistIds) playlistIds.add(playlistId);
      }
      void showToast(
        tryAgainNotice({ searched: items.length, found, failed }, currentLocalisation().language),
      );
    } catch (error) {
      void showError(currentLocalisation().strings.library.unavailable.couldntSave, error);
    } finally {
      finding = false;
      if (playlistIds.size > 0) playlistsChanged([...playlistIds]);
    }
  })();
};

/**
 * Download on playlists' entries that play only online: each playlist's Download, as its menu
 * runs it (its YT Music and unsearched entries, grouped under the playlist).
 */
export const downloadPlaylists = (playlistIds: readonly number[]): void => {
  void (async () => {
    for (const playlistId of playlistIds) {
      const detail = await libraryQueryResult(playlistQuery(playlistId));
      if (detail == null) continue;
      const find = knownLibraryFinder();
      runYtPlaylistDownloadAction(
        "downloadPlaylist",
        detail.items,
        (song) => find === null || find(song) !== null,
        playlistDownloadOrigin({ id: detail.playlist.id, name: detail.playlist.name }),
      );
    }
  })().catch((error: unknown) =>
    appLog("warn", TAG, `Couldn't download the playlists' songs: ${String(error)}`),
  );
};
