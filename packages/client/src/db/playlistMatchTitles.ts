import { recordingMatchTitle } from "@wave/core";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import type { LibraryDatabase } from "./database.ts";
import { playlistItems } from "./schema.ts";

/**
 * The match title (Core's `recordingMatchTitle`) of the song an entry stores as [ytSong], as
 * `playlist_items.match_title` keeps it so a download's link finds its entries by index (#1661);
 * null for a Library entry. A stored song with no title to read gets "", which no song matches.
 */
export const storedMatchTitle = (ytSong: string | null): string | null => {
  if (ytSong === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(ytSong);
  } catch {
    return "";
  }
  const title =
    typeof value === "object" && value !== null ? (value as { title?: unknown }).title : null;
  return typeof title === "string" ? recordingMatchTitle(title) : "";
};

/** Entries keyed per slice of `keyPlaylistMatchTitles`. */
const KEY_SLICE = 200;

/**
 * Keys the entries whose match title isn't kept yet (#1661): those saved before the column, and
 * any a writer stored without it (the column's trigger clears a title it made stale). A slice at a
 * time, with [turn] (the caller's scheduler) between, so a large Library never holds the thread
 * for all of them. Run after launch; until then a download's link reads the unkeyed entries too.
 */
export const keyPlaylistMatchTitles = async (
  db: LibraryDatabase,
  turn: () => Promise<void>,
): Promise<number> => {
  let keyed = 0;
  while (true) {
    const rows = db
      .select({ id: playlistItems.id, ytSong: playlistItems.ytSong })
      .from(playlistItems)
      .where(and(isNotNull(playlistItems.ytSong), isNull(playlistItems.matchTitle)))
      .limit(KEY_SLICE)
      .all();
    if (rows.length === 0) return keyed;
    db.transaction((tx) => {
      for (const row of rows)
        tx.update(playlistItems)
          .set({ matchTitle: storedMatchTitle(row.ytSong) ?? "" })
          .where(eq(playlistItems.id, row.id))
          .run();
    });
    keyed += rows.length;
    await turn();
  }
};

/**
 * Whether every stored song's entry has its match title (one indexed lookup), so a download's
 * link in its save's transaction reads only its songs' entries (#1661). False after the update
 * until `keyPlaylistMatchTitles` has keyed the entries from before it.
 */
export const playlistEntriesKeyed = (db: LibraryDatabase): boolean =>
  db
    .select({ id: playlistItems.id })
    .from(playlistItems)
    .where(and(isNotNull(playlistItems.ytSong), isNull(playlistItems.matchTitle)))
    .limit(1)
    .get() === undefined;
