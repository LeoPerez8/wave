/**
 * Undo on every action that lacked it (a proposal, #80): each screen just after the action, its
 * toast up. The action is the app's own over this page's database, which never reaches the
 * snapshot file; the toast's Undo restores nothing yet. An empty Library has nothing to act on.
 */
import type { Catalogue } from "@wave/core";
import type { ArtistRow, PlaylistRow, SongRow } from "@wave/client";

import type { NativeDownloadJob } from "@/native/waveDownloads";

import { readLibrary } from "./libraryRead";
import { madeUpSong } from "./historyScenarios";
import { madeUpPicture } from "./madeUpPicture";
import { releaseNoticeSaid, scrollingList } from "./screenScenarios";
import type { CanvasScenario } from "./scenarios";
import { waitForControl } from "./waitFor";

const waitFor = <T>(read: () => T | null | undefined): Promise<T> =>
  waitForControl(read, "Undo scenario");

const strings = async (): Promise<Catalogue> =>
  (await import("@/localisation/localisation")).currentLocalisation().strings;

/** What the action's list or page takes to draw itself again. */
const redrawn = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 400));

/** The proposal's toast, with an Undo that only sends it away. */
const undoToast = async (text: (strings: Catalogue) => string): Promise<void> => {
  await redrawn();
  const { showUndoToast } = await import("@/overlay/undoToast");
  void showUndoToast(text(await strings()), () => {});
};

/** A button on screen named [label], by its accessible name or the text it shows. */
const button = (label: string): Promise<HTMLElement> =>
  waitFor(() =>
    [...document.querySelectorAll<HTMLElement>('[role="button"]')].find(
      (node) =>
        (node.getAttribute("aria-label") ?? node.textContent?.trim()) === label &&
        node.getBoundingClientRect().width > 0,
    ),
  );

/** Whether [text] is drawn anywhere on the page. */
const says = (text: string): Promise<true> =>
  waitFor(() => (document.body.textContent?.includes(text) === true ? true : null));

/** Hides Home's first new release from an artist the snapshot follows. */
const releaseHidden = async (): Promise<void> => {
  await releaseNoticeSaid();
  const { setYtMusicEnabled } = await import("@/settings/ytMusic");
  setYtMusicEnabled(true);
  const { readHomeFollow } = await import("@/home/knownHomeFollow");
  const [release] = (await readHomeFollow()).releases;
  if (release === undefined) return;
  await waitFor(() => document.querySelector(`[aria-label^="${CSS.escape(release.title)}, "]`));
  const { hideRelease } = await import("@/home/followReleases");
  await hideRelease(release.key);
  await undoToast(({ newReleases }) => newReleases.hidden);
};

/** Follows [artist], then unfollows on their page. */
const artistUnfollowed = async (artist: ArtistRow): Promise<void> => {
  await releaseNoticeSaid();
  const { setArtistFollow } = await import("@/library/follows");
  await setArtistFollow({ name: artist.name }, "releases");
  const { openArtist } = await import("@/library/routes");
  openArtist(artist.id, artist);
  const { library, shows } = await strings();
  const following = `[aria-label="${CSS.escape(library.followState(artist.name, shows.releases))}"]`;
  await waitFor(() => document.querySelector(following));
  await setArtistFollow({ name: artist.name }, null);
  await undoToast((text) => text.shows.unfollowed(artist.name));
};

/** Opens [playlist]'s page and waits for its list. */
const playlistShown = async (playlist: PlaylistRow): Promise<void> => {
  const { openPlaylist } = await import("@/library/routes");
  openPlaylist(playlist.id, playlist);
  const { playlists } = await strings();
  await waitFor(() => document.querySelector(`[aria-label="${playlists.addSongs}"]`));
};

/** How many of the playlist's songs the fixture removes, a day between each. */
const REMOVED = 6;

/** [playlist]'s page with its Graveyard open over it: its first songs, removed on made-up days. */
const graveyardOpen = async (playlist: PlaylistRow): Promise<readonly number[]> => {
  await releaseNoticeSaid();
  const detail = await readLibrary((store) => store.getPlaylist(playlist.id));
  const ids = (detail?.items ?? []).slice(0, REMOVED).map(({ itemId }) => itemId);
  const { playlistsChanged, removeEntriesQuietly } = await import("@/library/playlists");
  await removeEntriesQuietly([{ playlistId: playlist.id, ids }]);
  const { exec } = (await import("./canvasDatabase")).canvasDatabase();
  for (const [day, id] of ids.entries())
    exec(`UPDATE playlist_items SET removed_at = removed_at - ${day * 86_400_000}
      WHERE id = ${id}`);
  playlistsChanged([playlist.id]);
  await playlistShown(playlist);
  const { router } = await import("expo-router");
  router.push({
    pathname: "/library/playlist-graveyard/[id]",
    params: { id: String(playlist.id) },
  });
  await button((await strings()).playlists.graveyard);
  await redrawn();
  return ids;
};

const graveyardSongRemoved = async (playlist: PlaylistRow): Promise<void> => {
  const [first] = await graveyardOpen(playlist);
  if (first === undefined) return;
  const { forgetGraveyardItems } = await import("@/library/playlists");
  await forgetGraveyardItems(playlist.id, first);
  await undoToast(({ playlists }) => playlists.removedFromGraveyard);
};

/** The Graveyard goes back to the playlist on its own once it's empty. */
const graveyardEmptied = async (playlist: PlaylistRow): Promise<void> => {
  await graveyardOpen(playlist);
  const { forgetGraveyardItems } = await import("@/library/playlists");
  await forgetGraveyardItems(playlist.id);
  await waitFor(() => (location.pathname.includes("graveyard") ? null : true));
  await undoToast(({ playlists }) => playlists.graveyardEmptied);
};

/** Gives [playlist] a made-up image and takes it away, which leaves its mosaic. */
const playlistImageRemoved = async (playlist: PlaylistRow): Promise<void> => {
  await releaseNoticeSaid();
  const picture = madeUpPicture(3);
  await readLibrary((store) =>
    store.setPlaylistImage(playlist.id, {
      path: picture,
      thumbPath: picture,
      originalPath: picture,
      framing: "",
    }),
  );
  const { playlistsChanged, removePlaylistImage } = await import("@/library/playlists");
  playlistsChanged([playlist.id]);
  await playlistShown(playlist);
  await removePlaylistImage(playlist.id);
  await undoToast((text) => text.playlists.imageRemoved);
};

/** Gives the first playlist the Library's first 24 songs, as an import's Replace would. */
const playlistReplaced = async (): Promise<void> => {
  await releaseNoticeSaid();
  const { currentPlaylists, replacePlaylistSongs } = await import("@/library/playlists");
  const [playlist] = await currentPlaylists();
  if (playlist === undefined) return;
  await says(playlist.name);
  const songs = (await readLibrary((store) => store.listSongs)).slice(0, 24);
  await replacePlaylistSongs(
    playlist.id,
    songs.map(({ id }) => ({ source: "library", trackId: id })),
  );
  await undoToast(({ playlists }) => playlists.playlistReplaced);
};

const FAILED = 5;
const WAITING = 12;

/**
 * [count] made-up downloads, the first [failed] failed and the rest on their way. Their songs are
 * made up too: a failed song the Library has by now leaves the list.
 */
const madeUpDownloads = (count: number, failed: number): readonly NativeDownloadJob[] =>
  Array.from({ length: count }, (_, at) => ({
    id: `canvas-${at}`,
    generation: 1,
    policy: "youtube-m4a",
    song: { ...madeUpSong(at), videoId: `canvas-${at}` },
    ...(at < failed
      ? { phase: "failed", reason: at < 3 ? "unavailable" : "timedOut" }
      : at === failed
        ? { phase: "transferring", received: 2_100_000, total: 4_000_000 }
        : { phase: "queued" }),
  }));

/** Settings › Downloads with made-up jobs, then what [stay] keeps of them. */
const downloadsLeft = async (
  count: number,
  failed: number,
  stay: (job: NativeDownloadJob) => boolean,
  toast: (strings: Catalogue) => string,
): Promise<void> => {
  await releaseNoticeSaid();
  const { journal } = await import("@/ytmusic/downloadJournal");
  const { setYtMusicEnabled } = await import("@/settings/ytMusic");
  setYtMusicEnabled(true);
  const jobs = madeUpDownloads(count, failed);
  journal.set(jobs);
  await button((await strings()).downloads.run.cancelAll);
  journal.set(jobs.filter(stay));
  await undoToast(toast);
};

/** Picks DJ's first three artists and presses Clear. */
const djCleared = async (): Promise<void> => {
  await releaseNoticeSaid();
  if ((await readLibrary((store) => store.listSongs)).length === 0) return;
  const { dj } = await strings();
  const tiles = await waitFor(() => {
    const found = document.querySelectorAll<HTMLElement>(`[aria-label^="${dj.artistTile("")}"]`);
    return found.length >= 3 ? [...found].slice(0, 3) : null;
  });
  for (const tile of tiles) tile.click();
  await says(dj.selection(3));
  (await button(dj.clear)).click();
  await undoToast((text) => text.dj.selectionCleared);
};

/** Types a date for [song], then presses Clear on the Release date sheet, which closes it. */
const releaseDateCleared = async (song: SongRow): Promise<void> => {
  await releaseNoticeSaid();
  const { libraryReleaseSong } = await import("@/library/releaseSong");
  const { setTypedReleaseDate } = await import("@/library/typedReleaseDates");
  const { openReleaseDate } = await import("@/library/ReleaseDateSheet");
  const dated = libraryReleaseSong(song);
  setTypedReleaseDate(dated, "1997-06-21");
  openReleaseDate(dated);
  const { playlists } = await strings();
  (await button(playlists.releaseDateClear)).click();
  await undoToast((text) => text.playlists.releaseDateCleared);
};

/** Made-up saved colours. */
const SAVED = ["#d9822b", "#2a7f86", "#c0583d"] as const;

/** Where Theme's heading ends up on the screen, clear of the toast, in dp. */
const THEME_TOP = 144;

/** Appearance scrolled to Theme, with made-up colours saved and a custom secondary chosen. */
const themeShown = async (): Promise<void> => {
  await releaseNoticeSaid();
  const { saveCustomInk, setCustomInk } = await import("@/settings/theme");
  for (const hex of SAVED) saveCustomInk("primary", hex);
  await setCustomInk("secondary", "#9b70e8", async () => "alternative");
  const { settings } = await strings();
  const heading = await waitFor(() =>
    [...document.querySelectorAll<HTMLElement>("*")].find(
      (node) => node.childElementCount === 0 && node.textContent === settings.theme,
    ),
  );
  // Only the page's own list: scrollIntoView would scroll the page under the toast too.
  const list = await scrollingList(heading);
  const { height, top } = heading.getBoundingClientRect();
  list.scrollTop += top - THEME_TOP + height;
};

const colourRemoved = async (): Promise<void> => {
  await themeShown();
  const { removeSavedInk } = await import("@/settings/theme");
  removeSavedInk("primary", SAVED[1]);
  await undoToast(({ settings }) => settings.colourRemoved);
};

const themeRestored = async (): Promise<void> => {
  await themeShown();
  const { resetTheme } = await import("@/settings/theme");
  await resetTheme(async () => "alternative");
  await undoToast(({ settings }) => settings.defaultsRestored);
};

export const UNDO_SCENARIOS: readonly CanvasScenario[] = [
  {
    name: "undo-release-hidden",
    shows: "Home after a new release was hidden: the toast with Undo.",
    route: "/",
    target: null,
    open: releaseHidden,
  },
  {
    name: "undo-artist-unfollowed",
    shows: "An artist's page after Unfollow: the toast with Undo.",
    route: "/library/artists",
    target: "artist",
    open: artistUnfollowed,
  },
  {
    name: "undo-graveyard-song-removed",
    shows: "A playlist's Graveyard after one song left it: the toast with Undo.",
    route: "/library/playlists",
    target: "playlist",
    open: graveyardSongRemoved,
  },
  {
    name: "undo-graveyard-emptied",
    shows: "The playlist its emptied Graveyard went back to: the toast with Undo.",
    route: "/library/playlists",
    target: "playlist",
    open: graveyardEmptied,
  },
  {
    name: "undo-playlist-image-removed",
    shows: "A playlist back on its mosaic after Remove Image: the toast with Undo.",
    route: "/library/playlists",
    target: "playlist",
    open: playlistImageRemoved,
  },
  {
    name: "undo-playlist-replaced",
    shows: "Playlists after an import replaced the first one: the toast with Undo.",
    route: "/playlists",
    target: null,
    open: playlistReplaced,
  },
  {
    name: "undo-failed-downloads-cleared",
    shows: "Downloads after Clear All took 5 failed songs, 3 on their way: the toast with Undo.",
    route: "/settings/downloads",
    target: null,
    open: () =>
      downloadsLeft(
        FAILED + 3,
        FAILED,
        (job) => job.phase !== "failed",
        ({ downloads }) => downloads.run.failedCleared(FAILED),
      ),
  },
  {
    name: "undo-downloads-cancelled",
    shows: "Downloads after Cancel All took 12 songs, 2 failed ones left: the toast with Undo.",
    route: "/settings/downloads",
    target: null,
    open: () =>
      downloadsLeft(
        WAITING + 2,
        2,
        (job) => job.phase === "failed",
        ({ downloads }) => downloads.run.cancelled(WAITING),
      ),
  },
  {
    name: "undo-dj-cleared",
    shows: "DJ after Clear emptied Your selection: the toast with Undo.",
    route: "/dj",
    target: null,
    open: djCleared,
  },
  {
    name: "undo-release-date-cleared",
    shows: "Songs once the Release date sheet closed on Clear: the toast with Undo.",
    route: "/library/songs",
    target: "plain-song",
    open: releaseDateCleared,
  },
  {
    name: "undo-colour-removed",
    shows: "Theme after one of three saved primaries was removed: the toast with Undo.",
    route: "/settings/appearance",
    target: null,
    open: colourRemoved,
  },
  {
    name: "undo-theme-restored",
    shows: "Theme after Restore Defaults, its saved colours kept: the toast with Undo.",
    route: "/settings/appearance",
    target: null,
    open: themeRestored,
  },
];
