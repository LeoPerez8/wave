import { currentLocalisation } from "@/localisation/localisation";

import { readLibrary as read } from "./libraryRead";
import { releaseNoticeSaid } from "./screenScenarios";
import type { UntargetedScenario } from "./scenarios";
import { waitForControl } from "./waitFor";

/**
 * Add to Playlist's marks (A1, "Já está na playlist?"): three playlists made from the Library's
 * first songs, then the card for one song or eight. `playlist-long` adds the longest title.
 */
const PLAYLIST_PRESENCE = ["playlist-loading", "playlist-one", "playlist-eight", "playlist-long"];

export const PLAYLIST_PRESENCE_SCENARIOS: readonly UntargetedScenario[] = PLAYLIST_PRESENCE.map(
  (name): UntargetedScenario => ({
    name,
    route: "/library/songs",
    target: null,
    shows: `Add to Playlist marking what each playlist already holds (${name}).`,
    open: async () => {
      const { createPlaylist } = await import("@/library/playlists");
      const { openAddToPlaylist } = await import("@/library/PlaylistSheets");
      const rows = await read((store) => store.listSongs);
      // An empty Library has no songs to add: Songs shows its first run.
      if (rows.length === 0) return;
      const first =
        name === "playlist-long"
          ? rows.reduce((a, b) => (a.title.length > b.title.length ? a : b))
          : rows[0]!;
      const songs = [first, ...rows.filter((row) => row.id !== first.id).slice(0, 7)].map(
        (row) => ({ source: "library" as const, trackId: row.id }),
      );
      await createPlaylist("Domingo de manhã", []);
      await createPlaylist("Na estrada", songs);
      await createPlaylist("Acústicos", songs.slice(0, 3));
      const batch = name === "playlist-eight";
      openAddToPlaylist({
        title: batch ? currentLocalisation().strings.playlists.songs(songs.length) : first.title,
        songs: async () =>
          name === "playlist-loading"
            ? new Promise<never>(() => {})
            : batch
              ? songs
              : songs.slice(0, 1),
      });
    },
  }),
);

/**
 * Drag-select (A3): Songs opens selecting (`library/dragSelectPreview.web.ts`) and the browser's
 * pointer drives the drag through the real gesture (a press, a move, held), as the shooting
 * script does. `drag-check` starts with the 2nd row checked; `drag-uncheck` with rows 3 to 7,
 * for a drag from the 6th upwards; `drag-autoscroll` like `drag-check`, for a drag held at the
 * bottom edge.
 */
const DRAG_SELECT: Readonly<Record<string, readonly number[]>> = {
  "drag-check": [1],
  "drag-uncheck": [1, 2, 3, 4, 5, 6],
  "drag-autoscroll": [1],
};

export const DRAG_SELECT_SCENARIOS: readonly UntargetedScenario[] = Object.entries(DRAG_SELECT).map(
  ([name, rows]): UntargetedScenario => ({
    name,
    route: "/library/songs",
    target: null,
    shows: `Songs selecting, ready for a pointer drag over the rows (${name}).`,
    open: async () => {
      if ((await read((store) => store.listSongs)).length === 0) return;
      const select = await waitForControl(() => window.waveCanvasSelect, name);
      select(rows);
    },
  }),
);

/**
 * Drag-select (A3) on an album's and a playlist's page: the page opens selecting with one song
 * checked (`library/dragSelectPreview.web.ts`), ready for the pointer's drag. `drag-album` opens
 * an album of two discs or more (the one whose first disc is shortest, so the drag can cross the
 * second disc's head on screen), its 2nd track checked, the release dates' notice already said; `drag-playlist` a new 20-song playlist of
 * the Library's first songs, its 2nd entry checked.
 */
export const DRAG_SELECT_PAGE_SCENARIOS: readonly UntargetedScenario[] = [
  {
    name: "drag-album",
    route: "/library/albums",
    target: null,
    shows: "An album of several discs selecting, ready for a pointer drag across a disc head.",
    open: async () => {
      const { openAlbum } = await import("@/library/routes");
      const albums = [...(await read((store) => store.listAlbums))]
        .sort((a, b) => b.trackCount - a.trackCount)
        .slice(0, 60);
      let chosen: { id: number; firstDisc: number } | null = null;
      for (const album of albums) {
        const detail = await read((store) => store.getAlbum(album.id));
        const discs = new Set(detail?.tracks.map((track) => track.discNumber ?? 1));
        if (detail === null || discs.size < 2) continue;
        const firstDisc = detail.tracks.filter((track) => (track.discNumber ?? 1) === 1).length;
        if (firstDisc >= 3 && (chosen === null || firstDisc < chosen.firstDisc))
          chosen = { id: album.id, firstDisc };
      }
      const album = albums.find((row) => row.id === (chosen?.id ?? albums[0]?.id));
      if (album === undefined) return;
      // An album's page asks for its release dates, whose one-time notice would cover it.
      await releaseNoticeSaid();
      openAlbum(album.id, album);
      const select = await waitForControl(() => window.waveCanvasSelect, "drag-album");
      // Row 0 is the first disc's head: row 2 is its 2nd track.
      select([chosen === null ? 1 : 2]);
    },
  },
  {
    name: "drag-playlist",
    route: "/library/playlists",
    target: null,
    shows: "A playlist selecting, its grip hidden, ready for a pointer drag over its entries.",
    open: async () => {
      const { createPlaylist } = await import("@/library/playlists");
      const { openPlaylist } = await import("@/library/routes");
      const rows = await read((store) => store.listSongs);
      if (rows.length === 0) return;
      const songs = rows
        .slice(0, 20)
        .map((row) => ({ source: "library" as const, trackId: row.id }));
      const { playlistId } = await createPlaylist("Na estrada", songs);
      openPlaylist(playlistId);
      const select = await waitForControl(() => window.waveCanvasSelect, "drag-playlist");
      select([1]);
    },
  },
];
