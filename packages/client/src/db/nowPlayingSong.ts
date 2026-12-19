/** One targeted statement supplies identity, file and both kinds of star. */
import { recordingMatches, parseTrackId } from "@wave/core";
import { eq, sql } from "drizzle-orm";
import type { PlayingSongAnswer, PlayingSongTarget } from "../types.ts";
import type { LibraryDatabase } from "./database.ts";
import type { SongRow } from "../types.ts";
import { matchingSongWhere } from "./matchingSong.ts";
import { albums, artists, artwork, favorites, tracks } from "./schema.ts";
import { BY_TITLE, songColumns } from "./tracks.ts";

export const selectNowPlayingSong = (
  db: LibraryDatabase,
  target: PlayingSongTarget,
): PlayingSongAnswer => {
  const ref = parseTrackId(target.trackId);
  const where =
    ref?.kind === "library"
      ? eq(tracks.id, ref.id)
      : target.song === null
        ? sql`0`
        : matchingSongWhere(target.song);
  const rows = db
    .select({
      ...songColumns,
      favorite:
        sql<boolean>`EXISTS(SELECT 1 FROM ${favorites} WHERE ${favorites.trackId} = ${tracks.id} AND ${favorites.deleted} = 0)`.mapWith(
          Boolean,
        ),
      favoriteWithoutFile:
        // A streamed song's own song (its video) is starred.
        sql<boolean>`EXISTS(SELECT 1 FROM song_aliases AS a JOIN song_stars AS s ON s.song_id = a.song_id
          WHERE a.alias = ${ref?.kind === "yt" ? `v:${ref.videoId}` : ""} AND NOT s.deleted)`.mapWith(
          Boolean,
        ),
    })
    // Keep a row even without a matching song: a streamed song can be starred without a file.
    .from(sql`(SELECT 1) AS requested_song`)
    .leftJoin(tracks, where)
    .leftJoin(artists, eq(tracks.artistId, artists.id))
    .leftJoin(albums, eq(tracks.albumId, albums.id))
    .leftJoin(artwork, eq(tracks.artworkHash, artwork.hash))
    .orderBy(...BY_TITLE)
    .all();
  const candidates = rows.filter(
    (
      row,
    ): row is SongRow & {
      albumless: "song" | "video" | null;
      releaseDate: string | null;
      artistIds: number[];
      favorite: boolean;
      favoriteWithoutFile: boolean;
    } => row.id !== null,
  );
  const match =
    ref?.kind === "library"
      ? candidates[0]
      : target.song === null
        ? undefined
        : candidates.find((candidate) => recordingMatches(candidate, target.song!));
  if (match === undefined)
    return {
      track: null,
      favorite: false,
      favoriteWithoutFile: rows[0]?.favoriteWithoutFile ?? false,
    };
  const { favorite, favoriteWithoutFile, ...track } = match;
  return { track, favorite, favoriteWithoutFile };
};
