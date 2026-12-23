/**
 * The songs of two files that are one recording (#2650; docs/spec.md, "YT Music" › Download
 * quality › On an album): when the duplicate check or Library Health merges the files, their
 * songs become one, with one star, every play (the streamed ones too) and one entry a playlist.
 * Also undoing that, and joining the songs earlier merges left apart. Kept free of Expo for the
 * store tests.
 */
import { UNKNOWN_ALBUM, couldHaveMerged, parseTrackId, type DuplicateSong } from "@wave/core";
import { eq, inArray, or, sql, type SQL } from "drizzle-orm";

import { chunks } from "./chunks.ts";
import type { LibraryDatabase } from "./database.ts";
import * as schema from "./schema.ts";
import { mergeSongs } from "./songs.ts";
import { stamped } from "./sync.ts";

/**
 * What the joined song's star is when one of the two is starred and the other was unstarred:
 * starred ("either", a merge the listener or the check makes now), or, for the repair, starred
 * unless the kept song was unstarred since the other was starred ("repair").
 */
type StarRule = "either" | "repair";

/** A song's star whole, for the undo; the repair reads only the columns it names (`joinStars`). */
const readStar = (db: LibraryDatabase, songId: number) =>
  db.select().from(schema.songStars).where(eq(schema.songStars.songId, songId)).get() ?? null;

type StoredStar = NonNullable<ReturnType<typeof readStar>>;

/** The recording key the song [songId]'s star goes up under: the one it is held under, else its first file's. */
const fileKeyOf = (db: LibraryDatabase, songId: number, syncId: string | null): string | null =>
  db.all<{ key: string }>(
    sql`SELECT t.recording_key AS "key" FROM song_files AS f JOIN tracks AS t ON t.id = f.track_id
      WHERE f.song_id = ${songId} AND t.recording_key IS NOT NULL
      ORDER BY t.recording_key IS NOT ${syncId}, t.id LIMIT 1`,
  )[0]?.key ?? null;

/** A star as joining two reads it. */
type JoiningStar = Omit<StoredStar, "songId">;

/**
 * One star for the songs [into] and [gone], under [into]'s file's key, starred since the earlier
 * date. The id [gone]'s star was held under leaves the account: no file here is starred under it
 * any more, and another phone would list it as a second favorite. The removal and the star are
 * stamped alike, which tells the other phones the star moved (`joinMovedStars`), and just after
 * the stars' last change: a merge isn't the listener's, so theirs wins.
 *
 * Migration 0098 runs it, so its SQL names its columns: Drizzle's inserts and whole-row reads
 * name every column of today's schema, a later migration's too.
 */
const joinStars = (db: LibraryDatabase, into: number, gone: number, rule: StarRule): void => {
  const starOf = (songId: number): JoiningStar | null => {
    const star = db.all<
      Omit<JoiningStar, "deleted" | "pushed"> & Record<"deleted" | "pushed", number>
    >(
      sql`SELECT added_at AS "addedAt", changed_at AS "changedAt", phone_id AS "phoneId",
          deleted AS "deleted", pushed AS "pushed", sync_id AS "syncId"
        FROM song_stars WHERE song_id = ${songId}`,
    )[0];
    return star === undefined
      ? null
      : { ...star, deleted: star.deleted !== 0, pushed: star.pushed !== 0 };
  };
  const theirs = starOf(gone);
  if (theirs === null) return;
  const own = starOf(into);
  const changedAt = Math.max(theirs.changedAt, own?.changedAt ?? 0) + 1;
  const phoneId = schema.thisPhoneId();
  const remove = (id: string, stamp: { changedAt: number; phoneId: string | SQL<string> }) => {
    // Another song's file of that key keeps its own star there.
    const elsewhere = db.all(
      sql`SELECT 1 FROM tracks AS t JOIN song_files AS f ON f.track_id = t.id
        WHERE t.recording_key = ${id} AND f.song_id NOT IN (${into}, ${gone}) LIMIT 1`,
    );
    if (elsewhere.length > 0) return;
    db.run(sql`INSERT INTO sync_removals (kind, id, changed_at, phone_id)
      VALUES ('favorites', ${id}, ${stamp.changedAt}, ${stamp.phoneId})
      ON CONFLICT (kind, id) DO UPDATE SET changed_at = excluded.changed_at,
        phone_id = excluded.phone_id`);
  };
  db.run(sql`DELETE FROM song_stars WHERE song_id = ${gone}`);
  if (theirs.deleted) {
    // Unstarred, it has nothing to give; the account still has to hear of it.
    if (!theirs.pushed && theirs.syncId !== null)
      remove(theirs.syncId, { changedAt: theirs.changedAt, phoneId: theirs.phoneId });
    return;
  }
  if (rule === "repair" && own?.deleted === true && own.changedAt >= theirs.changedAt) {
    if (theirs.syncId !== null) remove(theirs.syncId, { changedAt, phoneId });
    return;
  }
  const syncId = fileKeyOf(db, into, own?.syncId ?? null) ?? own?.syncId ?? theirs.syncId;
  const addedAt = own?.deleted === false ? Math.min(own.addedAt, theirs.addedAt) : theirs.addedAt;
  db.run(sql`INSERT INTO song_stars (song_id, added_at, changed_at, phone_id, deleted, pushed, sync_id)
    VALUES (${into}, ${addedAt}, ${changedAt}, ${phoneId}, 0, 0, ${syncId})
    ON CONFLICT (song_id) DO UPDATE SET added_at = excluded.added_at,
      changed_at = excluded.changed_at, phone_id = excluded.phone_id, deleted = 0, pushed = 0,
      sync_id = excluded.sync_id`);
  const left = [
    theirs.syncId,
    own?.syncId != null && parseTrackId(own.syncId)?.kind === "yt" ? own.syncId : null,
  ];
  for (const id of left) if (id !== null && id !== syncId) remove(id, { changedAt, phoneId });
};

/** The song [gone] becomes the song [into]: its star (`joinStars`), then all else it has (`mergeSongs`). */
export const joinSongs = (
  tx: LibraryDatabase,
  songs: {
    readonly into: number;
    readonly gone: number;
    readonly star: StarRule;
    readonly now: number;
  },
): void => {
  joinStars(tx, songs.into, songs.gone, songs.star);
  mergeSongs(tx, songs.into, [songs.gone], songs.now);
};

/** The columns of a playlist entry a merge may change, and the undo puts back. */
const entryColumns = {
  id: schema.playlistItems.id,
  trackId: schema.playlistItems.trackId,
  ytSong: schema.playlistItems.ytSong,
  matchTitle: schema.playlistItems.matchTitle,
  songId: schema.playlistItems.songId,
  deleted: schema.playlistItems.deleted,
  removedAt: schema.playlistItems.removedAt,
};

/** Two songs and what they had, as `songsBefore` read them. */
const readSongs = (tx: LibraryDatabase, from: number, songIds: readonly number[]) => {
  const { songs, songAliases, songArtists, songFiles, playEvents, playlistItems } = schema;
  const ids = [...songIds];
  return {
    songs: tx.select().from(songs).where(inArray(songs.id, ids)).all(),
    artists: tx.select().from(songArtists).where(inArray(songArtists.songId, ids)).all(),
    aliases: tx.select().from(songAliases).where(inArray(songAliases.songId, ids)).all(),
    files: tx.select().from(songFiles).where(inArray(songFiles.songId, ids)).all(),
    stars: ids.map((songId) => ({ songId, star: readStar(tx, songId) })),
    plays: tx
      .select({ id: playEvents.id, trackId: playEvents.trackId, songId: playEvents.songId })
      .from(playEvents)
      .where(or(inArray(playEvents.songId, ids), eq(playEvents.trackId, from)))
      .all(),
    entries: tx
      .select(entryColumns)
      .from(playlistItems)
      .where(or(inArray(playlistItems.songId, ids), eq(playlistItems.trackId, from)))
      .all(),
  };
};

/** What one Track's hand-over changed, by row, so both songs can be put back as they were. */
export interface MovedHistory {
  /** The Track that handed it over. */
  readonly from: number;
  /** The song that took it. */
  readonly into: number;
  /** The song that went into it: [into] itself when both files were one song already. */
  readonly gone: number;
  /** Both songs before; of the plays and playlist entries, those that changed. */
  readonly before: ReturnType<typeof readSongs>;
}

/**
 * Reads the songs [into] and [gone] before the Track [from] hands its history over; the function
 * it returns, called after, gives what changed (`MovedHistory`).
 */
export const songsBefore = (
  tx: LibraryDatabase,
  { from, into, gone }: { readonly from: number; readonly into: number; readonly gone: number },
): (() => MovedHistory) => {
  const read = () => readSongs(tx, from, [...new Set([into, gone])]);
  const before = read();
  return () => {
    const after = read();
    const changed = <R extends { readonly id: number }>(was: readonly R[], is: readonly R[]) => {
      const now = new Map(is.map((row) => [row.id, JSON.stringify(row)]));
      return was.filter((row) => now.get(row.id) !== JSON.stringify(row));
    };
    return {
      from,
      into,
      gone,
      before: {
        ...before,
        plays: changed(before.plays, after.plays),
        entries: changed(before.entries, after.entries),
      },
    };
  };
};

/** Puts the star of [songId] back to [was], stamped after everything the merge stamped. */
const restoreStar = (
  tx: LibraryDatabase,
  songId: number,
  was: StoredStar | null,
  stamp: { readonly changedAt: number; readonly phoneId: SQL<string> },
): void => {
  const { songStars } = schema;
  const held = readStar(tx, songId);
  // A star the merge gave may be on the account already: it goes as a removal.
  if (was === null) {
    if (held !== null)
      tx.update(songStars)
        .set({ deleted: true, ...stamp, pushed: false })
        .where(eq(songStars.songId, songId))
        .run();
    return;
  }
  const values = {
    addedAt: was.addedAt,
    deleted: was.deleted,
    // The id the merge gave counts once the account has the star under it.
    syncId: was.syncId ?? (held?.pushed === true ? held.syncId : null),
    ...stamp,
    pushed: false,
  };
  tx.insert(songStars)
    .values({ songId, ...values })
    .onConflictDoUpdate({ target: songStars.songId, set: values })
    .run();
};

/**
 * Undoes a hand-over ([moved]): the song that went is back under its own id, and both have the
 * credits, aliases, files, plays, playlist entries and stars they had. What the account may have
 * heard of meanwhile (stars, entries) is stamped again, so it takes it over the merge.
 */
export const splitSongs = (
  tx: LibraryDatabase,
  { from, into, gone, before }: MovedHistory,
  now: number,
): void => {
  const { songs, songAliases, songArtists, songFiles, songStars } = schema;
  const { playEvents, playlistItems, syncRemovals } = schema;
  if (into !== gone) {
    const ids = [into, gone];
    for (const { id, ...song } of before.songs)
      tx.insert(songs)
        .values({ id, ...song })
        .onConflictDoUpdate({ target: songs.id, set: song })
        .run();
    tx.delete(songArtists).where(inArray(songArtists.songId, ids)).run();
    for (const some of chunks(before.artists)) tx.insert(songArtists).values(some).run();
    const kept = new Set(
      before.aliases.flatMap(({ alias, songId }) => (songId === into ? [alias] : [])),
    );
    for (const { alias, songId } of before.aliases) {
      if (songId !== gone) continue;
      if (!kept.has(alias))
        tx.delete(songAliases)
          .where(sql`${songAliases.alias} = ${alias} AND ${songAliases.songId} = ${into}`)
          .run();
      tx.insert(songAliases).values({ alias, songId }).onConflictDoNothing().run();
    }
    // Before the plays and entries: a file's take its song by trigger.
    for (const { trackId, songId } of before.files)
      tx.insert(songFiles)
        .values({ trackId, songId })
        .onConflictDoUpdate({ target: songFiles.trackId, set: { songId } })
        .run();
  }
  const idsOf = (rows: readonly { readonly id: number }[]) => chunks(rows.map((row) => row.id));
  for (const some of idsOf(before.plays.filter((play) => play.trackId === from)))
    tx.update(playEvents).set({ trackId: from }).where(inArray(playEvents.id, some)).run();
  for (const some of idsOf(before.plays.filter((play) => play.songId === gone)))
    tx.update(playEvents).set({ songId: gone }).where(inArray(playEvents.id, some)).run();
  for (const { id, ...entry } of before.entries) {
    const stamp = stamped(playlistItems, now);
    tx.update(playlistItems)
      .set({
        ...entry,
        ...stamp,
        // A removed entry comes back only as a restore (Core's `SyncEntryRow`).
        ...(entry.deleted
          ? {}
          : {
              restoredAt: sql<
                number | null
              >`CASE WHEN ${playlistItems.deleted} THEN ${stamp.changedAt} ELSE ${playlistItems.restoredAt} END`,
            }),
      })
      .where(eq(playlistItems.id, id))
      .run();
  }
  const starOf = (songId: number) =>
    before.stars.find((each) => each.songId === songId)?.star ?? null;
  const theirs = starOf(gone);
  // Without a star of the other song's, the merge changed neither.
  if (into === gone || theirs === null) return;
  if (theirs.deleted) {
    tx.insert(songStars).values(theirs).onConflictDoNothing().run();
    return;
  }
  const changedAt = Math.max(now, (readStar(tx, into)?.changedAt ?? theirs.changedAt) + 1);
  const stamp = { changedAt, phoneId: schema.thisPhoneId() };
  restoreStar(tx, into, starOf(into), stamp);
  restoreStar(tx, gone, theirs, stamp);
  if (theirs.syncId !== null)
    tx.delete(syncRemovals)
      .where(sql`${syncRemovals.kind} = 'favorites' AND ${syncRemovals.id} = ${theirs.syncId}`)
      .run();
};

/** A song a merge may have left ([gone]) and the one that took its file's history ([into]). */
interface LeftSong {
  readonly gone: number;
  readonly into: number;
}

/** Whether no Library Track, missing songs included, is of the song [songId]. */
const fileless = (songId: SQL) =>
  sql`NOT EXISTS (SELECT 1 FROM song_files AS sf JOIN tracks AS st ON st.id = sf.track_id
    WHERE sf.song_id = ${songId})`;

const readSong = (db: LibraryDatabase, songId: number): DuplicateSong | null => {
  const song = db.all<{
    title: string;
    artist: string;
    album: string | null;
    durationMs: number | null;
    artists: string;
  }>(
    sql`SELECT title AS "title", artist AS "artist", album AS "album", duration_ms AS "durationMs",
        (SELECT json_group_array(name) FROM (SELECT name FROM song_artists
          WHERE song_id = songs.id ORDER BY position)) AS "artists"
      FROM songs WHERE id = ${songId} AND credit_source = 'file'`,
  )[0];
  if (song === undefined) return null;
  const artists = JSON.parse(song.artists) as string[];
  return {
    title: song.title,
    artists: artists.length > 0 ? artists : [song.artist],
    durationMs: song.durationMs ?? 0,
    album: song.album === UNKNOWN_ALBUM ? null : song.album,
    recordingKey: null,
  };
};

/** The Library Tracks of the song [songId], as the check compares them. */
const readFiles = (db: LibraryDatabase, songId: number): DuplicateSong[] =>
  db
    .all<{ title: string; album: string; durationMs: number; credit: string; artists: string }>(
      sql`SELECT t.title AS "title", al.title AS "album", t.duration_ms AS "durationMs",
          t.artist_credit AS "credit", (SELECT json_group_array(name) FROM (
            SELECT a.name AS name FROM track_artists AS ta JOIN artists AS a ON a.id = ta.artist_id
            WHERE ta.track_id = t.id ORDER BY ta.position)) AS "artists"
        FROM song_files AS f JOIN tracks AS t ON t.id = f.track_id
        JOIN albums AS al ON al.id = t.album_id WHERE f.song_id = ${songId}`,
    )
    .map(({ title, album, durationMs, credit, artists }) => {
      const names = JSON.parse(artists) as string[];
      return {
        title,
        artists: names.length > 0 ? names : [credit],
        durationMs,
        album: album === UNKNOWN_ALBUM ? null : album,
        recordingKey: null,
      };
    });

/**
 * Joins each of [found]: a song that had a file and has none, into the one song that took its
 * file's history, when the two are a pair the check merges (Core's `couldHaveMerged`). One that
 * could go into two songs is left as it is. Returns how many it joined.
 */
const joinLeft = (db: LibraryDatabase, found: readonly LeftSong[], now: number): number => {
  const takers = new Map<number, Set<number>>();
  for (const { gone, into } of found) takers.set(gone, (takers.get(gone) ?? new Set()).add(into));
  let joined = 0;
  for (const [gone, songs] of takers) {
    const [into] = songs;
    if (into === undefined || songs.size > 1) continue;
    const song = readSong(db, gone);
    if (song === null || !readFiles(db, into).some((file) => couldHaveMerged(song, file))) continue;
    joinSongs(db, { into, gone, star: "repair", now });
    joined += 1;
  }
  return joined;
};

/**
 * Joins the songs the merges before #2650 left apart: the file went, but its song stayed, starred
 * and with its streamed plays. Only where a merge left its trace, never by likeness alone, so a
 * video the listener starred on its own stays. The traces:
 * - a play of the kept file recorded under the other song's recording key: only a merge moves a
 *   file's plays to another song's file;
 * - the other file's removal from the account, stamped with the very change that starred the kept
 *   song since the other's date, or that moved a playlist entry to the kept file.
 * Run once, by its migration; again, it finds nothing. All it reaches names its columns, as every
 * migration step must (`joinStars`).
 */
export const repairMergedDuplicates = (db: LibraryDatabase, now: number = Date.now()): number => {
  const byPlays = db.all<LeftSong>(
    sql`SELECT DISTINCT a.song_id AS "gone", f.song_id AS "into"
      FROM play_events AS p JOIN tracks AS t ON t.id = p.track_id
      JOIN song_files AS f ON f.track_id = t.id
      JOIN song_aliases AS a ON a.alias = 'k:' || p.recording_key
      WHERE p.recording_key IS NOT t.recording_key AND a.song_id <> f.song_id
        AND NOT EXISTS (SELECT 1 FROM song_aliases WHERE alias = a.alias AND song_id = f.song_id)
        AND ${fileless(sql`a.song_id`)}`,
  );
  const removed = sql`account_songs AS x JOIN song_aliases AS a ON a.alias = 'k:' || x.recording_key`;
  const byStar = db.all<LeftSong>(
    sql`SELECT DISTINCT a.song_id AS "gone", s.song_id AS "into" FROM ${removed}
      JOIN song_stars AS g ON g.song_id = a.song_id
      JOIN song_stars AS s ON s.changed_at = x.changed_at AND s.phone_id = x.phone_id
      WHERE x.deleted AND NOT s.deleted AND s.song_id <> a.song_id AND s.added_at = g.added_at
        AND NOT EXISTS (SELECT 1 FROM song_aliases WHERE alias = a.alias AND song_id = s.song_id)
        AND ${fileless(sql`a.song_id`)}`,
  );
  const byEntry = db.all<LeftSong>(
    sql`SELECT DISTINCT a.song_id AS "gone", f.song_id AS "into" FROM ${removed}
      JOIN playlist_items AS i ON i.changed_at = x.changed_at AND i.phone_id = x.phone_id
      JOIN song_files AS f ON f.track_id = i.track_id
      WHERE x.deleted AND f.song_id <> a.song_id
        AND NOT EXISTS (SELECT 1 FROM song_aliases WHERE alias = a.alias AND song_id = f.song_id)
        AND ${fileless(sql`a.song_id`)}`,
  );
  return joinLeft(db, [...byPlays, ...byStar, ...byEntry], now);
};

/**
 * Joins the songs another phone merged, once a pull brought it: that phone's removal of one's
 * star is stamped alike with the other's star (`joinStars`), and the first's file left the
 * account. So this phone, too, has one song with all its plays. Returns whether it joined any.
 */
export const joinMovedStars = (db: LibraryDatabase, now: number): boolean => {
  const found = db.all<LeftSong>(
    sql`SELECT DISTINCT g.song_id AS "gone", s.song_id AS "into" FROM song_stars AS g
      JOIN song_stars AS s ON s.changed_at = g.changed_at AND s.phone_id = g.phone_id
      JOIN account_songs AS x ON x.recording_key = g.sync_id
      WHERE g.deleted AND NOT s.deleted AND x.deleted AND ${fileless(sql`g.song_id`)}`,
  );
  if (found.length === 0) return false;
  return db.transaction((tx) => joinLeft(tx, found, now)) > 0;
};
