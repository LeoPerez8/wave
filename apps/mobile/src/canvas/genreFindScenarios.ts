/**
 * Find in genre on a genre's page (canvas scenarios, #2663): a made-up genre of 240 songs, more
 * than the page opens on, saved into this page's database as a scan would save them. The rest is
 * the app's own: the page, its field and what a query finds. Covers are data URIs, and each song has
 * the genre, lyrics and date the app would look up, so nothing asks the network about them. Nothing
 * reaches the snapshot file.
 */
import type { IndexedTrack } from "@wave/client";

import { readLibrary } from "./libraryRead";
import { releaseNoticeSaid } from "./screenScenarios";
import type { CanvasScenario } from "./scenarios";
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
  const { normalizeTrack } = await import("@wave/core");
  const { picture } = await import("./relatedFixture");
  const covers = ARTISTS.map((_, index) => ({
    hash: `canvas-genre-${index}`,
    path: picture(index),
    thumbPath: picture(index),
    palette: {},
  }));
  const tracks = FIRST.flatMap((first, row) =>
    SECOND.map((second, column): IndexedTrack => {
      const place = row * SECOND.length + column;
      const by = (place * 5 + row) % ARTISTS.length;
      return {
        ...normalizeTrack({
          path: `/storage/emulated/0/Music/Harbor Pop/${place}.m4a`,
          title: `${first} ${second}`,
          artist: ARTISTS[by]!,
          album: `${ARTISTS[by]!} ${1 + (row % 3)}`,
          genre: GENRE,
          year: "2019",
          releaseDate: "2019-05-21",
          trackNumber: String(1 + column),
          durationMs: (150 + ((place * 37) % 140)) * 1000,
        }),
        sizeBytes: 4_000_000,
        modifiedAt: 1,
        sampleRate: 44_100,
        bitrateKbps: 256,
        artworkHash: covers[by]!.hash,
        hasLyrics: true,
        // Tagged, so a song played here is never measured: the canvas has no file to read.
        loudness: { trackGainDb: -6, trackPeak: 0.9, albumGainDb: -6, albumPeak: 0.9 },
        explicit: place % 9 === 4 ? "explicit" : "clean",
      };
    }),
  );
  await readLibrary((store) => store.saveBatch(tracks, covers));
  const { publishLibraryChange } = await import("@/library/libraryChanges");
  publishLibraryChange({ kind: "tracks" });
  const genre = (await readLibrary((store) => store.listGenres)).find(({ name }) => name === GENRE);
  if (genre === undefined) throw new Error("Genre scenario: its songs were not saved");
  const { openGenre } = await import("@/library/routes");
  openGenre(genre.id, genre);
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

/** Types [query] in the genre page's field, as the keyboard would. */
const find = async (query: string): Promise<void> => {
  const input = await field();
  input.focus();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, query);
  input.dispatchEvent(new Event("input", { bubbles: true }));
};

const scenario = (name: string, shows: string, query?: string): CanvasScenario => ({
  name,
  shows,
  route: "/library/genres",
  target: null,
  open: async () => {
    await openHarborPop();
    if (query !== undefined) await find(query);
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
