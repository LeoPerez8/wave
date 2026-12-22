/**
 * What Core's taste profile (`tasteProfile`) is derived from: the play
 * history, the favorites, the downloads and the dislikes, as the library database keeps
 * them. Kept free of Expo so the store tests run it in plain Node;
 * `LibraryStore` calls it.
 */
import { ytTrackId, type TasteHistory } from "@wave/core";
import { and, eq, isNotNull, sql } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import { selectDislikes } from "./dislikes.ts";
import * as schema from "./schema.ts";
import { tasteFavoritesWithoutFile, tasteSong, withContext } from "./tastePages.ts";

/**
 * Every play not removed of a song still in the Library (one gone has no artist or
 * genre left to weigh) or streamed (`tasteSong`), every song starred with when its star changed
 * (the favorites without a file after the Library's, by their queue id), and
 * every song downloaded from YouTube Music, dated by its file: when it
 * entered the Library, or the file's own date when that's older (a Library
 * scanned afresh), so editing its tags later doesn't make it new. Every
 * dislike too, by its key.
 */
export const tasteHistory = (db: LibraryDatabase): TasteHistory => {
  const { favorites, tracks } = schema;
  const plays = db
    .all<{
      song: number | null;
      videoId: string | null;
      startedAt: number;
      listenedMs: number;
      endReason: TasteHistory["plays"][number]["endReason"];
      contextKind: string | null;
      contextId: string | null;
    }>(
      sql`SELECT ${tasteSong} AS song, pe.video_id AS "videoId", pe.started_at AS "startedAt",
        pe.listened_ms AS "listenedMs", pe.end_reason AS "endReason",
        pe.context_type AS "contextKind", pe.context_id AS "contextId"
      FROM play_events pe WHERE NOT pe.removed ORDER BY pe.started_at, pe.id`,
    )
    .map(withContext)
    .flatMap(({ song, videoId, ...play }) =>
      song !== null
        ? [{ trackId: String(song), ...play }]
        : videoId !== null
          ? [{ trackId: ytTrackId(videoId), ...play }]
          : [],
    );
  const starred = db
    .select({ trackId: favorites.trackId, changedAt: favorites.changedAt })
    .from(favorites)
    .where(eq(favorites.deleted, false))
    .orderBy(favorites.songId, favorites.trackId)
    .all()
    .map((star) => ({ ...star, trackId: String(star.trackId) }))
    .concat(
      tasteFavoritesWithoutFile(db).map(({ trackId, changedAt }) => ({ trackId, changedAt })),
    );
  const downloads = db
    .select({
      trackId: tracks.id,
      downloadedAt: sql<number>`min(${tracks.addedAt}, ${tracks.modifiedAt})`,
    })
    .from(tracks)
    .where(and(isNotNull(tracks.videoId), isNotNull(tracks.path)))
    .orderBy(tracks.id)
    .all()
    .map((download) => ({ ...download, trackId: String(download.trackId) }));
  const dislikes = selectDislikes(db).map(({ key, dislikedAt }) => ({ trackId: key, dislikedAt }));
  return { plays, favorites: starred, downloads, dislikes };
};
