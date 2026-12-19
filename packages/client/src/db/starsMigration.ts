/**
 * Migration `0088_song_stars` (#2474): favorites star songs (`stars.ts`). It makes
 * `song_stars`, turns `favorites` into the view of starred songs' Library files, and its step
 * (`buildSongStars`) converts every favorite and favorite without a file into its song's star,
 * once per song (`addStar`): each row is one indexed lookup or one linking.
 * Self-contained, so it renumbers with a rename of its tag.
 */
import {
  joinArtists,
  parseTrackId,
  readPlaylistEntrySong,
  recordingKeyAlias,
  videoAlias,
  type SongStar,
} from "@wave/core";
import { sql } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import { linkFileSongs, linkToSong, snapshotCandidate, streamCandidate } from "./songs.ts";
import { addStar } from "./stars.ts";

export const mSongStars = `
CREATE TABLE \`song_stars\` (
	\`song_id\` integer PRIMARY KEY NOT NULL,
	\`added_at\` integer NOT NULL,
	\`changed_at\` integer NOT NULL,
	\`phone_id\` text NOT NULL,
	\`deleted\` integer DEFAULT false NOT NULL,
	\`pushed\` integer DEFAULT false NOT NULL,
	\`sync_id\` text
);
--> statement-breakpoint
CREATE INDEX \`song_stars_added_at_idx\` ON \`song_stars\` (\`added_at\`);
--> statement-breakpoint
CREATE INDEX \`song_stars_changed_at_idx\` ON \`song_stars\` (\`changed_at\`);
--> statement-breakpoint
CREATE INDEX \`song_stars_pushed_idx\` ON \`song_stars\` (\`pushed\`);
--> statement-breakpoint
CREATE INDEX \`song_stars_sync_id_idx\` ON \`song_stars\` (\`sync_id\`);
--> statement-breakpoint
ALTER TABLE \`favorites\` RENAME TO \`star_migration_files\`;
--> statement-breakpoint
ALTER TABLE \`favorites_without_file\` RENAME TO \`star_migration_kept\`;
--> statement-breakpoint
CREATE VIEW \`favorites\` AS
SELECT f.track_id AS track_id, s.song_id AS song_id, s.added_at AS added_at,
  s.changed_at AS changed_at, s.phone_id AS phone_id, s.deleted AS deleted, s.pushed AS pushed
FROM song_stars AS s
JOIN song_files AS f ON f.song_id = s.song_id
JOIN tracks AS t ON t.id = f.track_id;
`;

interface OldStar {
  readonly addedAt: number;
  readonly changedAt: number;
  readonly phoneId: string;
  readonly deleted: number;
  readonly pushed: number;
}

const starOf = (row: OldStar, syncId: string | null): SongStar => ({
  addedAt: row.addedAt,
  changedAt: row.changedAt,
  phoneId: row.phoneId,
  deleted: row.deleted !== 0,
  pushed: row.pushed !== 0,
  syncId,
});

const aliasSong = (db: LibraryDatabase, alias: string): number | null =>
  db.all<{ songId: number }>(
    sql`SELECT song_id AS "songId" FROM song_aliases WHERE alias = ${alias} ORDER BY song_id LIMIT 1`,
  )[0]?.songId ?? null;

const fileSong = (db: LibraryDatabase, trackId: number): number | null =>
  db.all<{ songId: number }>(
    sql`SELECT song_id AS "songId" FROM song_files WHERE track_id = ${trackId}`,
  )[0]?.songId ?? null;

/** The song a favorite without a file kept under [id] with [stored] is, linked if none is yet. */
const keptSong = (db: LibraryDatabase, id: string, stored: string): number | null => {
  const ref = parseTrackId(id);
  const found =
    ref?.kind === "yt"
      ? aliasSong(db, videoAlias(ref.videoId))
      : aliasSong(db, recordingKeyAlias(id));
  if (found !== null) return found;
  const song = readPlaylistEntrySong(stored);
  if (song === null) return null;
  const recordingKey = ref?.kind === "yt" ? null : id;
  const link =
    song.source === "stream"
      ? streamCandidate(song.song, recordingKey)
      : snapshotCandidate({
          recordingKey,
          title: song.song.title,
          artist: joinArtists(song.song.artists),
          album: song.song.album,
          durationMs: song.song.durationMs,
          artworkUrl: song.song.artworkUrl,
        });
  const linked = linkToSong(
    db,
    ref?.kind === "yt" && song.source !== "stream"
      ? { ...link.candidate, videoIds: [ref.videoId] }
      : link.candidate,
    link.credit,
  );
  return linked.songId;
};

/**
 * Gives the song [songId] an old favorite's [star] (`addStar`). Favorites listed a song as
 * starred while any of its favorites was, so a tombstone never unstars a song another of its
 * favorites starred, however much newer: it merges as older than the live star.
 */
const addOldStar = (db: LibraryDatabase, songId: number, star: SongStar): void => {
  const held = db.all<{ changedAt: number }>(
    sql`SELECT changed_at AS "changedAt" FROM song_stars WHERE song_id = ${songId} AND NOT deleted`,
  )[0];
  addStar(
    db,
    songId,
    star.deleted && held !== undefined
      ? { ...star, changedAt: Math.min(star.changedAt, held.changedAt - 1) }
      : star,
  );
};

/**
 * The step of `0088_song_stars`: each favorite (by its file's song) and favorite without a file
 * (by its video, else its recording key, else its song linked as a stream or a play's is)
 * becomes its song's star; a song starred more than once keeps one star (`addStar`), starred
 * when any of its favorites was (`addOldStar`): the live ones go first, then the tombstones.
 */
export const buildSongStars = (db: LibraryDatabase): void => {
  const files = db.all<OldStar & { trackId: number; recordingKey: string | null }>(
    sql`SELECT f.track_id AS "trackId", t.recording_key AS "recordingKey", f.added_at AS "addedAt",
        f.changed_at AS "changedAt", f.phone_id AS "phoneId", f.deleted AS "deleted",
        f.pushed AS "pushed"
      FROM star_migration_files AS f JOIN tracks AS t ON t.id = f.track_id
      ORDER BY f.deleted, f.track_id`,
  );
  const kept = db.all<OldStar & { id: string; song: string }>(
    sql`SELECT favorite_id AS "id", song AS "song", added_at AS "addedAt",
        changed_at AS "changedAt", phone_id AS "phoneId", deleted AS "deleted", pushed AS "pushed"
      FROM star_migration_kept ORDER BY deleted, added_at, favorite_id`,
  );
  for (const deleted of [0, 1]) {
    for (const row of files) {
      if (row.deleted !== deleted) continue;
      if (fileSong(db, row.trackId) === null) linkFileSongs(db, [row.trackId]);
      const songId = fileSong(db, row.trackId);
      if (songId !== null) addOldStar(db, songId, starOf(row, row.recordingKey));
    }
    // Linking may merge songs; their stars merge with them (`mergeStars`).
    for (const row of kept) {
      if (row.deleted !== deleted) continue;
      const songId = keptSong(db, row.id, row.song);
      if (songId !== null) addOldStar(db, songId, starOf(row, row.id));
    }
  }
  db.run(sql`DROP TABLE star_migration_files`);
  db.run(sql`DROP TABLE star_migration_kept`);
};
