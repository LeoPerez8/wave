import {
  healthFixStarted,
  healthMark,
  healthRunEnded,
  libraryHealth,
  NO_HEALTH_RUN,
  ONLINE_PROBLEMS,
  type LibraryHealth,
} from "@wave/core";
import type { UntargetedScenario } from "./scenarios";
import { releaseNoticeSaid } from "./screenScenarios";
import { waitForControl } from "./waitFor";

/**
 * Library Health's states (Settings › Library › Library Health). The counts are the snapshot's
 * own, counted before the page opens as the app does after a scan; what the snapshot can't
 * hold (a Fix Songs run, no network, duplicates, every song in order) is set on the page's
 * stores, the same ones the run and the network move.
 */

const PAGE = "/settings/library-health";

const healthStores = () => import("@/library/libraryHealth");

/** The count, once read: every scenario starts from the snapshot's. */
const readyCount = async () => {
  // The release dates' one-time notice is said: it would cover the page.
  await releaseNoticeSaid();
  const { countLibraryHealth, healthCountStore } = await healthStores();
  if (healthCountStore.get().status !== "ready") await countLibraryHealth();
  return waitForControl(() => {
    const state = healthCountStore.get();
    return state.status === "ready" ? state : null;
  }, "Library Health");
};

const scenario = (
  name: string,
  route: string,
  shows: string,
  open: () => Promise<void> = async () => {},
): UntargetedScenario => ({
  name,
  route,
  shows,
  target: null,
  // Every state, its own opening or none: the release dates' notice would cover the page as
  // the Library's lookup starts, seconds after the page opens.
  open: async () => {
    await releaseNoticeSaid();
    await open();
  },
});

/**
 * Keeps what a scenario set on the count. The launch scan ends seconds after the page opens,
 * and its count reads the snapshot again, which holds none of it (no duplicates, every cover):
 * that count is undone. A count over the same songs (a Leave as Is tapped on the canvas) lands.
 */
const holdCount = async (): Promise<void> => {
  const { healthCountStore } = await healthStores();
  let held = healthCountStore.get();
  healthCountStore.subscribe(() => {
    const next = healthCountStore.get();
    if (held.status === "ready" && next.status === "ready" && next.files !== held.files)
      healthCountStore.set(held);
    else held = next;
  });
};

/** A Fix Songs run on every online problem, [done] of [total] songs in. */
const fixing = async (done: number, total: number): Promise<void> => {
  const { health } = await readyCount();
  const { fixSongsRun, healthView } = await healthStores();
  const { state } = healthFixStarted(NO_HEALTH_RUN, health, ONLINE_PROBLEMS);
  healthView.update((view) => ({ ...view, run: state }));
  fixSongsRun.set({ status: "running", done, total });
};

/**
 * Duplicates the snapshot lacks (it has none): its songs of the same title and credit, two by
 * two, as if they were the same recording on the same album.
 */
const withDuplicates = async (): Promise<void> => {
  const { files, health } = await readyCount();
  const { showHealthOf } = await healthStores();
  const byName = new Map<string, number[]>();
  for (const file of files) {
    const key = `${file.title.toLowerCase()}\u001f${file.artist.toLowerCase()}`;
    byName.set(key, [...(byName.get(key) ?? []), file.id]);
  }
  const groups = [...byName.values()].filter((ids) => ids.length > 1).map((ids) => ({ ids }));
  const next: LibraryHealth = {
    ...health,
    duplicates: groups,
    counts: { ...health.counts, duplicates: { ids: groups.flatMap((g) => g.ids), left: [] } },
  };
  await showHealthOf(files, next);
};

export const LIBRARY_HEALTH_SCENARIOS: readonly UntargetedScenario[] = [
  scenario(
    "library-health",
    PAGE,
    "Library Health on the snapshot: its share in order and each count, with Fix and See.",
  ),
  scenario(
    "library-health-counting",
    PAGE,
    "Library Health opened before its first count (the app counts after each scan): skeletons where the counts go.",
    async () => {
      const { files } = await readyCount();
      const { healthCountStore } = await healthStores();
      healthCountStore.set({ status: "counting", total: files.length });
    },
  ),
  scenario(
    "library-health-fixing",
    PAGE,
    "Library Health during Fix: the run's progress in the header, Fixing… and Queued, Cancel.",
    () => fixing(212, 595),
  ),
  scenario(
    "library-health-done",
    PAGE,
    "Library Health after Fix: what's left says Not found with See, and Fix Songs' toast.",
    async () => {
      const { health } = await readyCount();
      const { healthView } = await healthStores();
      const { currentLocalisation } = await import("@/localisation/localisation");
      const { showToast } = await import("@/overlay/toast");
      const { state } = healthFixStarted(NO_HEALTH_RUN, health, ONLINE_PROBLEMS);
      healthView.update((view) => ({ ...view, run: healthRunEnded(state, health, "done") }));
      const { strings } = currentLocalisation();
      const { toast } = strings.fixSongs;
      // Fix Songs' own toast, with See as the run's end gives it.
      void showToast([toast.fixedSongs(509), toast.notFound(86)].join(" · "), {
        label: strings.libraryHealth.actions.see,
        run: () => {},
      });
    },
  ),
  scenario(
    "library-health-offline",
    PAGE,
    "Library Health offline: the header says so, Fix greyed; Duplicates and Leave as Is still work.",
    async () => {
      await readyCount();
      const { healthView } = await healthStores();
      healthView.update((view) => ({ ...view, online: false }));
    },
  ),
  scenario(
    "library-health-lookups-off",
    PAGE,
    "Library Health with Fix Songs Online off: a note with Turn On, the online rows without Fix.",
    async () => {
      await readyCount();
      const { setLyricsAndGenreLookupsEnabled } = await import("@/settings/lyricsAndGenre");
      setLyricsAndGenreLookupsEnabled(false);
    },
  ),
  scenario(
    "library-health-stopped",
    PAGE,
    "Library Health after a run stopped on failures in a row: No Genre says Deezer didn't answer, Try Again.",
    async () => {
      await readyCount();
      const { healthView } = await healthStores();
      healthView.update((view) => ({
        ...view,
        run: { ...NO_HEALTH_RUN, stopped: { problem: "genre", service: "Deezer" } },
      }));
    },
  ),
  scenario(
    "library-health-in-order",
    PAGE,
    "Library Health with nothing to see: one line on what's in order, then Left as Is.",
    async () => {
      const { files } = await readyCount();
      const { showHealthOf } = await healthStores();
      // Every song complete, but for two instrumentals left without lyrics.
      const complete = files.map((file, index) => ({
        ...file,
        genre: file.genre ?? "Rock",
        hasLyrics: index >= 2,
        thumbPath: file.thumbPath ?? "cover",
        year: file.year ?? 2000,
        trackNumber: file.trackNumber ?? 1,
      }));
      const marks = new Set(complete.slice(0, 2).map((file) => healthMark("lyrics", file)));
      await showHealthOf(complete, libraryHealth(complete, marks));
      await holdCount();
    },
  ),
  scenario(
    "library-health-cover",
    `${PAGE}/cover`,
    "No Cover's list: the albums, with how many of their songs lack a cover, and Fix. A tap opens the album; a long press its menu, ending with Leave as Is.",
    async () => {
      const { files, health } = await readyCount();
      if (health.counts.cover.ids.length > 0) return;
      // The snapshot has every cover: three of its albums lose theirs.
      const { showHealthOf } = await healthStores();
      const albums = [...new Set(files.map((file) => file.albumId))].slice(0, 3);
      const coverless = files.map((file) =>
        albums.includes(file.albumId) ? { ...file, thumbPath: null } : file,
      );
      await showHealthOf(coverless, libraryHealth(coverless));
      await holdCount();
    },
  ),
  scenario(
    "library-health-lyrics",
    `${PAGE}/lyrics`,
    "No Lyrics' list: the songs (a tap plays the list from one), and Fix on top.",
  ),
  scenario(
    "library-health-lyrics-menu",
    `${PAGE}/lyrics`,
    "A song's long-press menu in No Lyrics: its usual entries, its list ending with Leave as Is (and for the album), More keeping its own.",
    async () => {
      const { health, rows } = await readyCount();
      const id = health.counts.lyrics.ids[0];
      const song = id === undefined ? undefined : rows.songs.get(id);
      if (song === undefined) return;
      const row = await waitForControl(
        () =>
          [...document.querySelectorAll<HTMLElement>('[role="button"]')].find((node) =>
            node.getAttribute("aria-label")?.startsWith(song.title),
          ),
        "Library Health",
      );
      const { openHealthSongMenu } = await import("@/settings/LibraryHealthList");
      const { runPressedAt } = await import("@/motion/pressedRect");
      const { x, y, width, height } = row.getBoundingClientRect();
      // The long press: the row stays lit above the menu, as a held row does.
      runPressedAt({ left: x, top: y, right: x + width, bottom: y + height }, () =>
        openHealthSongMenu("lyrics", song),
      );
    },
  ),
  scenario(
    "library-health-left",
    `${PAGE}/left`,
    "Left as Is: three songs set aside for lyrics (one also for its genre), the problem first, each with Undo.",
    async () => {
      const { health } = await readyCount();
      const { leaveAsIs } = await healthStores();
      const lyrics = health.counts.lyrics.ids.slice(0, 3);
      leaveAsIs("lyrics", lyrics);
      const genre = health.counts.genre.ids.find((id) => lyrics.includes(id));
      if (genre !== undefined) leaveAsIs("genre", [genre]);
    },
  ),
  scenario(
    "library-health-duplicates",
    `${PAGE}/duplicates`,
    "Duplicates: each pair's copies with format, size, plays, star and playlists, Stays and Goes.",
    async () => {
      await withDuplicates();
      await holdCount();
    },
  ),
  scenario(
    "library-health-duplicates-swapped",
    `${PAGE}/duplicates`,
    "Duplicates after a tap on Goes: that copy stays instead, and the button keeps the chosen copies.",
    async () => {
      await withDuplicates();
      const { healthCountStore, keepCopy } = await healthStores();
      const state = healthCountStore.get();
      const group = state.status === "ready" ? state.health.duplicates[0] : undefined;
      if (group === undefined) return;
      keepCopy(Math.min(...group.ids), Math.min(...group.ids));
      await holdCount();
    },
  ),
  scenario(
    "library-health-resolved",
    PAGE,
    "Library Health after Keep the Best in All: Duplicates at zero and the toast with the space freed.",
    async () => {
      await withDuplicates();
      const { healthCountStore, healthView, duplicateChoices, resolveDuplicates, trashRequest } =
        await healthStores();
      const state = healthCountStore.get();
      if (state.status !== "ready") return;
      // Android's confirmation is the system's: the canvas answers yes for it.
      trashRequest.ask = async () => "granted";
      const groups = duplicateChoices(state, healthView.get().kept);
      await resolveDuplicates(groups.map((group) => group.choice));
      await holdCount();
    },
  ),
  scenario(
    "library-health-trash-denied",
    `${PAGE}/duplicates`,
    "Duplicates after Android's trash request was denied: nothing goes, and the toast says so.",
    async () => {
      await withDuplicates();
      const { healthCountStore, healthView, duplicateChoices, resolveDuplicates, trashRequest } =
        await healthStores();
      const state = healthCountStore.get();
      if (state.status !== "ready") return;
      // Android's confirmation is the system's: the canvas answers no for it.
      trashRequest.ask = async () => "denied";
      const groups = duplicateChoices(state, healthView.get().kept);
      await resolveDuplicates(groups.map((group) => group.choice));
      await holdCount();
    },
  ),
];
