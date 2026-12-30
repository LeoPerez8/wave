import { formatNumber } from "../formatting.ts";
import { plural } from "../plural.ts";
import type { DiscoverySource } from "../statsDiscovery.ts";

/** Stats' Discovery page. */
export const statsDiscoveryEn = {
  title: "Discovery",
  notEnough: "Not enough plays in the last 30 days",
  newMusic: "New and known",
  newSongs: (count: number) =>
    plural("en", count, {
      one: `${formatNumber("en", count)} song you had never heard before.`,
      other: `${formatNumber("en", count)} songs you had never heard before.`,
    }),
  newShare: (percent: number) => `New, ${percent}%`,
  knownShare: (percent: number) => `Known, ${percent}%`,
  songs: "Songs discovered",
  all: "See all",
  allArtists: "See all",
  less: "Show less",
  artists: "Artists discovered",
  /** A discovered artist's line, after its plays ("42×"): the first song heard, or that it ended there. */
  cameInWith: (plays: string, song: string) => `${plays}, came in with ${song}`,
  thenStopped: (plays: string) => `${plays}, then stopped`,
  sources: "Where your music comes from",
  source: {
    magicQueue: "Magic Queue",
    dj: "DJ",
    mixes: "Mixes",
    playlists: "Playlists",
    albums: "Albums",
    artists: "Artist pages",
    songs: "Songs list",
    search: "Search",
    other: "Other",
  } satisfies Record<DiscoverySource, string>,
  sourceShare: (source: string, percent: number) => `${source} ${percent}%`,
  skipped: (percent: number) => `${percent}% skipped`,
};
