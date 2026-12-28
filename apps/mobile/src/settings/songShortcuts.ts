import { readSongShortcuts, type SongShortcut } from "@wave/core";

import { persistedSetting } from "@/lib/persistedSetting";

const shortcuts = persistedSetting<readonly SongShortcut[]>({
  key: "settings.songShortcuts",
  synced: true,
  read: readSongShortcuts,
  write: (value) => value.join(","),
  equals: (a, b) => a.length === b.length && a.every((id, index) => b[index] === id),
});

export const getSongShortcuts = shortcuts.get;
export const setSongShortcuts = shortcuts.set;
