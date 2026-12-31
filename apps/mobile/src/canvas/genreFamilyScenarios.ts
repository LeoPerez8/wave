/**
 * Library › Genres by family (canvas scenarios, #2856): a made-up Library of 28 genres in 12
 * families (`madeUpSongs.ts`), with the counts of the approved pictures. The rest is the app's
 * own: the button that switches the view, a family's row and the Find field.
 */
import type { GenreView } from "@wave/core";

import { madeUpPortrait } from "./madeUpPicture";
import { madeUpSongsChanged, saveMadeUpSongs } from "./madeUpSongs";
import { releaseNoticeSaid } from "./screenScenarios";
import type { CanvasScenario } from "./scenarios";
import { typeInto } from "./typeInto";
import { waitForControl } from "./waitFor";

// not UI text: genre tags with a made-up artist and how many songs each has.
const GENRES: readonly (readonly [tag: string, artist: string, songs: number])[] = [
  ["House", "Night Ferry", 41],
  ["Drum & Bass", "Paper Wolves", 33],
  ["Techno", "Polar Lights Club", 22],
  ["Funk Carioca", "MC Farol", 64],
  ["Funk Mandelão", "DJ Maré Alta", 31],
  ["Funk Brasileiro", "Bonde do Quintal", 23],
  ["Trap", "Lil Harbor", 67],
  ["Hip-Hop", "The Neighbourly", 49],
  ["Rap", "Rua de Vidro", 26],
  ["Bossa Nova", "Varanda Trio", 12],
  ["Lo-Fi", "Quiet Rooms", 9],
  ["Nu Metal", "Iron Orchard", 38],
  ["Heavy Metal", "Cage of Elephants", 16],
  ["MPB", "Marés do Sul", 57],
  ["Pop", "Glasshouse", 72],
  ["Synthpop", "Paper Moonrise", 19],
  ["Indie Pop", "Soft Elevator", 14],
  ["R&B", "Violet Lamp", 44],
  ["Funk", "The Brass Keys", 11],
  ["Rock", "Nothing But Rain", 78],
  ["Alternative Rock", "Queens of the Paper Age", 83],
  ["Indie Rock", "Late Bus Home", 35],
  ["Classic Rock", "Slow Ledger", 27],
  ["Grunge", "Concrete Lungs", 14],
  ["Samba", "Sexta de Chuva", 21],
  ["Pagode", "Os Faróis", 18],
  ["Samba de Raiz", "Velha Varanda", 6],
  ["Soul & Funk", "Second Set", 15],
];

const saveGenreSongs = (): Promise<unknown> =>
  saveMadeUpSongs(
    "Genre families",
    GENRES.flatMap(([genre, artist, songs]) =>
      Array.from({ length: songs }, (_, at) => ({
        title: `${artist} ${at + 1}`,
        artist,
        album: `${artist} I`,
        genre,
        trackNumber: at + 1,
        durationMs: (150 + ((at * 37) % 140)) * 1000,
      })),
    ),
  );

/** Saves the made-up Library and shows Genres in [view], whichever a scenario before left. */
const openGenres = async (view: GenreView): Promise<void> => {
  await releaseNoticeSaid();
  const { genreView } = await import("@/library/genreView");
  genreView.set(view);
  await saveGenreSongs();
  await madeUpSongsChanged();
};

/** The same Library's artists, each with a made-up photo on the phone. */
const openPhotographedArtists = async (): Promise<void> => {
  await releaseNoticeSaid();
  await saveGenreSongs();
  await (await import("./madeUpLibrary")).madeUpSongsLookedUp();
  const { canvasDatabase } = await import("./canvasDatabase");
  const { artistPhotos } = await import("@wave/client/db/schema");
  const { identityKey } = await import("@wave/core");
  const { eq } = await import("drizzle-orm");
  for (const [place, [, artist]] of GENRES.entries()) {
    const path = madeUpPortrait(place);
    canvasDatabase()
      .db.update(artistPhotos)
      .set({ outcome: "found", path, thumbPath: path })
      .where(eq(artistPhotos.artistKey, identityKey(artist)))
      .run();
  }
  const { appRuntime } = await import("@/library/runtime");
  await appRuntime.runPromise((await import("@/library/artistPhotos")).loadArtistPhotos);
  await madeUpSongsChanged();
};

/** The first button on the page whose label starts with [label]. */
const button = (label: string): Promise<HTMLElement> =>
  waitForControl(
    () =>
      [...document.querySelectorAll<HTMLElement>('[role="button"]')].find((node) =>
        node.getAttribute("aria-label")?.startsWith(label),
      ),
    "Genre families scenario",
  );

/** Unfolds the Brazilian funk family by pressing its row. */
const unfold = async (): Promise<void> => {
  const { currentLocalisation } = await import("@/localisation/localisation");
  const { strings } = currentLocalisation();
  (await button(`${strings.discover.brazilianFunk}, `)).click();
  await button(strings.library.play);
};

const find = async (query: string): Promise<void> => {
  const { findPlaceholder } = await import("@wave/core");
  const { currentLocalisation } = await import("@/localisation/localisation");
  const label = findPlaceholder("genres", currentLocalisation().language);
  typeInto(
    await waitForControl(
      () => document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`),
      "Genre families scenario",
    ),
    query,
  );
};

const scenario = (
  name: string,
  shows: string,
  view: GenreView,
  then?: () => Promise<void>,
): CanvasScenario => ({
  name,
  shows,
  route: "/library/genres",
  target: null,
  open: async () => {
    await openGenres(view);
    await then?.();
  },
});

export const GENRE_FAMILY_SCENARIOS: readonly CanvasScenario[] = [
  scenario(
    "genre-families",
    "Genres as 12 families of made-up songs, each bar split by genre; Jazz, of one genre, has no chevron.",
    "families",
  ),
  scenario(
    "genre-families-open",
    "The same with the Brazilian funk family unfolded: Play, Shuffle and its three genres.",
    "families",
    unfold,
  ),
  scenario(
    "genre-families-every-genre",
    "The same Library's 28 genres on their own, each with its family under its name.",
    "genres",
  ),
  scenario(
    "genre-families-find",
    "The families under a query: the families and the genres it finds.",
    "families",
    () => find("funk"),
  ),
  {
    name: "artists-with-photos",
    shows:
      "The same Library's artists with photos on the phone: a tap flies one to its page (#3358).",
    route: "/library/artists",
    target: null,
    open: openPhotographedArtists,
  },
];
