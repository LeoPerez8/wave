/**
 * Library health (Settings › Library): Core's counts (`libraryHealth`) kept ready, the Leave
 * as is marks, and the page's own state around the Fix Songs run it starts. The count reads
 * the index only (no network); it is redone after a scan, a download or a Fix Songs run, and
 * read from memory otherwise, so the page opens at once.
 */
import {
  HEALTH_PROBLEMS,
  bestCopy,
  formatStorageSize,
  freedBytes,
  healthFixIds,
  healthMark,
  inferredTrackVideoType,
  isMusicVideo,
  libraryHealth,
  liveHealthMarks,
  playlistHealth,
  playlistHealthEntry,
  repeatsToRemove,
  type EntrySwap,
  type PlaylistHealth,
  type PlaylistHealthItem,
  type RepeatedGroup,
  type DuplicateChoice,
  type DuplicateCopy,
  type HealthProblem,
  type HealthSong,
  type LibraryHealth,
} from "@wave/core";
import * as Effect from "effect/Effect";
import { useSyncExternalStore } from "react";
import type { AlbumRow } from "@wave/client";

import { makeExternalStore } from "@wave/client/externalStore";
import { persistedSetting } from "@/lib/persistedSetting";
import { currentLocalisation } from "@/localisation/localisation";
import { showToast } from "@/overlay/toast";
import { connectivityNow, subscribeConnectivity } from "@/native/waveNative";

import { fixSongs, fixSongsRun } from "./findLyricsAndGenre";
import { LibraryStore } from "./LibraryStore";
import { appRuntime } from "./runtime";

/** A Library file as the page holds it: Core's view plus what its lists show. */
export interface HealthFile extends HealthSong {
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly bitrateKbps: number | null;
  readonly sizeBytes: number;
}

/** The count: not read yet, or read with the files it came from. */
export type HealthCountState =
  | { readonly status: "counting"; readonly total: number | null }
  | {
      readonly status: "ready";
      readonly files: readonly HealthFile[];
      readonly health: LibraryHealth;
    };

const countState = makeExternalStore<HealthCountState>({ status: "counting", total: null });

/** The count as the page reads it; the canvas sets it for states the snapshot lacks. */
export const healthCountStore = countState;

/** Leave as is (`healthMark`), kept on the phone; the account sync keys them by recording. */
const marks = persistedSetting<ReadonlySet<string>>({
  key: "health.ignored",
  read: (stored) => {
    try {
      const list: unknown = JSON.parse(stored ?? "[]");
      return new Set(Array.isArray(list) ? list.filter((m) => typeof m === "string") : []);
    } catch {
      return new Set();
    }
  },
  write: (value) => (value.size === 0 ? null : JSON.stringify([...value])),
});

/**
 * The page's state around the run it starts: the problems that run is on, those a finished
 * run looked up (what's left wasn't found), the problem whose run stopped after failures in a
 * row, and the phone's network (null: follow it).
 */
export interface HealthView {
  readonly runProblems: readonly HealthProblem[];
  readonly lookedUp: readonly HealthProblem[];
  readonly stopped: HealthProblem | null;
  readonly online: boolean | null;
  /** Per duplicate group (its first id), the copy a tap on Goes chose to keep. */
  readonly kept: ReadonlyMap<number, number>;
}

export const healthView = makeExternalStore<HealthView>({
  runProblems: [],
  lookedUp: [],
  stopped: null,
  online: null,
  kept: new Map(),
});

export const useHealthView = (): HealthView =>
  useSyncExternalStore(healthView.subscribe, healthView.get);

export const useHealthCount = (): HealthCountState =>
  useSyncExternalStore(countState.subscribe, countState.get);

const connectivity = (): boolean => connectivityNow()?.online ?? true;

/** Whether the phone is online, as the page sees it. */
export const useHealthOnline = (): boolean => {
  const phone = useSyncExternalStore(subscribeConnectivity, connectivity);
  const view = useHealthView();
  return view.online ?? phone;
};

/**
 * A Library file that is a music video (its recorded or inferred kind) gets `originalFound`
 * once the background search found its original ([videoOriginals]): Music Videos counts only
 * those, so the page never offers a swap it can't make.
 */
const withOriginals = (files: readonly HealthFile[]): HealthFile[] => {
  const found = videoOriginals.get();
  return files.map((file) => {
    const video = isMusicVideo(
      inferredTrackVideoType({ videoType: null, albumless: file.albumless ?? null }),
    );
    const originalFound = video && found.has(file.id);
    return file.originalFound === originalFound ? file : { ...file, originalFound };
  });
};

const recount = (read: readonly HealthFile[]): void => {
  const files = withOriginals(read);
  const live = liveHealthMarks(files, marks.get());
  if (live.size !== marks.get().size) marks.set(live);
  countState.set({ status: "ready", files, health: libraryHealth(files, live) });
};

/** Counts the Library from the index; the page shows the count in place once it's read. */
export const countLibraryHealth = async (): Promise<void> => {
  void countPlaylistHealth();
  const files = await appRuntime.runPromise(
    Effect.gen(function* () {
      return yield* (yield* LibraryStore).listLibraryHealthSongs;
    }),
  );
  recount(files);
};

/** Counts once, the first time the page or Settings › Library's row asks. */
let counted: Promise<void> | null = null;
export const ensureLibraryHealth = (): Promise<void> => {
  counted ??= countLibraryHealth().catch(() => {
    counted = null;
  });
  return counted;
};

/** The current count's files with [ids], in the count's order. */
export const healthFiles = (ids: readonly number[]): HealthFile[] => {
  const state = countState.get();
  if (state.status !== "ready") return [];
  const wanted = new Set(ids);
  return state.files.filter((file) => wanted.has(file.id));
};

const setMarks = (change: (current: Set<string>) => void): void => {
  const next = new Set(marks.get());
  change(next);
  marks.set(next);
  const state = countState.get();
  if (state.status === "ready") recount(state.files);
};

/** Leave as is: [ids] stop counting for [problem], their files untouched. */
export const leaveAsIs = (problem: HealthProblem, ids: readonly number[]): void =>
  setMarks((next) => {
    for (const file of healthFiles(ids)) next.add(healthMark(problem, file));
  });

/** Undo: every problem [id] was left as is for counts again. */
export const undoLeaveAsIs = (id: number): void =>
  setMarks((next) => {
    const [file] = healthFiles([id]);
    if (file === undefined) return;
    for (const problem of HEALTH_PROBLEMS) next.delete(healthMark(problem, file));
  });

/** The songs left as they are, with the problems each was left for. */
export const leftAsIs = (health: LibraryHealth): Map<number, HealthProblem[]> => {
  const left = new Map<number, HealthProblem[]>();
  for (const problem of HEALTH_PROBLEMS)
    for (const id of health.counts[problem].left) left.set(id, [...(left.get(id) ?? []), problem]);
  return left;
};

/**
 * Fix: one Fix Songs run on [problems]' songs (joining a run going on, as Fix Song does). The
 * page follows it, and its rows say Not found for what's left once it ends.
 */
export const fixFromHealth = (problems: readonly HealthProblem[]): void => {
  const state = countState.get();
  if (state.status !== "ready") return;
  const ids = healthFixIds(state.health, problems);
  healthView.update((view) => ({
    ...view,
    runProblems: [...new Set([...view.runProblems, ...problems])],
    stopped: problems.includes(view.stopped as HealthProblem) ? null : view.stopped,
  }));
  void fixSongs(healthFiles(ids)).finally(() => {
    healthView.update((view) => ({
      ...view,
      lookedUp: [...new Set([...view.lookedUp, ...view.runProblems])],
      runProblems: [],
    }));
    void countLibraryHealth();
  });
};

/** A duplicate copy as its row shows it. */
export interface HealthCopy extends DuplicateCopy {
  readonly playlistNames: readonly string[];
}

/** Each duplicate group's copies with their plays, star and playlists, and the copy that stays. */
export const readDuplicateChoices = async (
  health: LibraryHealth,
  kept: ReadonlyMap<number, number>,
): Promise<
  {
    readonly title: string;
    readonly artist: string;
    readonly album: string;
    readonly choice: DuplicateChoice<HealthCopy>;
  }[]
> => {
  const ids = health.duplicates.flatMap((group) => group.ids);
  const details = await appRuntime.runPromise(
    Effect.gen(function* () {
      return yield* (yield* LibraryStore).duplicateCopyDetails(ids);
    }),
  );
  const byId = new Map(details.map((detail) => [detail.id, detail]));
  const files = new Map(healthFiles(ids).map((file) => [file.id, file]));
  return health.duplicates.flatMap((group) => {
    const copies = group.ids.flatMap((id): HealthCopy[] => {
      const file = files.get(id);
      const detail = byId.get(id);
      if (file === undefined) return [];
      return [
        {
          id,
          path: file.path,
          bitrateKbps: file.bitrateKbps,
          sizeBytes: file.sizeBytes,
          plays: detail?.plays ?? 0,
          favorite: detail?.favorite ?? false,
          playlists: detail?.playlists.map((p) => p.id) ?? [],
          playlistNames: detail?.playlists.map((p) => p.name) ?? [],
        },
      ];
    });
    const first = files.get(group.ids[0] ?? -1);
    if (copies.length < 2 || first === undefined) return [];
    return [
      {
        title: first.title,
        artist: first.artist,
        album: first.album,
        choice: bestCopy(copies, kept.get(Math.min(...group.ids))),
      },
    ];
  });
};

/** A tap on Goes: that copy stays in its group instead. */
export const keepCopy = (groupFirstId: number, id: number): void =>
  healthView.update((view) => ({ ...view, kept: new Map(view.kept).set(groupFirstId, id) }));

/** The Fix Songs run's progress, for the page's header line. */
export { fixSongsRun };

/**
 * Asks Android to move [paths] to the trash, with the system's own confirmation
 * (`MediaStore.createTrashRequest`, the path Remove from Library takes): true when allowed.
 * The native request is a ticket of its own; this proposal answers at the edge, so the canvas
 * shows both outcomes (`trashAnswer`).
 */
export const trashAnswer = { allow: true };
const askToTrash = async (_paths: readonly string[]): Promise<boolean> => trashAnswer.allow;

/**
 * Resolves [choices]: each copy that goes hands its plays, star and playlists to the copy that
 * stays (Core's `DuplicateMerge`), then Android is asked to trash the files. Denied, the merge
 * is undone and nothing goes. Says how it went in a toast.
 */
export const resolveDuplicates = async (
  choices: readonly DuplicateChoice<HealthCopy>[],
): Promise<void> => {
  const { libraryHealth: copy } = currentLocalisation().strings;
  const paths = choices.flatMap((choice) => choice.drop.map((d) => d.copy.path));
  if (!(await askToTrash(paths))) {
    void showToast(copy.nothingDeleted);
    return;
  }
  const gone = new Set(choices.flatMap((choice) => choice.drop.map((d) => d.copy.id)));
  const state = countState.get();
  if (state.status === "ready") {
    const files = state.files.filter((file) => !gone.has(file.id));
    countState.set({ status: "ready", files, health: libraryHealth(files, marks.get()) });
  }
  const { language } = currentLocalisation();
  void showToast(copy.resolved(choices.length, formatStorageSize(freedBytes(choices), language)));
};

/** The albums No Cover lists, by id (Library › Albums' rows: their menu is the usual one). */
export const readHealthAlbums = (ids: readonly number[]): Promise<readonly AlbumRow[]> =>
  appRuntime.runPromise(
    Effect.gen(function* () {
      return yield* (yield* LibraryStore).albumsByIds(ids);
    }),
  );

/**
 * The run as the rows show it: the first of its problems with songs left is Fixing…, the rest
 * Queued; null with no run going on.
 */
export const healthRun = (
  view: HealthView,
  health: LibraryHealth | null,
  running: boolean,
): { readonly fixing: HealthProblem[]; readonly queued: HealthProblem[] } | null => {
  if (!running || view.runProblems.length === 0) return null;
  const left = view.runProblems.filter(
    (problem) => health === null || health.counts[problem].ids.length > 0,
  );
  return { fixing: left.slice(0, 1), queued: left.slice(1) };
};

// ---------------------------------------------------------------------------
// Music Videos: Library files that are a music video, swapped for the original by hand

/** An original the background search found for a Library video: its length. */
export interface FoundOriginal {
  readonly durationMs: number;
}

/**
 * The originals found, by the video's Track id. The search that fills it (the existing source
 * rule, every 30 days for a miss, within the search allowance) is a ticket of its own; the
 * canvas sets it.
 */
export const videoOriginals = makeExternalStore<ReadonlyMap<number, FoundOriginal>>(new Map());

/** Sets the originals found and counts again. */
export const setVideoOriginals = (found: ReadonlyMap<number, FoundOriginal>): void => {
  videoOriginals.set(found);
  const state = countState.get();
  if (state.status === "ready") recount(state.files);
};

/** Swap for the Original going on: the videos it was given and how many are done. */
export type VideoSwapRun =
  | { readonly status: "idle" }
  | { readonly status: "running"; readonly ids: readonly number[]; readonly done: number };

export const videoSwapRun = makeExternalStore<VideoSwapRun>({ status: "idle" });

export const useVideoSwapRun = (): VideoSwapRun =>
  useSyncExternalStore(videoSwapRun.subscribe, videoSwapRun.get);

export const useVideoOriginals = (): ReadonlyMap<number, FoundOriginal> =>
  useSyncExternalStore(videoOriginals.subscribe, videoOriginals.get);

/**
 * Swap for the Original on [ids]: each original downloads through the existing source rule, the
 * video's plays, star and playlist entries move to it (Core's `duplicateMerge`), and Android is
 * asked to trash the videos (#2432's request). Denied, the move is undone and the videos stay;
 * the originals stay in the Library. The download and the move are tickets of their own: the
 * canvas answers at the edge.
 */
export const swapForOriginal = async (ids: readonly number[]): Promise<void> => {
  const { libraryHealth: copy } = currentLocalisation().strings;
  videoSwapRun.set({ status: "running", ids, done: 0 });
  const paths = healthFiles(ids).map((file) => file.path);
  const allowed = await askToTrash(paths);
  videoSwapRun.set({ status: "idle" });
  if (!allowed) {
    void showToast(copy.videos.nothingDeleted);
    return;
  }
  const gone = new Set(ids);
  const state = countState.get();
  if (state.status === "ready") recount(state.files.filter((file) => !gone.has(file.id)));
  void showToast(copy.videos.swapped(ids.length));
};

/** Cancel: the video being swapped finishes, the rest stay. */
export const cancelVideoSwap = (): void => videoSwapRun.set({ status: "idle" });

// ---------------------------------------------------------------------------
// Playlists: what the playlists hold that doesn't play, plays twice or only online

/** A playlist entry as the section holds it. */
export interface PlaylistHealthFile extends PlaylistHealthItem {
  readonly syncId: string;
  readonly playlistName: string;
}

export type PlaylistHealthState =
  | { readonly status: "counting" }
  | {
      readonly status: "ready";
      readonly items: readonly PlaylistHealthFile[];
      readonly health: PlaylistHealth;
    };

export const playlistHealthStore = makeExternalStore<PlaylistHealthState>({ status: "counting" });

export const usePlaylistHealth = (): PlaylistHealthState =>
  useSyncExternalStore(playlistHealthStore.subscribe, playlistHealthStore.get);

/**
 * What the entries alone don't say: the entries whose video YouTube said is gone, and the music
 * videos the automatic swap is still on (the pass that ships with it, or a search again). Kept
 * by the play, download and search paths that learn them, a ticket of their own.
 */
export const playlistFacts = makeExternalStore<{
  readonly gone: ReadonlySet<number>;
  readonly pending: ReadonlySet<number>;
}>({ gone: new Set(), pending: new Set() });

const recountPlaylists = (items: readonly PlaylistHealthFile[]): void =>
  playlistHealthStore.set({ status: "ready", items, health: playlistHealth(items) });

/** Counts [items] as the section's entries; the canvas sets what the snapshot lacks. */
export const setPlaylistHealthItems = (items: readonly PlaylistHealthFile[]): void =>
  recountPlaylists(items);

/** Counts the playlists from the index; the section shows it once read. */
export const countPlaylistHealth = async (): Promise<void> => {
  const rows = await appRuntime.runPromise(
    Effect.gen(function* () {
      return yield* (yield* LibraryStore).listPlaylistHealthRows;
    }),
  );
  const { gone, pending } = playlistFacts.get();
  recountPlaylists(
    rows.flatMap((row): PlaylistHealthFile[] => {
      const item = playlistHealthEntry(row, {
        gone: gone.has(row.id),
        pending: pending.has(row.id),
      });
      return item === null ? [] : [{ ...item, syncId: row.syncId, playlistName: row.playlistName }];
    }),
  );
};

/** The section's entries with [ids], in playlist order. */
export const playlistHealthFiles = (ids: readonly number[]): PlaylistHealthFile[] => {
  const state = playlistHealthStore.get();
  if (state.status !== "ready") return [];
  const wanted = new Set(ids);
  return state.items.filter((item) => wanted.has(item.id));
};

/** Takes [ids] out of their playlists (to the Graveyard, as Remove from Playlist does). */
export const removeEntries = (ids: readonly number[]): void => {
  const state = playlistHealthStore.get();
  if (state.status !== "ready") return;
  const gone = new Set(ids);
  recountPlaylists(state.items.filter((item) => !gone.has(item.id)));
};

/** Keep One: every repeat but the first of each group leaves its playlist. */
export const keepOne = (groups: readonly RepeatedGroup[]): void => {
  const ids = repeatsToRemove(groups);
  removeEntries(ids);
  void showToast(currentLocalisation().strings.libraryHealth.playlists.repeatsRemoved(ids.length));
};

/**
 * Search Again, Find (another version of the recording) and Download hand the entries to what
 * already does each (the background fill's search, Download); wiring them is a ticket of its
 * own, so the canvas leaves the counts as they are.
 */
export const searchEntriesAgain = (_ids: readonly number[]): void => {};
export const findOtherVersions = (_ids: readonly number[]): void => {};
export const downloadEntries = (_ids: readonly number[]): void => {};

/** A swap the page lists under Swapped Automatically, with its playlist's name. */
export interface ListedSwap extends EntrySwap {
  readonly playlistName: string;
}

/** The playlist entries swapped on their own (synced with the account: a ticket of its own). */
export const entrySwaps = makeExternalStore<readonly ListedSwap[]>([]);

export const useEntrySwaps = (): readonly ListedSwap[] =>
  useSyncExternalStore(entrySwaps.subscribe, entrySwaps.get);

/** Undo: the entry plays the video again and the swap never runs on it again. */
export const undoEntrySwapOf = (entry: string): void =>
  entrySwaps.update((swaps) => swaps.filter((swap) => swap.entry !== entry));
