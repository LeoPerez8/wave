import { currentLocalisation } from "@/localisation/localisation";

import { readLibrary as read } from "./libraryRead";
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
      const select = await waitForControl(() => window.waveCanvasSelect, name);
      select(rows);
    },
  }),
);
