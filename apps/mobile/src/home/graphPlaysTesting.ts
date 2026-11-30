/** Test stores' plays as the kept artist graph reads them (`graphPlaysAfter`, #1587). */
import type { GraphPlay, GraphPlayCursor, GraphPlaysAfter } from "@wave/client/db/artistGraph";

/**
 * `graphPlaysAfter` over [plays] (in time order), all settled: each play its own
 * Library song (a streamed one names its artists as JSON), ids from 1.
 */
export const graphPlaysAfterOf =
  (plays: readonly GraphPlay[]) =>
  ([at, after]: GraphPlayCursor): GraphPlaysAfter => {
    const rows = plays
      .map((play, i) => ({
        id: i + 1,
        startedAt: play.startedAt,
        listenedMs: play.listenedMs,
        endReason: play.endReason,
        trackId: play.streamed === true ? null : i + 1,
        streamedArtists: play.streamed === true ? JSON.stringify(play.artists) : null,
      }))
      .filter((row) => row.startedAt > at || (row.startedAt === at && row.id > after));
    const last = rows.at(-1);
    return {
      rows,
      settled: rows.length,
      artists: new Map(rows.map((row) => [row.id, plays[row.id - 1]!.artists])),
      next: last === undefined ? [at, after] : [last.startedAt, last.id],
      sealBefore: "",
      sealAfter: "",
    };
  };
