import { SETTINGS_PAGES, canvasDevice, lyricCardColours } from "@wave/core";
import { getCanvasParams } from "./params";
import type { CanvasScenario, UntargetedScenario } from "./scenarios";

const screen = (name: string, route: string, shows: string): UntargetedScenario => ({
  name,
  route,
  shows,
  target: null,
  open: async () => {},
});

const waitFor = async <T>(read: () => T | null | undefined): Promise<T> => {
  const until = performance.now() + 15000;
  while (performance.now() < until) {
    const value = read();
    if (value != null) return value;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("Canvas screen could not find its rendered control");
};

/** Press a rendered slot (a button, or a toggle such as Lyrics) so its component-local state opens. */
const press = async (label: string): Promise<void> => {
  const element = await waitFor(() =>
    [...document.querySelectorAll<HTMLElement>('[role="button"], [role="switch"]')].find((node) => {
      const rect = node.getBoundingClientRect();
      return (
        node.getAttribute("aria-label") === label &&
        rect.width > 0 &&
        rect.height > 0 &&
        rect.top >= 0 &&
        rect.top < canvasDevice(getCanvasParams().device).height
      );
    }),
  );
  element.click();
};

const nowPlaying = async (): Promise<void> => {
  const { openNowPlaying } = await import("@/nowPlaying/sheet");
  openNowPlaying();
};

export const SCREEN_SCENARIOS: readonly CanvasScenario[] = [
  screen("home", "/", "Home with the snapshot's listening history and recommendations."),
  {
    ...screen("home-options", "/", "Home's options menu, opened from the title's ⋯ (mock of 4 Dec)."),
    // The web can't measure a pressed button in its handler, so the scenario measures the ⋯
    // and opens the menu anchored to it, as a tap on the phone does.
    open: async () => {
      const { currentLocalisation } = await import("@/localisation/localisation");
      const { runPressedAt } = await import("@/motion/pressedRect");
      const { homeTitleLongPress } = await import("@/home/homeArrangement");
      const { strings } = currentLocalisation();
      const element = await waitFor(() =>
        [...document.querySelectorAll<HTMLElement>('[role="button"]')].find(
          (node) => node.getAttribute("aria-label") === strings.home.options,
        ),
      );
      const { x, y, width, height } = element.getBoundingClientRect();
      runPressedAt({ left: x, top: y, right: x + width, bottom: y + height }, () =>
        homeTitleLongPress(strings).open(),
      );
    },
  },
  ...(["in-your-orbit", "from-your-library", "recently-added", "most-played"] as const).map(
    (section) =>
      screen(`home-${section}`, `/library/home/${section}`, `The page Home's ${section} row opens.`),
  ),
  {
    ...screen("now-playing", "/", "Now Playing on the saved queue's current song."),
    target: "playing-song",
    open: nowPlaying,
  },
  {
    ...screen(
      "now-playing-lyrics",
      "/",
      "The saved song's lyrics, or its existing no-lyrics state.",
    ),
    target: "playing-song",
    open: async () => {
      await nowPlaying();
      const { currentLocalisation } = await import("@/localisation/localisation");
      await press(currentLocalisation().strings.playbackText.lyrics);
    },
  },
  {
    ...screen("up-next", "/", "The saved queue's Up Next screen."),
    target: "playing-song",
    open: async () => {
      await nowPlaying();
      const { currentLocalisation } = await import("@/localisation/localisation");
      await press(currentLocalisation().strings.playbackText.queue);
    },
  },
  {
    ...screen(
      "now-playing-menu",
      "/",
      "The playing song's menu, as Now Playing's title long-press opens it.",
    ),
    target: "playing-song",
    open: async () => {
      await nowPlaying();
      const { openPlayingActions } = await import("@/playback/ActionsMenu");
      openPlayingActions();
    },
  },
  {
    ...screen("sleep-timer-card", "/", "The Sleep timer card over Now Playing."),
    target: "playing-song",
    open: async () => {
      await nowPlaying();
      const { openSleepTimer } = await import("@/nowPlaying/SleepTimer");
      openSleepTimer();
    },
  },
  {
    ...screen("shuffle-card", "/", "The Shuffle kind card over Now Playing."),
    target: "playing-song",
    open: async () => {
      await nowPlaying();
      const { openShuffleMenu } = await import("@/nowPlaying/ShuffleMenu");
      openShuffleMenu();
    },
  },
  {
    ...screen("change-button-card", "/", "Now Playing's first slot's Change button card."),
    target: "playing-song",
    open: async () => {
      await nowPlaying();
      const { openChangeSlotMenu } = await import("@/nowPlaying/ChangeSlotMenu");
      openChangeSlotMenu(0);
    },
  },
  screen("library", "/library", "The Library's sections."),
  ...["songs", "albums", "artists", "genres", "favorites"].map((section) =>
    screen(`library-${section}`, `/library/${section}`, `The Library's ${section} page.`),
  ),
  screen("music-folders", "/music-folders", "Music Folders: scan roots and excluded folders."),
  screen("playlists", "/playlists", "The Playlists tab with its saved layout."),
  {
    ...screen("search-results", "/search", "Search results matching a song in this Library."),
    target: "song",
    open: async (target) => {
      const { openSearch } = await import("@/search/queryRequest");
      const { title } = target;
      openSearch(title);
      (await waitFor(() => document.querySelector<HTMLInputElement>("input"))).blur();
      // The index loads after the query: the scenario is open once a result row shows the song.
      await waitFor(() =>
        [...document.querySelectorAll<HTMLElement>('[role="button"]')].find((node) =>
          node.textContent?.includes(title),
        ),
      );
    },
  },
  {
    ...screen("album", "/library/albums", "The album with the most songs, opened from Albums."),
    target: "album",
    open: async (target) => {
      const { openAlbum } = await import("@/library/routes");
      openAlbum(target.id, target);
    },
  },
  {
    ...screen("artist", "/library/artists", "The artist with the most songs, opened from Artists."),
    target: "artist",
    open: async (target) => {
      const { openArtist } = await import("@/library/routes");
      openArtist(target.id, target);
    },
  },
  {
    ...screen(
      "playlist",
      "/library/playlists",
      "The playlist with the most songs, opened from Playlists.",
    ),
    target: "playlist",
    open: async (target) => {
      const { openPlaylist } = await import("@/library/routes");
      openPlaylist(target.id, target);
    },
  },
  {
    ...screen("genre", "/library/genres", "The genre with the most songs, opened from Genres."),
    target: "genre",
    open: async (target) => {
      const { openGenre } = await import("@/library/routes");
      openGenre(target.id, target);
    },
  },
  screen("stats", "/library/stats", "Stats with its period tabs, rankings and Recap tiles."),
  screen("dj", "/dj", "The DJ's artist choice and Play bar."),
  screen("settings", "/settings", "Settings' page list."),
  ...SETTINGS_PAGES.map(({ route }) =>
    screen(
      `settings-${route.slice("/settings/".length)}`,
      route,
      `Settings' ${route.slice("/settings/".length)} page.`,
    ),
  ),
  ...["left", "right"].map((side) =>
    screen(
      `settings-swipe-actions-${side}`,
      `/settings/swipe-actions/${side}`,
      `Settings' ${side} swipe actions.`,
    ),
  ),
  {
    ...screen("share-song", "/", "Share Song's Skia preview for a real Library song."),
    target: "song",
    open: async (target) => {
      const { shareLibrarySong } = await import("@/share/songShare");
      shareLibrarySong(target);
    },
  },
  {
    ...screen(
      "share-lyrics",
      "/",
      "Share Lyrics' Skia preview with lines indexed in the snapshot.",
    ),
    target: "lyrics-song",
    open: async (song) => {
      const { snapshotLyrics } = await import("./snapshotLyrics");
      const { artworkUri } = await import("@wave/client/artworkUri");
      const { openLyricCard } = await import("@/share/lyricCard");
      await nowPlaying();
      openLyricCard({
        title: song.title,
        artist: song.artist,
        artworkUri: artworkUri(song, "original"),
        lines: snapshotLyrics()
          .get(song.id)!
          .split(/\r?\n/)
          .filter((line) => line.trim() !== "")
          .slice(0, 4),
        colours: lyricCardColours(null),
      });
    },
  },
  {
    ...screen(
      "colour-picker",
      "/settings/appearance",
      "Appearance's primary colour picker drawn by Skia.",
    ),
    open: async () => {
      const { openColourPicker } = await import("@/settings/ColourPicker");
      openColourPicker("primary", "#bf5af2");
    },
  },
];
