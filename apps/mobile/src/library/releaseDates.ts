import {
  lookUpReleaseDates,
  mapSteps,
  releaseBackgroundAllowed,
  releaseAnswerKey,
  releaseNextDueSteps,
  releaseSortChosen,
  releaseTagDate,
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

import { onLibraryChange } from "./libraryChanges";
import { LibraryStore } from "./LibraryStore";
import { type SongRow } from "@wave/client";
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
import { onTypedReleaseDatesChanged } from "./typedReleaseDates";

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
const keepReleaseDate = async (track: SongRow, answer: ReleaseAnswer): Promise<void> => {
  if (answer.source !== "first-release" || !answer.date) return;
  const { date } = answer;
  const held = heldReleaseDate(libraryReleaseSong(track));
  const saved = await appRuntime.runPromise(
    // oxlint-disable-next-line react-hooks/rules-of-hooks -- Effect Service.use resolves a service.
    LibraryStore.use((store) => store.saveReleaseDate(track.id, date)),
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
const releaseSteps = async <A>(steps: Generator<void, A>): Promise<A> => {
  for (;;) {
    await startupTurn(releaseWork);
    const slice = releaseSlice(steps);
    if (slice.done) return slice.value;
  }
};

type LookupInput = {
  song: ReturnType<typeof libraryReleaseSong>;
  track: SongRow | null;
};

function* prepareLookup(input: readonly LookupInput[], chosen: boolean) {
  const tracksByReleaseKey = new Map<string, Map<number, SongRow>>();
  const toKeep = new Map<string, ReleaseAnswer>();
  const songs: ReleaseLookupSong[] = [];
  for (const { song, track } of input) {
    const key = releaseAnswerKey(song);
    if (track !== null) {
      let tracks = tracksByReleaseKey.get(key);
      if (!tracks) {
        tracks = new Map();
        tracksByReleaseKey.set(key, tracks);
      }
      tracks.set(track.id, track);
    }
    const held = heldReleaseDate(song);
    let answer = held === null ? (releaseAnswers.read(key) ?? null) : null;
    if (held === null) {
      // A streamed song answered before its file arrived takes its date now.
      if (track !== null && answer?.source === "first-release" && answer.date)
        toKeep.set(key, answer);
      const asked = chosen ? releaseSortChosen(answer, Date.now()) : null;
      if (asked !== null) {
        releaseAnswers.put(key, asked);
        answer = asked;
      }
    }
    songs.push({ ...song, key, held, answer });
    yield;
  }
  return { songs, tracksByReleaseKey, toKeep };
}
type LookupJob = {
  /** The sorted playlist's id; null for the general lookup. */
  playlistId: number | null;
  selected: () => boolean;
  input: () => Promise<LookupInput[]>;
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
let generalInput: LookupInput[] | null = null;
let inputVersion = 0;
let sortedIds = new Set<number>();
/** The playlists on Release date as sort changes last saw them; null until the first look. */
let chosenSorts: Set<number> | null = null;
/** Playlists put on Release date since, whose undated songs are asked about again once. */
const sortChosen = new Set<number>();
const playlistInputs = new Map<number, { input: LookupInput[]; tracks: Set<number> }>();
const playlistInput = async (id: number): Promise<LookupInput[]> => {
  const cached = playlistInputs.get(id);
  if (cached) return cached.input;
  const version = inputVersion;
  const detail = await appRuntime.runPromise(
    // oxlint-disable-next-line react-hooks/rules-of-hooks -- Effect Service.use resolves a service.
    LibraryStore.use((store) => store.getPlaylist(id)),
  );
  const tracks = new Set<number>();
  const input = await releaseSteps(
    mapSteps(detail?.items ?? [], (entry) => {
      const track = entry.source === "library" ? entry.track : null;
      if (track) tracks.add(track.id);
      return { song: entryReleaseSong(entry), track };
    }),
  );
  if (version === inputVersion) playlistInputs.set(id, { input, tracks });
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
  let next: number | null = null;
  try {
    const playlists = await readPlaylists();
    const jobs: LookupJob[] = [];
    sortedIds = new Set();
    for (const playlist of playlists) {
      const selected = () =>
        playlistSongSetting(playlist.syncId ?? String(playlist.id)).get().key === "releaseDate";
      if (!selected()) continue;
      sortedIds.add(playlist.id);
      jobs.push({
        playlistId: playlist.id,
        selected,
        input: () => playlistInput(playlist.id),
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
    if (backgroundAllowed())
      jobs.push({
        playlistId: null,
        selected: () => backgroundAllowed() && !playlistRequested,
        input: async () => {
          if (generalInput !== null) return generalInput;
          const version = inputVersion;
          const tracks = await appRuntime.runPromise(
            // oxlint-disable-next-line react-hooks/rules-of-hooks -- Effect Service.use resolves a service.
            LibraryStore.use((store) => store.listSongs),
          );
          const streamed = await appRuntime.runPromise(
            // oxlint-disable-next-line react-hooks/rules-of-hooks -- Effect Service.use resolves a service.
            LibraryStore.use((store) => store.undatedStreamedPlaylistSongs),
          );
          const input = await releaseSteps(
            (function* () {
              const rows: LookupInput[] = [];
              for (const track of tracks) {
                rows.push({ song: libraryReleaseSong(track), track });
                yield;
              }
              for (const song of streamed) {
                rows.push({ song: streamedReleaseSong(song), track: null });
                yield;
              }
              return rows;
            })(),
          );
          if (version === inputVersion) generalInput = input;
          return input;
        },
        progress: backgroundReleaseStatus.set,
      });
    for (const job of jobs) {
      if (!job.selected()) continue;
      const input = await job.input();
      if (!job.selected()) continue;
      const chosen = job.playlistId !== null && sortChosen.delete(job.playlistId);
      const { songs, tracksByReleaseKey, toKeep } = await releaseSteps(
        prepareLookup(input, chosen),
      );
      const keepMatching = async (key: string, answer: ReleaseAnswer) => {
        if (answer.source !== "first-release" || !answer.date) return;
        for (const track of tracksByReleaseKey.get(key)?.values() ?? []) {
          await startupTurn(releaseWork);
          await keepReleaseDate(track, answer);
        }
      };
      for (const [key, answer] of toKeep) await keepMatching(key, answer);
      const at = await releaseSteps(releaseNextDueSteps(songs, Date.now()));
      if (!job.selected()) continue;
      if (at === null) continue;
      if (at > Date.now()) {
        next = next === null ? at : Math.min(next, at);
        continue;
      }
      await ensureReleaseNotice();
      looking = job.selected;
      const end = await lookUpReleaseDates({
        songs,
        services: client,
        runSteps: releaseSteps,
        now: Date.now,
        going: job.selected,
        answered: async (song, answer) => {
          releaseAnswers.put(song.key, answer);
          await keepMatching(song.key, answer);
        },
        progress: job.progress,
      });
      looking = null;
      if (end === "failed") {
        // Every failed song retries in a minute: so does the run.
        next = earlier(next, Date.now() + 60_000);
        break;
      }
      if (end === "stopped") continue;
      const after = await releaseSteps(
        releaseNextDueSteps(songs, Date.now(), (song) => releaseAnswers.read(song.key) ?? null),
      );
      if (after !== null) next = next === null ? after : Math.min(next, after);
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
  onTypedReleaseDatesChanged(() => runSoon());
  onLibraryChange((change) => {
    if (change.kind === "playlists") {
      cachedPlaylists = null;
      generalInput = null;
      inputVersion++;
      if (change.ids === undefined) playlistInputs.clear();
      else for (const id of change.ids) playlistInputs.delete(id);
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
      generalInput = null;
      // A scan batch does not link streamed entries. Downloads and reconciliation can.
      if (change.scanned && change.ids) {
        for (const [id, cached] of playlistInputs) {
          if (change.ids.some((track) => cached.tracks.has(track))) playlistInputs.delete(id);
        }
      } else playlistInputs.clear();
      inputVersion++;
      runSoon(change.burst ? BURST_DEBOUNCE_MS : CHANGE_DEBOUNCE_MS);
    }
  });
  void run()
    .then(rememberSorts)
    .catch(() => {});
};
