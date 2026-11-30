/** The graph's database adapter; every read and CPU slice yields through the supplied scheduler. */
import {
  createArtistGraphBuild,
  creditSplitterSteps,
  type ArtistGraph,
  type ArtistGraphCatalogEntry,
  type ArtistGraphPlay,
  type SnapshotSource,
  type SnapshotVersions,
} from "@wave/core";
import type { GraphPlayCursor, GraphPlaysAfter } from "@wave/client/db/artistGraph";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import type { LibraryStore, LibraryStoreError } from "@/library/LibraryStore";

import { readCatalogInputs } from "./catalogInputs.ts";
import { type BackgroundWorkName, runSteps, type Turn } from "../lib/stepped.ts";

export type ArtistGraphReads = Pick<
  LibraryStore["Service"],
  "graphRadioPage" | "graphCatalogPage" | "ytArtistSimilar" | "graphPlaysAfter" | "mixCreditNames"
>;

/** A catalog song as the graph takes it in from the snapshot's catalog: its credits, its radios, its id. */
export type ArtistGraphCatalogSong = ArtistGraphCatalogEntry & {
  readonly song: { readonly videoId: string };
};

const FIRST_PLAY: GraphPlayCursor = [-Number.MAX_VALUE, 0];

/** What a kept graph took in: the build, and where each of its sources was read up to. */
interface KeptGraph {
  readonly build: ReturnType<typeof createArtistGraphBuild>;
  /** The sources' versions when it was last read. */
  versions: SnapshotVersions | null;
  /** The catalog it took in last, when it was handed one. */
  catalog: readonly ArtistGraphCatalogSong[] | null;
  /** The plays taken in for good: up to this one, sealed as `seal` says. */
  cursor: GraphPlayCursor;
  seal: string | null;
  /** Streamed credits split as Stats splits them (`streamedCredits`), once a streamed play needs it. */
  split: ((credit: readonly string[]) => string[]) | null;
  /** Each streamed credit list as read (JSON), worked out once. */
  streamed: Map<string, readonly string[]>;
}

const keptGraph = (): KeptGraph => ({
  build: createArtistGraphBuild(),
  versions: null,
  catalog: null,
  cursor: FIRST_PLAY,
  seal: null,
  split: null,
  streamed: new Map(),
});

const startPlays = (kept: KeptGraph): void => {
  kept.build.resetPlays();
  kept.cursor = FIRST_PLAY;
  kept.seal = null;
  kept.split = null;
  kept.streamed = new Map();
};

/**
 * The artist graph from [store]'s sources, kept between reads (#1587): the
 * first read takes in every source whole; a later one, told by the sources'
 * versions what was written since, takes in only that. The plays after the
 * last ones taken in (the ones still going on come out again at the next
 * read), the catalog's changed songs, the pages again. A change to the
 * Library's songs, or to plays already taken in (a removal, an attachment, a
 * play written back in time: their seal no longer matches), takes every play
 * in again. A read that doesn't end leaves nothing kept.
 */
export const createKeptArtistGraph = () => {
  let kept: KeptGraph | null = null;
  const reading = Semaphore.makeUnsafe(1);
  return {
    /**
     * The graph as [store]'s sources have it now, the sources at [versions]
     * or later. Given the [catalog] already read (the recommendation
     * snapshot's), it doesn't read the catalog's pages again.
     */
    read: (
      store: ArtistGraphReads,
      between: Turn = Effect.void,
      catalog?: readonly ArtistGraphCatalogSong[],
      versions?: SnapshotVersions,
    ): Effect.Effect<ArtistGraph, LibraryStoreError, BackgroundWorkName> =>
      Semaphore.withPermit(
        reading,
        Effect.suspend(() => {
          const from = kept;
          kept = null;
          return Effect.gen(function* () {
            const graph = from ?? keptGraph();
            const { build } = graph;
            const first = graph.versions === null || versions === undefined;
            const written = (source: SnapshotSource) =>
              first || (graph.versions![source] ?? 0) !== (versions![source] ?? 0);
            if (catalog !== undefined) {
              if (catalog !== graph.catalog)
                yield* runSteps(
                  build.syncCatalog(catalog, (entry) => entry.song.videoId),
                  between,
                );
              graph.catalog = catalog;
            } else if (written("catalog")) {
              const entries = yield* readCatalogInputs(
                store.graphCatalogPage,
                store.graphRadioPage,
                between,
                (entry) => entry.videoId,
              );
              yield* runSteps(
                build.syncCatalog(entries, (entry) => entry.videoId),
                between,
              );
              graph.catalog = null;
            }
            if (written("similar")) {
              // Each source whole, one read off the JS thread, whatever the Library's size (#1351).
              yield* between;
              const similar = yield* store.ytArtistSimilar;
              build.resetPages();
              yield* between;
              yield* runSteps(build.pages(similar), between);
            }
            if (!first && written("tracks")) startPlays(graph);
            if (written("tracks") || written("plays")) {
              yield* between;
              let plays = yield* store.graphPlaysAfter(graph.cursor);
              if (graph.seal !== null && plays.sealBefore !== graph.seal) {
                startPlays(graph);
                yield* between;
                plays = yield* store.graphPlaysAfter(graph.cursor);
              }
              yield* takePlays(store, between, graph, plays);
            }
            graph.versions = versions ?? null;
            kept = graph;
            return build.graph();
          });
        }),
      ),
  };
};

/** [plays] into [graph]: those settled for good, then the ones still going on. */
const takePlays = (
  store: ArtistGraphReads,
  between: Turn,
  graph: KeptGraph,
  plays: GraphPlaysAfter,
) =>
  Effect.gen(function* () {
    // Streamed credits split with the Library's credits, read only when a streamed play needs them.
    // Both run in steps: a big Library's credits and plays never take one task (#1487).
    if (graph.split === null && plays.rows.some((row) => row.trackId === null)) {
      yield* between;
      const credits = yield* store.mixCreditNames;
      graph.split = yield* runSteps(creditSplitterSteps(credits), between);
    }
    const split = graph.split;
    const streamedArtists = (raw: string): readonly string[] => {
      let artists = graph.streamed.get(raw);
      if (artists === undefined) {
        const named = (JSON.parse(raw) as unknown[]).filter(
          (name): name is string => typeof name === "string",
        );
        artists = split === null ? named : [...new Set(split(named))];
        graph.streamed.set(raw, artists);
      }
      return artists;
    };
    const asPlays = (from: number, to: number) =>
      (function* (): Generator<ArtistGraphPlay> {
        for (let i = from; i < to; i++) {
          const row = plays.rows[i]!;
          yield {
            startedAt: row.startedAt,
            listenedMs: row.listenedMs,
            endReason: row.endReason,
            artists:
              row.trackId === null
                ? streamedArtists(row.streamedArtists!)
                : plays.artists.get(row.trackId)!,
          };
        }
      })();
    yield* between;
    yield* runSteps(graph.build.plays(asPlays(0, plays.settled)), between);
    yield* runSteps(graph.build.tentativePlays(asPlays(plays.settled, plays.rows.length)), between);
    graph.cursor = plays.next;
    graph.seal = plays.sealAfter;
  });

/**
 * The graph from [store]'s sources, each read whole. Given the [catalog] already read (the
 * recommendation snapshot's), it doesn't read the catalog's pages again.
 */
export const readArtistGraph = (
  store: ArtistGraphReads,
  between: Turn = Effect.void,
  catalog?: readonly ArtistGraphCatalogSong[],
): Effect.Effect<ArtistGraph, LibraryStoreError, BackgroundWorkName> =>
  createKeptArtistGraph().read(store, between, catalog);
