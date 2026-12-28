// Freeze the entry payload in SQLite. An append can copy both sides without decoding
// every existing stream. Decode the stored text with Core only when reading history.
// This projection is also used by migration 0115, so keep it compatible with that schema.
const snapshotRows = (
  legacy: boolean,
) => `SELECT p.id AS playlist_id, p.sync_id AS playlist_sync_id,
  pi.sync_id AS entry_id,
  row_number() OVER (PARTITION BY p.id ORDER BY pi.order_key, pi.sync_id) - 1 AS position,
  CASE WHEN pi.track_id IS NULL THEN json_object('id', pi.sync_id, 'entryText', pi.yt_song)
  ELSE json_object(
    'id', pi.sync_id, 'songKey', coalesce(t.recording_key, CAST(pi.track_id AS TEXT)),
    'title', t.title, 'artists', json_array(t.artist_credit), 'album', al.title,
    'artworkUri', NULL, 'source', 'library'
  ) END AS song_json
FROM playlists p
JOIN playlist_items pi ON pi.playlist_id = p.id
LEFT JOIN tracks t ON t.id = pi.track_id
LEFT JOIN albums al ON al.id = t.album_id
WHERE ${legacy ? "EXISTS (SELECT 1 FROM playlist_timeline_actions a WHERE a.id = 'legacy:' || pi.sync_id AND a.playlist_id = p.id AND a.kind = 'legacy')" : "p.deleted = 0 AND pi.deleted = 0"} AND (t.id IS NOT NULL OR json_valid(pi.yt_song))`;

export const timelineSnapshotRows = snapshotRows(false);
export const legacySnapshotRows = snapshotRows(true);
