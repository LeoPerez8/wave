/**
 * Songs with a genre beside their own (canvas scenarios, #2813): a made-up Library
 * (`madeUpSongs.ts`) whose Rock songs and songs without a tag have Nu Metal or Dream Pop beside,
 * kept as the genre pass keeps them. Lookups go off first: these songs don't exist.
 */
import type { PreciseGenre } from "@wave/core";

import {
  madeUpSongsChanged,
  openMadeUpGenre,
  saveMadeUpSongs,
  type MadeUpSong,
} from "./madeUpSongs";
import { releaseNoticeSaid } from "./screenScenarios";
import type { CanvasScenario } from "./scenarios";

// not UI text: made-up artists and songs, with the tags they carry.
const NU_METAL = "Nu Metal";
const DREAM_POP = "Dream Pop";
const PROBABLY = (genre: string): PreciseGenre => ({ genre, confirmed: false, origin: "wikidata" });
const SURELY = (genre: string): PreciseGenre => ({ genre, confirmed: true, origin: "wikidata" });

/** Title, artist, tag (null: none) and the genre beside it. */
const SONGS: readonly (readonly [string, string, string | null, PreciseGenre?])[] = [
  ["Amber Static", "Cage of Elephants", "Rock", PROBABLY(NU_METAL)],
  ["Borrowed Teeth", "Iron Orchard", NU_METAL],
  ["Concrete Lungs", "Iron Orchard", NU_METAL],
  ["Dial Tone", "Cage of Elephants", "Rock", PROBABLY(NU_METAL)],
  ["Everything Buzzes", "Paper Wolves, Cage of Elephants, Marés do Sul", null, PROBABLY(NU_METAL)],
  ["Fault Line", "Paper Wolves", "Rock", SURELY(NU_METAL)],
  ["Gravel Hymn", "Iron Orchard", NU_METAL],
  ["Half a Riot", "Paper Wolves", "Rock", PROBABLY(NU_METAL)],
  ["Idle Hands, Loud Room", "Cage of Elephants", "Rock", PROBABLY(NU_METAL)],
  ["Join the Noise Floor", "Iron Orchard", NU_METAL],
  ["Knuckle Radio", "Paper Wolves", "Rock", SURELY(NU_METAL)],
  ["Late Bus Home", "Nothing But Rain", "Rock"],
  ["Morning Ferry", "Nothing But Rain", "Rock"],
  ["North of the Harbor", "Nothing But Rain", "Rock"],
  ["Violet Lamp", "Night Ferry", null, PROBABLY(DREAM_POP)],
  ["Winter Canal", "Night Ferry", null, PROBABLY(DREAM_POP)],
  ...["Maré Cheia", "Rua de Vidro", "Sexta de Chuva", "Varanda", "Quintal"].map(
    (title) => [title, "Marés do Sul", "MPB"] as const,
  ),
  ...["Blue Ledger", "Second Set", "Slow Elevator"].map(
    (title) => [title, "The Brass Keys", "Jazz"] as const,
  ),
  ...["Glasshouse", "Undertow", "Paper Moonrise", "Soft Machinery"].map(
    (title) => [title, "Polar Lights Club", "Synthpop"] as const,
  ),
  ...["Rain on Tin", "White Noise, Eight Hours", "Fan in the Hallway"].map(
    (title) => [title, "Quiet Rooms", "Sleep Noise"] as const,
  ),
  ...["Feedback Garden", "Wall of Teeth"].map((title) => [title, "Hiss", "Noise"] as const),
];

/** Saves the made-up Library; [decided]: with the genres beside its songs' own. */
const savedLibrary = async (decided: boolean): Promise<void> => {
  await releaseNoticeSaid();
  const { setLyricsAndGenreLookupsEnabled } = await import("@/settings/lyricsAndGenre");
  setLyricsAndGenreLookupsEnabled(false);
  await saveMadeUpSongs(
    "Probable genres",
    SONGS.map(([title, artist, genre], at): MadeUpSong => ({
      title,
      artist,
      album: `${artist.split(",")[0]!} I`,
      ...(genre === null ? {} : { genre }),
      trackNumber: 1 + at,
      durationMs: (150 + ((at * 37) % 140)) * 1000,
    })),
  );
  if (decided) {
    const { canvasDatabase } = await import("./canvasDatabase");
    const { keepTaggedTrackDecision } = await import("@wave/client/db/genreClassifications");
    const { db, row } = canvasDatabase();
    for (const [title, , , beside] of SONGS) {
      const id = row("SELECT id FROM tracks WHERE title = ?", [title])?.id;
      if (beside === undefined || typeof id !== "number") continue;
      keepTaggedTrackDecision(db, id, { recording: `canvas ${id}`, rules: "canvas", beside });
    }
  }
  await madeUpSongsChanged();
};

const scenario = (
  name: string,
  shows: string,
  decided: boolean,
  genre?: string,
): CanvasScenario => ({
  name,
  shows,
  route: "/library/genres",
  target: null,
  open: async () => {
    await savedLibrary(decided);
    if (genre !== undefined) await openMadeUpGenre(genre);
  },
});

export const PROBABLE_GENRE_SCENARIOS: readonly CanvasScenario[] = [
  scenario(
    "genres-with-probable",
    "Genres counting made-up songs a genre is only probable for: Dream Pop holds no others. Sleep noise reads as Noise, apart from a listener's own Noise tag.",
    true,
  ),
  scenario(
    "genres-without-probable",
    "The same Library before any song has a genre beside its own.",
    false,
  ),
  scenario(
    "genre-with-probable",
    "Nu Metal's page: its own songs, two confirmed beside Rock, and the probable ones marked.",
    true,
    NU_METAL,
  ),
  scenario(
    "genre-without-probable",
    "Rock's page in the same Library: the songs marked in Nu Metal are here with no mark.",
    true,
    "Rock",
  ),
];
