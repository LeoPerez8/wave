/**
 * Playlist items point at songs (#2475; docs/spec.md, Playlists): each item has its song
 * (`playlist_items.song_id`), linked by #2468's rules, and plays it as `songItems.ts` keeps it
 * (the file, else the stream, else a search). Migration `0087_playlist_item_songs` adds the
 * column and the triggers that give an item written with a Library file or a known video its
 * song in SQL (a sync's pull, an import, an append, a link); `linkPlaylistItemSongs` links the
 * rest (a video or listed song no song has yet), once per file, video or listed song, at the
 * upgrade, and `linkPlaylistItemSongsSteps` after each start and around a pull. On the wire an entry is still its recording key and video
 * id: the song stays on this phone.
 */
import { videoAlias, type YtSong } from "@wave/core";
import { sql } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import { streamCandidate } from "./songCandidates.ts";
import { itemSongsReady } from "./songItems.ts";
import { linkToSong, songIdsFor, songLinker } from "./songs.ts";
import {
  linkEveryItem,
  linkWaitingItemsOf,
  linkWaitingStep,
  linksWaiting,
} from "./waitingItems.ts";

/** The video id of the stored song [ytSong] (an SQL expression), as `schema.ts`'s `videoIdIn`. */
const videoOf = (ytSong: string) =>
  `(CASE WHEN json_valid(${ytSong}) THEN json_extract(${ytSong}, '$.videoId') END)`;

/** The song the video [videoId] (an SQL expression) belongs to, the oldest if several. */
const songOfVideo = (videoId: string) =>
  `(SELECT min(song_id) FROM song_aliases WHERE alias = 'v:' || ${videoId})`;

/**
 * Migration `0087_playlist_item_songs`' statements: the column, its index, and the triggers:
 * an item written with a Library file takes the file's song, and one written or rewritten with
 * a video a song has takes that song (a file's song wins; an item whose video no song has keeps
 * its song, or waits for `linkPlaylistItemSongs`).
 */
export const mPlaylistItemSongs = `
ALTER TABLE \`playlist_items\` ADD \`song_id\` integer;
--> statement-breakpoint
CREATE INDEX \`playlist_items_song_idx\` ON \`playlist_items\` (\`song_id\`);
--> statement-breakpoint
CREATE TRIGGER playlist_item_song_insert AFTER INSERT ON playlist_items
WHEN new.song_id IS NULL BEGIN
  UPDATE playlist_items SET song_id = coalesce(
      (SELECT song_id FROM song_files WHERE track_id = new.track_id),
      ${songOfVideo(videoOf("new.yt_song"))})
    WHERE id = new.id;
END;
--> statement-breakpoint
CREATE TRIGGER playlist_item_song_file AFTER UPDATE OF track_id ON playlist_items
WHEN new.track_id IS NOT NULL AND new.track_id IS NOT old.track_id
  AND EXISTS (SELECT 1 FROM song_files WHERE track_id = new.track_id) BEGIN
  UPDATE playlist_items SET song_id = (SELECT song_id FROM song_files WHERE track_id = new.track_id)
    WHERE id = new.id;
END;
--> statement-breakpoint
CREATE TRIGGER playlist_item_song_video AFTER UPDATE OF yt_song ON playlist_items
WHEN new.yt_song IS NOT NULL AND new.yt_song IS NOT old.yt_song
  AND ${songOfVideo(videoOf("new.yt_song"))} IS NOT NULL BEGIN
  UPDATE playlist_items SET song_id = ${songOfVideo(videoOf("new.yt_song"))} WHERE id = new.id;
END;
`;

/**
 * Links every playlist item without a song, in steps of one short transaction each, and does
 * nothing more once each has one (an indexed read). A sync runs it before and after its pull, and
 * each start once the first screen settled: never in the Library's opening, which Home's first
 * frame waits for (a backlog of 14,684 entries held it for 22 s). The songs come out as linking
 * all of them at once does (`waitingItems.ts`). [merged] is called after a step that merged songs,
 * which can take an entry out of a playlist and move plays and stars.
 */
export function* linkPlaylistItemSongsSteps(
  db: LibraryDatabase,
  merged: () => void = () => {},
): Generator<void, void> {
  if (!itemSongsReady(db)) return;
  for (let after = 0; ;) {
    yield;
    const from = after;
    const step = db.transaction((tx) => linkWaitingStep(tx, from, songLinker));
    if (step === null) return;
    if (step.merged) merged();
    after = step.after;
  }
}

/** Links every item without a song at once, in the caller's transaction: the upgrade's step. */
export const linkPlaylistItemSongs = (db: LibraryDatabase): void => {
  if (itemSongsReady(db)) linkEveryItem(db, songLinker);
};

/**
 * Before the items [itemIds] are rewritten, to play the song [becomes] when given: those still
 * waiting for their song take it, or the write would lose who they were, and so do the others
 * their songs and that video's can meet. Returns whether any could wait: songs can have merged
 * then, and taken items out of their playlists, so what was read of them is read again.
 */
export const linkItemsFirst = (
  db: LibraryDatabase,
  itemIds: readonly number[],
  becomes: YtSong | null = null,
): boolean => {
  if (itemIds.length === 0 || !linksWaiting(db)) return false;
  const aliases = becomes === null ? [] : [videoAlias(becomes.videoId)];
  linkWaitingItemsOf(db, { itemIds, aliases }, songLinker);
  return true;
};

/** The songs of the items [itemIds]: read before a write that can move them (`linkItemsFirst`). */
export const songsOfItems = (db: LibraryDatabase, itemIds: readonly number[]): number[] =>
  itemIds.length === 0 || !itemSongsReady(db)
    ? []
    : songIdsFor(
        db,
        itemIds,
        (list) => sql`SELECT DISTINCT song_id AS "songId" FROM playlist_items
          WHERE song_id IS NOT NULL AND id IN (${list})`,
      );

/**
 * The songs [songIds] (`songsOfItems`, read before their items were rewritten) take the video
 * of [song], found for them by a YT Music search (#2468 decision 6): each has the video as an
 * alias, and they and a song the video already belongs to merge into one (Core's rules), their
 * items following. Run it in the transaction that stores the song found on the items.
 */
export const songsTakeVideo = (
  db: LibraryDatabase,
  songIds: readonly number[],
  song: YtSong,
): void => {
  if (songIds.length === 0) return;
  db.run(
    sql`INSERT OR IGNORE INTO song_aliases (alias, song_id) VALUES ${sql.join(
      [...new Set(songIds)].map((id) => sql`(${`v:${song.videoId}`}, ${id})`),
      sql`, `,
    )}`,
  );
  // The video now finds each of them: linking the stream merges them into one song.
  const { candidate, credit } = streamCandidate({ albumId: null, ...song }, null);
  linkToSong(db, candidate, credit);
};
