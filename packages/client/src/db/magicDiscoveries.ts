/** What the listener did with a song a Magic Queue introduced, for the app log (Core's `magicDiscoveryLine`). */
import {
  MAGIC_DISCOVERY_MS,
  playedByChoice,
  type MagicDiscovery,
  type MagicDiscoveryAfter,
} from "@wave/core";
import { sql } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import { songsOfTrack } from "./playHistory.ts";

/**
 * What came of the song [found] within `MAGIC_DISCOVERY_MS` of it, however late it's read; null
 * when the Library no longer knows the song. A star, a playlist entry or a file from before the
 * discovery, or one taken back since, isn't counted.
 */
export const discoveryAfter = (
  db: LibraryDatabase,
  { trackId, startedAt }: Pick<MagicDiscovery, "trackId" | "startedAt">,
): MagicDiscoveryAfter | null => {
  const songs = songsOfTrack(trackId);
  if (songs === null) return null;
  const [song] = db.all<{ id: number }>(sql`SELECT song_id AS id FROM (${songs}) LIMIT 1`);
  if (song === undefined) return null;
  const until = startedAt + MAGIC_DISCOVERY_MS;
  // Every id a queue or a dislike may know the song by: its files' and its videos'.
  const trackIds = new Set(
    db
      .all<{ id: string }>(
        sql`SELECT CAST(track_id AS TEXT) AS id FROM song_files WHERE song_id = ${song.id}
          UNION SELECT 'yt:' || substr(alias, 3) FROM song_aliases
          WHERE song_id = ${song.id} AND substr(alias, 1, 2) = 'v:'`,
      )
      .map(({ id }) => id),
  );
  const [marks] = db.all<Record<"favorite" | "playlist" | "download" | "disliked", number>>(sql`
    SELECT
      EXISTS (SELECT 1 FROM song_stars WHERE song_id = ${song.id} AND NOT deleted
        AND added_at > ${startedAt} AND added_at <= ${until}) AS favorite,
      EXISTS (SELECT 1 FROM playlist_items WHERE song_id = ${song.id} AND NOT deleted
        AND removed_at IS NULL AND added_at > ${startedAt} AND added_at <= ${until}) AS playlist,
      EXISTS (SELECT 1 FROM song_files f JOIN tracks t ON t.id = f.track_id
        WHERE f.song_id = ${song.id}
          AND t.added_at > ${startedAt} AND t.added_at <= ${until}) AS download,
      EXISTS (SELECT 1 FROM dislikes
        WHERE song_key IN (SELECT value FROM json_each(${JSON.stringify([...trackIds])}))
          AND NOT deleted AND disliked_at > ${startedAt} AND disliked_at <= ${until}) AS disliked`);
  const again = db
    .all<{ kind: string | null; id: string | null; opened: number }>(
      sql`SELECT p.context_type AS kind, p.context_id AS id, NOT EXISTS (
          SELECT 1 FROM play_events q WHERE q.context_type = p.context_type
            AND q.context_id = p.context_id AND q.started_at < p.started_at) AS opened
        FROM play_events p
        WHERE p.song_id = ${song.id} AND p.started_at > ${startedAt} AND p.started_at <= ${until}
          AND p.counted = 1 AND NOT p.removed`,
    )
    .some(({ kind, id, opened }) =>
      playedByChoice(kind === null ? null : { kind, id }, { trackIds, opened: opened === 1 }),
    );
  return {
    again,
    favorite: marks!.favorite === 1,
    playlist: marks!.playlist === 1,
    download: marks!.download === 1,
    disliked: marks!.disliked === 1,
  };
};
