import { persistedSetting } from "@/lib/persistedSetting";

/** What Library › Genres lists: the genre families, or every genre on its own (#2856). */
export type GenreView = "families" | "genres";

/** Kept on this phone, not synced; families until the owner changes it. */
export const genreView = persistedSetting<GenreView>({
  key: "settings.genreView",
  read: (stored) => (stored === "genres" ? "genres" : "families"),
  write: (view) => view,
});
