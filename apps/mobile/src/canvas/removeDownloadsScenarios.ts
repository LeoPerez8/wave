/**
 * Remove Downloads on a playlist and an album (canvas scenarios, #2657). The snapshot's songs have
 * no phone files and few are downloads: the fixture gives every song of the list a made-up file
 * and video in this page's database, then keeps some for each reason. Everything after it is the
 * app's own: the list's ⋯, its menu's entry and the question. Nothing reaches the snapshot file.
 */
import type { AlbumRow, PlaylistRow } from "@wave/client";

import { press, releaseNoticeSaid } from "./screenScenarios";
import type { CanvasScenario } from "./scenarios";
import { waitForControl } from "./waitFor";

/** How many of the list's songs stay, and why; the rest go. */
interface Staying {
  readonly starred: number;
  readonly inAnotherPlaylist: number;
  readonly onlyHere: number;
}

type OpenAlbumMenu = (album: AlbumRow) => Promise<void>;

const SIZE = 4_000_000;

const strings = async () =>
  (await import("@/localisation/localisation")).currentLocalisation().strings;

/** Every song of [trackIds] as a download of [SIZE] nothing keeps, but for those [staying]. */
const seedDownloads = async (
  trackIds: readonly number[],
  { starred, inAnotherPlaylist, onlyHere }: Staying,
  playlistId = -1,
): Promise<void> => {
  // Loaded on use: the registry's test reads the scenarios without the canvas's database.
  const { exec, row } = (await import("./canvasDatabase")).canvasDatabase();
  const songOf = (ids: readonly number[]) =>
    `(SELECT song_id FROM song_files WHERE track_id IN (${ids.join()}))`;
  const kept = trackIds.slice(starred + inAnotherPlaylist);
  const local = kept.slice(kept.length - onlyHere);
  exec(`UPDATE tracks SET path = '/storage/emulated/0/Music/Wave/' || id || '.m4a',
      size_bytes = ${SIZE}, video_id = 'canvas-' || id WHERE id IN (${trackIds.join()});
    UPDATE song_stars SET deleted = 1;
    UPDATE playlist_items SET deleted = 1 WHERE playlist_id <> ${playlistId};`);
  if (local.length > 0)
    exec(`UPDATE tracks SET video_id = NULL WHERE id IN (${local.join()});
      DELETE FROM song_aliases WHERE alias LIKE 'v:%' AND song_id IN ${songOf(local)};`);
  if (starred > 0)
    exec(`INSERT INTO song_stars (song_id, added_at, changed_at, phone_id)
      SELECT DISTINCT song_id, 1, 1, 'canvas' FROM song_files
        WHERE track_id IN (${trackIds.slice(0, starred).join()})
      ON CONFLICT (song_id) DO UPDATE SET deleted = 0;`);
  for (const trackId of trackIds.slice(starred, starred + inAnotherPlaylist)) {
    // Another playlist's entry, now this song's.
    const id = row(
      `SELECT i.id FROM playlist_items AS i JOIN playlists AS p ON p.id = i.playlist_id
       WHERE i.deleted = 1 AND p.deleted = 0 AND i.playlist_id <> ${playlistId} LIMIT 1`,
    )?.id;
    if (id !== undefined)
      exec(`UPDATE playlist_items SET track_id = ${trackId}, yt_song = NULL, deleted = 0
        WHERE id = ${Number(id)};`);
  }
};

/** Opens [playlist]'s page with every entry a download; those without a song here take one. */
const openDownloaded = async (playlist: PlaylistRow, staying: Staying): Promise<void> => {
  await releaseNoticeSaid();
  const { canvasDatabase } = await import("./canvasDatabase");
  canvasDatabase().exec(`WITH
      entries AS (SELECT id, row_number() OVER (ORDER BY id) AS at FROM playlist_items
        WHERE playlist_id = ${playlist.id} AND deleted = 0 AND track_id IS NULL),
      songs AS (SELECT track_id AS id, row_number() OVER (ORDER BY track_id) AS at FROM song_files
        WHERE song_id NOT IN (SELECT f.song_id FROM playlist_items AS i
          JOIN song_files AS f ON f.track_id = i.track_id
          WHERE i.playlist_id = ${playlist.id}) GROUP BY song_id)
    UPDATE playlist_items SET yt_song = NULL, track_id =
        (SELECT s.id FROM entries AS e JOIN songs AS s ON s.at = e.at WHERE e.id = playlist_items.id)
      WHERE id IN (SELECT id FROM entries);`);
  const { row } = canvasDatabase();
  const ids = JSON.parse(
    String(
      row(`SELECT json_group_array(DISTINCT track_id) AS ids FROM playlist_items
        WHERE playlist_id = ${playlist.id} AND deleted = 0`)?.ids ?? "[]",
    ),
  ) as number[];
  await seedDownloads(ids, staying, playlist.id);
  const { playlistsChanged } = await import("@/library/playlists");
  playlistsChanged([playlist.id]);
  const { openPlaylist } = await import("@/library/routes");
  openPlaylist(playlist.id, playlist);
  await press((await strings()).playlists.playlistActions);
  await sized();
};

/** [album]'s menu, opened by [openMenu] over its tile, with every song a download. */
const openDownloadedAlbum = async (
  album: AlbumRow,
  staying: Staying,
  openMenu: OpenAlbumMenu,
): Promise<void> => {
  await releaseNoticeSaid();
  const { canvasDatabase } = await import("./canvasDatabase");
  const ids = JSON.parse(
    String(
      canvasDatabase().row(
        `SELECT json_group_array(id) AS ids FROM tracks WHERE album_id = ${album.id}`,
      )?.ids ?? "[]",
    ),
  ) as number[];
  await seedDownloads(ids, staying);
  await openMenu(album);
  await sized();
};

/** The menu's Remove Downloads row, once it says what it frees. */
const sized = async (): Promise<HTMLElement> => {
  const { itemActions, removeDownloads } = await strings();
  return waitForControl(
    () =>
      [...document.querySelectorAll<HTMLElement>('[role="button"]')].find(
        (node) =>
          node.getAttribute("aria-label") === itemActions.labels.removeDownloads &&
          (/\d/.test(node.textContent ?? "") ||
            node.textContent?.includes(removeDownloads.nothing) === true),
      ),
    "Remove Downloads scenario",
  );
};

const ask = async (): Promise<void> => (await sized()).click();

/** The approved question's songs: 59 go, 11 stay for a playlist or a star, 3 are only here. */
const SOME: Staying = { starred: 6, inAnotherPlaylist: 5, onlyHere: 3 };
const ALBUM_SOME: Staying = { starred: 2, inAnotherPlaylist: 1, onlyHere: 1 };
const PLAYLISTS = "/library/playlists";
const ALBUMS = "/library/albums";

export const removeDownloadsScenarios = (
  openAlbumMenu: OpenAlbumMenu,
): readonly CanvasScenario[] => [
  {
    name: "remove-downloads-menu",
    shows: "A downloaded playlist's menu: Remove Downloads with the space it frees.",
    route: PLAYLISTS,
    target: "playlist",
    open: (playlist) => openDownloaded(playlist, SOME),
  },
  {
    name: "remove-downloads-ask",
    shows: "Its question: what it frees, where the songs stay, how many stay on the phone and why.",
    route: PLAYLISTS,
    target: "playlist",
    open: async (playlist) => {
      await openDownloaded(playlist, SOME);
      await ask();
    },
  },
  {
    name: "remove-downloads-ask-offline",
    shows: "The question offline: the songs won't play until the phone is back online.",
    route: PLAYLISTS,
    target: "playlist",
    open: async (playlist) => {
      const { setCanvasOnline } = await import("./canvasConnectivity");
      setCanvasOnline(false);
      await openDownloaded(playlist, SOME);
      await ask();
    },
  },
  {
    name: "remove-downloads-ask-offline-off",
    shows: "The question offline with YT Music off: both have to change before the songs play.",
    route: PLAYLISTS,
    target: "playlist",
    open: async (playlist) => {
      const { setCanvasOnline } = await import("./canvasConnectivity");
      const { setYtMusicEnabled } = await import("@/settings/ytMusic");
      setCanvasOnline(false);
      setYtMusicEnabled(false);
      await openDownloaded(playlist, SOME);
      await ask();
    },
  },
  {
    name: "remove-downloads-nothing-menu",
    shows: "A downloaded playlist whose songs are all starred: the entry says nothing goes.",
    route: PLAYLISTS,
    target: "playlist",
    open: (playlist) =>
      openDownloaded(playlist, { starred: 10_000, inAnotherPlaylist: 0, onlyHere: 0 }),
  },
  {
    name: "remove-downloads-nothing",
    shows: "A tap on it: the message that says why, with OK alone.",
    route: PLAYLISTS,
    target: "playlist",
    open: async (playlist) => {
      await openDownloaded(playlist, { starred: 10_000, inAnotherPlaylist: 0, onlyHere: 0 });
      await ask();
    },
  },
  {
    name: "remove-downloads-album-menu",
    shows: "A downloaded album's menu: Remove Downloads with the space it frees.",
    route: ALBUMS,
    target: "album",
    open: (album) => openDownloadedAlbum(album, ALBUM_SOME, openAlbumMenu),
  },
  {
    name: "remove-downloads-album-ask",
    shows: "The album's question: the songs leave the Library, and any playlist keeps one.",
    route: ALBUMS,
    target: "album",
    open: async (album) => {
      await openDownloadedAlbum(album, ALBUM_SOME, openAlbumMenu);
      await ask();
    },
  },
];
