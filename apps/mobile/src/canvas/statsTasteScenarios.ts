/**
 * Stats › Taste and Library (canvas scenarios, #2912 and #2913): made-up songs of seven decades and a year of
 * plays in place of the snapshot's history (in memory; the snapshot file never changes).
 */
import { setCanvasOnline } from "./canvasConnectivity";
import { madeUpSongsChanged, saveMadeUpSongs } from "./madeUpSongs";
import { releaseNoticeSaid } from "./screenScenarios";
import type { UntargetedScenario } from "./scenarios";
import { waitForControl } from "./waitFor";

const FOLDER = "Stats taste";

// not UI text: made-up artists with their genre.
const ARTISTS: readonly (readonly [artist: string, genre: string])[] = [
  ["The Harbor Lights", "Rock"],
  ["Violet Lamp", "Pop"],
  ["Lil Harbor", "Hip-Hop"],
  ["Night Ferry", "Electronic"],
  ["Ana Moura Lins", "MPB"],
  ["Cage of Elephants", "Metal"],
];
/** Each genre's plays a month, first and last: Rock falls as Pop and Hip-Hop rise. */
const MONTHLY: readonly (readonly [first: number, last: number])[] = [
  [44, 34],
  [18, 22],
  [7, 15],
  [12, 11],
  [10, 10],
  [9, 8],
];
/** The years an artist's songs came out, each of them as often as it is heard. */
const YEARS = [
  2024, 2006, 2016, 2023, 2005, 2012, 2025, 2022, 2007, 2018, 2021, 2006, 2014, 2023, 2011, 1994,
  2024, 2008, 2019, 2022, 2004, 2017, 2023, 2013, 2020,
];
/** Songs of long ago, each heard once or twice. */
const OLDEST = [1967, 1974, 1986, 1988, 1986] as const;

// not UI text: made-up titles.
const WORDS = ["Window", "Tide", "Elevator", "Postcard", "Garden", "Ledger", "Orchard"] as const;
const FIRST = ["Second", "Low", "Slow", "Glass", "Paper", "Long", "Quiet", "Late", "Iron"] as const;
const titleOf = (at: number): string =>
  `${FIRST[at % FIRST.length]!} ${WORDS[(at * 3) % WORDS.length]!}`;

/** Every song, an artist's together, and the oldest after them as the first artist's. */
const SONGS = [
  ...ARTISTS.flatMap(([artist, genre], place) =>
    YEARS.map((year, at) => ({ artist, genre, year, title: titleOf(place * YEARS.length + at) })),
  ),
  ...OLDEST.map((year, at) => ({
    artist: ARTISTS[0]![0],
    genre: ARTISTS[0]![1],
    year,
    title: `${titleOf(at * 5)} II`,
  })),
];

const MONTHS = 12;

/** The year's plays: a song's place in SONGS and how many months ago, in the order played. */
const yearOfPlays = (): readonly { readonly song: number; readonly ago: number }[] => {
  const turns = ARTISTS.map(() => 0);
  const heard = Array.from({ length: MONTHS }, (_, month) =>
    MONTHLY.flatMap(([first, last], place) =>
      Array.from({ length: Math.round(first + ((last - first) * month) / (MONTHS - 1)) }, () => ({
        song: place * YEARS.length + (turns[place]!++ % YEARS.length),
        ago: MONTHS - 1 - month,
      })),
    ),
  ).flat();
  const oldest = OLDEST.map((_, at) => ({ song: ARTISTS.length * YEARS.length + at, ago: at }));
  return [...heard, ...oldest];
};

/** Mostly the phone, some of it in the car and at the computer. */
const sourceOf = (at: number) => (at % 9 === 4 ? "auto" : at % 6 === 1 ? "desktop" : "phone");

/** Saves SONGS and replaces the canvas's plays with their year, or with none when [empty]. */
const madeUpYear = async (empty: boolean): Promise<void> => {
  // These artists don't exist, and their rows would look for photos.
  setCanvasOnline(false);
  await saveMadeUpSongs(
    FOLDER,
    SONGS.map((song, at) => ({
      ...song,
      album: `${song.artist} ${song.year}`,
      trackNumber: at + 1,
      durationMs: 180_000,
    })),
  );
  const { recordPlay } = await import("@wave/client/db/playHistory");
  const { canvasDatabase } = await import("./canvasDatabase");
  const { readLibrary } = await import("./libraryRead");
  const { playHistoryChanged } = await import("@/playback/PlayHistory");
  const { db, exec, row } = canvasDatabase();
  exec("DELETE FROM play_events");
  const saved = row(
    "SELECT json_group_object(path, id) AS ids FROM tracks WHERE path LIKE '%/' || ? || '/%'",
    [FOLDER],
  );
  const ids = JSON.parse(String(saved?.ids)) as Record<string, number>;
  const today = new Date();
  const plays = empty ? [] : yearOfPlays();
  plays.forEach(({ song, ago }, at) => {
    // On a month's first day, in the small hours: before now in any month.
    const month = new Date(today.getFullYear(), today.getMonth() - ago, 1);
    recordPlay(db, {
      trackId: String(ids[`/storage/emulated/0/Music/${FOLDER}/${song}.m4a`]),
      context: null,
      startedAt: month.getTime() + at,
      listenedMs: 180_000,
      durationMs: 180_000,
      endReason: "completed",
      counted: true,
      source: sourceOf(at),
    });
  });
  exec("UPDATE play_events SET ongoing = 0");
  await readLibrary((store) => store.playsWrittenElsewhere);
  await madeUpSongsChanged();
  playHistoryChanged();
};

const scenario = (
  name: string,
  shows: string,
  route: string,
  empty: boolean,
  text: () => Promise<string>,
): UntargetedScenario => ({
  name,
  route,
  target: null,
  shows,
  open: async () => {
    await releaseNoticeSaid();
    await madeUpYear(empty);
    const wanted = await text();
    await waitForControl(
      () => (document.body.textContent?.includes(wanted) === true ? true : null),
      name,
    );
  },
});

const localised = async () =>
  (await import("@/localisation/localisation")).currentLocalisation().strings;
const taste = async () => (await localised()).statsTaste;

export const STATS_TASTE_SCENARIOS: readonly UntargetedScenario[] = [
  scenario(
    "stats-taste",
    "Stats' Taste and Library over a made-up year: every section.",
    "/library/stats/taste",
    false,
    async () => (await taste()).age,
  ),
  scenario(
    "stats-taste-short",
    "The same page with nothing heard: too little to say.",
    "/library/stats/taste",
    true,
    async () => (await taste()).notEnough,
  ),
  scenario(
    "stats-decade",
    "The songs of the 2000s, most played first, as a tap on that decade's bar lists them.",
    "/library/stats/decade/2000",
    false,
    async () => SONGS[1]!.title,
  ),
  scenario(
    "stats-never-played",
    "The canvas Library's songs outside the made-up year, never played, by title.",
    "/library/stats/never-played",
    false,
    async () => (await localised()).stats.periods.all.label,
  ),
];
