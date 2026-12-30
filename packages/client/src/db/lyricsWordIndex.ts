/**
 * The word-position index both lyrics Search indexes share: Library songs'
 * (`lyrics_search_index`, by track) and lyrics saved for streamed songs
 * (`saved_lyrics_search_index`, by video). Each keeps one text row per song and
 * its normalized words in order, so a phrase is looked up as adjacent positions.
 */
import { lyricSearchWordsText, normalizeSearchText } from "@wave/core";
import { sql } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";

/** One lyrics index: its text table, its words table and the column naming the song in both. */
export interface LyricsWordIndex {
  readonly texts: "lyrics_search_index" | "saved_lyrics_search_index";
  readonly words: "lyrics_search_words" | "saved_lyrics_search_words";
  readonly key: "track_id" | "video_id";
}

/**
 * What a row written now holds: 1 keeps synced lyrics as LRC (Core's
 * `lyricsIndexText`) and builds the words from their lines alone. Rows below it
 * stay searchable, without times, until the background fill writes them again.
 */
export const LYRICS_INDEX_VERSION = 1;

/**
 * The most songs one index hands Search per query, each once. Search shows five
 * until Show all; a common word ("love") would otherwise read every song's lyrics.
 */
export const LYRICS_CANDIDATE_LIMIT = 100;

/**
 * Replaces [key]'s text and words in one transaction. The text is kept as given
 * (LRC for synced lyrics); the words come from its lines without times
 * (`lyricSearchWordsText`). Null removes the song from the index; text with no
 * words keeps an empty row, which marks the song checked so the background fill
 * doesn't read it again.
 */
export const keepLyricsWords = (
  db: LibraryDatabase,
  index: LyricsWordIndex,
  key: number | string,
  lyrics: string | null,
): void => {
  const texts = sql.raw(index.texts);
  const wordsTable = sql.raw(index.words);
  const column = sql.raw(index.key);
  const text = lyrics?.trim() ?? null;
  // A rescan refreshes every touched file; one whose lyrics didn't change keeps its rows, since
  // writing a song's words again held the JS thread for 50-150 ms on the emulator (#1436).
  const kept = db.get<{ lyrics?: string; version?: number }>(
    sql`SELECT lyrics, version FROM ${texts} WHERE ${column} = ${key}`,
  );
  if (text !== null && kept?.lyrics === text && kept.version === LYRICS_INDEX_VERSION) return;
  const words =
    text === null ? [] : normalizeSearchText(lyricSearchWordsText(text)).split(" ").filter(Boolean);
  // The re-read after an update (#2413) only adds line times, so most songs keep their words.
  // Deleting and inserting ~300 word rows and their index entries held the JS thread past 50 ms
  // (#2467); reading them in key order is far cheaper, and when they match only the text changes.
  if (text !== null && kept?.lyrics !== undefined) {
    const stored = db.all<{ position: number; word: string }>(
      sql`SELECT position, word FROM ${wordsTable} WHERE ${column} = ${key} ORDER BY position`,
    );
    const same = (row: { position: number; word: string }, at: number) =>
      row.position === at && row.word === words[at];
    if (stored.length === words.length && stored.every(same)) {
      db.run(
        sql`UPDATE ${texts} SET lyrics = ${text}, version = ${LYRICS_INDEX_VERSION} WHERE ${column} = ${key}`,
      );
      return;
    }
  }
  db.transaction((tx) => {
    tx.run(sql`DELETE FROM ${wordsTable} WHERE ${column} = ${key}`);
    if (text === null) {
      tx.run(sql`DELETE FROM ${texts} WHERE ${column} = ${key}`);
      return;
    }
    tx.run(
      sql`INSERT INTO ${texts} (${column}, lyrics, version)
          VALUES (${key}, ${text}, ${LYRICS_INDEX_VERSION})
          ON CONFLICT (${column}) DO UPDATE SET lyrics = excluded.lyrics, version = excluded.version`,
    );
    // One stable statement for any song length. SQLite supplies the word positions,
    // avoiding thousands of Drizzle fragments and bound parameters on the JS thread.
    if (words.length > 0)
      tx.run(
        sql`INSERT INTO ${wordsTable} (${column}, position, word)
            SELECT ${key}, key, value FROM json_each(${JSON.stringify(words)})`,
      );
  });
};

/**
 * The songs whose indexed words hold [query]'s first eight words next to one
 * another, each once, at most `LYRICS_CANDIDATE_LIMIT` of them, with their text.
 * Core's `findLyricMatch` then verifies the whole phrase within one line.
 */
export const selectLyricsWordCandidates = (
  db: LibraryDatabase,
  index: LyricsWordIndex,
  query: string,
): { readonly key: number | string; readonly lyrics: string }[] => {
  const words = normalizeSearchText(query).split(" ").filter(Boolean).slice(0, 8);
  if (words.length === 0) return [];
  const column = index.key;
  // A common first word can have thousands of hits. Probe each posting list
  // only up to 128 rows and anchor the positional joins on the shortest one.
  let pivot = 0;
  if (words.length > 1) {
    const counts = db.all<{ n: number }>(
      sql.join(
        words.map(
          (word) =>
            sql`SELECT count(*) AS n FROM (SELECT 1 FROM ${sql.raw(index.words)} WHERE word = ${word} LIMIT 128)`,
        ),
        sql` UNION ALL `,
      ),
    );
    for (let i = 1; i < counts.length; i++) if (counts[i]!.n < counts[pivot]!.n) pivot = i;
  }
  const anchor = "w" + pivot;
  const joins = words
    .map((_, i) =>
      i === pivot
        ? ""
        : `CROSS JOIN ${index.words} w${i} ON w${i}.${column} = ${anchor}.${column} AND w${i}.position = ${anchor}.position + (${i - pivot})`,
    )
    .join(" ");
  const matchWords = sql.join(
    words.map((word, offset) => sql`${sql.raw(`w${offset}`)}.word = ${word}`),
    sql` AND `,
  );
  return db.all(sql<{ key: number | string; lyrics: string }>`
    SELECT i.${sql.raw(column)} AS key, i.lyrics AS lyrics
    FROM ${sql.raw(index.texts)} i
    WHERE i.${sql.raw(column)} IN (
      SELECT DISTINCT ${sql.raw(anchor)}.${sql.raw(column)}
      FROM ${sql.raw(index.words)} ${sql.raw(anchor)} ${sql.raw(joins)}
      WHERE ${matchWords}
      ORDER BY ${sql.raw(anchor)}.${sql.raw(column)}
      LIMIT ${LYRICS_CANDIDATE_LIMIT}
    )
    ORDER BY i.${sql.raw(column)}`);
};
