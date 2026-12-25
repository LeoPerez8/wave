import { type RadioCount, catalogPruneDue, type CatalogPage, type CatalogSong } from "@wave/core";
import { artistGraphSourcesChanged } from "@/home/graphSources";
import {
  mixCatalog,
  graphRadios,
  mixCatalogPage,
  graphRadioPage,
  graphCatalogPage,
  graphSimilarPage,
  graphPlayPage,
  graphPlays,
  graphPlaysAfter,
  mixCatalogOf,
  type GraphPage,
  type GraphPlay,
  type GraphPlayCursor,
} from "@wave/client/db/artistGraph";
import * as Effect from "effect/Effect";
import {
  addCandidates,
  candidateRadioCounts,
  selectCandidateCatalog,
} from "@wave/client/db/candidateCatalog";
import { selectYtArtistSimilar, type YtArtistSimilar } from "@wave/client/db/ytArtists";
import type { LibraryStoreAccess, LibraryStoreError } from "./libraryStoreAccess.ts";

/** The Library store's candidate catalog and the artist graph's sources. */
export interface GraphStore {
  /**
   * Adds what a radio or an artist page brought at [at] to the candidate
   * catalog (Core's `catalogSeen`), and takes out what leaves
   * (`catalogLeaving`). This phone only.
   */
  readonly addCandidates: (page: CatalogPage, at: number) => Effect.Effect<void, LibraryStoreError>;
  readonly graphRadioPage: (
    after: number,
  ) => Effect.Effect<ReturnType<typeof graphRadioPage>, LibraryStoreError>;
  readonly graphCatalogPage: (
    after: number,
  ) => Effect.Effect<ReturnType<typeof graphCatalogPage>, LibraryStoreError>;
  readonly mixCatalogPage: (
    after: number,
  ) => Effect.Effect<ReturnType<typeof mixCatalogPage>, LibraryStoreError>;
  /** The whole candidate catalog, and its radios, each as one page. */
  readonly mixCatalog: Effect.Effect<ReturnType<typeof mixCatalog>, LibraryStoreError>;
  readonly graphRadios: Effect.Effect<ReturnType<typeof graphRadios>, LibraryStoreError>;
  readonly graphSimilarPage: (
    after: string | null,
  ) => Effect.Effect<GraphPage<YtArtistSimilar, string>, LibraryStoreError>;
  readonly graphPlayPage: (
    after: GraphPlayCursor,
  ) => Effect.Effect<GraphPage<GraphPlay, GraphPlayCursor>, LibraryStoreError>;
  /** Every play as the artist graph reads it, in one read (Home's mix build, #1351). */
  readonly graphPlays: Effect.Effect<readonly GraphPlay[], LibraryStoreError>;
  /** The plays after [after] as the kept artist graph takes them in, in one read (#1587). */
  readonly graphPlaysAfter: (
    after: GraphPlayCursor,
  ) => Effect.Effect<ReturnType<typeof graphPlaysAfter>, LibraryStoreError>;
  /** The catalog songs [videoIds] with their radios, as a kept catalog reads them again (#1587). */
  readonly mixCatalogOf: (
    videoIds: readonly string[],
  ) => Effect.Effect<ReturnType<typeof mixCatalogOf>, LibraryStoreError>;
  /** The candidate catalog: every song with the radios that brought it. */
  readonly candidateCatalog: Effect.Effect<readonly CatalogSong[], LibraryStoreError>;
  /** How many radios brought each of [videoIds], grouped in one read (`radioPopularity`, #1582). */
  readonly candidateRadioCounts: (
    videoIds: readonly string[],
  ) => Effect.Effect<readonly RadioCount[], LibraryStoreError>;
  /**
   * Every saved YT Music artist page's artist with who "Fans might also
   * like", in the page's order (the artist graph's similar artists).
   */
  readonly ytArtistSimilar: Effect.Effect<readonly YtArtistSimilar[], LibraryStoreError>;
}

/** The artist graph's and candidate catalog's part of the Library store, over its shared reads and writes. */
export const graphStore = ({ db, attempt, writeAttempt }: LibraryStoreAccess): GraphStore => {
  /** When this session last pruned the candidate catalog (`catalogPruneDue`). */
  let catalogPrunedAt: number | null = null;

  return {
    addCandidates: (page, at) =>
      writeAttempt("add to the candidate catalog", () => {
        // What leaves is days old: pruned on the session's first add, then once an hour (#1581).
        const prune = catalogPruneDue(catalogPrunedAt, at);
        const added = addCandidates(db, page, at, { prune });
        if (prune) catalogPrunedAt = at;
        artistGraphSourcesChanged("catalog", added);
      }),
    mixCatalogPage: (after) =>
      attempt("read a mix catalog page", (db) => mixCatalogPage(db, after)),
    mixCatalog: attempt("read Home's mix catalog", (db) => mixCatalog(db)),
    graphRadios: attempt("read Home's mix catalog radios", (db) => graphRadios(db)),
    graphRadioPage: (after) =>
      attempt("read a graph radio page", (db) => graphRadioPage(db, after)),
    graphCatalogPage: (after) =>
      attempt("read a graph catalog page", (db) => graphCatalogPage(db, after)),
    graphSimilarPage: (after) =>
      attempt("read a graph similar page", (db) => graphSimilarPage(db, after)),
    graphPlayPage: (after) => attempt("read a graph play page", (db) => graphPlayPage(db, after)),
    graphPlays: attempt("read Home's graph plays", (db) => graphPlays(db)),
    graphPlaysAfter: (after) =>
      attempt("read Home's graph plays since", (db) => graphPlaysAfter(db, after)),
    mixCatalogOf: (videoIds) =>
      attempt("read Home's mix catalog songs", (db) => mixCatalogOf(db, videoIds)),
    candidateCatalog: attempt("read the candidate catalog", (db) => selectCandidateCatalog(db)),
    candidateRadioCounts: (videoIds) =>
      attempt("read candidate radio counts", (db) => candidateRadioCounts(db, videoIds)),

    ytArtistSimilar: attempt("read the saved artist pages' similar artists", (db) =>
      selectYtArtistSimilar(db),
    ),
  };
};
