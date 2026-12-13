/**
 * Replace… on a playlist's unavailable and unsearched entries (#2091), as canvas scenarios:
 * each entry's menu with Replace…, and the search that picks the song taking an entry's place.
 * The snapshot holds no such entries, so the scenario puts two at the top of the playlist with
 * the most songs, in the canvas's own database, and turns YT Music on (Replace… shows only
 * then). The menus show the ticket's soundtrack case. The canvas's YT Music search finds
 * nothing, so the search's entry is a Library song's title and artist, listed as not found,
 * for the Library's results to show. Nothing here reaches the snapshot file.
 */
import type { PlaylistRow, SongRow } from "@wave/client";
import type { PlaylistPlace, UnavailableSong, UnsearchedSong } from "@wave/core";

import { readLibrary as read } from "./libraryRead";
import type { CanvasScenario } from "./scenarios";
import { waitForControl } from "./waitFor";

const waitFor = <T>(found: () => T | null | undefined): Promise<T> =>
  waitForControl(found, "Replace scenario");

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The ticket's case: Spotify's soundtrack title for what YouTube Music lists as a remix. */
const UNAVAILABLE: UnavailableSong = {
  // not UI text: a made-up song's tags, as Spotify lists them
  title: 'Crazy In Love - From The "Fifty Shades Of Grey" Soundtrack',
  artists: ["Beyoncé"],
  album: "Fifty Shades Of Grey (Original Motion Picture Soundtrack)",
  durationMs: 226_000,
  artworkUrl: null,
  reason: "notFound",
};

const UNSEARCHED: UnsearchedSong = {
  // not UI text: a made-up song's tags, as Spotify lists them
  title: 'Love Me Like You Do - From "Fifty Shades Of Grey"',
  artists: ["Ellie Goulding"],
  album: "Fifty Shades Of Grey (Original Motion Picture Soundtrack)",
  durationMs: 252_000,
  artworkUrl: null,
};

/**
 * [playlist] with the two entries at its top, YT Music on; their places. Added through the app's
 * own playlist edits, so the page shows them as an import leaves them.
 */
const seedEntries = async (
  playlist: PlaylistRow,
  unavailableSong: UnavailableSong = UNAVAILABLE,
): Promise<{ readonly unavailable: PlaylistPlace; readonly unsearched: PlaylistPlace }> => {
  const { setYtMusicEnabled } = await import("@/settings/ytMusic");
  setYtMusicEnabled(true);
  // Release dates' one-time notice, which YT Music on brings, would cover the page.
  const { releaseNoticeSaid } = await import("./screenScenarios");
  await releaseNoticeSaid();
  const { addToPlaylist, movePlaylistItem } = await import("@/library/playlists");
  await addToPlaylist(playlist.id, [
    { source: "unavailable", song: unavailableSong },
    { source: "unsearched", song: UNSEARCHED },
  ]);
  const items = (await read((store) => store.getPlaylist(playlist.id)))?.items ?? [];
  const itemOf = (source: "unavailable" | "unsearched"): number => {
    const found = items.find((item) => item.source === source);
    if (found === undefined) throw new Error(`Replace scenario added no ${source} entry`);
    return found.itemId;
  };
  const unavailable = itemOf("unavailable");
  const unsearched = itemOf("unsearched");
  await movePlaylistItem(playlist.id, unavailable, 0);
  await movePlaylistItem(playlist.id, unsearched, 1);
  return {
    unavailable: { playlistId: playlist.id, itemId: unavailable },
    unsearched: { playlistId: playlist.id, itemId: unsearched },
  };
};

/** The playlist's page, opened as a tap on it does, with [title]'s row drawn. */
const openPage = async (playlist: PlaylistRow, title = UNAVAILABLE.title): Promise<void> => {
  const { openPlaylist } = await import("@/library/routes");
  openPlaylist(playlist.id, playlist);
  await waitFor(() => row(title));
};

/** The playlist with the most songs, as the `playlist` rule picks it. */
const largestPlaylist = async (): Promise<PlaylistRow | undefined> =>
  (await read((store) => store.listPlaylists)).reduce<PlaylistRow | undefined>(
    (most, playlist) =>
      most === undefined || playlist.trackCount > most.trackCount ? playlist : most,
    undefined,
  );

/** [song] as an import that couldn't find it lists it. */
const notFound = (song: SongRow): UnavailableSong => ({
  title: song.title,
  artists: [song.artist],
  album: song.album,
  durationMs: song.durationMs,
  artworkUrl: null,
  reason: "notFound",
});

/** An entry's row on the page by its title. */
const row = (title: string): HTMLElement | undefined =>
  [...document.querySelectorAll<HTMLElement>('[role="button"]')].find((element) => {
    const rect = element.getBoundingClientRect();
    return (element.getAttribute("aria-label") ?? "").startsWith(title) && rect.height > 0;
  });

/** Opens a menu as a long press on [title]'s row does: anchored on the row, measured. */
const pressRow = async (title: string, open: () => void): Promise<void> => {
  const element = await waitFor(() => row(title));
  await pause(200);
  const { x, y, width, height } = element.getBoundingClientRect();
  const { runPressedAt } = await import("@/motion/pressedRect");
  runPressedAt({ left: x, top: y, right: x + width, bottom: y + height }, open);
};

export const REPLACE_ENTRY_SCENARIOS: readonly CanvasScenario[] = [
  {
    name: "replace-unavailable-menu",
    shows:
      "An unavailable entry's menu in the playlist with the most songs: Remove from Playlist, Search and Replace….",
    route: "/library/playlists",
    target: "playlist",
    open: async (playlist) => {
      const { unavailable } = await seedEntries(playlist);
      await openPage(playlist);
      const { openUnavailableEntryActions } = await import("@/library/UnavailableEntry");
      await pressRow(UNAVAILABLE.title, () =>
        openUnavailableEntryActions(UNAVAILABLE, unavailable),
      );
    },
  },
  {
    name: "replace-unsearched-menu",
    shows: "An unsearched entry's menu in the same playlist, Replace… after Remove from Playlist.",
    route: "/library/playlists",
    target: "playlist",
    open: async (playlist) => {
      const { unsearched } = await seedEntries(playlist);
      await openPage(playlist);
      const { openUnsearchedActions } = await import("@/playback/ActionsMenu");
      await pressRow(UNSEARCHED.title, () =>
        openUnsearchedActions(UNSEARCHED, { playlistItem: unsearched }),
      );
    },
  },
  {
    name: "replace-search",
    shows:
      "Replace…'s song search over the playlist, on an unavailable entry's title and main artist.",
    route: "/library/playlists",
    target: "plain-song",
    open: async (song) => {
      const playlist = await largestPlaylist();
      if (playlist === undefined) return;
      const { unavailable } = await seedEntries(playlist, notFound(song));
      await openPage(playlist, song.title);
      const { openReplaceEntry } = await import("@/library/replaceEntry");
      openReplaceEntry(unavailable);
    },
  },
];
