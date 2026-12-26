import {
  FIND_LYRICS_AND_GENRE_SETTING,
  readFindLyricsAndGenre,
  writeFindLyricsAndGenre,
} from "@wave/core";

import { persistedSetting } from "@/lib/persistedSetting";

/** Whether Wave may look songs' lyrics and genre up online (on unless the owner turned it off). */
const findLyricsAndGenre = persistedSetting<boolean>({
  key: FIND_LYRICS_AND_GENRE_SETTING,
  synced: true,
  read: readFindLyricsAndGenre,
  write: writeFindLyricsAndGenre,
});

export const lyricsAndGenreLookupsEnabled = findLyricsAndGenre.get;

/** Calls [listener] after each change, from here or the Wave account; gives its stop. */
export const onLyricsAndGenreLookupsChange = findLyricsAndGenre.subscribe;

export const setLyricsAndGenreLookupsEnabled = findLyricsAndGenre.set;

/** Whether lyrics and genre lookups are allowed; re-renders when Settings changes it. */
export const useLyricsAndGenreLookupsEnabled = findLyricsAndGenre.useValue;
