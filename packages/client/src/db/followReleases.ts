import { followArtistKey, releaseTitle, type FollowRelease } from "@wave/core";
import { and, eq, gt, inArray, isNull, or } from "drizzle-orm";
import type { LibraryDatabase } from "./database.ts";
import { countedRecordings } from "./keptPlayTotals.ts";
import { stamped } from "./sync.ts";
import {
  followReleaseCache,
  hiddenFollowReleases,
  tracks,
  albums,
  artists,
  playTotals,
  streamedTotals,
  playEvents,
} from "./schema.ts";
export const readFollowReleases = (db: LibraryDatabase) => ({
  artists: db.select().from(followReleaseCache).all(),
  hidden: db
    .select({ key: hiddenFollowReleases.key })
    .from(hiddenFollowReleases)
    .where(eq(hiddenFollowReleases.deleted, false))
    .all()
    .map((r) => r.key),
});
export const saveFollowReleases = (
  db: LibraryDatabase,
  key: string,
  releases: readonly FollowRelease[],
  checkedAt: number,
): void => {
  const row = { key, releases: [...releases], checkedAt };
  db.insert(followReleaseCache)
    .values(row)
    .onConflictDoUpdate({ target: followReleaseCache.key, set: row })
    .run();
};
/** Hides a release here, and on the owner's other phones once it syncs. */
export const hideFollowRelease = (db: LibraryDatabase, key: string, now: number): void => {
  db.insert(hiddenFollowReleases)
    .values({ key, changedAt: now })
    .onConflictDoUpdate({
      target: hiddenFollowReleases.key,
      set: { deleted: false, ...stamped(hiddenFollowReleases, now) },
      setWhere: eq(hiddenFollowReleases.deleted, true),
    })
    .run();
};
/**
 * Keys the artists saved before follow keys (#1552), 256 at a time with [turn] (the caller's
 * scheduler) between, so the follow cards' read finds them by index. Run after launch; a save
 * keys a row too.
 */
export const keyFollowArtists = async (
  db: LibraryDatabase,
  turn: () => Promise<void>,
): Promise<void> => {
  while (true) {
    const rows = db
      .select({ id: artists.id, name: artists.name })
      .from(artists)
      .where(isNull(artists.followKey))
      .limit(256)
      .all();
    if (rows.length === 0) return;
    db.transaction((tx) => {
      for (const row of rows)
        tx.update(artists)
          .set({ followKey: followArtistKey(row.name) })
          .where(eq(artists.id, row.id))
          .run();
    });
    await turn();
  }
};
/** Read only candidate albums and their songs; play checks use the existing totals indexes. */
export const followReleaseListening = (db: LibraryDatabase, releases: readonly FollowRelease[]) => {
  if (releases.length === 0) return { releases: [], countedPlays: [] };
  const played = new Set<string>();
  const wantedArtists = new Set(releases.map((r) => r.artistKey));
  // By the follow keys' index (#1552); a row not keyed yet is checked by its name.
  const idsByArtist = db
    .select({ id: artists.id, name: artists.name })
    .from(artists)
    .where(or(inArray(artists.followKey, [...wantedArtists]), isNull(artists.followKey)))
    .all()
    .filter((a) => wantedArtists.has(followArtistKey(a.name)));
  const candidates =
    idsByArtist.length === 0
      ? []
      : db
          .select({ id: albums.id, title: albums.title, artistId: albums.albumArtistId })
          .from(albums)
          .where(
            inArray(
              albums.albumArtistId,
              idsByArtist.map((a) => a.id),
            ),
          )
          .all();
  const artistKeys = new Map(idsByArtist.map((a) => [a.id, followArtistKey(a.name)]));
  const enriched = releases.map((r) => {
    const owned = candidates.find(
      (a) =>
        artistKeys.get(a.artistId) === r.artistKey &&
        releaseTitle(a.title) === releaseTitle(r.title),
    );
    const songs =
      owned === undefined
        ? []
        : db
            .select({ key: tracks.recordingKey, video: tracks.videoId, id: tracks.id })
            .from(tracks)
            .where(eq(tracks.albumId, owned.id))
            .all();
    const ids = [...new Set([...r.videoIds, ...songs.flatMap((s) => (s.video ? [s.video] : []))])];
    if (ids.length)
      for (const t of db
        .select()
        .from(streamedTotals)
        .where(and(inArray(streamedTotals.videoId, ids), gt(streamedTotals.countedPlays, 0)))
        .all())
        played.add(t.videoId);
    const keys = [
      ...new Set([...r.recordingKeys, ...songs.flatMap((s) => (s.key ? [s.key] : []))]),
    ];
    // The kept counts per recording (#1349); summed from the plays until an upgrade seeds them.
    const counted = countedRecordings(db, keys);
    if (counted !== null) for (const key of counted) played.add(key);
    else if (keys.length)
      for (const p of db
        .select({ key: playEvents.recordingKey })
        .from(playEvents)
        .where(and(inArray(playEvents.recordingKey, keys), eq(playEvents.counted, true)))
        .all())
        if (p.key) played.add(p.key);
    if (songs.length)
      for (const p of db
        .select()
        .from(playTotals)
        .where(
          and(
            inArray(
              playTotals.trackId,
              songs.map((s) => s.id),
            ),
            gt(playTotals.countedPlays, 0),
          ),
        )
        .all()) {
        const song = songs.find((s) => s.id === p.trackId);
        if (song?.key) played.add(song.key);
      }
    return { ...r, libraryAlbumId: owned?.id ?? null, recordingKeys: keys, videoIds: ids };
  });
  return { releases: enriched, countedPlays: [...played] };
};
export type FollowReleaseCache = ReturnType<typeof readFollowReleases>;
