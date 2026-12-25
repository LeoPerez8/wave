import { readGenreView, type GenreView } from "@wave/core";

import { persistedSetting } from "@/lib/persistedSetting";

/** What Library › Genres lists (#2856), kept on this phone, not synced. */
export const genreView = persistedSetting<GenreView>({
  key: "settings.genreView",
  read: readGenreView,
  write: (view) => view,
});
