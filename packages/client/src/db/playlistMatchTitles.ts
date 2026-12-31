import { recordingMatchTitle } from "@wave/core";
import { and, isNotNull, isNull, sql } from "drizzle-orm";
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

/** Entries keyed per write of `keyPlaylistMatchTitles`. */
const KEY_BATCH = 25;

/** How long one slice of `keyPlaylistMatchTitles` keys batches before it gives the thread back. */
const KEY_BUDGET_MS = 12;

/**
 * Keys the next [KEY_BATCH] entries whose match title isn't kept yet, in one read and one write:
 * SQLite hands over only each stored song's title (a stored song that isn't JSON, or has no text
 * title, gets ""), so no entry's JSON is decoded on the thread. Returns how many it keyed.
 */
const keyBatch = (db: LibraryDatabase): number => {
  const rows = db.all<{ id: number; title: string | null }>(sql`
    SELECT id AS "id",
      CASE WHEN json_valid(yt_song) AND json_type(yt_song, '$.title') = 'text'
        THEN json_extract(yt_song, '$.title') END AS "title"
    FROM playlist_items
    WHERE yt_song IS NOT NULL AND match_title IS NULL
    LIMIT ${KEY_BATCH}`);
  if (rows.length === 0) return 0;
  const keys = JSON.stringify(
    rows.map((row) => [row.id, row.title === null ? "" : recordingMatchTitle(row.title)]),
  );
  db.run(sql`
    WITH keys(id, title) AS (
      SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(${keys}))
    UPDATE playlist_items
    SET match_title = (SELECT title FROM keys WHERE keys.id = playlist_items.id)
    WHERE id IN (SELECT id FROM keys)`);
  return rows.length;
};

/** Keys every entry whose match title isn't kept yet, at once: few, once `keyPlaylistMatchTitles` ran. */
export const keyMatchTitlesNow = (db: LibraryDatabase): void => {
  while (keyBatch(db) === KEY_BATCH);
};

/**
 * Keys the entries whose match title isn't kept yet (#1661): those saved before the column, and
 * any a writer stored without it (the column's trigger clears a title it made stale). It keys
 * batches for up to [budgetMs] (always one), then takes [turn] (the caller's scheduler), so a large
 * Library never holds the thread for long: 200 entries at a time held a weak phone's JS for
 * 84-635 ms. Run after launch; until then a download's link reads the unkeyed entries too.
 */
export const keyPlaylistMatchTitles = async (
  db: LibraryDatabase,
  turn: () => Promise<void>,
  budgetMs = KEY_BUDGET_MS,
): Promise<number> => {
  let keyed = 0;
  while (true) {
    const start = performance.now();
    let slice = 0;
    let batch: number;
    do {
      batch = keyBatch(db);
      slice += batch;
    } while (batch === KEY_BATCH && performance.now() - start < budgetMs);
    keyed += slice;
    if (batch < KEY_BATCH) return keyed;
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
