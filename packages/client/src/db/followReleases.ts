import { followArtistKey, releaseTitle, type FollowRelease } from "@wave/core";
import { and, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import type { LibraryDatabase } from "./database.ts";
import { countedRecordings } from "./keptPlayTotals.ts";
import { selectPhoneId, stamped, stampedOnItsOwn, stillStamped } from "./sync.ts";
import { followReleaseCache, hiddenFollowReleases, albums, artists } from "./schema.ts";
export const readArtistReleases = (db: LibraryDatabase, key: string) =>
  db
    .select({
      key: followReleaseCache.key,
      releases: followReleaseCache.releases,
      checkedAt: followReleaseCache.checkedAt,
    })
    .from(followReleaseCache)
    .where(eq(followReleaseCache.key, key))
    .get();

export const readFollowReleases = (db: LibraryDatabase) => ({
  artists: db
    .select({
      key: followReleaseCache.key,
      releases: followReleaseCache.releases,
      checkedAt: followReleaseCache.checkedAt,
    })
    .from(followReleaseCache)
    .all(),
  hidden: db
    .select({ key: hiddenFollowReleases.key })
    .from(hiddenFollowReleases)
    .where(eq(hiddenFollowReleases.deleted, false))
    .all()
    .map((r) => r.key),
});
/** The Deezer artist ids release lookups found, by artist key. */
export const readReleaseDeezerIds = (db: LibraryDatabase): ReadonlyMap<string, number> =>
  new Map(
    db
      .select({ key: followReleaseCache.key, deezerId: followReleaseCache.deezerId })
      .from(followReleaseCache)
      .where(isNotNull(followReleaseCache.deezerId))
      .all()
      .map((r) => [r.key, r.deezerId!]),
  );
/** Replaces [key]'s kept releases; [deezerId], when given, is kept with them. */
export const saveFollowReleases = (
  db: LibraryDatabase,
  key: string,
  releases: readonly FollowRelease[],
  checkedAt: number,
  deezerId?: number,
): void => {
  const row = {
    key,
    releases: [...releases],
    checkedAt,
    ...(deezerId === undefined ? {} : { deezerId }),
  };
  db.insert(followReleaseCache)
    .values(row)
    .onConflictDoUpdate({ target: followReleaseCache.key, set: row })
    .run();
};
/**
 * Hides a release here, and on the owner's other phones once it syncs. Returns the change's
 * time, which `unhideFollowRelease` takes; null when it was hidden already.
 */
export const hideFollowRelease = (db: LibraryDatabase, key: string, now: number): number | null =>
  db
    .insert(hiddenFollowReleases)
    .values({ key, changedAt: now })
    .onConflictDoUpdate({
      target: hiddenFollowReleases.key,
      set: { deleted: false, ...stamped(hiddenFollowReleases, now) },
      setWhere: eq(hiddenFollowReleases.deleted, true),
    })
    .returning({ changedAt: hiddenFollowReleases.changedAt })
    .get()?.changedAt ?? null;
/**
 * Undo of the Hide this phone made at [hiddenAt]: a tombstone, so the release comes back on every
 * phone. Stamped just after that Hide, so one made on another phone since wins, pulled already or
 * not (false: nothing changed).
 */
export const unhideFollowRelease = (db: LibraryDatabase, key: string, hiddenAt: number): boolean =>
  db
    .update(hiddenFollowReleases)
    .set({ deleted: true, ...stampedOnItsOwn(hiddenFollowReleases) })
    .where(
      and(
        eq(hiddenFollowReleases.key, key),
        eq(hiddenFollowReleases.deleted, false),
        stillStamped(hiddenFollowReleases, hiddenAt),
        eq(hiddenFollowReleases.phoneId, selectPhoneId(db)),
      ),
    )
    .returning({ key: hiddenFollowReleases.key })
    .get() !== undefined;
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
/** [values] as one bound parameter, for `IN (SELECT value FROM json_each(…))`. */
const jsonList = (values: readonly (string | number)[]) => JSON.stringify(values);

/**
 * Read only candidate albums and their songs; play checks use the existing totals indexes.
 * A fixed number of statements however many releases (#1589): the owned albums' songs, and
 * each kind of play check, for every release at once, each bound to one JSON list. A replayed
 * read runs a pass per statement, and each pass builds every statement before it again.
 */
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
  const owned = releases.map((r) =>
    candidates.find(
      (a) =>
        artistKeys.get(a.artistId) === r.artistKey &&
        releaseTitle(a.title) === releaseTitle(r.title),
    ),
  );
  const ownedIds = [...new Set(owned.flatMap((album) => (album === undefined ? [] : [album.id])))];
  const songsByAlbum = new Map<
    number,
    { key: string | null; video: string | null; id: number }[]
  >();
  if (ownedIds.length)
    for (const song of db.all<{
      albumId: number;
      key: string | null;
      video: string | null;
      id: number;
    }>(
      sql`SELECT album_id AS "albumId", recording_key AS "key", video_id AS "video", id FROM tracks
        WHERE album_id IN (SELECT value FROM json_each(${jsonList(ownedIds)}))`,
    )) {
      const songs = songsByAlbum.get(song.albumId) ?? [];
      songs.push({ key: song.key, video: song.video, id: song.id });
      songsByAlbum.set(song.albumId, songs);
    }
  const allIds = new Set<string>();
  const allKeys = new Set<string>();
  const songKeys = new Map<number, string | null>();
  const enriched = releases.map((r, at) => {
    const album = owned[at];
    const songs = album === undefined ? [] : (songsByAlbum.get(album.id) ?? []);
    const ids = [...new Set([...r.videoIds, ...songs.flatMap((s) => (s.video ? [s.video] : []))])];
    const keys = [
      ...new Set([...r.recordingKeys, ...songs.flatMap((s) => (s.key ? [s.key] : []))]),
    ];
    for (const id of ids) allIds.add(id);
    for (const key of keys) allKeys.add(key);
    for (const song of songs) songKeys.set(song.id, song.key);
    return { ...r, libraryAlbumId: album?.id ?? null, recordingKeys: keys, videoIds: ids };
  });
  if (allIds.size)
    for (const t of db.all<{ videoId: string }>(
      sql`SELECT substr(a.alias, 3) AS "videoId" FROM song_aliases AS a
        JOIN song_totals AS t ON t.song_id = a.song_id
        WHERE t.counted_plays > 0
          AND a.alias IN (SELECT 'v:' || value FROM json_each(${jsonList([...allIds])}))`,
    ))
      played.add(t.videoId);
  // The kept counts per recording (#1349); summed from the plays until an upgrade seeds them.
  const counted = countedRecordings(db, [...allKeys]);
  if (counted !== null) for (const key of counted) played.add(key);
  else if (allKeys.size)
    for (const p of db.all<{ key: string | null }>(
      sql`SELECT recording_key AS "key" FROM play_events WHERE counted = 1 AND NOT removed
        AND recording_key IN (SELECT value FROM json_each(${jsonList([...allKeys])}))`,
    ))
      if (p.key) played.add(p.key);
  if (songKeys.size)
    for (const p of db.all<{ trackId: number }>(
      sql`SELECT f.track_id AS "trackId" FROM song_files AS f
        JOIN song_totals AS t ON t.song_id = f.song_id
        WHERE t.counted_plays > 0
          AND f.track_id IN (SELECT value FROM json_each(${jsonList([...songKeys.keys()])}))`,
    )) {
      const key = songKeys.get(p.trackId);
      if (key) played.add(key);
    }
  return { releases: enriched, countedPlays: [...played] };
};
export type FollowReleaseCache = ReturnType<typeof readFollowReleases>;
