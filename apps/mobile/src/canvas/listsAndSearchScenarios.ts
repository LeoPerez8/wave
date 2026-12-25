/**
 * Lists and search (a proposal, #83 to #89): the queue's length, the new sorts and the new Find
 * fields, each on the app's own screens.
 */
import type { BrowseSort, SongSort } from "@wave/core";

import type { NativeYtSong } from "@/native/waveYtMusic";

import { readLibrary } from "./libraryRead";
import type { UntargetedScenario } from "./scenarios";
import { press, releaseNoticeSaid } from "./screenScenarios";
import { typeInto } from "./typeInto";
import { waitForControl } from "./waitFor";

const waitFor = <T>(read: () => T | null | undefined): Promise<T> =>
  waitForControl(read, "Lists and search scenario");

const localisation = async () =>
  (await import("@/localisation/localisation")).currentLocalisation();

const emptyLibrary = async (): Promise<boolean> =>
  (await readLibrary((store) => store.listSongs)).length === 0;

const OLDEST = { key: "lastPlayed", descending: false } as const satisfies BrowseSort & SongSort;
const NEWEST = { key: "lastPlayed", descending: true } as const satisfies BrowseSort & SongSort;

/** Opens the Sort card of the list on screen, sorted by [sort]. */
const openSort = async (sort: typeof OLDEST | typeof NEWEST): Promise<void> => {
  if (await emptyLibrary()) return;
  const { sortLabelFor } = await import("@wave/core");
  const { language, strings } = await localisation();
  await press(strings.library.sortButton(sortLabelFor(language)(sort)));
};

const songsBy = (sort: typeof OLDEST | typeof NEWEST, card: boolean) => async () => {
  await releaseNoticeSaid();
  const { setSongSort } = await import("@/library/songSort");
  setSongSort("songs", sort);
  if (card) await openSort(sort);
};

const albumsBy = (sort: typeof OLDEST | typeof NEWEST, card: boolean) => async () => {
  await releaseNoticeSaid();
  const { setBrowseSort } = await import("@/library/browseSort");
  setBrowseSort("albums", sort);
  if (card) await openSort(sort);
};

/** Playlists by most songs; with [card], its title's card open over it. */
const playlistsBySongs = (card: boolean) => async () => {
  await releaseNoticeSaid();
  const { playlistOrder } = await import("@/library/playlistOrder");
  playlistOrder.set({ sort: "songs", order: [] });
  if (!card) return;
  const { strings } = await localisation();
  const title = await waitFor(() =>
    [...document.querySelectorAll<HTMLElement>("*")].find(
      (node) =>
        node.childElementCount === 0 &&
        node.textContent === strings.tabs.playlists &&
        node.getBoundingClientRect().top < 200 &&
        node.getBoundingClientRect().width > 0,
    ),
  );
  const { runPressedAt } = await import("@/motion/pressedRect");
  const { playlistLayoutTitleLongPress } = await import("@/library/playlistLayout");
  const { left, top, right, bottom } = title.getBoundingClientRect();
  runPressedAt({ left, top, right, bottom }, playlistLayoutTitleLongPress.open);
};

/** Made-up songs, each with the days since it was recognized. */
const HEARD = [
  ["Harbor Lights", "Night Ferry", 9],
  ["Low Lamp", "The Lanterns", 9],
  ["Glass Tide", "Marina Sol", 4],
  ["Paper Moonrise", "Night Ferry", 4],
  ["Slow Harbor", "Os Faróis", 1],
  ["North Window", "The Lanterns", 0],
  ["Ferry Home", "Night Ferry", 0],
] as const;

const madeUp = (title: string, artist: string, at: number): NativeYtSong => ({
  videoId: `canvas-${at}`,
  title,
  artists: [artist],
  album: null,
  durationMs: 200_000 + at * 15_000,
  artworkUrl: null,
  albumId: null,
  explicit: false,
});

/** Types [query] in the field named [label]: the player and Settings, under the page, have their own. */
const typeIn = async (label: string, query: string): Promise<void> => {
  if (query === "") return;
  const field = `input[aria-label="${CSS.escape(label)}"]`;
  typeInto(await waitFor(() => document.querySelector<HTMLInputElement>(field)), query);
};

/** Types [query] in [list]'s Find field. */
const find = async (list: "recognized" | "disliked", query: string): Promise<void> => {
  const { findPlaceholder } = await import("@wave/core");
  await typeIn(findPlaceholder(list, (await localisation()).language), query);
};

const recognized = (query: string) => async () => {
  await releaseNoticeSaid();
  const { setKeepFindVisible } = await import("@/settings/keepFindVisible");
  setKeepFindVisible(true);
  const { writeRecognizeMatch } = await import("@wave/core");
  const { keepRecognizedMatch, RECOGNIZED_SONGS_PATH } = await import("@/library/recognizedSongs");
  await readLibrary((store) => store.clearRecognizedSongs);
  const match = (title: string, artist: string, at: number) =>
    [
      { title, artist, album: null, coverUrl: null, isrc: null, releaseYear: null },
      { kind: "stream", song: madeUp(title, artist, at) },
    ] as const;
  for (const [at, [title, artist, days]] of HEARD.entries())
    await readLibrary((store) =>
      store.keepRecognizedSong(
        writeRecognizeMatch(...match(title, artist, at)),
        Date.now() - days * 86_400_000 - (HEARD.length - at) * 60_000,
        null,
      ),
    );
  // Kept as Recognize keeps it, which draws the list again.
  keepRecognizedMatch(...match("Harbor at Dawn", "Marina Sol", HEARD.length));
  const { router } = await import("expo-router");
  await waitFor(() => {
    // The page leaves while it has no match, as it does when read before these were kept.
    if (location.pathname !== RECOGNIZED_SONGS_PATH) router.navigate(RECOGNIZED_SONGS_PATH);
    return document.querySelector('[aria-label^="Harbor at Dawn"]');
  });
  await find("recognized", query);
};

const disliked = (query: string) => async () => {
  await releaseNoticeSaid();
  const { setKeepFindVisible } = await import("@/settings/keepFindVisible");
  setKeepFindVisible(true);
  const { keepDislikes } = await import("@/library/dislikes");
  for (const [at, [title, artist]] of HEARD.entries())
    await keepDislikes([
      { key: `yt:canvas-${at}`, title, artists: [artist], durationMs: 200_000 + at * 15_000 },
    ]);
  await find("disliked", query);
};

/** Followed Artists searching "ma": Deezer's answer is made up, as the browser can't ask it. */
const followSearch = async (): Promise<void> => {
  await releaseNoticeSaid();
  const ask = globalThis.fetch;
  globalThis.fetch = (input, init) =>
    String(input).includes("api.deezer.com/search/artist")
      ? Promise.resolve(
          Response.json({
            data: ["Marina Sol", "Mapa Azul"].map((name, at) => ({
              id: 900_000_001 + at,
              name,
              type: "artist",
              nb_fan: 100 - at,
            })),
          }),
        )
      : ask(input, init);
  await typeIn((await localisation()).strings.followArtistSearch.placeholder, "ma");
};

const entry = (
  name: string,
  route: string,
  shows: string,
  open: () => Promise<void>,
): UntargetedScenario => ({ name: `lists-${name}`, route, shows, target: null, open });

export const LISTS_AND_SEARCH_SCENARIOS: readonly UntargetedScenario[] = [
  entry(
    "playlists-sort-card",
    "/playlists",
    "Playlists' card, on Most songs.",
    playlistsBySongs(true),
  ),
  entry(
    "playlists-most-songs",
    "/playlists",
    "Playlists, most songs first.",
    playlistsBySongs(false),
  ),
  entry(
    "albums-sort-card",
    "/library/albums",
    "Albums' Sort card, on Last played.",
    albumsBy(NEWEST, true),
  ),
  entry(
    "albums-last-played",
    "/library/albums",
    "Albums, the latest played first.",
    albumsBy(NEWEST, false),
  ),
  entry(
    "songs-sort-card",
    "/library/songs",
    "Songs' Sort card, on Last played.",
    songsBy(OLDEST, true),
  ),
  entry(
    "songs-oldest",
    "/library/songs",
    "Songs by Last played, oldest first.",
    songsBy(OLDEST, false),
  ),
  entry(
    "songs-newest",
    "/library/songs",
    "Songs by Last played, newest first.",
    songsBy(NEWEST, false),
  ),
  entry(
    "recognized",
    "/library/recognized",
    "Recognized songs with its Find field.",
    recognized(""),
  ),
  entry(
    "recognized-find",
    "/library/recognized",
    "Its matches for a query, under their days.",
    recognized("harbor"),
  ),
  entry(
    "disliked",
    "/settings/disliked-songs",
    "Disliked songs with its Find field.",
    disliked(""),
  ),
  entry("disliked-find", "/settings/disliked-songs", "Its matches for a query.", disliked("ferry")),
  entry("disliked-none", "/settings/disliked-songs", "A query that finds none.", disliked("zzz")),
  entry(
    "follow-search",
    "/settings/followed-artists",
    "The artists already followed first.",
    followSearch,
  ),
];
