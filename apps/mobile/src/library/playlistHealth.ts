/**
 * Library Health's Playlists section (docs/spec.md, Library Health › Playlists): Core's counts
 * of the playlists' entries (`playlistHealth`) kept in memory, a part per playlist, with every
 * row its lists show, and the buttons behind them. Counting reads the index only
 * (`countPlaylists`), on a free turn and in slices: every playlist the first time Settings, its
 * Library page or the page itself opens, then, once the playlists (or the songs their entries
 * play) have been quiet for a moment after a change, only the playlists it changed (#2701).
 * Until then only the videos marked gone are read, from startup, for the player. The page and
 * each list draw from memory and open at once (#1599). Search Again hands the entries to the background fill, Find searches another version
 * of each recording, Download is a playlist menu's Download, and Remove and Keep One take
 * entries to the playlist's Graveyard as Remove from Playlist does.
 */
import {
  downloadVideoGone,
  joinPlaylistHealth,
  otherVersionOf,
  playlistDownloadOrigin,
  repeatsToRemove,
  repeatsToRemoveByPlaylist,
  tryAgainNotice,
  type OnlineOnlyPlaylist,
  type PlaylistHealth,
  type RepeatedGroup,
} from "@wave/core";
import {
  playlistHealthPart,
  type PlaylistHealthFile,
  type PlaylistHealthPart,
} from "@wave/client/db/playlistHealth";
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

/** The count: not read yet, or read with every row the lists show. */
export type PlaylistHealthState =
  | { readonly status: "counting" }
  | {
      readonly status: "ready";
      /** Each playlist counted, in order. */
      readonly parts: readonly PlaylistHealthPart[];
      readonly items: readonly PlaylistHealthFile[];
      readonly byId: Pick<ReadonlyMap<number, PlaylistHealthFile>, "get">;
      readonly health: PlaylistHealth;
      /** Only Play Online's rows, one per playlist. */
      readonly onlineOnly: readonly OnlineOnlyPlaylist[];
    };

/** The count as the page and its lists read it; the canvas sets it for what the snapshot lacks. */
export const playlistHealthStore = makeExternalStore<PlaylistHealthState>({ status: "counting" });

export const usePlaylistHealth = (): PlaylistHealthState =>
  useSyncExternalStore(playlistHealthStore.subscribe, playlistHealthStore.get);

/** The count of [parts], one per playlist, joined from what each already counted. */
const stateOf = (parts: readonly PlaylistHealthPart[]): PlaylistHealthState => ({
  status: "ready",
  parts,
  items: parts.flatMap((part) => part.items),
  byId: {
    get: (id) => {
      for (const part of parts) {
        const item = part.byId.get(id);
        if (item !== undefined) return item;
      }
      return undefined;
    },
  },
  health: joinPlaylistHealth(parts.map((part) => part.health)),
  onlineOnly: parts.flatMap((part) => part.onlineOnly),
});

/** Counts [items] as the section's entries; the canvas sets what the snapshot lacks. */
export const setPlaylistHealthItems = (items: readonly PlaylistHealthFile[]): void => {
  const ids = [...new Set(items.map((item) => item.playlistId))];
  playlistHealthStore.set(
    stateOf(
      ids.map((id) =>
        playlistHealthPart(
          id,
          items.filter((item) => item.playlistId === id),
        ),
      ),
    ),
  );
};

/** The section's entries with [ids], in the order given; those gone since are left out. */
export const playlistHealthFiles = (
  state: PlaylistHealthState,
  ids: readonly number[],
): PlaylistHealthFile[] =>
  state.status !== "ready" ? [] : ids.flatMap((id) => state.byId.get(id) ?? []);

const run = <A>(use: (store: LibraryStore["Service"]) => Effect.Effect<A, unknown>): Promise<A> =>
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  appRuntime.runPromise(LibraryStore.use(use));

/** A playlist as last read: what tells it changed since, and its videos marked gone. */
interface SeenPlaylist {
  readonly name: string;
  readonly revision: number;
  readonly gone: readonly string[];
}

/** Whether something asked for the counts; before that, only the videos marked gone are read. */
let needed = false;
const seen = new Map<number, SeenPlaylist>();
/** The Library songs edited since the last count, or whether any may have been. */
const editedTracks = new Set<number>();
let anyTrackEdited = false;
let stale = true;
let counting: Promise<void> | null = null;
let countAgain = false;

/** Reads again the playlists that changed since they were last read, and only those. */
const countChanged = async (): Promise<void> => {
  const started = performance.now();
  const counts = needed;
  const marks = await run((store) => store.playlistCountMarks);
  const tracks = anyTrackEdited ? null : [...editedTracks];
  anyTrackEdited = false;
  editedTracks.clear();
  try {
    // A song's edit shows in its playlists' rows. While nothing is counted, there are none.
    const holding = new Set(
      counts && seen.size > 0 && (tracks === null || tracks.length > 0)
        ? await run((store) => store.playlistsHolding(tracks))
        : [],
    );
    const changed = marks.filter(({ id, name, revision }) => {
      const was = seen.get(id);
      return was?.revision !== revision || was.name !== name || holding.has(id);
    });
    const ids = changed.map((mark) => mark.id);
    const parts = await run((store) => store.countPlaylists(ids, { marked: !counts }));
    // The counts were asked for meanwhile: the count that follows reads every playlist.
    if (counts !== needed) return;
    const read = new Map(parts.map((part) => [part.playlistId, part]));
    for (const { id, name, revision } of changed)
      seen.set(id, {
        name,
        revision,
        gone: (read.get(id)?.items ?? []).flatMap((item) =>
          item.videoGone === true && item.song !== null ? [item.song.videoId] : [],
        ),
      });
    const live = new Set(marks.map((mark) => mark.id));
    for (const id of seen.keys()) if (!live.has(id)) seen.delete(id);
    goneVideoIds.set(new Set([...seen.values()].flatMap((playlist) => playlist.gone)));
    if (!counts) return;
    const state = playlistHealthStore.get();
    const reread = new Set(ids);
    const kept =
      state.status === "ready"
        ? state.parts.filter((part) => live.has(part.playlistId) && !reread.has(part.playlistId))
        : [];
    if (state.status === "ready" && ids.length === 0 && kept.length === state.parts.length) return;
    playlistHealthStore.set(
      stateOf([...kept, ...parts].sort((a, b) => a.playlistId - b.playlistId)),
    );
    // not UI text: the app log's timing line
    appLog(
      "info",
      TAG,
      `Counted ${parts.reduce((sum, part) => sum + part.items.length, 0)} entries of ${ids.length} of ${marks.length} playlists in ${Math.round(performance.now() - started)} ms`,
    );
  } catch (error) {
    if (tracks === null) anyTrackEdited = true;
    else for (const id of tracks) editedTracks.add(id);
    throw error;
  }
};

/** Counts what changed now; one count at a time (one asked meanwhile follows). */
const count = (): Promise<void> => {
  if (counting !== null) {
    countAgain = true;
    return counting;
  }
  counting = (async () => {
    do {
      countAgain = false;
      stale = false;
      try {
        await countChanged();
      } catch (error) {
        stale = true;
        appLog("warn", TAG, `Couldn't count the playlists: ${String(error)}`);
      }
    } while (countAgain);
    counting = null;
  })();
  return counting;
};

/** From now on the counts are kept; the first time, every playlist is still to count. */
const need = (): void => {
  if (needed) return;
  needed = true;
  stale = true;
  seen.clear();
  if (counting !== null) countAgain = true;
};

/** Counts the playlists from the index now, all of them the first time. */
export const countPlaylistHealth = (): Promise<void> => {
  need();
  return count();
};

/** Playlist changes come in bursts (an import, the background fill): a count waits this long after the last. */
const QUIET_MS = 2000;
let timer: ReturnType<typeof setTimeout> | null = null;

/** Counts what changed once the playlists have been quiet [QUIET_MS], on a free turn. */
const countLater = (): void => {
  stale = true;
  if (timer !== null) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    whenFree(() => void count(), "playlistHealth");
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
 * Follows the playlists from startup: reads the videos marked gone now, on a free turn, then
 * what changed after the playlists, or the songs their entries play, change. A download that
 * fails on a video YouTube says is gone marks its entries.
 */
export const followPlaylistHealth = (): void => {
  if (following) return;
  following = true;
  answerVideos(writeVideoAnswer);
  onLibraryChange((change) => {
    if (change.kind === "playlists") countLater();
    else if (change.kind === "tracks" && needed) {
      if (change.ids === undefined) anyTrackEdited = true;
      else for (const id of change.ids) editedTracks.add(id);
      countLater();
    }
  });
  journal.subscribe(followDownloads);
  followDownloads();
  whenFree(() => void count(), "playlistHealth");
};

/**
 * Settings, Settings › Library or the page opens: counts every playlist the first time, at once, then only
 * when the count in memory is stale; off the tap path.
 */
export const ensurePlaylistHealth = (): void => {
  followPlaylistHealth();
  need();
  if (counting !== null || !stale) return;
  if (timer !== null) {
    // Changed a moment ago: the count waits for quiet, unless there is nothing to show yet.
    if (playlistHealthStore.get().status === "ready") return;
    clearTimeout(timer);
    timer = null;
  }
  whenFree(() => void count(), "playlistHealth");
};

/** The count without [ids]: what Remove and Keep One take out leaves the lists at once. */
const without = (ids: readonly number[]): void => {
  const state = playlistHealthStore.get();
  if (state.status !== "ready") return;
  const gone = new Set(ids);
  playlistHealthStore.set(
    stateOf(
      state.parts.flatMap((part) => {
        const items = part.items.filter((item) => !gone.has(item.id));
        if (items.length === part.items.length) return [part];
        return items.length === 0 ? [] : [playlistHealthPart(part.playlistId, items)];
      }),
    ),
  );
};

/**
 * A Remove or a Keep One failed: the entries `without` hid are still in [playlistIds], whose
 * revision never moved, so they are counted again.
 */
const removalFailed = (playlistIds: readonly number[], error: unknown): void => {
  for (const id of playlistIds) seen.delete(id);
  whenFree(() => void count(), "playlistHealth");
  void showError(currentLocalisation().strings.library.couldntRemoveSong, error);
};

/** Remove on an entry: out of its playlist, to its Graveyard, with Remove from Playlist's toast and Undo. */
export const removeEntry = (id: number): void => {
  const state = playlistHealthStore.get();
  const item = state.status === "ready" ? state.byId.get(id) : undefined;
  if (item === undefined) return;
  without([id]);
  removePlaylistItems(item.playlistId, [id]).catch((error: unknown) =>
    removalFailed([item.playlistId], error),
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
  const removals = repeatsToRemoveByPlaylist(groups);
  removeEntriesQuietly(removals).catch((error: unknown) =>
    removalFailed(
      removals.map((removal) => removal.playlistId),
      error,
    ),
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
