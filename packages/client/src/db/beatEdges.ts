/** Smart Crossfade only. No file paths or measurements leave this Library. */
import { and, eq, sql } from "drizzle-orm";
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

export function keepBeatEdge(db: LibraryDatabase, source: BeatSource, result: string) {
  const { trackId, path, sizeBytes, modifiedAt, method, tail } = source;
  // A scan can replace or remove the file while MediaCodec is still working.
  db.run(sql`INSERT OR REPLACE INTO beat_edges(track_id,tail,size_bytes,modified_at,method,result)
    SELECT id, ${Number(tail)}, size_bytes, modified_at, ${method}, ${result}
    FROM tracks WHERE id = ${trackId} AND path = ${path} AND size_bytes = ${sizeBytes}
      AND modified_at = ${modifiedAt}`);
}
