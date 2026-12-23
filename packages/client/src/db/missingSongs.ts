/**
 * Missing songs (docs/spec.md, "Wave account and sync" › Missing songs):
 * Tracks the Wave account has and this phone has no file for (`path` null).
 * They come in from the account's songs, stay when a scan no longer finds a
 * file while signed in, leave the Library and the account together (Remove
 * from Library, Delete), and go when the phone signs out. Kept free of Expo
 * so the store tests run it against a real SQLite (`testDatabase.ts`).
 */
import {
  compareAlbumTracks,
  finishSteps,
  leavingSongEntry,
  missingSongYtSong,
  planMissingSongsSteps,
  signOutPlan,
  vanishedFile,
  writePlaylistEntrySong,
  writePlaylistYtSong,
  type MissingTrack,
  type SyncSongFields,
} from "@wave/core";
import { and, asc, eq, gt, inArray, isNotNull, isNull, sql, type SQL } from "drizzle-orm";

import { decodedValues } from "./offThreadReads.ts";
import { selectAccountSongFiles, selectSharedSongFiles } from "./accountSongFiles.ts";
import { chunks } from "./chunks.ts";
import { readCredits, type CreditSplits } from "./credits.ts";
import type { LibraryDatabase } from "./database.ts";
import { leavingSong, leavingSongColumns } from "./leavingSong.ts";
import { storedMatchTitle } from "./playlistMatchTitles.ts";
import { pruneOrphans, saveMissingSongs } from "./save.ts";
import * as schema from "./schema.ts";
import { resendStars, starredFiles } from "./stars.ts";
import { leavingFileSongs, leavingPlaySource } from "./songItems.ts";
import { linkFileSongs } from "./songs.ts";
import { stamped } from "./sync.ts";
import { keepOneEntryPerSong, leaveAccount, leaveKeys, selectJoinedAccount } from "./syncRows.ts";
import { deleteTracks, deleteTracksById } from "./tracks.ts";

/**
 * Brings the Library's missing songs in line with the account's songs (the
 * phone's last pull), as Core's `planMissingSongs` decides: account songs no
 * Track has come in, missing songs take tags changed on another phone, and
 * those the account no longer has leave. True when the Library changed.
 */
export const syncMissingSongs = (db: LibraryDatabase, splits: CreditSplits, now: number): boolean =>
  db.transaction((tx) => finishSteps(syncMissingSongsSteps(tx, splits, now)));

/** Rows one step of `syncMissingSongsSteps` reads, and songs it saves or deletes a step. */
const READ_AT_ONCE = 250;
const WRITE_AT_ONCE = 10;
/** Account songs one step looks for among the files here, and gives to them, a few statements each. */
const LOOK_AT_ONCE = 20;
const CLAIM_AT_ONCE = 3;

/** The account's live songs, `READ_AT_ONCE` a step. */
function* selectAccountSongsSteps(
  db: LibraryDatabase,
): Generator<void, { recordingKey: string; song: SyncSongFields }[]> {
  const { accountSongs } = schema;
  const account: { recordingKey: string; song: SyncSongFields }[] = [];
  for (let after: string | null = null; ;) {
    const rows = db
      .select({ recordingKey: accountSongs.recordingKey, song: accountSongs.song })
      .from(accountSongs)
      .where(
        and(
          eq(accountSongs.deleted, false),
          isNotNull(accountSongs.song),
          after === null ? undefined : gt(accountSongs.recordingKey, after),
        ),
      )
      .orderBy(asc(accountSongs.recordingKey))
      .limit(READ_AT_ONCE)
      .all();
    for (const { recordingKey, song } of rows) {
      if (song !== null) account.push({ recordingKey, song: JSON.parse(song) as SyncSongFields });
      after = recordingKey;
    }
    if (rows.length < READ_AT_ONCE) return account;
    yield;
  }
}

/** Every Track's recording key, missing songs' too, `READ_AT_ONCE` a step. */
function* selectHeldKeysSteps(db: LibraryDatabase): Generator<void, string[]> {
  const { tracks } = schema;
  const held: string[] = [];
  for (let after: string | null = null; ;) {
    const keys: string[] = db
      .selectDistinct({ key: sql<string>`${tracks.recordingKey}` })
      .from(tracks)
      .where(
        and(
          isNotNull(tracks.recordingKey),
          after === null ? undefined : gt(tracks.recordingKey, after),
        ),
      )
      .orderBy(asc(tracks.recordingKey))
      .limit(READ_AT_ONCE)
      .all()
      .map((row) => row.key);
    held.push(...keys);
    const last: string | undefined = keys[keys.length - 1];
    if (last === undefined || keys.length < READ_AT_ONCE) return held;
    after = last;
    yield;
  }
}

/** The missing songs as `planMissingSongs` reads them, `READ_AT_ONCE` a step. */
function* selectShownMissingSteps(db: LibraryDatabase) {
  const { tracks, albums, genres } = schema;
  const read = (after: number) =>
    db
      .select({
        id: tracks.id,
        recordingKey: tracks.recordingKey,
        title: tracks.title,
        artist: tracks.artistCredit,
        album: albums.title,
        albumArtist: albums.albumArtistCredit,
        genre: genres.name,
        releaseDate: tracks.releaseDate,
        year: tracks.year,
        trackNumber: tracks.trackNumber,
        discNumber: tracks.discNumber,
        durationMs: tracks.durationMs,
        videoId: tracks.videoId,
      })
      .from(tracks)
      .innerJoin(albums, eq(tracks.albumId, albums.id))
      .leftJoin(genres, eq(tracks.genreId, genres.id))
      .where(and(isNull(tracks.path), gt(tracks.id, after)))
      .orderBy(asc(tracks.id))
      .limit(READ_AT_ONCE)
      .all();
  const missing: ReturnType<typeof read> = [];
  for (let after = 0; ;) {
    const rows = read(after);
    missing.push(...rows);
    const last = rows[rows.length - 1];
    if (last === undefined || rows.length < READ_AT_ONCE) return missing;
    after = last.id;
    yield;
  }
}

/**
 * `syncMissingSongs` as steps for work that runs in slices (#1450): the account's songs and
 * the Library's read a few hundred rows a step, then planned, then saved and deleted
 * `WRITE_AT_ONCE` songs a step, each step one transaction. What a scan changed meanwhile
 * stays: a song a Track now holds with its file isn't saved or deleted as a missing one.
 * The albums, artists and genres left empty go in one last step (`pruneOrphans`). An account
 * song that is a file's here under other tags (`selectSharedSongFiles`) isn't missing.
 */
export function* syncMissingSongsSteps(
  db: LibraryDatabase,
  splits: CreditSplits,
  now: number,
): Generator<void, boolean> {
  const account = yield* selectAccountSongsSteps(db);
  yield;
  const held = yield* selectHeldKeysSteps(db);
  yield;
  const missing = yield* selectShownMissingSteps(db);
  yield;
  const plan = yield* planMissingSongsSteps({ account, held, missing });
  if (plan.save.length === 0 && plan.leave.length === 0) return false;
  const { tracks } = schema;
  let changed = plan.leave.length > 0;
  const ofFiles = yield* selectSongsOfFilesSteps(
    db,
    plan.save.flatMap((song) => (song.trackId === null ? [song.recordingKey] : [])),
  );
  for (let start = 0; start < plan.save.length; start += WRITE_AT_ONCE) {
    yield;
    const piece = plan.save.slice(start, start + WRITE_AT_ONCE);
    db.transaction((tx) => {
      const retagged = piece.flatMap((song) => (song.trackId === null ? [] : [song.trackId]));
      const stillMissing = new Set(
        retagged.length === 0
          ? []
          : tx
              .select({ id: tracks.id })
              .from(tracks)
              .where(and(inArray(tracks.id, retagged), isNull(tracks.path)))
              .all()
              .map((row) => row.id),
      );
      const keys = piece.flatMap((song) => (song.trackId === null ? [song.recordingKey] : []));
      const heldNow = new Set(
        keys.length === 0
          ? []
          : tx
              .select({ key: sql<string>`${tracks.recordingKey}` })
              .from(tracks)
              .where(inArray(tracks.recordingKey, keys))
              .all()
              .map((row) => row.key),
      );
      const save = piece.filter((song) =>
        song.trackId === null
          ? !heldNow.has(song.recordingKey) && !ofFiles.has(song.recordingKey)
          : stillMissing.has(song.trackId),
      );
      changed ||= save.length > 0;
      saveMissingSongs(tx, splits, save, now);
    });
  }
  for (let start = 0; start < plan.leave.length; start += WRITE_AT_ONCE) {
    yield;
    const piece = plan.leave.slice(start, start + WRITE_AT_ONCE);
    db.transaction((tx) => {
      const leaving = tx
        .select({ id: tracks.id })
        .from(tracks)
        .where(and(inArray(tracks.id, piece), isNull(tracks.path)))
        .all()
        .map((row) => row.id);
      keepLeavingEntries(tx, leaving, now);
      keepStars(tx, leaving, "carry");
      deleteTracksById(tx, leaving);
    });
  }
  if (plan.prune) {
    yield;
    db.transaction((tx) => pruneOrphans(tx, splits));
  }
  return changed;
}

/**
 * Keeps the playlist entries of the missing songs [trackIds] the account doesn't have (removed on
 * another phone, or gone before they went up), about to leave the Library, as `keepPlaylistEntries`
 * does (#2648). An entry another phone changed since waits in `sync_pending`: that change is
 * applied next, so the entry isn't stamped, and a removal takes it out with its song. Another
 * account's collaborative playlist keeps its own (`deleteTracksById`). A playlist left with two
 * entries of one song keeps the first.
 */
const keepLeavingEntries = (
  tx: LibraryDatabase,
  trackIds: readonly number[],
  now: number,
): void => {
  const { playlistItems } = schema;
  const playlists = tx
    .selectDistinct({ id: playlistItems.playlistId })
    .from(playlistItems)
    .where(inArray(playlistItems.trackId, [...trackIds]))
    .all()
    .map((row) => row.id);
  if (playlists.length === 0) return;
  const waiting = sql`SELECT id FROM sync_pending WHERE kind = 'playlistEntries'`;
  const ours = sql`${playlistItems.playlistId} NOT IN (SELECT p.id FROM playlists AS p
    JOIN collaborations AS c ON c.playlist_sync_id = p.sync_id WHERE NOT c.owned)`;
  keepPlaylistEntries(
    tx,
    trackIds,
    now,
    sql`${ours} AND ${playlistItems.syncId} NOT IN (${waiting})`,
  );
  keepPlaylistEntries(
    tx,
    trackIds,
    "carry",
    sql`${ours} AND ${playlistItems.syncId} IN (${waiting} AND NOT json_extract(row, '$.deleted'))`,
  );
  keepOneEntryPerSong(tx, new Set(playlists), now);
};

/** Those of [keys], which no Track has, that are a file's here (`selectSharedSongFiles`). */
function* selectSongsOfFilesSteps(
  db: LibraryDatabase,
  keys: readonly string[],
): Generator<void, Set<string>> {
  const found = new Set<string>();
  for (let start = 0; start < keys.length; start += LOOK_AT_ONCE) {
    yield;
    for (const key of selectSharedSongFiles(db, keys.slice(start, start + LOOK_AT_ONCE)).keys())
      found.add(key);
  }
  return found;
}

/**
 * Gives the account's songs to the files here that are them under other tags (#2647; Core's
 * `fileOfAccountSong`), before the song lists are planned: a file whose key another phone's retag
 * took out of the account takes the song's new key, as a download that fills a missing song
 * keeps the song's, so its playlist entries, star and plays name the song every phone has. A
 * missing song a sync made of a song that has a file (Wave did, before #2647) goes, its entries,
 * plays and dislike moving to the file; one whose own file went missing stays. Nothing is left to
 * do the next time. True when the Library changed.
 */
export function* claimAccountSongsSteps(
  db: LibraryDatabase,
  splits: CreditSplits,
  now: number,
): Generator<void, boolean> {
  // The missing songs a sync made that share a song, or a place on an album, with a file.
  const made = db.all<{ key: string; id: number | null }>(sql`
    SELECT m.recording_key AS "key", m.id AS "id" FROM tracks AS m
    WHERE m.path IS NULL AND m.size_bytes = 0 AND m.recording_key IS NOT NULL AND (
      EXISTS (SELECT 1 FROM song_files AS f JOIN song_files AS o ON o.song_id = f.song_id
        JOIN tracks AS t ON t.id = o.track_id WHERE f.track_id = m.id AND t.path IS NOT NULL)
      OR EXISTS (SELECT 1 FROM tracks AS t WHERE t.album_id = m.album_id
        AND t.track_number = m.track_number AND t.path IS NOT NULL))
    ORDER BY m.id`);
  yield;
  // The account's songs no Track has, only while a file here has a key that left the account.
  const unheld = db.all<{ key: string; id: number | null }>(sql`
    SELECT a.recording_key AS "key", NULL AS "id" FROM account_songs AS a
    WHERE NOT a.deleted AND a.song IS NOT NULL
      AND EXISTS (SELECT 1 FROM account_songs AS g JOIN tracks AS t
        ON t.recording_key = g.recording_key WHERE g.deleted AND t.path IS NOT NULL)
      AND NOT EXISTS (SELECT 1 FROM tracks AS t WHERE t.recording_key = a.recording_key)
    ORDER BY a.recording_key`);
  const songs = [...made, ...unheld];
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

/**
 * The missing songs, as downloading them takes them (Core's `MissingTrack`):
 * each Track's tags, in title order. With [ids], only those Tracks', when
 * they're still missing.
 */
export const selectMissingSongs = (
  db: LibraryDatabase,
  ids?: readonly number[],
): MissingTrack[] => {
  const { tracks, albums, genres } = schema;
  const read = (where: SQL | undefined) =>
    db
      .select({
        id: tracks.id,
        title: tracks.title,
        artist: tracks.artistCredit,
        artists: tracks.artistCredits,
        album: albums.title,
        albumArtist: albums.albumArtistCredit,
        year: tracks.year,
        trackNumber: tracks.trackNumber,
        discNumber: tracks.discNumber,
        genre: genres.name,
        durationMs: tracks.durationMs,
        videoId: tracks.videoId,
        releaseDate: tracks.releaseDate,
        titleSort: tracks.titleSort,
      })
      .from(tracks)
      .innerJoin(albums, eq(tracks.albumId, albums.id))
      .leftJoin(genres, eq(tracks.genreId, genres.id))
      .where(where)
      .all();
  const rows =
    ids === undefined
      ? read(isNull(tracks.path))
      : chunks(ids).flatMap((some) => read(and(isNull(tracks.path), inArray(tracks.id, some))));
  return rows
    .sort((a, b) => (a.titleSort < b.titleSort ? -1 : a.titleSort > b.titleSort ? 1 : a.id - b.id))
    .map((row) => ({
      id: row.id,
      title: row.title,
      artist: row.artist,
      artists: readCredits(row.artist, row.artists),
      album: row.album,
      albumArtist: row.albumArtist,
      year: row.year,
      trackNumber: row.trackNumber,
      discNumber: row.discNumber,
      genre: row.genre ?? null,
      durationMs: row.durationMs,
      videoId: row.videoId,
      releaseDate: row.releaseDate,
    }));
};

/**
 * The missing songs of each album of [albumIds], as their Track ids in album
 * order (Core's `compareAlbumTracks`): what an album's Download Missing Songs
 * asks for. An album with every file has none.
 */
export const selectAlbumsMissingSongs = (
  db: LibraryDatabase,
  albumIds: readonly number[],
): number[][] => {
  const { tracks } = schema;
  const rows = chunks(albumIds).flatMap((some) =>
    db
      .select({
        id: tracks.id,
        albumId: tracks.albumId,
        discNumber: tracks.discNumber,
        trackNumber: tracks.trackNumber,
        titleSort: tracks.titleSort,
        path: tracks.path,
      })
      .from(tracks)
      .where(and(isNull(tracks.path), inArray(tracks.albumId, some)))
      .all(),
  );
  rows.sort(compareAlbumTracks);
  return albumIds.map((albumId) =>
    rows.flatMap((row) => (row.albumId === albumId ? [row.id] : [])),
  );
};

/**
 * Delete unstarred copies first, then the newest stars. A later slice can
 * still see the other copies, so the earliest star must leave last to keep
 * its original date. Each committed prefix is safe to resume after a restart.
 */
export const orderVanishedFiles = (db: LibraryDatabase, paths: readonly string[]) =>
  decodedValues(
    db,
    sql`
    SELECT p.value FROM json_each(${JSON.stringify(paths)}) p
    LEFT JOIN tracks t ON t.path = p.value
    LEFT JOIN favorites f ON f.track_id = t.id AND NOT f.deleted
    ORDER BY f.added_at IS NOT NULL, f.added_at DESC, p.key`,
    ([path]) => path as string,
  );

/**
 * What a scan does with the files at [paths] it no longer found, once it
 * completes (Core's `vanishedFile`): signed in to a Wave account, their songs
 * stay as missing songs, with their favorites, playlist entries and plays,
 * so an unmounted or emptied folder can't take them out of the account;
 * signed out, they leave the Library, their playlist entries kept as songs
 * without a file, stamped at [now] (`keepPlaylistEntries`). Either way the
 * albums, artists and genres the scan's changes left empty go (`pruneOrphans`).
 */
export const filesGone = (
  db: LibraryDatabase,
  splits: CreditSplits,
  paths: readonly string[],
  now: number,
): void => {
  db.transaction((tx) => {
    leaveFiles(tx, paths, now);
    pruneOrphans(tx, splits);
  });
};

/**
 * The files at [paths] leave the Library (a scan no longer finds them, or
 * their music folder was removed): signed in, their songs stay as missing
 * songs; signed out, they go (Core's `vanishedFile`), their playlist entries
 * kept as songs without a file, stamped at [now] (`keepPlaylistEntries`). Run
 * it in the transaction that prunes what they leave empty.
 */
export const leaveFiles = (tx: LibraryDatabase, paths: readonly string[], now: number): void => {
  const signedIn = selectJoinedAccount(tx) !== null;
  const { tracks } = schema;
  if (vanishedFile({ signedIn }) === "remove") {
    // Every leaving Track at once: one in a later chunk isn't a Track staying (`keepStars`).
    const ids = chunks(paths).flatMap((some) =>
      tx
        .select({ id: tracks.id })
        .from(tracks)
        .where(inArray(tracks.path, some))
        .all()
        .map((row) => row.id),
    );
    keepPlaylistEntries(tx, ids, now);
    keepStars(tx, ids, "send");
    deleteTracks(tx, paths);
    return;
  }
  for (const chunk of chunks(paths)) {
    tx.update(tracks).set({ path: null }).where(inArray(tracks.path, chunk)).run();
  }
};

/**
 * Keeps the playlist entries of the Tracks [trackIds], about to leave the
 * Library, in their place, with their song (#2475): each plays what its song
 * has left (Core's `songPlaySource`): another file of the song that stays,
 * else the entry a song without a file is (Core's `leavingSongEntry`: a YT
 * Music entry of the video the song was downloaded or streamed from, else an
 * unsearched entry), removed ones and the Graveyard's too, each stamped at
 * [now] so the Wave account carries it to the other phones ("carry": not
 * stamped). With [which], only those entries. Run it in the transaction that
 * removes the Tracks, before they go.
 */
const keepPlaylistEntries = (
  tx: LibraryDatabase,
  trackIds: readonly number[],
  now: number | "carry",
  which?: SQL,
): void => {
  const { tracks, albums, playlistItems } = schema;
  const stamp = now === "carry" ? {} : stamped(playlistItems, now);
  const kept = leavingFileSongs(tx, trackIds);
  for (const ids of chunks(trackIds)) {
    const songs = tx
      .select({ id: tracks.id, ...leavingSongColumns })
      .from(tracks)
      .innerJoin(albums, eq(tracks.albumId, albums.id))
      .where(
        and(
          inArray(tracks.id, ids),
          inArray(tracks.id, tx.select({ id: playlistItems.trackId }).from(playlistItems)),
        ),
      )
      .all();
    for (const song of songs) {
      const leaving = leavingSong(song);
      const plays = leavingPlaySource(leaving, kept.get(song.id));
      if (plays.kind === "file") {
        tx.update(playlistItems)
          .set({ trackId: plays.trackId, ...stamp })
          .where(and(eq(playlistItems.trackId, song.id), which))
          .run();
        continue;
      }
      const ytSong = writePlaylistEntrySong(
        leavingSongEntry({ ...leaving, videoId: plays.kind === "stream" ? plays.videoId : null }),
      );
      tx.update(playlistItems)
        .set({
          trackId: null,
          ytSong,
          matchTitle: storedMatchTitle(ytSong),
          ...stamp,
        })
        .where(and(eq(playlistItems.trackId, song.id), which))
        .run();
    }
  }
};

/**
 * The stars of the Tracks [trackIds], about to leave the Library, stay with their songs
 * (`stars.ts`): only Remove from Favorites unstars. A starred song left with no file goes up to
 * the Wave account again, now carrying the song it streams, so other phones keep it too: a
 * leave this phone chose (Delete, Remove from Library, a scan) sends it again ("send"), which
 * isn't a change to the favorite (`resendStars`); one that came from the account (a missing song
 * it no longer has) or goes nowhere (signing out) passes "carry", the account having it already.
 * Run it in the transaction that removes the Tracks, before they go.
 */
const keepStars = (
  tx: LibraryDatabase,
  trackIds: readonly number[],
  how: "send" | "carry",
): void => {
  if (how === "carry") return;
  const leaving = new Set(trackIds);
  const starred = [...new Set(starredFiles(tx, trackIds).map((file) => file.songId))];
  const fileless = starred.filter((songId) =>
    tx
      .all<{ trackId: number }>(
        sql`SELECT f.track_id AS "trackId" FROM song_files AS f JOIN tracks AS t ON t.id = f.track_id
          WHERE f.song_id = ${songId}`,
      )
      .every((file) => leaving.has(file.trackId)),
  );
  resendStars(tx, fileless);
};

/**
 * Takes songs out of the Library and, signed in, out of the Wave account:
 * Remove from Library on missing songs, and Delete once their files are
 * gone. Their playlist entries stay, as songs without a file
 * (`keepPlaylistEntries`); their stars stay with their songs
 * (`keepStars`); their plays stay. Each song whose recording key no other
 * Track has leaves the account, as a removal (tombstone) the next push
 * sends (`leaveKeys`): other phones lose it at their next pull, and the
 * song too where it's a missing song (`syncMissingSongs`), keeping its star.
 */
export const removeSongs = (
  db: LibraryDatabase,
  splits: CreditSplits,
  trackIds: readonly number[],
  now: number,
): void => {
  if (trackIds.length === 0) return;
  db.transaction((tx) => removeTracks(tx, splits, trackIds, now, "stay"));
};

/**
 * `removeSongs` inside a transaction of the caller's, with what becomes of
 * the songs' playlist [entries]: they "stay" (`removeSongs`), or "leave" with
 * the songs, as a voice note a scan skips takes its entries along.
 */
export const removeTracks = (
  tx: LibraryDatabase,
  splits: CreditSplits,
  trackIds: readonly number[],
  now: number,
  entries: "stay" | "leave",
): void => {
  if (trackIds.length === 0) return;
  if (entries === "stay") keepPlaylistEntries(tx, trackIds, now);
  keepStars(tx, trackIds, "send");
  const { tracks } = schema;
  const leaving = chunks(trackIds).flatMap((ids) =>
    tx
      .select({ trackId: tracks.id, recordingKey: sql<string>`${tracks.recordingKey}` })
      .from(tracks)
      .where(and(inArray(tracks.id, ids), isNotNull(tracks.recordingKey)))
      .all(),
  );
  leaveKeys(tx, leaving, { removed: true, now });
  deleteTracksById(tx, trackIds);
  pruneOrphans(tx, splits);
};

/**
 * Signing out of the Wave account (Core's `signOutPlan`): the Library leaves
 * the account (the next sign-in joins anew), and its missing songs go, since
 * the phone has nothing of them. A playlist entry of one downloaded from
 * YouTube Music becomes a YT Music entry of its video; any other leaves its
 * playlist, as a deleted file's does. A starred one stays in Favorites, its
 * song starred (`keepStars`). Everything else stays.
 */
export const signOut = (db: LibraryDatabase, splits: CreditSplits): void => {
  leaveAccount(db);
  const { playlistItems } = schema;
  const missing = selectMissingSongs(db);
  if (missing.length === 0) return;
  const entries = chunks(missing.map((song) => song.id)).flatMap((ids) =>
    db
      .select({ id: playlistItems.id, trackId: sql<number>`${playlistItems.trackId}` })
      .from(playlistItems)
      .where(inArray(playlistItems.trackId, ids))
      .all(),
  );
  const plan = signOutPlan({ missing, entries });
  db.transaction((tx) => {
    for (const { entry } of plan.toYtMusic) {
      const song = missing.find((each) => each.id === entry.trackId);
      const ytSong = song === undefined ? null : missingSongYtSong(song);
      if (ytSong === null) continue;
      // A change on this phone alone: it isn't stamped, so it goes nowhere.
      const stored = writePlaylistYtSong(ytSong);
      tx.update(playlistItems)
        .set({ trackId: null, ytSong: stored, matchTitle: storedMatchTitle(stored) })
        .where(eq(playlistItems.id, entry.id))
        .run();
    }
    // Their stars stay, as favorites without a file; the entries that leave go with their songs.
    keepStars(
      tx,
      plan.remove.map((song) => song.id),
      "carry",
    );
    deleteTracksById(
      tx,
      plan.remove.map((song) => song.id),
    );
    pruneOrphans(tx, splits);
  });
};
