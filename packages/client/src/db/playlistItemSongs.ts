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
import { joinArtists, readPlaylistEntrySong, type YtSong } from "@wave/core";
import { sql } from "drizzle-orm";

import { chunks } from "./chunks.ts";
import type { LibraryDatabase } from "./database.ts";
import {
  linkFileSongs,
  linkToSong,
  linkToSongs,
  snapshotCandidate,
  songIdsFor,
  streamCandidate,
  unlinkedTracks,
  type SongLink,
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
const itemCandidate = (item: UnlinkedItem): (SongLink & { readonly group: string }) | null => {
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
const ITEMS_AT_ONCE = 25;

/** What a run of linking did: the last item it read, and whether what a playlist lists may differ. */
interface LinkedRun {
  readonly last: number;
  readonly changed: boolean;
}

/**
 * Gives the items without a song in the run after [after] theirs; null when none was left.
 * Library entries take their file's song (linking it first if it has none), stored songs link
 * once per video or listed song, in statements that don't grow with the run (`linkToSongs`).
 */
const linkRun = (db: LibraryDatabase, after: number): LinkedRun | null => {
  const items = db.all<UnlinkedItem & { trackId: number | null }>(
    sql`SELECT id AS "id", track_id AS "trackId", yt_song AS "ytSong",
        library_entry AS "libraryEntry"
      FROM playlist_items WHERE song_id IS NULL AND id > ${after} ORDER BY id
      LIMIT ${ITEMS_AT_ONCE}`,
  );
  const last = items.at(-1)?.id;
  if (last === undefined) return null;
  const files = items.flatMap((item) => (item.trackId === null ? [] : [item.trackId]));
  const unlinked = unlinkedTracks(db, files);
  linkFileSongs(db, unlinked);
  for (const some of chunks(files))
    db.run(sql`UPDATE playlist_items
      SET song_id = (SELECT song_id FROM song_files WHERE track_id = playlist_items.track_id)
      WHERE song_id IS NULL AND track_id IN (${sql.join(
        some.map((id) => sql`${id}`),
        sql`, `,
      )})`);
  const groups = new Map<string, { link: SongLink; ids: number[] }>();
  for (const item of items) {
    if (item.trackId !== null) continue;
    const link = itemCandidate(item);
    if (link === null) continue;
    const group = groups.get(link.group);
    if (group === undefined) groups.set(link.group, { link, ids: [item.id] });
    else group.ids.push(item.id);
  }
  const linking = [...groups.values()];
  const merged = linkToSongs(
    db,
    linking.map(({ link }) => link),
    (linked) => {
      const songs = linked.flatMap(({ at, songId }) => linking[at]!.ids.map((id) => [id, songId]));
      db.run(sql`
        WITH linked(id, song_id) AS (
          SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]')
          FROM json_each(${JSON.stringify(songs)}))
        UPDATE playlist_items SET song_id = linked.song_id FROM linked
        WHERE playlist_items.id = linked.id`);
    },
  );
  // Two songs of one playlist that merge leave one entry, and a file just linked plays in its own.
  return { last, changed: merged || unlinked.length > 0 };
};

/**
 * Links every playlist item without a song (a run of `ITEMS_AT_ONCE` a step, each run in one
 * transaction), and does nothing more once each has one (an indexed read). Bounded: one link
 * per file, video or listed song in a run. A sync runs it after its pull, and each start once the
 * first screen settled: never in the Library's opening, which Home's first frame waits for (a
 * backlog of 14,684 entries held it for 22 s). An entry without its song yet lists and plays as
 * any other. Returns whether what a playlist lists may have changed.
 */
export function* linkPlaylistItemSongsSteps(db: LibraryDatabase): Generator<void, boolean> {
  if (!itemSongsReady(db)) return false;
  let changed = false;
  for (let after = 0; ;) {
    yield;
    const from = after;
    const run = db.transaction((tx) => linkRun(tx, from));
    if (run === null) return changed;
    changed ||= run.changed;
    after = run.last;
  }
}

/** `linkPlaylistItemSongsSteps` at once, in the caller's transaction: the upgrade's step. */
export const linkPlaylistItemSongs = (db: LibraryDatabase): void => {
  if (!itemSongsReady(db)) return;
  for (let run = linkRun(db, 0); run !== null; run = linkRun(db, run.last));
};

/** The songs of the items [itemIds]: read before a write that can move them. */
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
