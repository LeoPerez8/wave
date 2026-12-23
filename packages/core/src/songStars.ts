/**
 * Favorites star songs (#2473; docs/spec.md, Favorites): a star belongs to a song (Core's
 * `linkSong`), so deleting or downloading again a starred song's file never changes its star.
 * A song has at most one star. On the Wave account a star is still a favorite under a
 * recording key or a `yt:` id (`SyncFavorite`), so these rules say which id a song's star goes
 * up under, which id it leaves behind, and what one star becomes when two songs merge.
 */

import type { SyncRow } from "./sync.ts";
import { parseTrackId, ytTrackId } from "./ytMusic.ts";

/** What a star is filed under on the Wave account, as the store reads it for a push. */
export interface StarWire {
  /** The recording key of one of the song's Library files, when it has one with a key. */
  readonly fileKey: string | null;
  /** The id the account holds the star under, as last pushed or pulled. */
  readonly syncId: string | null;
  /** A video of the song (its `v:` alias), when it has one. */
  readonly videoId: string | null;
  /** A recording key of the song (its `k:` alias), when it has one. */
  readonly recordingKey: string | null;
}

/**
 * The id a song's star goes up under: its Library file's recording key (a Library favorite);
 * without a file, the id the account holds it under already, else its video (`yt:<videoId>`),
 * else its recording key. Null when the song has none of them: it stays on this phone.
 */
export const starWireId = (star: StarWire): string | null =>
  star.fileKey ??
  star.syncId ??
  (star.videoId === null ? star.recordingKey : ytTrackId(star.videoId));

/**
 * The id a star leaves behind on the account when it goes up under [wireId]: the `yt:` id it
 * was held under before its song had a file. A recording key stays: another phone's file may
 * be starred under it.
 */
export const starLeftId = (syncId: string | null, wireId: string | null): string | null =>
  syncId !== null && syncId !== wireId && parseTrackId(syncId)?.kind === "yt" ? syncId : null;

/** A song's star as the store keeps it: an unstarred one is a tombstone (`deleted`). */
export interface SongStar extends Omit<SyncRow, "id"> {
  /** When the song was starred. */
  readonly addedAt: number;
  /** Whether the account has its last change. */
  readonly pushed: boolean;
  /** The id the account holds it under (`starWireId`), when known. */
  readonly syncId: string | null;
}

/** What two songs' stars become when the songs merge (`mergeSongStars`). */
export interface MergedStars {
  readonly star: SongStar;
  /**
   * An id the account may hold a live star under that the merged star no longer speaks for,
   * to remove there: a `yt:` id it gave way, or any id when the merged song is unstarred.
   */
  readonly removed: string | null;
}

/** Whether [a] changed after [b]: the later change, the higher phone id on a tie (`SyncRow`). */
const later = (a: SongStar, b: SongStar): boolean =>
  a.changedAt !== b.changedAt ? a.changedAt > b.changedAt : a.phoneId > b.phoneId;

/**
 * One star for two songs that merge (#2468): the later change decides whether the song is
 * starred (a live star on a tie), starred at the earlier date of the live ones, under the
 * winner's id when it has one.
 */
export const mergeSongStars = (into: SongStar, merged: SongStar): MergedStars => {
  const [winner, loser] =
    into.deleted !== merged.deleted && into.changedAt === merged.changedAt
      ? into.deleted
        ? [merged, into]
        : [into, merged]
      : later(merged, into)
        ? [merged, into]
        : [into, merged];
  const live = [into, merged].filter((star) => !star.deleted);
  const star: SongStar = {
    ...winner,
    addedAt: winner.deleted ? winner.addedAt : Math.min(...live.map((one) => one.addedAt)),
    syncId: winner.syncId ?? loser.syncId,
  };
  const heldLive = !loser.deleted || !loser.pushed;
  const removed =
    loser.syncId !== null &&
    loser.syncId !== star.syncId &&
    heldLive &&
    (star.deleted || parseTrackId(loser.syncId)?.kind === "yt")
      ? loser.syncId
      : null;
  return { star, removed };
};

/**
 * What the joined song's star is when one of the two is starred and the other was unstarred:
 * starred ("either", a merge the listener or the check makes now), or, for the repair of an
 * earlier merge, starred unless the kept song was unstarred since the other was starred ("repair").
 */
export type JoinedStarRule = "either" | "repair";

/** What joining two songs' stars changes (`joinSongStars`). */
export interface JoinedStars {
  /** The kept song's new star; null when its own stays as it is. */
  readonly star: SongStar | null;
  /** The ids that leave the account, each with its stamp. */
  readonly removed: readonly Pick<SyncRow, "id" | "changedAt" | "phoneId">[];
}

/**
 * One star for two songs that are one recording: the kept song's ([own], null: none) and the
 * one's that goes ([gone]), under the kept song's file's key ([fileKey]), starred since the
 * earlier date. Unlike `mergeSongStars`, whose two songs were always one, no file is left under
 * the id [gone] was held under, so it leaves the account: another phone would list it as a second
 * favorite. The removal and the star are stamped alike by this phone ([phoneId]), which tells the
 * other phones the star moved, and just after the stars' last change: a merge isn't the
 * listener's, so theirs wins.
 */
export const joinSongStars = (
  own: SongStar | null,
  gone: SongStar,
  how: {
    readonly rule: JoinedStarRule;
    readonly fileKey: string | null;
    readonly phoneId: string;
  },
): JoinedStars => {
  const { rule, fileKey, phoneId } = how;
  const left = (id: string | null, stamp: Pick<SyncRow, "changedAt" | "phoneId">) =>
    id === null ? [] : [{ id, changedAt: stamp.changedAt, phoneId: stamp.phoneId }];
  // Unstarred, it has nothing to give; the account still has to hear of it.
  if (gone.deleted) return { star: null, removed: gone.pushed ? [] : left(gone.syncId, gone) };
  const stamp = { changedAt: Math.max(gone.changedAt, own?.changedAt ?? 0) + 1, phoneId };
  if (rule === "repair" && own?.deleted === true && own.changedAt >= gone.changedAt)
    return { star: null, removed: left(gone.syncId, stamp) };
  const syncId = fileKey ?? own?.syncId ?? gone.syncId;
  return {
    star: {
      addedAt: own?.deleted === false ? Math.min(own.addedAt, gone.addedAt) : gone.addedAt,
      ...stamp,
      deleted: false,
      pushed: false,
      syncId,
    },
    removed: [gone.syncId, starLeftId(own?.syncId ?? null, syncId)].flatMap((id) =>
      id === syncId ? [] : left(id, stamp),
    ),
  };
};
