import { catalogueOf, type AppLanguage } from "./localisation.ts";

/**
 * Where a song's star was changed. Now Playing's star and cover, Recognize's star and the
 * match notification's button confirm a favorite themselves. A dislike changes stars too
 * ("dislike"), under its own toast.
 */
export type FavoriteSource =
  "swipe" | "menu" | "selection" | "nowPlaying" | "recognize" | "notification" | "dislike";

/** Where starring needs no toast. */
const SILENT_ON: ReadonlySet<FavoriteSource> = new Set([
  "nowPlaying",
  "recognize",
  "notification",
  "dislike",
]);

/** Where unstarring has no toast: no screen of Wave's is up, or another toast has the Undo. */
const SILENT_OFF: ReadonlySet<FavoriteSource> = new Set(["notification", "dislike"]);

/**
 * The toast for starring ([on]) or unstarring [count] songs in [language], or none (null)
 * where the change needs none. An unstar's toast offers Undo.
 */
export const favoriteToast = (
  source: FavoriteSource,
  on: boolean,
  count: number,
  language: AppLanguage = "en",
): string | null => {
  if (count < 1 || (on ? SILENT_ON : SILENT_OFF).has(source)) return null;
  const text = catalogueOf(language).itemActions;
  if (!on) return text.removedFromFavorites(count);
  return count === 1 ? text.addedToFavorites : text.addedSongsToFavorites(count);
};
