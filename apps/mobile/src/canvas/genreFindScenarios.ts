/**
 * Find in genre on a genre's page (canvas scenarios, #2663): a made-up genre of 240 songs, more
 * than the page opens on (`madeUpSongs.ts`). The rest is the app's own: the page, its field and
 * what a query finds.
 */
import { madeUpSongsChanged, openMadeUpGenre, saveMadeUpSongs } from "./madeUpSongs";
import { releaseNoticeSaid } from "./screenScenarios";
import type { CanvasScenario } from "./scenarios";
import { typeInto } from "./typeInto";
import { waitForControl } from "./waitFor";

// not UI text: a made-up genre, its artists and the words its songs' titles are made of.
const GENRE = "Harbor Pop";
const ARTISTS = [
  "Night Ferry",
  "Os Faróis",
  "The Neighbourly",
  "Cage of Elephants",
  "Polar Monkeys",
  "The Brass Keys",
  "Nothing But Rain",
  "Queens of the Paper Age",
];
const FIRST = [
  "Amber",
  "Borrowed",
  "Carry Me to the",
  "Distant",
  "Every",
  "Falling",
  "Glass",
  "Hollow",
  "Idle",
  "July",
  "Kinder",
  "Lonely",
  "Morning",
  "No More",
  "Open",
  "Paper",
  "Quiet",
  "Restless",
  "Silver",
  "Tender",
  "Under the",
  "Violet",
  "Winter",
  "Yellow",
];
const SECOND = [
  "Avenue",
  "Bridge",
  "Canal",
  "Field",
  "Garden",
  "Harbor",
  "Lamp",
  "Marés",
  "River",
  "Tide",
];

/** Saves the made-up genre's songs and opens its page, over Library › Genres. */
const openHarborPop = async (): Promise<void> => {
  await releaseNoticeSaid();
  await saveMadeUpSongs(
    GENRE,
    FIRST.flatMap((first, row) =>
      SECOND.map((second, column) => {
        const place = row * SECOND.length + column;
        const artist = ARTISTS[(place * 5 + row) % ARTISTS.length]!;
        return {
          title: `${first} ${second}`,
          artist,
          album: `${artist} ${1 + (row % 3)}`,
          genre: GENRE,
          trackNumber: 1 + column,
          durationMs: (150 + ((place * 37) % 140)) * 1000,
          explicit: place % 9 === 4,
        };
      }),
    ),
  );
  await madeUpSongsChanged();
  await openMadeUpGenre(GENRE);
  await field();
};

/** The genre page's Find field; the page under it (Library › Genres) keeps one of its own. */
const field = async (): Promise<HTMLInputElement> => {
  const { findPlaceholder } = await import("@wave/core");
  const { currentLocalisation } = await import("@/localisation/localisation");
  const label = findPlaceholder("genre", currentLocalisation().language);
  return waitForControl(
    () => document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`),
    "Genre scenario",
  );
};

const scenario = (name: string, shows: string, query?: string): CanvasScenario => ({
  name,
  shows,
  route: "/library/genres",
  target: null,
  open: async () => {
    await openHarborPop();
    if (query !== undefined) typeInto(await field(), query);
  },
});

export const GENRE_FIND_SCENARIOS: readonly CanvasScenario[] = [
  scenario("genre", "A genre of 240 made-up songs: its Find field, count, Play and Shuffle."),
  scenario(
    "genre-find",
    "The same genre with a query typed: the songs found in all of it, no head and no A–Z index.",
    "tide ferry",
  ),
  scenario("genre-find-none", "The same genre with a query no song matches.", "zeppelin"),
];
