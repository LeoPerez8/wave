import {
  SMART_PLAYLISTS_SHOWN_SETTING,
  parseSmartPlaylistsShown,
  sameSmartPlaylistsShown,
  storedSmartPlaylistsShown,
  switchSmartPlaylist,
} from "@wave/core";

import { persistedSetting } from "@/lib/persistedSetting";

/**
 * Which smart playlists show in Playlists and Android Auto, by id in the
 * order they were switched on (Core's `smartPlaylistsShown.ts`). Synced with
 * the account; an id this Wave doesn't know is kept. Free of screens and
 * queries, so Android Auto's service reads it too.
 */
export const smartPlaylistsShown = persistedSetting<readonly string[]>({
  key: SMART_PLAYLISTS_SHOWN_SETTING,
  synced: true,
  read: parseSmartPlaylistsShown,
  write: storedSmartPlaylistsShown,
  equals: sameSmartPlaylistsShown,
});

/** Shows the smart playlist [id] in Playlists, or takes it out: the menu's action and the card's switch. */
export const showSmartPlaylist = (id: string, on: boolean): void =>
  smartPlaylistsShown.set(switchSmartPlaylist(smartPlaylistsShown.get(), id, on));
