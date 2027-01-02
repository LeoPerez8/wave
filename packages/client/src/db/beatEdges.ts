/** Smart Crossfade only. No file paths or measurements leave this Library. */
import { and, eq, sql, type SQL } from "drizzle-orm";
import type { LibraryDatabase } from "./database.ts";
import { beatEdges as edges, tracks } from "./schema.ts";

export function beatSource(db: LibraryDatabase, path: string, tail: boolean, method: number) {
  const row = db
    .select({
      trackId: tracks.id,
      sizeBytes: tracks.sizeBytes,
      modifiedAt: tracks.modifiedAt,
      result: edges.result,
    })
    .from(tracks)
    .leftJoin(
      edges,
      and(
        eq(edges.trackId, tracks.id),
        eq(edges.tail, tail),
        eq(edges.method, method),
        eq(edges.sizeBytes, tracks.sizeBytes),
        eq(edges.modifiedAt, tracks.modifiedAt),
      ),
    )
    .where(eq(tracks.path, path))
    .get();
  return row && { ...row, path, tail, method };
}

export type BeatSource = NonNullable<ReturnType<typeof beatSource>>;

/**
 * How a window the phone couldn't measure is kept, in an edge's place: the same size, modified
 * time and method say when it's tried again. The number after it is the native build's, which
 * raises it once it can read more files.
 */
const FAILED = '{"failed":';

export const isFailedEdge = (result: string): boolean => result.startsWith(FAILED);

/** An edge's row ([result] its column) that holds a measurement. */
export const measuredEdge = (result: SQL) => sql`${result} NOT LIKE ${`${FAILED}%`}`;

export function keepBeatEdge(db: LibraryDatabase, source: BeatSource, result: string) {
  const { trackId, path, sizeBytes, modifiedAt, method, tail } = source;
  // A scan can replace or remove the file while MediaCodec is still working.
  // Charging and playback can try one window at once: a failure never takes a measurement's place.
  const allowed = isFailedEdge(result)
    ? sql`NOT EXISTS (SELECT 1 FROM beat_edges AS e WHERE e.track_id = tracks.id
      AND e.tail = ${Number(tail)} AND e.method = ${method} AND e.size_bytes = tracks.size_bytes
      AND e.modified_at = tracks.modified_at AND ${measuredEdge(sql`e.result`)})`
    : sql`1`;
  db.run(sql`INSERT OR REPLACE INTO beat_edges(track_id,tail,size_bytes,modified_at,method,result)
    SELECT id, ${Number(tail)}, size_bytes, modified_at, ${method}, ${result}
    FROM tracks WHERE id = ${trackId} AND path = ${path} AND size_bytes = ${sizeBytes}
      AND modified_at = ${modifiedAt} AND ${allowed}`);
}
