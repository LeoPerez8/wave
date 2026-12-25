import {
  canvasScenarios,
  canvasTarget,
  currentEntry,
  songSortLabelFor,
  songSortsFor,
  type CanvasParams,
  type CanvasRow,
  type CanvasScenarioEntry,
  type CanvasTargetRule,
  type DjMood,
  type SongSort,
} from "@wave/core";
import type { AlbumRow, ArtistRow, PlaylistRow, SongRow } from "@wave/client";
import { getCanvasParams } from "./params";
import { readLibrary as read } from "./libraryRead";
import { openAlbumActions, openTrackActions } from "@/playback/ActionsMenu";
import { queueState } from "@/playback/Queue";
import { libraryReleaseSong, streamedReleaseSong } from "@/library/releaseSong";
import { openSongEdits } from "@/library/SongEdits";
import { openSortMenu } from "@/library/SortMenu";
import { setSongSort, settingSongSortNow } from "@/library/songSort";
import { openPlaylistImport } from "@/library/importPlaylistLink";
import { newPlaylist } from "@/library/PlaylistSheets";
import { currentLocalisation } from "@/localisation/localisation";
import { pressedRect, runPressedAt } from "@/motion/pressedRect";
import { openDiscoverSettings } from "@/home/DiscoverSettings";
import { magicQueueMoods } from "@/lib/discoverSettings";
import { openSearch } from "@/search/queryRequest";
import { router } from "expo-router";
import { twoLineRowHeight } from "@/catalog/grid";
import { COLLABORATION_SCENARIOS } from "./collaborationScenarios";
import type { LastPlayedHistory } from "./lastPlayedFixture";
import { GENRE_FAMILY_SCENARIOS } from "./genreFamilyScenarios";
import { GENRE_FIND_SCENARIOS } from "./genreFindScenarios";
import { LYRIC_TIME_SCENARIOS } from "./lyricTimeScenarios";
import { releaseNoticeSaid, SCREEN_SCENARIOS } from "./screenScenarios";
import { HISTORY_SCENARIOS } from "./historyScenarios";
import { SETTINGS_SEARCH_SCENARIOS } from "./settingsSearchScenarios";
import { MADE_FOR_YOU_SCENARIOS } from "./madeForYouScenarios";
import { SMART_TAKEN_OUT_SCENARIOS } from "./smartTakenOutScenarios";
import { SMART_RULE_LIST_SCENARIOS } from "./smartRuleListScenarios";
import { SMART_RULES_SCENARIOS } from "./smartRulesScenarios";
import { SMART_SONG_RULES_SCENARIOS } from "./smartSongRulesScenarios";
import { SMART_PAGE_STATES_SCENARIOS } from "./smartPageStatesScenarios";
import { LIBRARY_EDITOR_SCENARIOS } from "./libraryEditorScenarios";
import { LIBRARY_HEALTH_SCENARIOS } from "./libraryHealthScenarios";
import {
  DRAG_SELECT_PAGE_SCENARIOS,
  DRAG_SELECT_SCENARIOS,
  PLAYLIST_PRESENCE_SCENARIOS,
} from "./selectionScenarios";
import { PARTY_SCENARIOS } from "./partyScenarios";
import { PINNED_PLAYLIST_SCENARIOS } from "./pinnedPlaylistScenarios";
import { queueRestored } from "./playlistQueue";
import { PROBABLE_GENRE_SCENARIOS } from "./probableGenreScenarios";
import { removeDownloadsScenarios } from "./removeDownloadsScenarios";
import { UNDO_SCENARIOS } from "./undoScenarios";
import { typeInto } from "./typeInto";
import { waitForControl } from "./waitFor";

/** The Library row each target rule picks; a rule without its row type fails to compile. */
interface TargetRows {
  readonly song: SongRow;
  readonly "lyrics-song": SongRow;
  readonly "plain-song": SongRow;
  readonly "longest-title-song": SongRow;
  readonly "playing-song": SongRow;
  readonly "favorite-song": SongRow;
  readonly album: AlbumRow;
  readonly playlist: PlaylistRow;
  readonly artist: ArtistRow;
}

type Target = TargetRows[CanvasTargetRule];

/** A scenario on a route as it is, with nothing picked from the Library. */
export interface UntargetedScenario extends CanvasScenarioEntry {
  readonly target: null;
  readonly open: () => Promise<void>;
}

/** Each targeted scenario's opener receives the row its own rule picks. */
type TargetedScenarios = {
  readonly [Rule in CanvasTargetRule]: CanvasScenarioEntry & {
    readonly target: Rule;
    readonly open: (target: TargetRows[Rule]) => Promise<void>;
  };
};

export type CanvasScenario = UntargetedScenario | TargetedScenarios[CanvasTargetRule];

/** Favorites' Last played, oldest first and newest first. */
const OLDEST_PLAYED: SongSort = { key: "lastPlayed", descending: false };
const NEWEST_PLAYED: SongSort = { key: "lastPlayed", descending: true };

/** Every scenario uses the real route and the same openers as its controls. */
export const CANVAS_SCENARIOS: readonly CanvasScenario[] = [
  ...PLAYLIST_PRESENCE_SCENARIOS,
  ...DRAG_SELECT_SCENARIOS,
  ...DRAG_SELECT_PAGE_SCENARIOS,
  ...SCREEN_SCENARIOS,
  ...HISTORY_SCENARIOS,
  ...SETTINGS_SEARCH_SCENARIOS,
  ...COLLABORATION_SCENARIOS,
  ...GENRE_FAMILY_SCENARIOS,
  ...GENRE_FIND_SCENARIOS,
  ...PROBABLE_GENRE_SCENARIOS,
  ...LYRIC_TIME_SCENARIOS,
  ...MADE_FOR_YOU_SCENARIOS,
  ...SMART_TAKEN_OUT_SCENARIOS,
  ...SMART_RULES_SCENARIOS,
  ...SMART_RULE_LIST_SCENARIOS,
  ...SMART_SONG_RULES_SCENARIOS,
  ...SMART_PAGE_STATES_SCENARIOS,
  ...LIBRARY_EDITOR_SCENARIOS,
  ...LIBRARY_HEALTH_SCENARIOS,
  ...PARTY_SCENARIOS,
  ...PINNED_PLAYLIST_SCENARIOS,
  ...UNDO_SCENARIOS,
  ...removeDownloadsScenarios((album) => openAlbumMenu(album)),
  {
    name: "song-card-open",
    shows: "A plain song's menu sheet, its measured row highlighted in Songs.",
    route: "/library/songs",
    target: "plain-song",
    open: (song) => openSong(song),
  },
  {
    name: "song-card-open-long-title",
    shows: "The longest song title, truncated in its row and its menu sheet's heading.",
    route: "/library/songs",
    target: "longest-title-song",
    open: (song) => openSong(song),
  },
  {
    name: "song-card-more",
    shows: "A plain song's menu sheet with its secondary actions expanded.",
    route: "/library/songs",
    target: "plain-song",
    open: async (song) => {
      await openSong(song);
      const expand = currentLocalisation().strings.itemActions.expandMenu;
      // The sheet's handle: the overlay is drawn after the screen under it.
      const row = await waitFor(() =>
        [...buttons()]
          .reverse()
          .find((element) => element.getAttribute("aria-label") === expand && visible(element)),
      );
      row.click();
    },
  },
  {
    name: "song-details-open",
    shows: "Prototype: the Song Details card.",
    route: "/library/songs",
    target: "plain-song",
    open: async () => {
      const { openSongDetailsPrototype } = await import("@/library/SongDetailsPrototype");
      openSongDetailsPrototype(false);
    },
  },
  {
    name: "song-details-streamed",
    shows: "Prototype: the Song Details card of a streamed song never played.",
    route: "/library/songs",
    target: "plain-song",
    open: async () => {
      const { openSongDetailsPrototype } = await import("@/library/SongDetailsPrototype");
      openSongDetailsPrototype(true);
    },
  },
  {
    name: "edit-song-open",
    shows: "A song's Edit Song card: Fix Song, Release Date and its file's details.",
    route: "/library/songs",
    target: "plain-song",
    open: async (song) => {
      await releaseNoticeSaid();
      // A desktop snapshot has no bitrates and names the computer's folders: a phone's file here.
      const path = "/storage/emulated/0/Music/Wave/Song.flac";
      const { canvasDatabase } = await import("./canvasDatabase");
      canvasDatabase().exec(`UPDATE tracks SET path = '${path}', bitrate_kbps = 912,
        size_bytes = 32400000 WHERE id = ${song.id}`);
      openSongEdits(libraryReleaseSong(song), ["fixSong", "releaseDate"], path, () => {});
    },
  },
  {
    name: "edit-song-streamed",
    shows: "A streamed song's Edit Song card: Release Date alone, with no file details.",
    route: "/library/songs",
    target: "plain-song",
    open: async (song) => {
      await releaseNoticeSaid();
      const { title, album } = song;
      openSongEdits(
        streamedReleaseSong({ title, artists: [song.artist], album }),
        ["releaseDate"],
        null,
        () => {},
      );
    },
  },
  {
    name: "album-card-open",
    shows: "The album with the most songs, with its menu sheet open over Albums.",
    route: "/library/albums",
    target: "album",
    open: (album) => openAlbumMenu(album),
  },
  {
    name: "sort-card-open",
    shows: "Songs' Sort card under its button, with the current sort checked.",
    route: "/library/songs",
    target: null,
    open: async () => {
      // An empty Songs shows its first run, which has no Sort button.
      if ((await read((store) => store.listSongs)).length === 0) return;
      await openSortCard("songs");
    },
  },
  {
    name: "favorites-sort-card-open",
    shows: "Favorites' Sort card under its button: Last played after Date starred, Oldest leading.",
    route: "/library/favorites",
    target: null,
    open: async () => {
      await releaseNoticeSaid();
      await openFavoritesSortCard();
    },
  },
  {
    name: "favorites-sort-card-last-played",
    shows: "Favorites' Sort card with Last played, Oldest checked.",
    route: "/library/favorites",
    target: null,
    open: async () => {
      await releaseNoticeSaid();
      setSongSort("favorites", OLDEST_PLAYED);
      await openFavoritesSortCard();
    },
  },
  lastPlayedScenario(
    "oldest",
    "Favorites by Last played, oldest first: Never played's head and its songs on top, each played song's date on the right.",
    "played",
  ),
  lastPlayedScenario(
    "newest",
    "Favorites by Last played, newest first: Played first, Never played at the end.",
    "played",
    NEWEST_PLAYED,
  ),
  lastPlayedScenario(
    "just-now",
    "Oldest first while open: the oldest song just played keeps its place, its date says just now.",
    "played",
    OLDEST_PLAYED,
    async () => {
      await playedHeadShown();
      const { playOldestNow } = await import("./lastPlayedFixture");
      await playOldestNow();
    },
  ),
  lastPlayedScenario(
    "files",
    "Oldest first with favorites without a file: one by its video, one by its recording key.",
    "files",
  ),
  lastPlayedScenario(
    "never",
    "Oldest first with no counted play: one Never played group.",
    "never",
  ),
  lastPlayedScenario(
    "search",
    "Oldest first, searching Favorites: groups kept, a group with no match left out.",
    "played",
    OLDEST_PLAYED,
    () => findInFavorites("Muse"),
  ),
  lastPlayedScenario(
    "imported",
    "Oldest first with BlackPlayer's imported plays: estimated dates years back.",
    "imported",
  ),
  {
    name: "discover-card-open",
    shows: "Adjust recommendations' card from Home's title: its sliders, then Mood with none on.",
    route: "/",
    target: null,
    open: () => openDiscoverCard([]),
  },
  {
    name: "discover-card-moods",
    shows: "Adjust recommendations' card with Relaxing and Upbeat on in Magic Queue's Mood.",
    route: "/",
    target: null,
    open: () => openDiscoverCard(["relaxing", "upbeat"]),
  },
  {
    name: "import-playlists-card-open",
    shows: "Import Playlists' source card under its button.",
    route: "/library/playlists",
    target: null,
    open: async () => {
      const element = await waitFor(() =>
        button(currentLocalisation().strings.playlists.importPlaylists),
      );
      await anchored(element, openPlaylistImport);
    },
  },
  {
    name: "new-playlist-prompt-open",
    shows: "New Playlist's focused name prompt, with real playlist names reserved.",
    route: "/library/playlists",
    target: null,
    open: async () => {
      const element = await waitFor(() =>
        button(currentLocalisation().strings.playlists.newPlaylist),
      );
      await anchored(element, () => void newPlaylist());
    },
  },
  {
    name: "search-field",
    shows: "Search's empty, unfocused field.",
    route: "/search",
    target: null,
    open: async () => (await searchField()).blur(),
  },
  {
    name: "search-field-filled",
    shows: "Search's field filled with a real song title, without focus.",
    route: "/search",
    target: "longest-title-song",
    open: async (target) => {
      openSearch(target.title);
      (await searchField()).blur();
    },
  },
  {
    name: "search-field-focused",
    shows: "Search's focused field with a real title longer than the field.",
    route: "/search",
    target: "longest-title-song",
    open: async (target) => {
      openSearch(target.title);
      (await searchField()).focus();
    },
  },
  {
    name: "kind-cards",
    shows: "Real albums, artists, songs and playlists as shared tiles, rows and mixed shelves.",
    route: "/search",
    target: null,
    open: async () => {
      const { showKindCards } = await import("./kindCards");
      await showKindCards();
    },
  },
  {
    name: "song-rows",
    shows:
      "Made-up song rows: long names and version notes, stars, who added them, a track number.",
    route: "/search",
    target: null,
    open: async () => (await import("./songRows")).showSongRows(false, true),
  },
  {
    name: "song-rows-selecting",
    shows: "The same made-up song rows being selected, the second checked.",
    route: "/search",
    target: null,
    open: async () => (await import("./songRows")).showSongRows(true, true),
  },
  {
    name: "song-rows-no-spine",
    shows: "The same song rows being selected in a list with no letter spine, so wider.",
    route: "/search",
    target: null,
    open: async () => (await import("./songRows")).showSongRows(true, false),
  },
];

const registry = canvasScenarios(CANVAS_SCENARIOS);

export const canvasScenario = (name: string | null): CanvasScenario | null => {
  if (!registry.ok) throw new Error(JSON.stringify(registry.errors));
  if (name === null) return null;
  const entry = registry.find(name);
  if (entry === null) throw new Error(`Unknown canvas scenario: ${name}`);
  return entry;
};

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Wait for a route's DOM or a virtualized row; fail visibly instead of opening at a fake rect. */
const waitFor = <T,>(read: () => T | null | undefined): Promise<T> =>
  waitForControl(read, "Canvas scenario");

const visible = (element: HTMLElement): boolean => {
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < innerHeight;
};
const buttons = () => [...document.querySelectorAll<HTMLElement>('[role="button"]')];

/**
 * Favorites under Last played, `favorites-last-played-<name>`, over [history], the listening
 * history `lastPlayedFixture` gives the snapshot's favorites.
 */
function lastPlayedScenario(
  name: string,
  shows: string,
  history: LastPlayedHistory,
  sort: SongSort = OLDEST_PLAYED,
  then?: () => Promise<void>,
): CanvasScenario {
  return {
    name: `favorites-last-played-${name}`,
    shows,
    route: "/library/favorites",
    target: null,
    open: async () => {
      await releaseNoticeSaid();
      const { lastPlayedFixture } = await import("./lastPlayedFixture");
      await lastPlayedFixture(history);
      setSongSort("favorites", sort);
      if (await noFavorites()) return;
      await then?.();
    },
  };
}

/** Once Last played's Played head shows: its plays are read and the list is up. */
const playedHeadShown = async (): Promise<void> => {
  const head = currentLocalisation().strings.library.lastPlayedGroups.played("").trim();
  await waitFor(() =>
    document.body.innerText.toUpperCase().includes(head.toUpperCase()) ? true : null,
  );
};

/**
 * Types [query] in Favorites' search field, as the keyboard would, once Last played's groups are
 * up: the list mounts again when its plays arrive, which would clear an earlier query.
 */
const findInFavorites = async (query: string): Promise<void> => {
  await playedHeadShown();
  typeInto(await waitFor(() => document.querySelector("input") ?? undefined), query);
};

/** Favorites' Sort card under its button, as a tap opens it. */
const openFavoritesSortCard = async (): Promise<void> => {
  if (await noFavorites()) return;
  await openSortCard("favorites");
};

/** No favorites, as on an empty database: Favorites shows no Sort button or Last played head. */
const noFavorites = async (): Promise<boolean> =>
  (await read((store) => store.listFavoriteEntries)).length === 0;

/** [list]'s Sort card under its Sort button, as a tap opens it. */
const openSortCard = async (list: "songs" | "favorites"): Promise<void> => {
  const { language, strings } = currentLocalisation();
  const sort = settingSongSortNow(list);
  const label = strings.library.sortButton(songSortLabelFor(language)(sort));
  const element = await waitFor(() => button(label));
  await anchored(element, () =>
    openSortMenu(songSortsFor(list), sort, (chosen) => setSongSort(list, chosen)),
  );
};

/** Discover's card from Home's title, as its tap opens it, with Magic Queue's [moods] on. */
const openDiscoverCard = async (moods: readonly DjMood[]): Promise<void> => {
  magicQueueMoods.set(moods);
  const title = await waitFor(() =>
    button(currentLocalisation().strings.home.adjustRecommendations),
  );
  await anchored(title, () => openDiscoverSettings(pressedRect()));
};
/** A control by its accessible name: its label, or the text a text button shows. */
const button = (label: string) =>
  buttons().find(
    (element) =>
      (element.getAttribute("aria-label") ?? element.textContent?.trim()) === label &&
      visible(element),
  );
/** A row or tile by its title, and by its artist when titles repeat. */
const item = (title: string, artist: string) =>
  buttons().find((element) => {
    const label = element.getAttribute("aria-label") ?? "";
    return label.startsWith(`${title}, `) && label.includes(artist) && visible(element);
  });
const searchField = () => waitFor(() => document.querySelector<HTMLInputElement>("input"));

const scroller = () =>
  [...document.querySelectorAll<HTMLElement>("div")].find((element) => {
    const overflow = getComputedStyle(element).overflowY;
    return (
      (overflow === "auto" || overflow === "scroll") &&
      element.scrollHeight > element.clientHeight + 100 &&
      element.clientHeight > 100 &&
      visible(element)
    );
  });

/** Find an item's row or tile, scrolling its virtualized list a page at a time once it renders. */
const findItem = async (title: string, artist: string): Promise<HTMLElement> => {
  const until = performance.now() + 15000;
  while (performance.now() < until) {
    // A virtualized list draws its rows a moment after it scrolls.
    await pause(300);
    const found = item(title, artist);
    if (found) return found;
    const list = scroller();
    if (!list || list.scrollTop + list.clientHeight >= list.scrollHeight - 1) continue;
    list.scrollTop += list.clientHeight * 0.7;
  }
  throw new Error(`Canvas scenario could not find ${title} on screen`);
};

const anchored = async (element: HTMLElement, open: () => void): Promise<void> => {
  // Scroll only the list: scrollIntoView would also scroll the page under the overlay's layer.
  const list = scroller();
  if (list?.contains(element)) {
    const bounds = list.getBoundingClientRect();
    const rect = element.getBoundingClientRect();
    list.scrollTop += rect.top + rect.height / 2 - (bounds.top + bounds.height / 2);
  }
  // Allow the list and its animated header to settle before measuring the real DOM element.
  await pause(200);
  const { x, y, width, height } = element.getBoundingClientRect();
  if (width === 0 || height === 0) throw new Error("Canvas scenario anchor is not laid out");
  runPressedAt({ left: x, top: y, right: x + width, bottom: y + height }, open);
};

/** An album's long-press menu over its tile, as Albums opens it. */
const openAlbumMenu = async (album: AlbumRow): Promise<void> => {
  const element = await findItem(album.title, album.albumArtist);
  await anchored(element, () => openAlbumActions(album, { onSelect: () => {} }));
};

const targetFor = async <Rule extends CanvasTargetRule>(
  wanted: Rule,
): Promise<TargetRows[Rule] | null> => {
  // Widened so the branches below narrow it.
  const rule: CanvasTargetRule = wanted;
  let targets: readonly Target[];
  let rows: CanvasRow[];
  if (rule === "album" || rule === "artist" || rule === "playlist") {
    targets =
      rule === "album"
        ? await read((store) => store.listAlbums)
        : rule === "artist"
          ? await read((store) => store.listArtists)
          : await read((store) => store.listPlaylists);
    rows = targets.map((target) => ({
      kind: rule,
      id: String(target.id),
      title: "title" in target ? target.title : "name" in target ? target.name : "",
      songCount: "trackCount" in target ? target.trackCount : 0,
    }));
  } else {
    if (rule === "playing-song") await queueRestored();
    const songs = await read((store) => store.listSongs);
    const favorites = await read((store) => store.listFavorites);
    const starred = new Set(favorites.map((song) => song.id));
    const playing = currentEntry(queueState.get())?.trackId;
    const lyrics =
      rule === "lyrics-song" ? (await import("./snapshotLyrics")).snapshotLyrics() : null;
    targets = songs;
    rows = songs.map((song) => ({
      kind: "song",
      id: String(song.id),
      title: song.title,
      missing: song.path === null,
      favorite: starred.has(song.id),
      playing: String(song.id) === playing,
      ...(lyrics === null ? {} : { hasLyrics: lyrics.has(song.id) }),
    }));
  }
  const picked = canvasTarget(rule, rows);
  // The one place a rule meets its rows: the branches above list TargetRows[rule]'s kind.
  return (targets.find((target) => String(target.id) === picked?.id) ?? null) as
    TargetRows[Rule] | null;
};

const openSong = async (song: SongRow): Promise<void> => {
  const order = await read((store) =>
    store.listSongOrder(settingSongSortNow("songs") as import("@wave/core").LibrarySongSort),
  );
  const index = order.ids.indexOf(song.id);
  await waitFor(() => scroller());
  const list = scroller()!;
  const row = twoLineRowHeight(getCanvasParams().fontScale);
  list.scrollTop = Math.max(0, index * row - list.clientHeight / 3);
  const element = await findItem(song.title, song.artist);
  await anchored(element, () => openTrackActions(song, { onSelect: () => {} }));
};

export const runCanvasScenario = async (
  scenario: CanvasScenario,
  params: CanvasParams,
): Promise<void> => {
  await waitFor(() => document.querySelector('[role="button"]'));
  if (location.pathname !== scenario.route) {
    router.replace({
      pathname: scenario.route as "/search",
      params: Object.fromEntries(new URLSearchParams(location.search)),
    });
    await waitFor(() => (location.pathname === scenario.route ? true : null));
  }
  // Held reads show the route's loading state; a scenario must never unblock them.
  if (params.hold === "reads") return;
  if (scenario.target === null) await scenario.open();
  else await openTargeted(scenario);
};

const openTargeted = async <Rule extends CanvasTargetRule>(
  scenario: TargetedScenarios[Rule],
): Promise<void> => {
  const target = await targetFor(scenario.target);
  if (target !== null) await scenario.open(target);
};
