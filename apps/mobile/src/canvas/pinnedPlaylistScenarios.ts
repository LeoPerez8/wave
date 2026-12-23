/**
 * Playlists pinned to the top of the list, in each layout, and the menu that pins one (canvas
 * scenarios, #2667). The pins are this page's own: the canvas keeps its settings in memory.
 */
import type { PlaylistLayout } from "@wave/core";

import { readLibrary } from "./libraryRead";
import { releaseNoticeSaid } from "./screenScenarios";
import type { UntargetedScenario } from "./scenarios";

/** Pins the last two playlists by name; answers one of them, and the first of the list. */
const pinLastTwo = async () => {
  const { pinnedPlaylists } = await import("@/library/playlistOrder");
  const playlists = await readLibrary((store) => store.listPlaylists);
  const pinned = playlists.slice(-2);
  pinnedPlaylists.set(pinned.map((playlist) => playlist.id));
  return { pinned: pinned[0], other: playlists.at(0) };
};

const pinned = (name: string, layout: PlaylistLayout, shows: string): UntargetedScenario => ({
  name,
  route: "/playlists",
  shows,
  target: null,
  open: async () => {
    const { playlistLayoutChoice } = await import("@/library/playlistLayout");
    playlistLayoutChoice.setting.set(layout);
    await pinLastTwo();
    await releaseNoticeSaid();
  },
});

/** The menu of a playlist of the list: a pinned one's, or another's. */
const menu = (name: string, of: "pinned" | "other", shows: string): UntargetedScenario => ({
  name,
  route: "/library/playlists",
  shows,
  target: null,
  open: async () => {
    const lists = await pinLastTwo();
    await releaseNoticeSaid();
    const playlist = lists[of];
    if (playlist === undefined) return;
    const { openPlaylistActions } = await import("@/playback/ActionsMenu");
    openPlaylistActions(playlist, { onSelect: () => {} });
  },
});

export const PINNED_PLAYLIST_SCENARIOS: readonly UntargetedScenario[] = [
  pinned("playlists-pinned", "list", "Playlists with two pinned to the top, in List."),
  pinned("playlists-pinned-grid", "grid", "Playlists with two pinned to the top, in Grid."),
  pinned(
    "playlists-pinned-large",
    "large",
    "Playlists with two pinned to the top, in Large Cards.",
  ),
  menu("playlist-menu-pin", "other", "A playlist's menu with Pin to Top before its downloads."),
  menu("playlist-menu-unpin", "pinned", "A pinned playlist's menu, with Unpin."),
];
