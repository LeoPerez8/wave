/**
 * Playlist items point at songs (#2475; docs/spec.md, Playlists): each item has its song
 * (`playlist_items.song_id`), linked by #2468's rules, and plays it as `songItems.ts` keeps it
 * (the file, else the stream, else a search). Migration `0087_playlist_item_songs` adds the
 * column and the triggers that give an item written with a Library file or a known video its
 * song in SQL (a sync's pull, an import, an append, a link); `linkPlaylistItemSongs` links the
 * rest (a video or listed song no song has yet), once per file, video or listed song, at the
 * upgrade, at start and after a pull. On the wire an entry is still its recording key and video
 * id: the song stays on this phone.
 */
import { joinArtists, readPlaylistEntrySong, type SongCandidate, type YtSong } from "@wave/core";
import { sql } from "drizzle-orm";

import { chunks } from "./chunks.ts";
import type { LibraryDatabase } from "./database.ts";
import {
  linkFileSongs,
  linkToSong,
  snapshotCandidate,
  streamCandidate,
  unlinkedTracks,
  type SongCredit,
} from "./songs.ts";
import { itemSongsReady } from "./songItems.ts";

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

/** An item without a song, as linking reads it. */
interface UnlinkedItem {
  readonly id: number;
  readonly ytSong: string | null;
  readonly libraryEntry: string | null;
}

const recordingKeyOf = (libraryEntry: string | null): string | null => {
  if (libraryEntry === null) return null;
  try {
    const { songId } = JSON.parse(libraryEntry) as { songId?: unknown };
    return typeof songId === "string" ? songId : null;
  } catch {
    return null;
  }
};

/**
 * The song a stored entry is, to link: a YT Music song by its video, an unsearched or
 * unavailable one by what was listed (a play's snapshot credit, Core's `c:` and `k:` aliases);
 * null for one that can't be read.
 */
const itemCandidate = (
  item: UnlinkedItem,
): { group: string; candidate: SongCandidate; credit: SongCredit } | null => {
  const stored = item.ytSong === null ? null : readPlaylistEntrySong(item.ytSong);
  if (stored === null) return null;
  const recordingKey = recordingKeyOf(item.libraryEntry);
  if (stored.source === "stream")
    return { group: `v:${stored.song.videoId}`, ...streamCandidate(stored.song, recordingKey) };
  const { title, artists, album, durationMs, artworkUrl } = stored.song;
  const listed = snapshotCandidate({
    recordingKey,
    title,
    artist: joinArtists(artists),
    album,
    durationMs,
    artworkUrl,
  });
  return {
    group: JSON.stringify([recordingKey, title, artists, album, durationMs]),
    ...listed,
  };
};

/** Items without a song read a step. */
const ITEMS_AT_ONCE = 100;

/**
 * Gives the items without a song in the run after [after] theirs; returns the last item read,
 * or null when none was left. Library entries take their file's song (linking it first if it
 * has none), stored songs link once per video or listed song.
 */
const linkRun = (db: LibraryDatabase, after: number): number | null => {
  const items = db.all<UnlinkedItem & { trackId: number | null }>(
    sql`SELECT id AS "id", track_id AS "trackId", yt_song AS "ytSong",
        library_entry AS "libraryEntry"
      FROM playlist_items WHERE song_id IS NULL AND id > ${after} ORDER BY id
      LIMIT ${ITEMS_AT_ONCE}`,
  );
  if (items.length === 0) return null;
  const files = items.flatMap((item) => (item.trackId === null ? [] : [item.trackId]));
  linkFileSongs(db, unlinkedTracks(db, files));
  for (const some of chunks(files))
    db.run(sql`UPDATE playlist_items
      SET song_id = (SELECT song_id FROM song_files WHERE track_id = playlist_items.track_id)
      WHERE song_id IS NULL AND track_id IN (${sql.join(
        some.map((id) => sql`${id}`),
        sql`, `,
      )})`);
  const groups = new Map<
    string,
    { link: NonNullable<ReturnType<typeof itemCandidate>>; ids: number[] }
  >();
  for (const item of items) {
    if (item.trackId !== null) continue;
    const link = itemCandidate(item);
    if (link === null) continue;
    const group = groups.get(link.group);
    if (group === undefined) groups.set(link.group, { link, ids: [item.id] });
    else group.ids.push(item.id);
  }
  for (const { link, ids } of groups.values()) {
    const { songId } = linkToSong(db, link.candidate, link.credit);
    db.run(
      sql`UPDATE playlist_items SET song_id = ${songId} WHERE id IN (${sql.join(
        ids.map((id) => sql`${id}`),
        sql`, `,
      )})`,
    );
  }
  return items.at(-1)?.id ?? null;
};

/**
 * Links every playlist item without a song (a run of `ITEMS_AT_ONCE` a step, each run in one
 * transaction), and does nothing more once each has one (an indexed read). Bounded: one link
 * per file, video or listed song in a run. A sync runs it after its pull.
 */
export function* linkPlaylistItemSongsSteps(db: LibraryDatabase): Generator<void, void> {
  if (!itemSongsReady(db)) return;
  for (let after: number | null = 0; after !== null;) {
    yield;
    const from: number = after;
    after = db.transaction((tx) => linkRun(tx, from));
  }
}

/** `linkPlaylistItemSongsSteps` at once, in the caller's transaction: the upgrade's step, and start's. */
export const linkPlaylistItemSongs = (db: LibraryDatabase): void => {
  if (!itemSongsReady(db)) return;
  for (let after = linkRun(db, 0); after !== null; after = linkRun(db, after));
};

/** The songs of the items [itemIds]: read before a write that can move them. */
export const songsOfItems = (db: LibraryDatabase, itemIds: readonly number[]): number[] =>
  itemIds.length === 0 || !itemSongsReady(db)
    ? []
    : [
        ...new Set(
          chunks(itemIds).flatMap((some) =>
            db
              .all<{ songId: number }>(
                sql`SELECT DISTINCT song_id AS "songId" FROM playlist_items
                  WHERE song_id IS NOT NULL AND id IN (${sql.join(
                    some.map((id) => sql`${id}`),
                    sql`, `,
                  )})`,
              )
              .map((row) => row.songId),
          ),
        ),
      ];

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
