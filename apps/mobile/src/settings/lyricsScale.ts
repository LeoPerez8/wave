import { readLyricsScale, storedLyricsScale } from "@wave/core";

import { persistedSetting } from "@/lib/persistedSetting";

/**
 * The Lyrics view's size (docs/spec.md, "Lyrics size"), as a multiple of the
 * normal size (0.7 to 2, 1 on a fresh install): one for every song, set by
 * pinching the lyrics and kept when the fingers leave. Synced as a preference;
 * Core stores nothing at the normal size, so it syncs as unset.
 */
const lyricsScale = persistedSetting<number>({
  key: "settings.lyricsScale",
  synced: true,
  read: readLyricsScale,
  write: storedLyricsScale,
});

/** Keeps the size a pinch ended on. */
export const setLyricsScale = (scale: number): void =>
  // Read back through Core so the value is the one kept.
  lyricsScale.set(readLyricsScale(storedLyricsScale(scale)));

/** The kept size now. */
export const keptLyricsScale = lyricsScale.get;

/** The kept size; re-renders when a pinch ends or another phone's arrives. */
export const useLyricsScale = lyricsScale.useValue;
