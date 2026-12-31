/**
 * The songs an interrupted quality replacement left twice (docs/spec.md, "YT
 * Music" › Download quality › Left twice): the files Core's
 * `replacementDuplicates` pairs, and putting a pair back to one song. Kept
 * free of Expo for the store tests.
 */
import { UNKNOWN_ALBUM, type DuplicateCheckFile, type DuplicateMerge } from "@wave/core";
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";

import { chunks } from "./chunks.ts";
import { readCredits, type CreditSplits } from "./credits.ts";
import type { LibraryDatabase } from "./database.ts";
import { recordFileDeletions } from "./fileDeletions.ts";
import { joinSongs, songsBefore, splitSongs, type MovedHistory } from "./duplicateSongs.ts";
import { pruneOrphans } from "./save.ts";
import * as schema from "./schema.ts";
import { mergeSongItems } from "./songItems.ts";
import { linkFileSongs, songLinker, songOfTrack } from "./songs.ts";
import { linkWaitingItemsOf } from "./waitingItems.ts";
import { stamped } from "./sync.ts";
import { leaveKeys } from "./syncRows.ts";
import { deleteTracksById } from "./tracks.ts";

/** Whether a Track is starred. */
const starred = sql<number>`EXISTS (SELECT 1 FROM favorites
  WHERE favorites.track_id = tracks.id AND favorites.deleted = 0)`;

/** How many plays a Track has. */
const playCount = sql<number>`(SELECT count(*) FROM play_events WHERE play_events.track_id = tracks.id
  AND NOT play_events.removed)`;

/** The playlists holding an entry of a Track, as `1,4,9` (null for none). */
const playlistIds = sql<string | null>`(SELECT group_concat(id) FROM (
  SELECT DISTINCT playlist_items.playlist_id AS id FROM playlist_items
  WHERE playlist_items.track_id = tracks.id AND playlist_items.deleted = 0
  ORDER BY playlist_items.playlist_id))`;

/** [ids] in order; a fresh array, sorted in place (Hermes lacks `toSorted`). */
const sortedIds = (ids: readonly number[]): number[] => [...ids].sort((a, b) => a - b);

const readIds = (ids: string | null): number[] =>
  ids === null ? [] : sortedIds(ids.split(",").map(Number));

/**
 * The Library's files, with their recordings, whether Wave downloaded them, their album (null
 * for a file without an album tag, which the index files under "Unknown Album") and their
 * Track's star, plays and playlists: what the check pairs (Core pairs only MP3 and M4A files as
 * a replacement's, the only kinds it makes).
 */
export const selectDuplicateCheckFiles = (db: LibraryDatabase): DuplicateCheckFile[] => {
  const t = schema.tracks;
  return db
    .select({
      id: t.id,
      path: t.path,
      recordingKey: t.recordingKey,
      title: t.title,
      artist: t.artistCredit,
      artists: t.artistCredits,
      durationMs: t.durationMs,
      videoId: t.videoId,
      album: schema.albums.title,
      favorite: starred,
      plays: playCount,
      playlists: playlistIds,
    })
    .from(t)
    .innerJoin(schema.albums, eq(schema.albums.id, t.albumId))
    .where(isNotNull(t.path))
    .orderBy(t.id)
    .all()
    .flatMap(({ path, artist, artists, favorite, playlists, videoId, album, ...song }) =>
      path === null
        ? []
        : [
            {
              ...song,
              path,
              artists: readCredits(artist, artists),
              favorite: Boolean(favorite),
              playlists: readIds(playlists),
              downloaded: videoId !== null,
              album: album === UNKNOWN_ALBUM ? null : album,
            },
          ],
    );
};

export type { MovedHistory } from "./duplicateSongs.ts";

/** A Track as the check read it: its file, star and playlists. */
interface CheckedTrack {
  readonly id: number;
  readonly path: string;
  readonly favorite: boolean;
  readonly playlists: readonly number[];
}

/** A pair's fix as Core decided it (`replacementDuplicateFix`), as the store applies it. */
export interface DuplicateFixToApply {
  /** Keeps its favorites, plays and playlist entries. */
  readonly keep: CheckedTrack;
  /** The Track that goes. */
  readonly drop: CheckedTrack;
  /** The file [keep] ends on: its own, or [drop]'s. */
  readonly path: string;
  /** The file that goes. */
  readonly deleted: string;
  /** What [drop] hands to [keep]; null when it has nothing. */
  readonly merge: DuplicateMerge | null;
}

/**
 * Puts a pair back to one song, in one transaction: [drop] hands [keep] its
 * history as Core planned it ([fix] `merge`: the star, the plays, its playlist
 * entries moved to [keep], a playlist holding both keeping the one added first)
 * and its song, the two being one from then on (`joinSongs`);
 * then it goes (and, signed in, a recording no Track keeps leaves the account:
 * `leaveKeys`); the kept Track takes [drop]'s file when [fix] says so (its file
 * columns: where it is, its size, length, bitrate and lyrics flag; its tags
 * stay); and the other file's deletion is recorded (`recordFileDeletions`), for
 * the app's `finishFileDeletions`. False, changing nothing, when either Track
 * is gone, on another file, or starred or in playlists other than the check
 * read them.
 */
export const fixReplacementDuplicate = (
  db: LibraryDatabase,
  splits: CreditSplits,
  fix: DuplicateFixToApply,
  now: number,
): boolean => {
  const t = schema.tracks;
  return db.transaction((tx) => {
    const fileOf = (track: CheckedTrack) =>
      tx
        .select({
          recordingKey: t.recordingKey,
          folderId: t.folderId,
          fileName: t.fileName,
          sizeBytes: t.sizeBytes,
          modifiedAt: t.modifiedAt,
          durationMs: t.durationMs,
          sampleRate: t.sampleRate,
          bitrateKbps: t.bitrateKbps,
          hasLyrics: t.hasLyrics,
          videoId: t.videoId,
          scannedAt: t.scannedAt,
          favorite: starred,
          playlists: playlistIds,
        })
        .from(t)
        .where(and(eq(t.id, track.id), eq(t.path, track.path)))
        .get();
    const asChecked = (
      found: ReturnType<typeof fileOf>,
      track: CheckedTrack,
    ): found is NonNullable<typeof found> =>
      found !== undefined &&
      Boolean(found.favorite) === track.favorite &&
      readIds(found.playlists).join() === sortedIds(track.playlists).join();
    const kept = fileOf(fix.keep);
    const dropped = fileOf(fix.drop);
    if (!asChecked(kept, fix.keep) || !asChecked(dropped, fix.drop)) return false;
    mergeHistory(tx, fix.keep.id, fix.drop.id, fix.merge, now);
    const { recordingKey, favorite: _favorite, playlists: _playlists, ...file } = dropped;
    if (recordingKey !== null)
      leaveKeys(tx, [{ trackId: fix.drop.id, recordingKey }], { removed: true, now });
    deleteTracksById(tx, [fix.drop.id]);
    if (fix.path === fix.drop.path)
      tx.update(t)
        .set({ ...file, path: fix.drop.path })
        .where(eq(t.id, fix.keep.id))
        .run();
    // The song showed the leaving file's album last (`keepLeavingCredits`): it shows the kept one's.
    linkFileSongs(tx, [fix.keep.id]);
    recordFileDeletions(tx, [fix.deleted], now);
    pruneOrphans(tx, splits);
    return true;
  });
};

/**
 * Track [from] hands Track [to] its history ([merge], null when the Track has none), then its song
 * becomes [to]'s (`joinSongs`), with what the song has beyond the file: its streamed plays, its
 * videos and its star. Its entries keep their ids on every phone and name [to] from now on; in a
 * playlist holding both songs, the entry added first stays and the other goes as a tombstone
 * naming [to] (`mergeSongItems`), so it outlives [from] and the account drops it too. Returns
 * both songs as they were, for the undo.
 */
const mergeHistory = (
  tx: LibraryDatabase,
  to: number,
  from: number,
  merge: DuplicateMerge | null,
  now: number,
): MovedHistory => {
  const { playEvents, playlistItems } = schema;
  // Entries still waiting for either song take it first, so a playlist holding both keeps one.
  linkWaitingItemsOf(tx, { trackIds: [to, from] }, songLinker);
  const into = songOfTrack(tx, to);
  const gone = songOfTrack(tx, from);
  if (into === null || gone === null) throw new Error("a merged Track has no song");
  const undo = songsBefore(tx, { from, into, gone });
  if (merge?.movePlays === true)
    tx.update(playEvents).set({ trackId: to }).where(eq(playEvents.trackId, from)).run();
  // In a playlist holding both, the entry added first stays, as a sync decides it on every phone.
  for (const some of chunks([...(merge?.repoint ?? []), ...(merge?.remove ?? [])]))
    tx.update(playlistItems)
      .set({ trackId: to, ...stamped(playlistItems, now) })
      .where(
        and(
          eq(playlistItems.trackId, from),
          eq(playlistItems.deleted, false),
          inArray(playlistItems.playlistId, some),
        ),
      )
      .run();
  if (into === gone) mergeSongItems(tx, into, [gone], now);
  else joinSongs(tx, { into, gone, star: "either", now });
  return undo();
};

/** A duplicate group as Library Health resolves it (Core's `bestCopy`), as the page read it. */
export interface DuplicateGroupToMerge {
  /** The copy that stays: it takes every other copy's history. */
  readonly keep: CheckedTrack;
  /** Each copy that goes, with what it hands over (null: nothing). */
  readonly drop: readonly { readonly copy: CheckedTrack; readonly merge: DuplicateMerge | null }[];
}

/** What `mergeDuplicateGroups` did: the groups it merged (by index) and how to undo it. */
export interface DuplicateGroupsMerged {
  readonly merged: readonly number[];
  readonly moved: readonly MovedHistory[];
}

/**
 * Library Health's Keep the Best, before Android is asked to trash the copies that go: in one
 * transaction, each copy that goes hands the one that stays its plays, star and playlist
 * entries, as Core planned it (`DuplicateMerge`). A group whose copies are gone, on another
 * file, or starred or in playlists other than the page read them is left as it is (not in
 * `merged`). Nothing leaves the Library here: `undoDuplicateMerges` puts every row back.
 */
export const mergeDuplicateGroups = (
  db: LibraryDatabase,
  groups: readonly DuplicateGroupToMerge[],
  now: number,
): DuplicateGroupsMerged =>
  db.transaction((tx) => {
    const t = schema.tracks;
    const asRead = (track: CheckedTrack): boolean => {
      const found = tx
        .select({ favorite: starred, playlists: playlistIds })
        .from(t)
        .where(and(eq(t.id, track.id), eq(t.path, track.path)))
        .get();
      return (
        found !== undefined &&
        Boolean(found.favorite) === track.favorite &&
        readIds(found.playlists).join() === sortedIds(track.playlists).join()
      );
    };
    const merged: number[] = [];
    const moved: MovedHistory[] = [];
    groups.forEach((group, index) => {
      if (!asRead(group.keep) || !group.drop.every((d) => asRead(d.copy))) return;
      merged.push(index);
      for (const { copy, merge } of group.drop)
        moved.push(mergeHistory(tx, group.keep.id, copy.id, merge, now));
    });
    return { merged, moved };
  });

/**
 * Puts back what `mergeDuplicateGroups` moved ([moved]), when Android kept the files: both songs
 * of each pair as they were, with their plays, playlist entries and stars (`splitSongs`). One
 * transaction: all of it or nothing.
 */
export const undoDuplicateMerges = (
  db: LibraryDatabase,
  moved: readonly MovedHistory[],
  now: number,
): void =>
  db.transaction((tx) => {
    // The last hand-over first, so each row ends as it was before the first.
    for (const history of [...moved].reverse()) splitSongs(tx, history, now);
  });
