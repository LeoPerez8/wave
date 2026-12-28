/**
 * Stats › a genre (canvas scenarios, #2906): made-up songs played over the last days in place of
 * the snapshot's history (in memory; the snapshot file never changes), opened from the podium.
 */
import { replaceWithSongPlays } from "./madeUpSongPlays";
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
  const now = Date.now();
  await replaceWithSongPlays(
    "Stats genres",
    SONGS.map(([title, artist, genre], at) => ({
      title,
      artist,
      album: `${artist} I`,
      genre,
      trackNumber: at + 1,
      durationMs: 180_000,
    })),
    SONGS.flatMap(([, , , plays], song) =>
      Array.from({ length: plays }, (_, play) => ({
        song,
        startedAt: now - (play + 1) * 7 * 3_600_000 - song * 60_000,
      })),
    ),
  );
};

/** Opens the largest genre of the last 30 days, as a tap on its bar does. */
const openTopGenre = async (): Promise<void> => {
  const { genreFamilyName } = await import("@wave/core");
  const { appRuntime } = await import("@/library/runtime");
  const { Stats } = await import("@/stats/Stats");
  const { currentLocalisation } = await import("@/localisation/localisation");
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  const [top] = await appRuntime.runPromise(Stats.use((stats) => stats.genres("month")));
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
    // Stats stays mounted behind this route with an Artists tab of its own.
    const { genre, facts, plays } = currentLocalisation().strings.stats;
    const tab = await waitForControl(
      () =>
        document.querySelector<HTMLElement>(
          `[aria-label="${genre.tabs}"] [role="tab"][aria-label="${facts.artists}"]`,
        ),
      "stats-genre-artists",
    );
    tab.click();
    await waitForControl(
      () => (document.body.innerText.includes(plays(12)) ? tab : null),
      "genre Artists selected",
    );
  }),
];
