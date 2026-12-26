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
 * discovery, or one taken back since, isn't counted. [chosen] says when the plays started that
 * opened a Magic Queue the listener started from their song.
 */
export const discoveryAfter = (
  db: LibraryDatabase,
  { trackId, startedAt }: Pick<MagicDiscovery, "trackId" | "startedAt">,
  chosen: ReadonlySet<number>,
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
      EXISTS (SELECT 1 FROM playlist_items i JOIN playlists p ON p.id = i.playlist_id
        WHERE i.song_id = ${song.id} AND NOT i.deleted AND i.removed_at IS NULL
          AND i.added_at > ${startedAt} AND i.added_at <= ${until}
          -- In a shared playlist, only an entry known to be the listener's: any other may be a member's.
          AND (i.added_by IS NULL OR NOT EXISTS (SELECT 1 FROM collaborations c
            WHERE c.playlist_sync_id = p.sync_id
              AND NOT (c.owned AND c.owner_account_id IS i.added_by)))) AS playlist,
      EXISTS (SELECT 1 FROM song_files f JOIN tracks t ON t.id = f.track_id
        WHERE f.song_id = ${song.id}
          AND t.added_at > ${startedAt} AND t.added_at <= ${until}) AS download,
      EXISTS (SELECT 1 FROM dislikes
        WHERE song_key IN (SELECT value FROM json_each(${JSON.stringify([...trackIds])}))
          AND NOT deleted AND disliked_at > ${startedAt} AND disliked_at <= ${until}) AS disliked`);
  const again = db
    .all<{ kind: string | null; id: string | null; at: number }>(
      sql`SELECT context_type AS kind, context_id AS id, started_at AS at FROM play_events
        WHERE song_id = ${song.id} AND started_at > ${startedAt} AND started_at <= ${until}
          AND counted = 1 AND NOT removed`,
    )
    .some(
      ({ kind, id, at }) =>
        chosen.has(at) || playedByChoice(kind === null ? null : { kind, id }, trackIds),
    );
  return {
    again,
    favorite: marks!.favorite === 1,
    playlist: marks!.playlist === 1,
    download: marks!.download === 1,
    disliked: marks!.disliked === 1,
  };
};
