import {
  RELEASE_LOOKUP_VERSION,
  lookUpReleaseDates,
  mapSteps,
  releaseBackgroundAllowed,
  readStoredRecord,
  releaseAnswerKey,
  releaseDue,
  releaseNextDueSteps,
  releaseSortChosen,
  releaseTagDate,
  typedReleaseHolds,
  typedReleaseKey,
  type ReleaseAnswer,
  type ReleaseLookupSong,
  type ReleaseProgress,
} from "@wave/core";

import { startupTurn } from "@/lib/backgroundWork";
import { sliceOf } from "@/lib/stepped";
import { onMobileData, subscribeConnectivity } from "@/native/waveNative";
import { ytMobileData } from "@/settings/ytMobileData";
import { subscribeYtMusicEnabled, ytMusicEnabled } from "@/settings/ytMusic";

import { persistedSetting } from "@/lib/persistedSetting";
import { currentLocalisation } from "@/localisation/localisation";
import { showMessage } from "@/overlay/alert";

import { onLibraryChange, publishLibraryChange } from "./libraryChanges";
import { LibraryStore } from "./LibraryStore";

import { onPlaylistSongSortChanged, playlistSongSetting } from "./playlistSongSetting";
import { releaseAnswers } from "./releaseAnswers";
import { writeReleaseDateTag } from "./releaseDateTag";
import { followReleaseEligibility } from "./releaseEligibility";
import { releaseLookupClient } from "./releaseLookupClient";
import {
  entryReleaseSong,
  heldReleaseDate,
  libraryReleaseSong,
  streamedReleaseSong,
} from "./releaseSong";
import { appRuntime } from "./runtime";
import { onTypedReleaseDatesChanged, typedReleaseDates } from "./typedReleaseDates";

const notice = persistedSetting<boolean>({
  key: "releaseDates.notice",
  read: (stored) => stored === "true",
  write: JSON.stringify,
});
let showing: Promise<void> | null = null;

/** Shows the notice naming Deezer and MusicBrainz, the first time a lookup is about to start. */
export const ensureReleaseNotice = (): Promise<void> => {
  if (notice.get()) return Promise.resolve();
  return (showing ??= (async () => {
    const strings = currentLocalisation().strings.playlists;
    await showMessage(strings.releaseNoticeTitle, strings.releaseNotice);
    notice.set(true);
  })().finally(() => {
    showing = null;
  }));
};

/** Each Release date playlist's lookup progress while it runs, by playlist id; never stored. */
export const releaseStatus = persistedSetting<Readonly<Record<number, ReleaseProgress>>>({
  key: "releaseDates.progress",
  read: () => ({}),
  write: () => null,
});

/**
 * Keeps a found first-release date in the index for a Library song without one and, that once,
 * in its file (Core's `releaseTagDate`). A file that can't take it keeps it in the index only.
 */
const keepReleaseDate = async (track: LookupInput, answer: ReleaseAnswer): Promise<void> => {
  if (answer.source !== "first-release" || !answer.date) return;
  const { date } = answer;
  const held = heldReleaseDate(track.song, track.key);
  if (held !== null || track.trackId === null) return;
  const id = track.trackId;
  const saved = await appRuntime.runPromise(
    // oxlint-disable-next-line react-hooks/rules-of-hooks -- Effect Service.use resolves a service.
    LibraryStore.use((store) => store.saveReleaseDate(id, date)),
  );
  const path = saved?.path ?? null;
  const tagged = releaseTagDate({ answer, held, hasFile: path !== null });
  if (path !== null && tagged !== null) await writeReleaseDateTag(path, tagged, false);
};

/** Eligibility of the current lookup, checked by the client before each service request. */
let looking: (() => boolean) | null = null;
const client = releaseLookupClient(
  async (url, headers) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);
    try {
      return await fetch(url, { headers, signal: controller.signal });
    } finally {
      clearTimeout(timeout);
    }
  },
  (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  Date.now,
  () => looking?.() ?? false,
);

/** The longest a timer may wait (setTimeout's limit is about 24.8 days). */
const MAX_WAIT_MS = 2 ** 31 - 1;
let running = false;
let again = false;
let wake: ReturnType<typeof setTimeout> | undefined;
// Only a sorted playlist request interrupts the general run.
let playlistRequested = false;
const backgroundAllowed = (): boolean =>
  releaseBackgroundAllowed(ytMobileData.get(), {
    onMobileData: onMobileData(),
    ytMusic: ytMusicEnabled(),
  });

/** General lookup progress, kept separately so Settings can follow it without playlist ids. */
export const backgroundReleaseStatus = persistedSetting<ReleaseProgress | null>({
  key: "releaseDates.backgroundProgress",
  read: () => null,
  write: () => null,
});

const releaseWork = "release date lookup";
const releaseSlice = sliceOf(releaseWork);
const cancelled = Symbol("lookup cancelled");
const releaseSteps = async <A>(steps: Generator<void, A>, active?: () => boolean): Promise<A> => {
  for (;;) {
    await startupTurn(releaseWork);
    if (active && !active()) throw cancelled;
    const slice = releaseSlice(steps);
    if (slice.done) return slice.value;
  }
};

type LookupInput = {
  song: ReturnType<typeof libraryReleaseSong>;
  trackId: number | null;
  key: string;
};
const lookupInput = (song: LookupInput["song"], trackId: number | null): LookupInput => ({
  song,
  trackId,
  key: releaseAnswerKey(song),
});

function* prepareLookup(input: Iterable<LookupInput>) {
  const tracksByReleaseKey = new Map<string, LookupInput | Map<number, LookupInput>>();
  const keys: string[] = [];
  const songs: ReleaseLookupSong[] = [];
  for (const track of input) {
    const { song, trackId, key } = track;
    const held = heldReleaseDate(song, key);
    if (held === null) {
      keys.push(key);
      if (trackId !== null) {
        // Only duplicate recordings need a second map to deduplicate files.
        const tracks = tracksByReleaseKey.get(key);
        if (!tracks) tracksByReleaseKey.set(key, track);
        else if (tracks instanceof Map) tracks.set(trackId, track);
        else if (tracks.trackId !== trackId)
          tracksByReleaseKey.set(
            key,
            new Map([
              [tracks.trackId!, tracks],
              [trackId, track],
            ]),
          );
      }
    }
    const { title, artist, year, durationMs } = song;
    songs.push({ title, artist, year, durationMs, key, held, answer: null });
    yield;
  }
  return { songs, tracksByReleaseKey, keys };
}

function* applyAnswers(
  songs: ReleaseLookupSong[],
  chosen: boolean,
  files: ReadonlyMap<string, unknown>,
) {
  const toKeep = new Map<string, ReleaseAnswer>();
  for (let i = 0; i < songs.length; i++) {
    const song = songs[i]!;
    const { held, key } = song;
    if (held === null) {
      let answer = releaseAnswers.read(key) ?? null;
      // A streamed song answered before its file arrived takes its date now.
      if (answer?.source === "first-release" && answer.date && files.has(key))
        toKeep.set(key, answer);
      const asked = chosen ? releaseSortChosen(answer, Date.now()) : null;
      if (asked !== null) {
        releaseAnswers.put(key, asked);
        answer = asked;
      }
      if (answer) songs[i] = { ...song, answer };
    }
    yield;
  }
  return toKeep;
}
/** A job's songs, and what's known of those it leaves out. */
type JobInput = {
  songs: Iterable<LookupInput>;
  /** The earliest retry among the songs left out, which aren't due; null for none. */
  nextAt: number | null;
  /** Counts the songs left out for the progress, their keys apart from [keys]. */
  others?: (keys: ReadonlySet<string>) => Promise<{ settled: number; total: number }>;
  /** Where the songs due after these begin; null when these are the last. */
  after: string | null;
};
type LookupJob = {
  /** The sorted playlist's id; null for the general lookup. */
  playlistId: number | null;
  selected: () => boolean;
  input: (active: () => boolean, after: string) => Promise<JobInput>;
  progress: (progress: ReleaseProgress | null) => void;
};
const earlier = (next: number | null, at: number): number =>
  next === null ? at : Math.min(next, at);
let cachedPlaylists: Awaited<ReturnType<typeof readPlaylistRows>> | null = null;
const readPlaylistRows = () =>
  appRuntime.runPromise(
    // oxlint-disable-next-line react-hooks/rules-of-hooks -- Effect Service.use resolves a service.
    LibraryStore.use((store) => store.listPlaylists),
  );
const readPlaylists = async () => cachedPlaylists ?? (cachedPlaylists = await readPlaylistRows());
// Keep just release metadata. An unknown change or a large scan replaces the index.
const patchLimit = 256;
let localRows: Map<number, LookupInput> | null = null;
// A lookup can outlive an edit. Keep answers by recording, but skip writes to changed files.
let changedDuringJob: Set<number> | null = null;
let changedTracks: Set<number> | null = null;
const addChanges = (pending: Set<number> | null, ids?: readonly number[]) => {
  if (!pending || !ids || ids.length > patchLimit) return null;
  for (const id of ids) pending.add(id);
  return pending.size > patchLimit ? null : pending;
};
/** What the streamed songs wait for, while none is due and no change may have made one so. */
let streamedQuiet: { readonly nextAt: number | null } | null = null;
/**
 * Keeps the answer key of each streamed song that has none for its present entry: all of them
 * once, then only what a playlist edit added (`selectUnkeyedReleaseVideos`).
 */
const keyStreamedSongs = async (active: () => boolean): Promise<void> => {
  for (let after: string | undefined = ""; after !== undefined;) {
    const from: string = after;
    const page = await appRuntime.runPromise(
      // oxlint-disable-next-line react-hooks/rules-of-hooks -- Effect Service.use resolves a service.
      LibraryStore.use((store) => store.unkeyedReleaseVideos(from)),
    );
    const rows = await releaseSteps(
      mapSteps(page, ({ video, entry, song }) => {
        const named = song === null ? null : streamedReleaseSong(song);
        // A song with no title or artist is never asked about.
        return named !== null && releaseDue(named, null, null, 0)
          ? { video, entry, key: releaseAnswerKey(named), typedKey: typedReleaseKey(named) }
          : { video, entry, key: null, typedKey: null };
      }),
      active,
    );
    after = page.at(-1)?.video;
    if (after === undefined) return;
    // oxlint-disable-next-line react-hooks/rules-of-hooks -- Effect Service.use resolves a service.
    await appRuntime.runPromise(LibraryStore.use((store) => store.keepReleaseVideos(rows)));
  }
};
const generalInput = async (active: () => boolean, after: string): Promise<JobInput> => {
  const version = inputVersion;
  let local = localRows;
  if (!local || !changedTracks || changedTracks.size) {
    const ids = local && changedTracks ? [...changedTracks] : null;
    const tracks = await appRuntime.runPromise(
      // oxlint-disable-next-line react-hooks/rules-of-hooks -- Effect Service.use resolves a service.
      LibraryStore.use((store) => (ids ? store.songsWithIds(ids) : store.listSongs)),
    );
    if (version !== inputVersion || !active()) throw cancelled;
    const patch = await releaseSteps(
      (function* () {
        const rows = new Map<number, LookupInput>();
        for (const track of tracks) {
          rows.set(track.id, lookupInput(libraryReleaseSong(track), track.id));
          yield;
        }
        return rows;
      })(),
      active,
    );
    if (version !== inputVersion || !active()) throw cancelled;
    if (local && ids) {
      for (const id of ids) {
        const row = patch.get(id);
        if (row) local.set(id, row);
        else local.delete(id);
      }
    } else local = patch;
    localRows = local;
    changedTracks = new Set();
  }
  const quiet = streamedQuiet;
  if (quiet !== null && (quiet.nextAt === null || quiet.nextAt > Date.now()))
    return { songs: local.values(), nextAt: quiet.nextAt, after: null };
  // The stored answers must be there to say which songs are due.
  if (!(await releaseAnswers.warm([], active))) {
    if (!active()) throw cancelled;
    throw new Error("Release answers not read");
  }
  await keyStreamedSongs(active);
  const now = Date.now();
  const typed = typedReleaseHolds(typedReleaseDates.get());
  const due = await appRuntime.runPromise(
    // oxlint-disable-next-line react-hooks/rules-of-hooks -- Effect Service.use resolves a service.
    LibraryStore.use((store) => store.dueStreamedSongs({ now, after, typed })),
  );
  const streamed = await releaseSteps(
    mapSteps(due.songs, (song) => lookupInput(streamedReleaseSong(song), null)),
    active,
  );
  if (version !== inputVersion || !active()) throw cancelled;
  if (after === "" && due.songs.length === 0 && due.after === null)
    streamedQuiet = { nextAt: due.nextAt };
  return {
    songs: (function* () {
      yield* local.values();
      yield* streamed;
    })(),
    nextAt: due.nextAt,
    after: due.after,
    others: (keys) =>
      appRuntime.runPromise(
        // oxlint-disable-next-line react-hooks/rules-of-hooks -- Effect Service.use resolves a service.
        LibraryStore.use((store) =>
          store.streamedReleaseKeys({ now, besides: JSON.stringify([...keys]), typed }),
        ),
      ),
  };
};
let inputVersion = 0;
let sortedIds = new Set<number>();
/** The playlists on Release date as sort changes last saw them; null until the first look. */
let chosenSorts: Set<number> | null = null;
/** Playlists put on Release date since, whose undated songs are asked about again once. */
const sortChosen = new Set<number>();
type PlaylistRevisions = ReadonlyMap<number, number>;
const playlistInputs = new Map<number, { input: LookupInput[]; revision: number | undefined }>();
/** The tracks changed since the playlists' inputs were last checked; null when any may have. */
let playlistTracks: Set<number> | null = new Set();
/**
 * Whether a track changed since `checkPlaylists` last ran, kept between launches: Android can kill
 * Wave before the next run, whose settled playlists would then miss the change.
 */
const tracksPending = persistedSetting<boolean>({
  key: "releaseDates.tracksPending",
  read: (stored) => stored === "true",
  write: (pending) => (pending ? "true" : null),
});

/** A sorted playlist found with nothing due: at which revision, and until when (null: for good). */
type Settled = {
  readonly revision: number;
  readonly nextAt: number | null;
  readonly typed: number;
  readonly version: number;
};
/**
 * The sorted playlists with nothing due, by id, kept between launches (#2735): one whose entries
 * and tracks haven't changed isn't opened before a retry of its songs is due.
 */
const settledPlaylists = persistedSetting<Readonly<Record<string, Settled>>>({
  key: "releaseDates.settled",
  read: (stored) => readStoredRecord(stored) as Readonly<Record<string, Settled>>,
  write: JSON.stringify,
});
const typedCount = () => Object.keys(typedReleaseDates.get()).length;
const unsettle = (ids?: Iterable<number>): void => {
  const held = settledPlaylists.get() ?? {};
  const kept: Record<string, Settled> = ids === undefined ? {} : { ...held };
  for (const id of ids ?? []) delete kept[id];
  if (Object.keys(kept).length !== Object.keys(held).length) settledPlaylists.set(kept);
};
const settle = (id: number, revision: number | undefined, nextAt: number | null): void => {
  if (revision === undefined) return;
  const settled = { revision, nextAt, typed: typedCount(), version: RELEASE_LOOKUP_VERSION };
  const held = settledPlaylists.get()?.[id];
  if (held !== undefined && JSON.stringify(held) === JSON.stringify(settled)) return;
  settledPlaylists.set({ ...settledPlaylists.get(), [id]: settled });
};
/** When playlist [id] has something due again: null for never, undefined when it must be read. */
const settledUntil = (id: number, revision: number | undefined): number | null | undefined => {
  const held = settledPlaylists.get()?.[id];
  return held &&
    held.revision === revision &&
    held.typed === typedCount() &&
    held.version === RELEASE_LOOKUP_VERSION &&
    (held.nextAt === null || held.nextAt > Date.now())
    ? held.nextAt
    : undefined;
};
/** The playlists' revisions, once those holding a track changed since are forgotten. */
const checkPlaylists = async (): Promise<PlaylistRevisions> => {
  const tracks = playlistTracks;
  playlistTracks = new Set();
  try {
    if (tracks === null) {
      playlistInputs.clear();
      unsettle();
    } else if (tracks.size > 0) {
      const ids = await appRuntime.runPromise(
        // oxlint-disable-next-line react-hooks/rules-of-hooks -- Effect Service.use resolves a service.
        LibraryStore.use((store) => store.playlistsWithTracks([...tracks])),
      );
      for (const id of ids) playlistInputs.delete(id);
      unsettle(ids);
    }
    // A change that came meanwhile waits for the next run.
    if (playlistTracks?.size === 0) tracksPending.set(false);
    return await appRuntime.runPromise(
      // oxlint-disable-next-line react-hooks/rules-of-hooks -- Effect Service.use resolves a service.
      LibraryStore.use((store) => store.playlistRevisions),
    );
  } catch (error) {
    playlistTracks = null;
    throw error;
  }
};
const playlistInput = async (
  id: number,
  revision: number | undefined,
  active: () => boolean,
): Promise<LookupInput[]> => {
  const cached = playlistInputs.get(id);
  if (cached && cached.revision === revision) return cached.input;
  const version = inputVersion;
  const detail = await appRuntime.runPromise(
    // oxlint-disable-next-line react-hooks/rules-of-hooks -- Effect Service.use resolves a service.
    LibraryStore.use((store) => store.getPlaylist(id)),
  );
  const input = await releaseSteps(
    mapSteps(detail?.items ?? [], (entry) => {
      const track = entry.source === "library" ? entry.track : null;
      return lookupInput(entryReleaseSong(entry), track?.id ?? null);
    }),
    active,
  );
  if (version === inputVersion) playlistInputs.set(id, { input, revision });
  return input;
};

/**
 * Looks up sorted playlists first, then Library and playlist YT Music songs when permitted.
 * A playlist request interrupts the general lookup; failures wait for their retry. With no
 * changes it sleeps until the next retry, without reading songs or polling.
 */
const run = async (): Promise<void> => {
  if (running) {
    again = true;
    return;
  }
  running = true;
  clearTimeout(soon);
  soon = undefined;
  playlistRequested = false;
  clearTimeout(wake);
  let next = null as number | null;
  try {
    const playlists = await readPlaylists();
    const jobs: LookupJob[] = [];
    let revisions: PlaylistRevisions = new Map();
    sortedIds = new Set();
    for (const playlist of playlists) {
      const selected = () =>
        playlistSongSetting(playlist.syncId ?? String(playlist.id)).get().key === "releaseDate";
      if (!selected()) continue;
      sortedIds.add(playlist.id);
      jobs.push({
        playlistId: playlist.id,
        selected,
        input: async () => ({
          songs: await playlistInput(playlist.id, revisions.get(playlist.id), selected),
          nextAt: null,
          after: null,
        }),
        progress: (progress) => {
          const statuses = { ...releaseStatus.get() };
          if (progress === null) delete statuses[playlist.id];
          else statuses[playlist.id] = progress;
          releaseStatus.set(statuses);
        },
      });
    }
    // A playlist already on Release date at launch waits for its retries.
    chosenSorts ??= new Set(sortedIds);
    if (jobs.length > 0) revisions = await checkPlaylists();
    if (backgroundAllowed())
      jobs.push({
        playlistId: null,
        selected: () => backgroundAllowed() && !playlistRequested,
        input: generalInput,
        progress: backgroundReleaseStatus.set,
      });
    let failed = false;
    /** The songs' version as the job began: a change since may have made any of them due. */
    let jobVersion = inputVersion;
    /** Looks up [job]'s songs from [after]; gives where its next page begins, null at its end. */
    const lookUp = async (job: LookupJob, after: string): Promise<string | null> => {
      const { playlistId } = job;
      const chosen = playlistId !== null && sortChosen.has(playlistId);
      const revision = playlistId === null ? undefined : revisions.get(playlistId);
      if (playlistId !== null && !chosen) {
        const until = settledUntil(playlistId, revision);
        if (until !== undefined) {
          if (until !== null) next = earlier(next, until);
          return null;
        }
      }
      changedDuringJob = new Set();
      const steps = <A>(work: Generator<void, A>) => releaseSteps(work, job.selected);
      const input = await job.input(job.selected, after);
      if (!job.selected()) return null;
      const { songs, tracksByReleaseKey, keys } = await steps(prepareLookup(input.songs));
      const warmed =
        keys.length === 0 ||
        (await releaseAnswers.warm(keys, job.selected, () => startupTurn(releaseWork)));
      if (!job.selected()) return null;
      // Unread answers would look never asked, and their songs be asked again: retry later.
      if (!warmed) throw new Error("Release answers not read");
      const toKeep = await steps(applyAnswers(songs, chosen, tracksByReleaseKey));
      if (chosen && playlistId !== null) sortChosen.delete(playlistId);
      const keepMatching = async (key: string, answer: ReleaseAnswer) => {
        if (answer.source !== "first-release" || !answer.date) return;
        const tracks = tracksByReleaseKey.get(key);
        if (!tracks) return;
        for (const track of tracks instanceof Map ? tracks.values() : [tracks]) {
          await startupTurn(releaseWork);
          if (!job.selected()) return;
          if (track.trackId !== null && changedDuringJob && !changedDuringJob.has(track.trackId))
            await keepReleaseDate(track, answer);
        }
      };
      for (const [key, answer] of toKeep) {
        if (!job.selected()) throw cancelled;
        await keepMatching(key, answer);
      }
      if (input.nextAt !== null) next = earlier(next, input.nextAt);
      /** Nothing is due before [at]: the next run waits for it, and a playlist isn't opened until. */
      const wait = (at: number | null) => {
        if (at !== null) next = earlier(next, at);
        // A change since the job began, such as a typed date cleared, may have made a song due.
        if (playlistId !== null && jobVersion === inputVersion && (at === null || at > Date.now()))
          settle(playlistId, revision, at);
      };
      const at = await steps(releaseNextDueSteps(songs, Date.now()));
      if (!job.selected()) return null;
      if (at === null || at > Date.now()) {
        wait(at);
        return input.after;
      }
      const others = await input.others?.(new Set(songs.map((song) => song.key)));
      await ensureReleaseNotice();
      looking = job.selected;
      const end = await lookUpReleaseDates({
        songs,
        ...(others && { others }),
        services: client,
        runSteps: steps,
        now: Date.now,
        going: job.selected,
        answered: async (song, answer) => {
          releaseAnswers.put(song.key, answer);
          if (answer.source === "first-release" && answer.date)
            publishLibraryChange({ kind: "releaseDates", burst: true });
          await keepMatching(song.key, answer);
        },
        progress: job.progress,
      });
      looking = null;
      if (end === "failed") {
        // The run retries in a minute; a song that keeps failing waits longer (Core's `lookUpReleaseDates`).
        next = earlier(next, Date.now() + 60_000);
        failed = true;
        return null;
      }
      if (end === "stopped") return null;
      wait(
        await steps(
          releaseNextDueSteps(songs, Date.now(), (song) => releaseAnswers.read(song.key) ?? null),
        ),
      );
      // Every streamed song was asked about or waits: none is due before [next].
      if (playlistId === null && input.after === null && jobVersion === inputVersion)
        streamedQuiet = { nextAt: next };
      return input.after;
    };
    for (const job of jobs) {
      jobVersion = inputVersion;
      try {
        for (let after: string | null = ""; after !== null && job.selected();)
          after = await lookUp(job, after);
      } catch (error) {
        if (error !== cancelled) throw error;
      } finally {
        changedDuringJob = null;
      }
      if (failed) break;
    }
  } catch {
    next = earlier(next, Date.now() + 60_000);
  } finally {
    backgroundReleaseStatus.set(null);
    releaseStatus.set({});
    looking = null;
    running = false;
  }
  if (again) {
    again = false;
    if (playlistRequested) void run().catch(() => {});
    else runSoon(againDelay);
  } else if (next !== null)
    wake = setTimeout(
      () => void run().catch(() => {}),
      Math.min(MAX_WAIT_MS, Math.max(0, next - Date.now())),
    );
};

const CHANGE_DEBOUNCE_MS = 2_000;
const BURST_DEBOUNCE_MS = 5_000;
let started = false;
let soon: ReturnType<typeof setTimeout> | undefined;
let againDelay = CHANGE_DEBOUNCE_MS;

/** Runs the lookup a moment after a burst of changes settles. */
const runSoon = (ms = CHANGE_DEBOUNCE_MS): void => {
  againDelay = ms;
  clearTimeout(soon);
  soon = setTimeout(() => {
    soon = undefined;
    void run().catch(() => {});
  }, ms);
};

/**
 * Starts process-lifetime release lookups, following playlist edits, scans, typed dates and
 * automatic Search online choices. Retry timers are the only wake-ups without a change.
 */
export const startReleaseDates = (): void => {
  if (started) return;
  started = true;
  if (tracksPending.get()) playlistTracks = null;
  const rememberSorts = () => {
    const selected = new Set(
      (cachedPlaylists ?? [])
        .filter(
          (playlist) =>
            playlistSongSetting(playlist.syncId ?? String(playlist.id)).get().key === "releaseDate",
        )
        .map((playlist) => playlist.id),
    );
    if ([...selected].some((id) => !sortedIds.has(id))) playlistRequested = true;
    sortedIds = selected;
    // Without the playlists read, a choice can't be told from a sort kept since launch.
    if (cachedPlaylists === null) return;
    if (chosenSorts !== null)
      for (const id of selected) if (!chosenSorts.has(id)) sortChosen.add(id);
    chosenSorts = selected;
  };
  onPlaylistSongSortChanged(() => {
    rememberSorts();
    if (running && playlistRequested) again = true;
    runSoon();
  });
  followReleaseEligibility(backgroundAllowed, () => void run().catch(() => {}), [
    ytMobileData.subscribe,
    subscribeConnectivity,
    subscribeYtMusicEnabled,
  ]);
  onTypedReleaseDatesChanged(() => {
    // A cleared date leaves its song due again.
    streamedQuiet = null;
    inputVersion++;
    unsettle();
    runSoon();
    publishLibraryChange({ kind: "releaseDates" });
  });
  onLibraryChange((change) => {
    if (change.kind === "playlists") {
      cachedPlaylists = null;
      streamedQuiet = null;
      inputVersion++;
      if (change.ids === undefined) playlistInputs.clear();
      else for (const id of change.ids) playlistInputs.delete(id);
      unsettle(change.ids);
      const affectsSorted =
        !change.burst &&
        (change.ids === undefined
          ? sortedIds.size > 0
          : change.ids.some((id) => sortedIds.has(id)));
      if (affectsSorted) {
        playlistRequested = true;
        if (running) again = true;
      }
      runSoon(change.burst ? BURST_DEBOUNCE_MS : CHANGE_DEBOUNCE_MS);
    } else if (change.kind === "tracks") {
      // A scan batch does not link streamed entries. Downloads and reconciliation can.
      if (!change.scanned) streamedQuiet = null;
      changedDuringJob = addChanges(changedDuringJob, change.ids);
      changedTracks = addChanges(changedTracks, change.ids);
      if (!changedTracks) localRows = null;
      // Only the playlists holding these tracks' songs are opened again (`checkPlaylists`).
      playlistTracks = addChanges(playlistTracks, change.ids);
      tracksPending.set(true);
      inputVersion++;
      runSoon(change.burst ? BURST_DEBOUNCE_MS : CHANGE_DEBOUNCE_MS);
    }
  });
  void run()
    .then(rememberSorts)
    .catch(() => {});
};
