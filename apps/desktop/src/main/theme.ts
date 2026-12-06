import type { LibraryDatabase } from "@wave/client/db/database";
import { stampPreference } from "@wave/client/db/sync";
import { editThemeChoice, readThemeChoice, themeEditAllowed, type ThemeEdit } from "@wave/core";
import { keepPreference, syncedPreference } from "./sync/desktopSync.ts";

/** The synced setting that holds the theme choice, the phone's key. */
export const THEME_PREFERENCE = "settings.theme";

/**
 * Makes [edit] to the account's theme by Core's theme choice rules, keeps the result and stamps
 * it for sync to push. Gives the theme as it is kept, the JSON the phone writes; null, with
 * nothing kept, for an edit the theme doesn't allow (a background colour out of range).
 */
export const editDesktopTheme = (db: LibraryDatabase, edit: ThemeEdit): string | null => {
  const choice = readThemeChoice(syncedPreference(db, THEME_PREFERENCE));
  if (!themeEditAllowed(choice, edit)) return null;
  const stored = JSON.stringify(editThemeChoice(choice, edit));
  keepPreference(db, THEME_PREFERENCE, stored);
  stampPreference(db, THEME_PREFERENCE, Date.now());
  return stored;
};
