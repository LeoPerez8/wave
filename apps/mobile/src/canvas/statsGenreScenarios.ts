/**
 * Stats › a genre (canvas scenarios, #2906): made-up songs played over the last days in place of
 * the snapshot's history (in memory; the snapshot file never changes), opened from the podium.
 */
import { setCanvasOnline } from "./canvasConnectivity";
import { madeUpSongsChanged, saveMadeUpSongs } from "./madeUpSongs";
import { releaseNoticeSaid } from "./screenScenarios";
import type { UntargetedScenario } from "./scenarios";
import { waitForControl } from "./waitFor";

// not UI text: made-up songs with their artist, genre and counted plays.
const SONGS: readonly (readonly [title: string, artist: string, genre: string, plays: number])[] = [
  ["Night Ferry", "The Harbor Lights", "Rock", 9],
  ["Second Window", "Coast Radio", "Rock", 5],
  ["Long Way North", "Coast Radio", "Rock", 4],
  ["Everything We Left on the Kitchen Table", "Mirror Club", "Rock", 4],
  ["Slow Elevator", "Mirror Club", "Indie Rock", 4],
  ["Low Tide", "The Harbor Lights feat. Coast Radio", "Rock", 3],
  ["Concrete Lungs", "Late Bus Home", "Grunge", 3],
  ["Paper Age", "Late Bus Home", "Alternative Rock", 3],
  ["Glass Garden", "June Avenue", "Rock", 2],
  ["Postcards", "June Avenue", "Rock; Pop", 2],
  ["Glasshouse", "Violet Lamp", "Pop", 9],
  ["Coisa de Domingo", "Ana Moura Lins", "MPB", 7],
  ["Varanda", "Trio Varanda", "Samba", 5],
  ["Iron Orchard", "Cage of Elephants", "Metal", 3],
];

/**
 * Replaces the canvas's plays with those of SONGS, each song's a few hours apart. The phone goes
 * offline first: these artists don't exist, and their rows would look for photos.
 */
const madeUpPlays = async (): Promise<void> => {
  setCanvasOnline(false);
  const folder = "Stats genres";
  await saveMadeUpSongs(
    folder,
    SONGS.map(([title, artist, genre], at) => ({
      title,
      artist,
      album: `${artist} I`,
      genre,
      trackNumber: at + 1,
      durationMs: 180_000,
    })),
  );
  const { recordPlay } = await import("@wave/client/db/playHistory");
  const { canvasDatabase } = await import("./canvasDatabase");
  const { readLibrary } = await import("./libraryRead");
  const { playHistoryChanged } = await import("@/playback/PlayHistory");
  const { db, exec } = canvasDatabase();
  exec("DELETE FROM play_events");
  const ids = new Map(
    (await readLibrary((store) => store.listSongs)).map((song) => [song.path, song.id]),
  );
  const now = Date.now();
  SONGS.forEach(([, , , plays], at) => {
    const id = ids.get(`/storage/emulated/0/Music/${folder}/${at}.m4a`);
    if (id === undefined) throw new Error("stats-genre: its songs were not saved");
    for (let play = 1; play <= plays; play++)
      recordPlay(db, {
        trackId: String(id),
        context: null,
        startedAt: now - play * 7 * 3_600_000 - at * 60_000,
        listenedMs: 180_000,
        durationMs: 180_000,
        endReason: "completed",
        counted: true,
        source: "phone",
      });
  });
  await readLibrary((store) => store.playsWrittenElsewhere);
  await madeUpSongsChanged();
  playHistoryChanged();
};

/** Opens the largest genre of the last 30 days, as a tap on its bar does. */
const openTopGenre = async (): Promise<void> => {
  const { genreFamilyName } = await import("@wave/core");
  const { appRuntime } = await import("@/library/runtime");
  const { Stats } = await import("@/stats/Stats");
  const { currentLocalisation } = await import("@/localisation/localisation");
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  const [top] = await appRuntime.runPromise(Stats.use((stats) => stats.topGenres("month")));
  if (top === undefined) throw new Error("stats-genre: no genre was played in the last 30 days");
  const { strings } = currentLocalisation();
  const label = strings.stats.genreBarLabel(
    1,
    genreFamilyName(top.family.name, strings),
    strings.stats.genrePercent(top.share),
  );
  const bar = await waitForControl(
    () => document.querySelector<HTMLElement>(`[role="button"][aria-label="${label}"]`),
    "stats-genre",
  );
  bar.click();
};

const scenario = (name: string, shows: string, then?: () => Promise<void>): UntargetedScenario => ({
  name,
  shows,
  route: "/library/stats",
  target: null,
  open: async () => {
    await releaseNoticeSaid();
    await madeUpPlays();
    await openTopGenre();
    await then?.();
  },
});

export const STATS_GENRE_SCENARIOS: readonly UntargetedScenario[] = [
  scenario("stats-genre", "The most played genre's page, opened from its bar on Stats: its songs."),
  scenario("stats-genre-artists", "The same page on its Artists tab.", async () => {
    const { currentLocalisation } = await import("@/localisation/localisation");
    const label = currentLocalisation().strings.stats.facts.artists;
    const tab = await waitForControl(
      () => document.querySelector<HTMLElement>(`[role="tab"][aria-label="${label}"]`),
      "stats-genre-artists",
    );
    tab.click();
  }),
];
