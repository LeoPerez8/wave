/**
 * Playlist items point at songs (#2475; docs/spec.md, Playlists): `playlist_items.song_id` is
 * the item's identity on this phone, and its stored form (`track_id`, else `yt_song`) is what it
 * plays, kept in step with its song (Core's `songPlaySource`): the song's file while it has one,
 * else its stream, else a YT Music search (an unsearched entry). Only SQL here, so the songs
 * module (`songs.ts`) can call it as songs gain files and merge; linking items to their songs is
 * `playlistItemSongs.ts`'s. Nothing here goes to the Wave account but the stored form, which
 * syncs by recording key and video id as before.
 */
import { songPlaySource, type SongPlaySource } from "@wave/core";
import { eq, inArray, sql } from "drizzle-orm";

import { chunks } from "./chunks.ts";
import type { LibraryDatabase } from "./database.ts";
import { playlistItems } from "./schema.ts";
import { stamped } from "./sync.ts";

/**
 * Whether playlist items have their song column: migration `0087_playlist_item_songs` adds it,
 * after `0086_songs` links every file and play (which merges songs) without it.
 */
export const itemSongsReady = (db: LibraryDatabase): boolean => {
  // One row looked up by its id: reading the table's columns would scan them on every save.
  try {
    db.all(sql`SELECT song_id FROM playlist_items WHERE id = 0`);
    return true;
  } catch {
    return false;
  }
};

const idList = (ids: readonly number[]) =>
  sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `,
  );

/** A song's current file: one of its Library files that has its file, the newest first. */
const currentFile = (song: ReturnType<typeof sql>) =>
  sql`(SELECT f.track_id FROM song_files AS f JOIN tracks AS t ON t.id = f.track_id
    WHERE f.song_id = ${song} AND t.path IS NOT NULL ORDER BY f.track_id DESC LIMIT 1)`;

/**
 * The live items of the songs [songIds] that play no file while their song has one play it,
 * in their place, stamped at [now] (Core's `songPlaySource`: the file first). Their song and
 * position stay. Does nothing before migration `0087`.
 */
export const playSongFiles = (
  db: LibraryDatabase,
  songIds: readonly number[],
  now: number = Date.now(),
): void => {
  if (songIds.length === 0 || !itemSongsReady(db)) return;
  // Read first, by the songs' index: most saves' songs are in no playlist, and write nothing.
  const playing = chunks([...new Set(songIds)]).flatMap((some) =>
    db.all<{ id: number; file: number }>(
      sql`SELECT id AS "id", ${currentFile(sql`playlist_items.song_id`)} AS "file"
        FROM playlist_items
        WHERE song_id IN (${idList(some)}) AND +track_id IS NULL AND deleted = 0`,
    ),
  );
  for (const { id, file } of playing) {
    if (file === null) continue;
    db.update(playlistItems)
      .set({ trackId: file, ytSong: null, matchTitle: null, ...stamped(playlistItems, now) })
      .where(eq(playlistItems.id, id))
      .run();
  }
};

/**
 * Moves the items of the songs [merged] to the song [into] they merged into: each keeps its
 * place, and one that played no file plays [into]'s if it has one (`playSongFiles`). A playlist
 * keeps one entry per song (docs/spec.md, Merging): of the live items of [into] in one playlist,
 * the first added stays and the others go, as a removal that skips the Graveyard and goes up, as
 * a pull would remove them (Core's `duplicatePlaylistEntries`: the earlier added, the lower sync
 * id among those added at once). Does nothing before migration `0087`.
 */
export const mergeSongItems = (
  db: LibraryDatabase,
  into: number,
  merged: readonly number[],
  now: number = Date.now(),
): void => {
  if (merged.length === 0 || !itemSongsReady(db)) return;
  db.run(sql`UPDATE playlist_items SET song_id = ${into} WHERE song_id IN (${idList(merged)})`);
  const later = db
    .all<{ id: number }>(
      sql`SELECT i.id AS "id" FROM playlist_items AS i
        WHERE i.song_id = ${into} AND i.deleted = 0 AND EXISTS (
          SELECT 1 FROM playlist_items AS o WHERE o.song_id = ${into} AND o.deleted = 0
            AND o.playlist_id = i.playlist_id
            AND (o.added_at < i.added_at OR (o.added_at = i.added_at AND o.sync_id < i.sync_id)))`,
    )
    .map((row) => row.id);
  for (const some of chunks(later))
    db.update(playlistItems)
      .set({ deleted: true, removedAt: null, ...stamped(playlistItems, now) })
      .where(inArray(playlistItems.id, some))
      .run();
  playSongFiles(db, [into], now);
};

/** What a song leaving file's items play instead: another file of its song, or its videos. */
export interface LeavingFileSong {
  /** Another of the song's files that stays, with its file. */
  readonly file: number | null;
  /** The song's videos (`v:` aliases). */
  readonly videoIds: readonly string[];
}

/**
 * For each of the Library files [trackIds], about to leave together, what its song has besides
 * them (`LeavingFileSong`); a file without a song isn't in the map.
 */
export const leavingFileSongs = (
  db: LibraryDatabase,
  trackIds: readonly number[],
): Map<number, LeavingFileSong> => {
  const leaving = JSON.stringify([...new Set(trackIds)]);
  const songs = new Map<number, LeavingFileSong>();
  for (const some of chunks([...new Set(trackIds)]))
    for (const row of db.all<{ track: number; file: number | null; videos: string | null }>(
      sql`SELECT f.track_id AS "track",
          (SELECT o.track_id FROM song_files AS o JOIN tracks AS t ON t.id = o.track_id
            WHERE o.song_id = f.song_id AND t.path IS NOT NULL
              AND o.track_id NOT IN (SELECT value FROM json_each(${leaving}))
            ORDER BY o.track_id DESC LIMIT 1) AS "file",
          (SELECT json_group_array(substr(alias, 3)) FROM song_aliases
            WHERE song_id = f.song_id AND alias >= 'v:' AND alias < 'v;') AS "videos"
        FROM song_files AS f WHERE f.track_id IN (${idList(some)})`,
    ))
      songs.set(row.track, {
        file: row.file,
        videoIds: row.videos === null ? [] : (JSON.parse(row.videos) as string[]),
      });
  return songs;
};

/**
 * What an item of the Library file leaving as [song] plays once it's gone (Core's
 * `songPlaySource`): another file of its song, else the file's video or one of its song's,
 * else a search.
 */
export const leavingPlaySource = (
  song: { readonly videoId: string | null; readonly title: string; readonly artist: string },
  kept: LeavingFileSong | undefined,
): SongPlaySource =>
  songPlaySource({
    trackId: kept?.file ?? null,
    videoIds: [...(song.videoId === null ? [] : [song.videoId]), ...(kept?.videoIds ?? [])],
    title: song.title,
    artist: song.artist,
  });
