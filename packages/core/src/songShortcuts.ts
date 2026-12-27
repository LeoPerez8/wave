import { moveItem } from "./playlists.ts";

const DEFAULT_SHORTCUTS = ["playNext", "addToQueue", "addToPlaylist", "favorite"] as const;

/** The editor lists actions outside the top row in this order. Favorite covers both states. */
export const SONG_SHORTCUTS = [...DEFAULT_SHORTCUTS, "share", "magicQueue"] as const;
export type SongShortcut = (typeof SONG_SHORTCUTS)[number];
export const MAX_MENU_CARDS = 5;

export const readSongShortcuts = (stored: string | null): readonly SongShortcut[] => {
  if (!stored) return DEFAULT_SHORTCUTS;
  const known = stored
    .split(",")
    .filter((id): id is SongShortcut => SONG_SHORTCUTS.some((s) => s === id));
  return known.length ? [...new Set(known)].slice(0, MAX_MENU_CARDS) : DEFAULT_SHORTCUTS;
};

export const editSongShortcuts = (
  shown: readonly SongShortcut[],
  edit:
    | { readonly add: SongShortcut }
    | { readonly remove: SongShortcut }
    | { readonly move: { readonly from: number; readonly to: number } },
): readonly SongShortcut[] => {
  if ("move" in edit) return moveItem(shown, edit.move.from, edit.move.to);
  if ("remove" in edit) return shown.length > 1 ? shown.filter((s) => s !== edit.remove) : shown;
  return shown.length >= MAX_MENU_CARDS || shown.includes(edit.add) ? shown : [...shown, edit.add];
};
