/**
 * What a Track is as it leaves the Library (Core's `LeavingSong`): the one
 * read every way a song leaves goes through, so a playlist entry kept here
 * (`keepPlaylistEntries`), one sent up for another phone (`selectUnpushed`)
 * and the song Now Playing streams on (Core's `streamedAfterDelete`) agree.
 * Kept free of Expo so the store tests run it against a real SQLite.
 */
import type { LeavingSong, VideoType } from "@wave/core";
import { eq, inArray, sql } from "drizzle-orm";

import { chunks } from "./chunks.ts";
import { readCredits } from "./credits.ts";
import type { LibraryDatabase } from "./database.ts";
import * as schema from "./schema.ts";

/** The Track's columns (its album joined) that `leavingSong` reads. */
export const leavingSongColumns = {
  videoId: schema.tracks.videoId,
  title: schema.tracks.title,
  artist: schema.tracks.artistCredit,
  artists: schema.tracks.artistCredits,
  album: schema.albums.title,
  durationMs: schema.tracks.durationMs,
  explicit: schema.tracks.explicit,
  videoType: schema.tracks.videoType,
};

/** A row of `leavingSongColumns`; a left join may leave the album, length or flag out. */
export interface LeavingSongRow {
  readonly videoId: string | null;
  readonly title: string;
  readonly artist: string;
  readonly artists: string | null;
  readonly album: string | null;
  readonly durationMs: number | null;
  readonly explicit: string | null;
  /** The Track's `video_type`; absent where a read doesn't take it. */
  readonly videoType?: VideoType | null;
}

/** The song [row] is as it leaves the Library: each of its credits an artist (`readCredits`). */
export const leavingSong = (row: LeavingSongRow): LeavingSong => ({
  videoId: row.videoId,
  title: row.title,
  artist: row.artist,
  artists: readCredits(row.artist, row.artists),
  album: row.album ?? "",
  durationMs: row.durationMs ?? 0,
  explicit: row.explicit === "explicit",
  videoType: row.videoType ?? null,
});

/** Each of the Library songs [ids] as it would leave the Library, by id; those that are there. */
export const selectLeavingSongs = (
  db: LibraryDatabase,
  ids: readonly number[],
): Map<number, LeavingSong> =>
  new Map(
    chunks([...new Set(ids)])
      .flatMap((some) =>
        db
          .select({ id: schema.tracks.id, ...leavingSongColumns })
          .from(schema.tracks)
          .innerJoin(schema.albums, eq(schema.tracks.albumId, schema.albums.id))
          .where(inArray(schema.tracks.id, some))
          .all(),
      )
      .map((row) => [row.id, leavingSong(row)]),
  );

/** The Library song [id] as it would leave the Library; null when it isn't there. */
export const selectLeavingSong = (db: LibraryDatabase, id: number): LeavingSong | null =>
  selectLeavingSongs(db, [id]).get(id) ?? null;

/**
 * The Tracks that stay under [keys] (recording keys) once the Tracks in
 * [leavingIds] go, each starred when it holds a live favorite: what a leave
 * weighs to know whether a song, or its star, stays in the Library.
 */
export const stayingTracks = (
  tx: LibraryDatabase,
  keys: readonly string[],
  leavingIds: ReadonlySet<number>,
): { trackId: number; recordingKey: string; starred: boolean }[] => {
  const { tracks, favorites } = schema;
  return chunks(keys).flatMap((some) =>
    tx
      .select({
        trackId: tracks.id,
        recordingKey: sql<string>`${tracks.recordingKey}`,
        starred: sql<number | null>`${favorites.deleted} = 0`,
      })
      .from(tracks)
      .leftJoin(favorites, eq(favorites.trackId, tracks.id))
      .where(inArray(tracks.recordingKey, some))
      .all()
      .filter((track) => !leavingIds.has(track.trackId))
      .map((track) => ({ ...track, starred: track.starred === 1 })),
  );
};
