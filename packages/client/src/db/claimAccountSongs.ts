/**
 * Gives the account's songs to the files here that are them under other tags (#2647), before a
 * sync plans the song lists (`syncCycle.ts`). `accountSongFiles.ts` says which files those are.
 * Kept free of Expo for the store tests.
 */
import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import { selectAccountSongFiles } from "./accountSongFiles.ts";
import type { CreditSplits } from "./credits.ts";
import type { LibraryDatabase } from "./database.ts";
import { pruneOrphans } from "./save.ts";
import * as schema from "./schema.ts";
import { linkFileSongs } from "./songs.ts";
import { stamped } from "./sync.ts";
import { keepOneEntryPerSong } from "./syncRows.ts";
import { deleteTracksById } from "./tracks.ts";

/** Account songs one step gives to the files here, a few statements each. */
const CLAIM_AT_ONCE = 3;
/** Account songs one step reads to find those no Track has. */
const READ_AT_ONCE = 1_000;

/** The account's songs no Track has, the song list read `READ_AT_ONCE` rows a step. */
function* selectUnheldSteps(
  db: LibraryDatabase,
): Generator<void, { readonly key: string; readonly id: null }[]> {
  const unheld: { readonly key: string; readonly id: null }[] = [];
  for (let after = ""; ;) {
    const rows = db.all<{ key: string; live: number }>(sql`
      SELECT recording_key AS "key", NOT deleted AND song IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM tracks AS t WHERE t.recording_key = account_songs.recording_key) AS "live"
      FROM account_songs WHERE recording_key > ${after}
      ORDER BY recording_key LIMIT ${READ_AT_ONCE}`);
    for (const { key, live } of rows) if (live !== 0) unheld.push({ key, id: null });
    const last = rows[rows.length - 1];
    if (last === undefined || rows.length < READ_AT_ONCE) return unheld;
    after = last.key;
    yield;
  }
}

/**
 * Gives the account's songs to the files here that are them under other tags (#2647; Core's
 * `fileOfAccountSong`), before the song lists are planned: a file whose key another phone's retag
 * took out of the account takes the song's new key, as a download that fills a missing song
 * keeps the song's, so its playlist entries, star and plays name the song every phone has. A
 * missing song a sync made of a song that has a file (Wave did, before #2647) goes, its entries,
 * plays and dislike moving to the file; one whose own file went missing stays. A missing song that
 * shares its song with a file and still isn't it (another album's) is looked at in every sync that
 * plans the songs. True when the Library changed.
 */
export function* claimAccountSongsSteps(
  db: LibraryDatabase,
  splits: CreditSplits,
  now: number,
): Generator<void, boolean> {
  // The missing songs a sync made of a song that has a file here.
  const made = db.all<{ key: string; id: number | null }>(sql`
    SELECT m.recording_key AS "key", m.id AS "id" FROM tracks AS m
    WHERE m.path IS NULL AND m.size_bytes = 0 AND m.recording_key IS NOT NULL
      AND EXISTS (SELECT 1 FROM song_files AS f JOIN song_files AS o ON o.song_id = f.song_id
        JOIN tracks AS t ON t.id = o.track_id WHERE f.track_id = m.id AND t.path IS NOT NULL)
    ORDER BY m.id`);
  yield;
  // The account's songs no Track has, only while a file here has a key that left the account.
  const keysGone = db.all(sql`SELECT 1 FROM account_songs AS g WHERE g.deleted
    AND EXISTS (SELECT 1 FROM tracks AS t WHERE t.recording_key = g.recording_key
      AND t.path IS NOT NULL) LIMIT 1`);
  yield;
  const unheld = keysGone.length === 0 ? [] : yield* selectUnheldSteps(db);
  const songs: { readonly key: string; readonly id: number | null }[] = [...made, ...unheld];
  let changed = false;
  let left = false;
  for (let start = 0; start < songs.length; start += CLAIM_AT_ONCE) {
    yield;
    db.transaction((tx) => {
      for (const { key, id } of songs.slice(start, start + CLAIM_AT_ONCE)) {
        const found = selectAccountSongFiles(tx, [key]).get(key);
        const file = found?.ids[0];
        if (found === undefined || file === undefined) continue;
        if (found.takesKey) takeSongKey(tx, found.ids, key, now);
        if (id !== null) left = joinFile(tx, id, file, now) || left;
        changed ||= found.takesKey || id !== null;
      }
    });
  }
  if (left) {
    yield;
    db.transaction((tx) => pruneOrphans(tx, splits));
  }
  return changed;
}

/**
 * The files [trackIds] take the account song's key [key] as theirs. Their entries and dislikes
 * the account still has under the old key go up again under it, stamped at [now]; one another
 * phone changed since waits in `sync_pending` and is placed next. Their song's star follows as
 * the files are linked again (`starFiled`).
 */
const takeSongKey = (
  tx: LibraryDatabase,
  trackIds: readonly number[],
  key: string,
  now: number,
): void => {
  const { tracks, playlistItems, dislikes } = schema;
  const ids = [...trackIds];
  tx.update(tracks).set({ recordingKey: key }).where(inArray(tracks.id, ids)).run();
  linkFileSongs(tx, ids);
  tx.update(playlistItems)
    .set(stamped(playlistItems, now))
    .where(
      and(
        inArray(playlistItems.trackId, ids),
        eq(playlistItems.deleted, false),
        // A collaborative playlist's entry goes up as it came.
        isNull(playlistItems.libraryEntry),
        sql`${playlistItems.syncId} NOT IN
          (SELECT id FROM sync_pending WHERE kind = 'playlistEntries')`,
      ),
    )
    .run();
  tx.update(dislikes)
    .set(stamped(dislikes, now))
    .where(
      and(
        inArray(dislikes.songKey, ids.map(String)),
        eq(dislikes.deleted, false),
        sql`NOT EXISTS (SELECT 1 FROM sync_pending WHERE kind = 'dislikes' AND id = ${key})`,
      ),
    )
    .run();
};

/**
 * The missing song [missing] is the song of the file [file]: its entries (in their places), plays
 * and dislike become the file's, and it leaves. Nothing is stamped, as the account names the song
 * already; only a playlist holding both keeps one of them. False when it isn't missing any more.
 */
const joinFile = (tx: LibraryDatabase, missing: number, file: number, now: number): boolean => {
  const { tracks, playlistItems, playEvents, dislikes } = schema;
  const still = tx
    .select({ id: tracks.id })
    .from(tracks)
    .where(and(eq(tracks.id, missing), isNull(tracks.path)))
    .all();
  if (still.length === 0) return false;
  const playlists = tx
    .selectDistinct({ id: playlistItems.playlistId })
    .from(playlistItems)
    .where(eq(playlistItems.trackId, missing))
    .all()
    .map((row) => row.id);
  tx.update(playlistItems).set({ trackId: file }).where(eq(playlistItems.trackId, missing)).run();
  keepOneEntryPerSong(tx, new Set(playlists), now);
  tx.update(playEvents).set({ trackId: file }).where(eq(playEvents.trackId, missing)).run();
  // One dislike a song: the later change.
  const [own, theirs] = [String(file), String(missing)];
  tx.run(sql`DELETE FROM dislikes WHERE song_key = ${own} AND changed_at <
    (SELECT changed_at FROM dislikes WHERE song_key = ${theirs})`);
  tx.run(sql`UPDATE OR IGNORE dislikes SET song_key = ${own} WHERE song_key = ${theirs}`);
  tx.delete(dislikes).where(eq(dislikes.songKey, theirs)).run();
  deleteTracksById(tx, [missing]);
  return true;
};
