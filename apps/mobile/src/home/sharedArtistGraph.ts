/** Shared version lifetime for every graph consumer, independent of React/native modules. */
import { RECOMMENDATION_SNAPSHOT, type SnapshotVersions } from "@wave/core";
import * as Effect from "effect/Effect";
import { snapshotRead } from "../lib/snapshotRead.ts";
import {
  createKeptArtistGraph,
  type ArtistGraphCatalogSong,
  type ArtistGraphReads,
} from "./artistGraph.ts";
import type { Turn } from "../lib/stepped.ts";
import { asBackgroundReads } from "../library/backgroundReads.ts";

/**
 * The artist graph, read as the recommendation snapshot's graph part: kept
 * until a source it's derived from is written (`versions`, Core's
 * `snapshotAsk`), never rebuilt while it's built. The next read takes in
 * only what was written since (`createKeptArtistGraph`, #1587). Derived from [catalog]
 * when given (the snapshot's catalog part), else from the catalog's pages;
 * `derived` also gives the catalog it was derived from, so a snapshot can
 * take both from one read.
 */
export const shareArtistGraph = <R, C extends ArtistGraphCatalogSong = never, RC = never>(
  store: Effect.Effect<ArtistGraphReads, never, R>,
  start: Effect.Effect<void>,
  between: Turn,
  {
    catalog,
    versions = () => ({}),
  }: {
    readonly catalog?: Effect.Effect<readonly C[], unknown, RC>;
    readonly versions?: () => SnapshotVersions;
  } = {},
) => {
  const kept = createKeptArtistGraph();
  const part = snapshotRead(
    // The graph is a background job's: its reads wait out a menu press (#1652).
    asBackgroundReads(
      Effect.gen(function* () {
        const entries = catalog === undefined ? undefined : yield* catalog;
        yield* start;
        // The versions as this read starts: it takes in at least what they count.
        const at = versions();
        return { graph: yield* kept.read(yield* store, between, entries, at), catalog: entries };
      }),
    ),
    { part: RECOMMENDATION_SNAPSHOT.graph, versions },
  );
  return {
    /** The graph. */
    get: Effect.map(part.get, ({ graph }) => graph),
    peek: () => part.peek()?.graph ?? null,
    /** The graph with the catalog it was derived from (undefined when read from the pages). */
    derived: part.get,
    dispose: part.dispose,
  };
};
