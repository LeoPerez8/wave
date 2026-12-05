/**
 * The artist graph on the computer (docs/spec.md, "Artist graph"), from what this computer's
 * database keeps, as the phone derives it: the candidate catalog's radios, the saved YT Music
 * artist pages' "Fans might also like", and the play history's listening sessions. Artist
 * variety orders Artist mixes and Magic Queue batches by it.
 */
import { graphPlays, graphRadios, mixCatalog } from "@wave/client/db/artistGraph";
import type { LibraryDatabase } from "@wave/client/db/database";
import { selectYtArtistSimilar } from "@wave/client/db/ytArtists";
import { artistGraph, type ArtistGraph, type CatalogSong } from "@wave/core";

/** How long a graph is kept before it's read again: a page saved or a play since joins then. */
export const ARTIST_GRAPH_KEPT_MS = 10 * 60_000;

/** The graph from [db]'s sources, each read whole. */
export const readArtistGraph = (db: LibraryDatabase): ArtistGraph => {
  const radios = new Map<string, CatalogSong["radios"][number][]>();
  for (const { videoId, ...radio } of graphRadios(db).rows) {
    const of = radios.get(videoId) ?? [];
    of.push(radio);
    radios.set(videoId, of);
  }
  return artistGraph({
    catalog: mixCatalog(db).rows.map(({ videoId, ...song }) => ({
      ...song,
      radios: radios.get(videoId) ?? [],
    })),
    pages: selectYtArtistSimilar(db),
    plays: graphPlays(db),
  });
};

/**
 * The graph from [db], read on first use and kept for `ARTIST_GRAPH_KEPT_MS`: a Magic Queue asks
 * for it with every batch.
 */
export const keptArtistGraph = (db: LibraryDatabase, now: () => number = Date.now) => {
  let kept: { readonly at: number; readonly graph: ArtistGraph } | null = null;
  return (): ArtistGraph => {
    const at = now();
    if (kept === null || at - kept.at >= ARTIST_GRAPH_KEPT_MS)
      kept = { at, graph: readArtistGraph(db) };
    return kept.graph;
  };
};
