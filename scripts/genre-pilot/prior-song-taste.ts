import type { DatabaseSync } from "node:sqlite";
import { tasteProfile, tasteWeight, type TasteHistory } from "../../packages/core/src/index.ts";

/** One frozen, song-only estimate. Keep all history in memory and discard ambiguous bindings. */
export function priorSongTaste(db: DatabaseSync, cutoff: number) {
  const plays = db
    .prepare(
      `
 SELECT coalesce(p.video_id,t.video_id) AS trackId,p.started_at AS startedAt,
 p.listened_ms AS listenedMs,p.end_reason AS endReason,
 p.context_type AS kind,p.context_id AS id
 FROM play_events p LEFT JOIN tracks t ON p.track_id=t.id
 WHERE p.ongoing=0 AND p.started_at<? AND p.started_at+p.listened_ms<?
 AND coalesce(p.video_id,t.video_id)<>''
 AND (p.video_id IS NULL OR t.video_id IS NULL OR p.video_id=t.video_id)
 `,
    )
    .all(cutoff, cutoff)
    .map((p) => ({
      trackId: String(p.trackId),
      startedAt: Number(p.startedAt),
      listenedMs: Number(p.listenedMs),
      endReason: p.endReason as TasteHistory["plays"][number]["endReason"],
      context: p.kind ? { kind: String(p.kind), id: p.id ? String(p.id) : null } : null,
    }));
  const favorites = db
    .prepare(
      `
 SELECT t.video_id AS trackId,f.changed_at AS changedAt
 FROM favorites f JOIN tracks t ON f.track_id=t.id
 WHERE f.deleted=0 AND t.video_id<>'' AND f.changed_at<?
 `,
    )
    .all(cutoff)
    .map((f) => ({ trackId: String(f.trackId), changedAt: Number(f.changedAt) }));
  const song = (trackId: string) => ({ trackId, artists: [], genre: null, style: null });
  const profile = tasteProfile({ plays, favorites, downloads: [] }, song, cutoff);
  // The song factor ranges from 1/4 to 4. Normalize its logarithm to [0, 1].
  return new Map(
    [...profile.songs.keys()].map((video) => [
      video,
      0.5 + Math.log2(tasteWeight(profile, song(video))) / 4,
    ]),
  );
}
