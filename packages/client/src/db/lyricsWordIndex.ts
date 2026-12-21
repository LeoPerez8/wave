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
 * What writing [key]'s lyrics changes in its index (`selectLyricsWordsChange`):
 * nothing, its text alone (the words it holds are the new text's), or all of it.
 */
export type LyricsWordsChange = "none" | "text" | "all";

/** [text]'s words in order, as the index keeps them. */
const lyricsWords = (text: string): string[] =>
  normalizeSearchText(lyricSearchWordsText(text)).split(" ").filter(Boolean);

/**
 * What `keepLyricsWords` would change for [lyrics]: a read, so a caller can run
 * it off the JS thread and hand the write its answer. A rescan refreshes every
 * touched file, and one whose lyrics didn't change keeps its rows (#1436). The
 * re-read after an update (#2413) only adds line times, so most songs keep their
 * words and only the text changes (#2467): SQLite compares them, positions
 * included, so no word row comes back to JS.
 */
export const selectLyricsWordsChange = (
  db: LibraryDatabase,
  index: LyricsWordIndex,
  key: number | string,
  lyrics: string | null,
): LyricsWordsChange => {
  const text = lyrics?.trim() ?? null;
  if (text === null) return "all";
  const column = sql.raw(index.key);
  const kept = db.get<{ sameText?: number; version?: number; words?: string | null } | undefined>(
    sql`SELECT i.lyrics = ${text} AS sameText, i.version AS version,
          (SELECT group_concat(w.position || ':' || w.word, ' ' ORDER BY w.position)
           FROM ${sql.raw(index.words)} w WHERE w.${column} = i.${column}) AS words
        FROM ${sql.raw(index.texts)} i WHERE i.${column} = ${key}`,
  );
  // No row: the song is new to the index (a driver answers that with null or an empty row).
  if (kept?.version == null) return "all";
  if (kept.sameText === 1 && kept.version === LYRICS_INDEX_VERSION) return "none";
  const words = lyricsWords(text)
    .map((word, position) => `${position}:${word}`)
    .join(" ");
  return (kept.words ?? "") === words ? "text" : "all";
};

/**
 * Replaces [key]'s text and words in one transaction. The text is kept as given
 * (LRC for synced lyrics); the words come from its lines without times
 * (`lyricSearchWordsText`). Null removes the song from the index; text with no
 * words keeps an empty row, which marks the song checked so the background fill
 * doesn't read it again. [change] is `selectLyricsWordsChange`'s answer for the
 * same lyrics when the caller read it already (off the JS thread); otherwise
 * the write reads it.
 */
export const keepLyricsWords = (
  db: LibraryDatabase,
  index: LyricsWordIndex,
  key: number | string,
  lyrics: string | null,
  change: LyricsWordsChange = selectLyricsWordsChange(db, index, key, lyrics),
): void => {
  const texts = sql.raw(index.texts);
  const wordsTable = sql.raw(index.words);
  const column = sql.raw(index.key);
  const text = lyrics?.trim() ?? null;
  if (change === "none") return;
  // Deleting and inserting ~300 word rows and their index entries held the JS thread past 50 ms
  // (#2467): words that stay keep their rows.
  if (change === "text" && text !== null) {
    db.run(
      sql`UPDATE ${texts} SET lyrics = ${text}, version = ${LYRICS_INDEX_VERSION} WHERE ${column} = ${key}`,
    );
    return;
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
    const words = lyricsWords(text);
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
  const joins = words
    .slice(1)
    .map(
      (_, offset) =>
        `JOIN ${index.words} w${offset + 1} ON w${offset + 1}.${column} = w0.${column} AND w${offset + 1}.position = w${offset}.position + 1`,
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
      SELECT DISTINCT w0.${sql.raw(column)}
      FROM ${sql.raw(index.words)} w0 ${sql.raw(joins)}
      WHERE ${matchWords}
      ORDER BY w0.${sql.raw(column)}
      LIMIT ${LYRICS_CANDIDATE_LIMIT}
    )
    ORDER BY i.${sql.raw(column)}`);
};
