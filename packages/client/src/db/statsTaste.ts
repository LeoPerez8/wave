/** What Stats' Taste and Library page reads: every song heard, with what says when it came out. */
import { sortKey, type PlayedRelease, type StatsWindow } from "@wave/core";
import { sql } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import { decodedValues } from "./offThreadReads.ts";
import { songFileSql } from "./songs.ts";
import { songPlaysIn } from "./stats.ts";

const playedRelease = (row: readonly unknown[]): PlayedRelease => ({
  id: row[0] as number,
  countedPlays: row[1] as number,
  listenedMs: row[2] as number,
  latestPlayAt: row[3] as number,
  inLibrary: row[4] === 1,
  title: row[5] as string,
  artist: row[6] as string,
  album: row[7] as string | null,
  original: row[8] as string | null,
  year: row[9] as number | null,
  sortKey: (row[10] as string | null) ?? sortKey(row[5] as string),
});

/**
 * Each song's counted plays within [window], by song id and in no order, as the rankings count
 * them, with its names and dates: its file's while it has one, else those the song keeps.
 */
export const playedReleases = (db: LibraryDatabase, window: StatsWindow): PlayedRelease[] =>
  decodedValues(
    db,
    sql`WITH plays AS (${songPlaysIn(window)}),
        shown AS (SELECT plays.*, ${songFileSql(sql`plays.song_id`)} AS track_id FROM plays)
      SELECT shown.song_id, shown.plays, shown.listened, shown.latest, t.id IS NOT NULL,
        coalesce(t.title, s.title), coalesce(t.artist_credit, s.artist),
        CASE WHEN t.id IS NULL THEN s.album ELSE a.title END,
        t.release_date, t.year, t.title_sort
      FROM shown JOIN songs AS s ON s.id = shown.song_id
      LEFT JOIN tracks AS t ON t.id = shown.track_id
      LEFT JOIN albums AS a ON a.id = t.album_id`,
    playedRelease,
  );
