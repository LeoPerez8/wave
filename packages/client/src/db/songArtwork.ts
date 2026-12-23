import {
  albumKey,
  hasCoverVideoId,
  readSnapshotSongVideoId,
  songAliases,
  UNKNOWN_ALBUM,
} from "@wave/core";
import { sql } from "drizzle-orm";
import { artworkUri } from "../artworkUri.ts";
import { playlistItems, videoIdIn } from "./schema.ts";
import type { LibraryDatabase } from "./database.ts";

interface CoverRequest {
  readonly isAlbum?: boolean | undefined;
  readonly title: string;
  readonly artist: string;
  readonly album?: string | null | undefined;
  readonly videoId?: string | null | undefined;
  readonly artworkUrl?: string | null | undefined;
}

interface CoverRow {
  readonly eligible: number;
  readonly videoId: string | null;
  readonly artworkUrl: string | null;
}

/** Resolve a visible cover from the linked song, its earlier plays, then its album.
 * Only the song itself can supply a video id. An album match may cross editions.
 */
export function songArtwork(db: LibraryDatabase, input: CoverRequest) {
  const { title, artist, videoId } = input;
  const album = input.album ?? (input.isAlbum ? title : null);
  const id = readSnapshotSongVideoId(videoId ?? "");
  const video = hasCoverVideoId(videoId) ? videoId : null;
  const key = album && album !== UNKNOWN_ALBUM && artist ? albumKey(album, artist) : null;
  const aliases =
    input.isAlbum || id
      ? []
      : songAliases({
          title,
          artist,
          album: album ?? null,
          durationMs: null,
          videoIds: video ? [video] : [],
        });
  const byUrl =
    !id && aliases.length === 0 && !key && input.artworkUrl
      ? sql`UNION SELECT id FROM songs WHERE artwork_url = ${input.artworkUrl}`
      : sql.empty();
  const row = db.get<CoverRow>(sql`
    WITH direct(id) AS (
      SELECT ${id} WHERE ${id} IS NOT NULL
      UNION SELECT song_id FROM song_aliases WHERE alias IN (SELECT value FROM json_each(${JSON.stringify(aliases)}))
      ${byUrl}
    ), candidates(id, own) AS (
      SELECT id, 1 FROM direct
      UNION ALL SELECT id, 0 FROM songs WHERE album_key = ${key} AND id NOT IN (SELECT id FROM direct)
    ), covers AS (
      SELECT own, a.path,
        coalesce(nullif(s.artwork_url, ''), (
          SELECT coalesce(nullif(json_extract(p.streamed_song, '$.artworkUrl'), ''), nullif(json_extract(p.snapshot, '$.artworkUrl'), ''))
          FROM play_events p WHERE p.song_id = s.id AND
            (json_extract(p.streamed_song, '$.artworkUrl') <> '' OR json_extract(p.snapshot, '$.artworkUrl') <> '')
          ORDER BY p.started_at DESC LIMIT 1
        )) AS url,
        CASE WHEN own THEN (SELECT substr(alias, 3) FROM song_aliases
          WHERE song_id = s.id AND alias >= 'v:' AND alias < 'v;' LIMIT 1) END AS video,
        (EXISTS (SELECT 1 FROM song_totals WHERE song_id = s.id AND counted_plays > 0)
          OR EXISTS (SELECT 1 FROM song_files WHERE song_id = s.id)
          OR EXISTS (SELECT 1 FROM song_stars WHERE song_id = s.id AND deleted = 0)
          OR EXISTS (SELECT 1 FROM playlist_items WHERE song_id = s.id AND deleted = 0)) AS eligible
      FROM candidates JOIN songs s ON candidates.id = s.id LEFT JOIN artwork a ON a.hash = s.artwork_hash
    )
    SELECT max(CASE WHEN own OR ${input.isAlbum ? 1 : 0} THEN eligible ELSE 0 END)
        OR EXISTS (SELECT 1 FROM playlist_items WHERE yt_song IS NOT NULL AND deleted = 0
          AND ${videoIdIn(playlistItems.ytSong)} = ${video}) AS eligible,
      max(video) AS videoId,
      (SELECT coalesce(path, url) FROM covers WHERE path IS NOT NULL OR url IS NOT NULL
        ORDER BY own DESC, path IS NOT NULL DESC LIMIT 1) AS artworkUrl
    FROM covers`)!;
  return {
    eligible: row.eligible === 1,
    videoId: video ?? row.videoId,
    artworkUrl: artworkUri(row.artworkUrl, "original") ?? null,
  };
}
