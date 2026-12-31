/**
 * Stats' main screen and the Most played, Time listened and Genres pages (#2952), over a made-up
 * year of plays in place of the snapshot's history (in memory; the snapshot file never changes).
 */
import { replaceWithSongPlays, type SongPlay } from "./madeUpSongPlays";
import { nowPlaying, releaseNoticeSaid } from "./screenScenarios";
import type { UntargetedScenario } from "./scenarios";
import { waitForControl } from "./waitFor";

// not UI text: made-up artists with their genre, the most played first.
const ARTISTS: readonly (readonly [artist: string, genre: string])[] = [
  ["The Harbor Lights", "Rock"],
  ["Violet Lamp", "Pop"],
  ["Ana Moura Lins", "MPB"],
  ["Night Ferry", "Electronic"],
  ["Lil Harbor", "Hip-Hop"],
  ["Cage of Elephants", "Metal"],
  ["Orchard Quartet", "Classical"],
];
// not UI text: made-up titles. The last of each artist's is new this month.
const TITLES = ["Second Window", "Low Tide", "Slow Elevator", "Paper Garden", "Late Postcard"];
const SONGS = ARTISTS.flatMap(([artist, genre]) =>
  TITLES.map((title, at) => ({
    title,
    artist,
    genre,
    album: `${artist} ${at < 3 ? "I" : "II"}`,
    trackNumber: at + 1,
    durationMs: 180_000,
  })),
);

const DAYS = 360;
const NEW_FOR = 28;
/** The hours music plays at, the evening's most often. */
const HOURS = [8, 9, 13, 16, 18, 18, 19, 21];
const MINUTE = 60_000;

/** A number from 0 to 1 for [at], the same on every run. */
const noise = (at: number): number => {
  const value = Math.sin(at * 12.9898) * 43_758.5453;
  return value - Math.floor(value);
};

/** Some plays on most days of the last 12 months, Fridays' evenings longer; only two when [short]. */
const yearOfPlays = (short: boolean): readonly SongPlay[] => {
  const now = Date.now();
  if (short) return [1, 2].map((ago) => ({ song: 0, startedAt: now - ago * 60 * MINUTE }));
  return Array.from({ length: DAYS }, (_, index) => {
    const ago = DAYS - 1 - index;
    const date = new Date(now);
    date.setDate(date.getDate() - ago);
    const count = noise(ago) < 0.05 ? 0 : 2 + Math.floor(noise(ago + 500) * 4);
    return Array.from({ length: count }, (_play, at): SongPlay => {
      const seed = ago * 7 + at;
      const hour = HOURS[Math.floor(noise(seed) * HOURS.length)]!;
      const long = date.getDay() === 5 && hour === 18;
      // Squared, so the first artists and songs come round more.
      const artist = Math.floor(noise(seed + 90) ** 2 * ARTISTS.length);
      const known = ago < NEW_FOR ? TITLES.length : TITLES.length - 1;
      const title = Math.floor(noise(seed + 33) ** 2 * known);
      return {
        song: artist * TITLES.length + title,
        startedAt: new Date(date).setHours(hour, at * 13, 0, 0),
        listenedMs: Math.round((long ? 40 : 6) + noise(seed + 7) * 25) * MINUTE,
      };
    });
  })
    .flat()
    .filter(({ startedAt }) => startedAt < now)
    .sort((a, b) => a.startedAt - b.startedAt);
};

const strings = async () =>
  (await import("@/localisation/localisation")).currentLocalisation().strings;

const scenario = (
  name: string,
  shows: string,
  route: string,
  { short = false, after }: { short?: boolean; after?: () => Promise<void> } = {},
): UntargetedScenario => ({
  name,
  route,
  target: null,
  shows,
  open: async () => {
    await releaseNoticeSaid();
    await replaceWithSongPlays("Stats main", SONGS, yearOfPlays(short));
    await after?.();
  },
});

export const STATS_MAIN_SCENARIOS: readonly UntargetedScenario[] = [
  scenario(
    "stats-main",
    "Stats over a made-up year: Time listened, its cards, Most played, Genres, the map of hours and Discovery.",
    "/library/stats",
  ),
  // With the plays its Recap reads: a tap opens it from the card.
  scenario(
    "now-playing-library-album",
    "Now Playing on a song whose album line opens its page.",
    "/",
    {
      after: async () => {
        const { canvasDatabase } = await import("./canvasDatabase");
        const { playTrackIds } = await import("@/playback/actions");
        const song = canvasDatabase().row("SELECT id FROM tracks ORDER BY id DESC LIMIT 1", []);
        if (song !== undefined)
          await playTrackIds([Number(song["id"])], new Set(), 0, { kind: "songs", id: null });
        await nowPlaying();
      },
    },
  ),
  scenario("home-recap", "Home announcing the 2026 year in music.", "/", {
    after: async () =>
      (await import("@/stats/preparedRecap")).prepareRecap({ kind: "year", year: 2026 }),
  }),
  scenario("stats-main-artists", "The same screen on Most played's Artists.", "/library/stats", {
    after: async () => {
      const label = (await strings()).stats.facts.artists;
      const tab = await waitForControl(
        () => document.querySelector<HTMLElement>(`[role="tab"][aria-label="${label}"]`),
        "stats-main-artists",
      );
      tab.click();
    },
  }),
  scenario(
    "stats-main-short",
    "Stats with two plays: rows open Habits and Discovery in place of their charts.",
    "/library/stats",
    { short: true },
  ),
  scenario(
    "stats-most-played",
    "Most played's page: the whole ranking under its period and its toggles.",
    "/library/stats/songs",
  ),
  scenario(
    "stats-time-listened",
    "The Time listened page: the average, taller bars and the days with most music.",
    "/library/stats/time-listened",
  ),
  scenario(
    "stats-genres",
    "The Genres page: the podium, every genre with its share and the last 12 months.",
    "/library/stats/genres",
  ),
];
