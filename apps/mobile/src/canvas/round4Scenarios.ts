/** Design round 4's proposed screens. Canvas only, never merged. */
import type { PlaylistRow } from "@wave/client";
import type { CanvasScenario } from "./scenarios";
import { nowPlaying, press, releaseNoticeSaid } from "./screenScenarios";
import { waitForControl } from "./waitFor";

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const strings = async () =>
  (await import("@/localisation/localisation")).currentLocalisation().strings;
const named = (test: (label: string) => boolean) =>
  waitForControl(
    () =>
      [...document.querySelectorAll<HTMLElement>('[role="button"]')].reverse().find((node) => {
        const box = node.getBoundingClientRect();
        return test(node.getAttribute("aria-label") ?? "") && box.width > 0 && box.height > 0;
      }),
    "Round 4",
  );
const none = (
  name: string,
  route: string,
  shows: string,
  open: () => Promise<void>,
): CanvasScenario => ({
  name: `round4-${name}`,
  route,
  shows,
  target: null,
  open: async () => {
    await releaseNoticeSaid();
    await open();
  },
});
const onPlaylist = (name: string, shows: string, open: () => Promise<void>): CanvasScenario => ({
  name: `round4-${name}`,
  route: "/library/playlists",
  shows,
  target: "playlist",
  open: async (playlist: PlaylistRow) => {
    await releaseNoticeSaid();
    const { openPlaylist } = await import("@/library/routes");
    openPlaylist(playlist.id, playlist);
    await pause(2500);
    await open();
  },
});
const toast = async (text: string) => {
  const { showToast } = await import("@/overlay/toast");
  void showToast(text, { label: "Desfazer", run: () => {} });
};
const sorted = async (list: "albums" | "artists", card: boolean) => {
  const { setBrowseSort, ALBUM_SORTS, ARTIST_SORTS } = await import("@/library/browseSort");
  setBrowseSort(list, list === "albums" ? ALBUM_SORTS[4]! : ARTIST_SORTS[1]!);
  await pause(1500);
  if (card) (await named((label) => label.startsWith("Ordenar"))).click();
};
const type = async (text: string) => {
  const input = await waitForControl(
    () => document.querySelector<HTMLInputElement>('input[placeholder="Buscar nos Ajustes"]'),
    "Round 4",
  );
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, text);
  input.dispatchEvent(new Event("input", { bubbles: true }));
};

export const ROUND4_SCENARIOS: readonly CanvasScenario[] = [
  none("undo-queue", "/", "Undo after × in Up Next.", async () => {
    await nowPlaying();
    await press((await strings()).playbackText.queue);
    await pause(2500);
    await toast("Removida da fila");
  }),
  none("undo-favorite", "/library/favorites", "Undo after unstarring.", async () => {
    await pause(1500);
    await toast("Removida das Favoritas");
  }),
  none("undo-playlist", "/playlists", "Undo after deleting a playlist.", async () => {
    await pause(1500);
    await toast("Playlist apagada");
  }),
  onPlaylist("undo-add", "Undo after adding to a playlist.", () =>
    toast("8 músicas adicionadas a Na estrada"),
  ),
  none("albums-sort", "/library/albums", "Albums by year.", () => sorted("albums", false)),
  none("albums-sort-card", "/library/albums", "Albums' Sort card.", () => sorted("albums", true)),
  none("artists-sort-card", "/library/artists", "Artists' Sort card.", () =>
    sorted("artists", true),
  ),
  none("date-index", "/library/favorites", "Years on the index.", async () => {
    const { setSongSort } = await import("@/library/songSort");
    setSongSort("favorites", { key: "starred", descending: true });
    await pause(1500);
  }),
  none("recent-searches", "/search", "× on each recent search.", async () => {
    const { rememberSearch } = await import("@/search/recentSearches");
    for (const query of ["clube da esquina", "tame impala", "ao vivo"]) {
      rememberSearch(query);
      await pause(200);
    }
    await pause(500);
  }),
  none("settings-search", "/settings", "Settings search.", async () => {
    await pause(800);
    await type("cross");
  }),
  none("history-months", "/settings/history", "A day head's months.", async () => {
    await pause(2500);
    (
      await waitForControl(
        () =>
          [...document.querySelectorAll<HTMLElement>('[role="button"]')].find((node) =>
            /^(hoje|ontem|.*\bde\b.*)$/i.test(node.getAttribute("aria-label") ?? ""),
          ),
        "Round 4 day",
      )
    ).click();
  }),
  onPlaylist("playing-pill", "Back to the playing song.", async () => {
    const { playingPill } = await import("@/library/round4");
    playingPill.set(true);
  }),
  onPlaylist("remove-downloads-menu", "Remove Downloads in the menu.", async () => {
    const { allDownloaded } = await import("@/library/round4");
    allDownloaded.set(true);
    const { playlistActions } = (await strings()).playlists;
    (await named((label) => label === playlistActions)).click();
  }),
  onPlaylist("remove-downloads-ask", "Remove Downloads asks first.", async () => {
    const { confirmAction } = await import("@/overlay/alert");
    void confirmAction({
      title: "Remover 59 downloads?",
      message:
        "Libera 236 MB. As músicas continuam na playlist e tocam online. Ficam no celular 11 que estão em outra playlist ou nas Favoritas e 3 que não existem no YouTube Music.",
      action: { label: "Remover", destructive: true },
    });
  }),
  none("save-queue", "/", "Save as Playlist after the first five.", async () => {
    await nowPlaying();
    // The edit hint covers the menu on the first open.
    await pause(7000);
    await press((await strings()).playbackText.songMenu);
    await pause(700);
    const { expandMenu } = (await strings()).itemActions;
    (await named((label) => label === expandMenu)).click();
  }),
  {
    name: "round4-song-details",
    route: "/library/songs",
    shows: "Edit Song with the file's details.",
    target: "plain-song",
    open: async (song) => {
      await releaseNoticeSaid();
      await pause(1200);
      const { openSongEdits } = await import("@/library/SongEdits");
      const { libraryReleaseSong } = await import("@/library/releaseSong");
      openSongEdits(libraryReleaseSong(song), ["fixSong", "releaseDate"], () => {});
    },
  },
];
