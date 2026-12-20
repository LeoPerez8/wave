/**
 * The background search for music videos' originals (docs/spec.md, Library Health › Swapped for
 * You): while Wave runs, each music video a playlist entry holds or a Library file is gets one
 * YouTube Music Songs search for its original, in the shared search allowance after the
 * background fill (the `originals` asker), and the index keeps what it found or the miss with its
 * date, searched again 30 days later. An entry whose video has an original swaps for it on its
 * own. The first run is the one-time pass over every playlist, recorded on this phone; later
 * runs follow playlist changes once they've been quiet a minute. Each run that did something
 * writes one app log line (Core's `originalRunLine`). No notification and no service: it stops
 * when Android stops Wave.
 */
import { originalRunLine, originalSearchQuery } from "@wave/core";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";

import { whenFree } from "@/lib/backgroundWork";
import { persistedSetting } from "@/lib/persistedSetting";
import { appLog } from "@/log/appLog";
import { online } from "@/native/waveNative";
import { ytMusicEnabled } from "@/settings/ytMusic";
import { askYtMusic } from "@/ytmusic/askYtMusic";
import { withSearchTurn } from "@/ytmusic/searchAllowance";

import { countEntrySwaps, ensureEntrySwaps } from "./entrySwaps";
import { originalsFound } from "./libraryHealth";
import { LibraryStore } from "./LibraryStore";
import { runOriginalSearch } from "./originalSearchRun";
import { onPlaylistsEdited, playlistsChanged } from "./playlists";
import { appRuntime } from "./runtime";

const TAG = "LibraryHealth";

/** Whether this phone ran the one-time pass over every playlist (never synced). */
const passDone = persistedSetting<boolean>({
  key: "originals.passDone",
  read: (stored) => stored === "1",
  write: (value) => (value ? "1" : null),
});

/** Playlist changes come in bursts (an import, the fill's answers): a run waits this long after the last. */
const QUIET_MS = 60_000;

const store = <A>(
  use: (library: LibraryStore["Service"]) => Effect.Effect<A, unknown>,
): Promise<A> =>
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  appRuntime.runPromise(LibraryStore.use(use));

/** One run, with its log line when it searched or swapped (and always for the pass). */
const runOnce = async (): Promise<void> => {
  const run = await runOriginalSearch({
    passDone: passDone.get,
    markPassDone: () => passDone.set(true),
    allowed: () => ytMusicEnabled() && online(),
    searches: () => store((library) => library.originalSearches),
    videos: () =>
      store((library) =>
        Effect.all({ entries: library.listVideoEntries, library: library.listLibraryVideos }),
      ),
    search: async (video) => {
      const query = originalSearchQuery(video);
      const answer = await askYtMusic((yt) =>
        withSearchTurn("originals", query, yt.searchSongs(query)),
      );
      return Result.isFailure(answer) ? null : answer.success.songs;
    },
    keep: (videoId, at, found) =>
      store((library) => library.keepOriginalSearch(videoId, at, found)),
    swap: async (writes) => {
      const { swapped, playlistIds } = await store((library) => library.swapEntries(writes));
      if (playlistIds.length > 0) playlistsChanged(playlistIds);
      countEntrySwaps();
      return swapped;
    },
    now: Date.now,
  });
  if (run.pass || run.asked > 0 || run.swapped > 0) appLog("info", TAG, originalRunLine(run));
  // A Library music video's original found: Music Videos counts it.
  if (run.found > 0) originalsFound();
};

let running = false;
let again = false;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Runs on the next free turn, or once the run going on ends. */
const kick = (): void => {
  if (running) {
    again = true;
    return;
  }
  running = true;
  whenFree(() => {
    runOnce()
      .catch((error: unknown) =>
        appLog("warn", TAG, `The search for music videos' originals stopped: ${String(error)}`),
      )
      .finally(() => {
        running = false;
        if (again) {
          again = false;
          later();
        }
      });
  }, "originalSearch");
};

/** Runs once the playlists have been quiet [QUIET_MS]. */
const later = (): void => {
  clearTimeout(timer);
  timer = setTimeout(kick, QUIET_MS);
};

let started = false;

/** Starts the search for originals, and reads Swapped for You into memory. Once per JS runtime. */
export const startOriginalSearch = (): void => {
  if (started) return;
  started = true;
  ensureEntrySwaps();
  onPlaylistsEdited(later);
  kick();
};
