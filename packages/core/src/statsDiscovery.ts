/**
 * Stats' Discovery page: how much of a period's listening was new, the artists it brought and
 * where the plays came from (#2909).
 */
import { playedKind, type PlayContext, type PlayContextKind } from "./playEvents.ts";
import { rankEntityPlays, type EntityPlayTotals, type StatsWindow } from "./stats.ts";
import type { EndedPlays } from "./statsSongs.ts";

/**
 * When a song or artist was first heard: its first counted play's start, or 0 (before
 * everything) once any of its plays was imported, since an import's dates are made up.
 */
interface FirstHeard {
  readonly firstHeard: number;
}

/** A song's counted plays of Wave's own in the period. */
export interface DiscoverySongPlays extends FirstHeard {
  readonly songId: number;
  readonly latest: number;
  readonly countedPlays: number;
}

/** An artist's counted plays in the period, credited as Stats credits them. */
export interface DiscoveryArtistPlays extends EntityPlayTotals, FirstHeard {
  /** The title of the song first heard of theirs; null when it isn't known. */
  readonly firstSong: string | null;
}

/** A play context's plays of Wave's own in the period. */
export interface DiscoverySourcePlays extends EndedPlays {
  readonly context: PlayContext | null;
  readonly countedPlays: number;
}

/** What Discovery is worked out from, in no order. */
export interface DiscoveryPlays<A extends DiscoveryArtistPlays> {
  readonly songs: readonly DiscoverySongPlays[];
  readonly artists: readonly A[];
  readonly sources: readonly DiscoverySourcePlays[];
}

/** Where plays come from. */
export type DiscoverySource =
  "magicQueue" | "dj" | "mixes" | "playlists" | "albums" | "artists" | "songs" | "search" | "other";

export interface Discovery<A> {
  /** New songs in counted-play and recency order, with no preview limit. */
  readonly songs: readonly DiscoverySongPlays[];
  /** Null with too little to say. The two shares are of plays, and add up to 100. */
  readonly newMusic: {
    readonly songs: number;
    readonly newPercent: number;
    readonly knownPercent: number;
  } | null;
  /** The artists first heard in the period, most played first; [stayed]: still played at its end. */
  readonly artists: readonly (A & { readonly stayed: boolean })[];
  /** The largest first; [size] is its plays over the largest's. */
  readonly sources: readonly {
    readonly source: DiscoverySource;
    readonly percent: number;
    readonly size: number;
    /** Null when none of its plays ended. */
    readonly skippedPercent: number | null;
  }[];
}

/** The counted plays a share needs before it says anything. */
const MINIMUM_PLAYS = 10;
const TOP_SOURCES = 5;

/** Every play context's source, so a new kind says its own here before it compiles. */
const SOURCE_OF: Readonly<Record<PlayContextKind, DiscoverySource>> = {
  magic: "magicQueue",
  orbit: "magicQueue",
  dj: "dj",
  jam: "dj",
  discoverMix: "mixes",
  mix: "mixes",
  related: "mixes",
  newReleases: "mixes",
  playlist: "playlists",
  ytPlaylist: "playlists",
  smart: "playlists",
  album: "albums",
  ytAlbum: "albums",
  artist: "artists",
  artistSongs: "artists",
  ytArtist: "artists",
  songs: "songs",
  search: "search",
  // The queue a Search tap starts is recorded as its song's (`recordedPlayContext`).
  song: "search",
  link: "other",
  recentSong: "other",
  home: "other",
  favorites: "other",
  genre: "other",
  stats: "other",
  "artist-stats": "other",
  history: "other",
  party: "other",
  listeningNow: "other",
  libraryHealth: "other",
  // The computer's.
  files: "other",
  albums: "other",
  artists: "other",
  genres: "other",
  playlists: "other",
  // A replay that names no mix; and a Recap's music, which is never recorded.
  replay: "other",
  recap: "other",
};
const SOURCES: ReadonlyMap<string, DiscoverySource> = new Map(Object.entries(SOURCE_OF));

const sourceOf = (context: PlayContext | null): DiscoverySource =>
  (context === null ? undefined : SOURCES.get(playedKind(context))) ?? "other";

const sum = <A>(items: readonly A[], of: (item: A) => number): number =>
  items.reduce((total, item) => total + of(item), 0);

const percentOf = (part: number, whole: number): number => Math.round((part / whole) * 100);

const newMusicOf = (
  songs: readonly DiscoverySongPlays[],
  from: number,
): Discovery<never>["newMusic"] => {
  const fresh = songs.filter((song) => song.firstHeard >= from);
  const plays = sum(songs, (song) => song.countedPlays);
  const newPlays = sum(fresh, (song) => song.countedPlays);
  if (plays < MINIMUM_PLAYS || newPlays === 0 || newPlays === plays) return null;
  const newPercent = Math.min(99, Math.max(1, percentOf(newPlays, plays)));
  return { songs: fresh.length, newPercent, knownPercent: 100 - newPercent };
};

const sourcesOf = (contexts: readonly DiscoverySourcePlays[]): Discovery<never>["sources"] => {
  const sums = new Map<DiscoverySource, { plays: number; ended: number; skipped: number }>();
  for (const { context, countedPlays, ended, skipped } of contexts) {
    const source = sourceOf(context);
    const before = sums.get(source) ?? { plays: 0, ended: 0, skipped: 0 };
    sums.set(source, {
      plays: before.plays + countedPlays,
      ended: before.ended + ended,
      skipped: before.skipped + skipped,
    });
  }
  const total = sum([...sums.values()], ({ plays }) => plays);
  if (total < MINIMUM_PLAYS) return [];
  const largest = [...sums]
    .filter(([, { plays }]) => plays > 0)
    .sort(([a, x], [b, y]) => y.plays - x.plays || (a < b ? -1 : 1))
    .slice(0, TOP_SOURCES);
  const most = largest[0]?.[1].plays ?? 1;
  return largest.map(([source, { plays, ended, skipped }]) => ({
    source,
    percent: Math.max(1, percentOf(plays, total)),
    size: plays / most,
    skippedPercent: ended === 0 ? null : percentOf(skipped, ended),
  }));
};

/** What Discovery shows for [window], a period with a start; a section with too little is empty. */
export const discovery = <A extends DiscoveryArtistPlays>(
  { songs, artists, sources }: DiscoveryPlays<A>,
  window: StatsWindow,
): Discovery<A> => {
  const from = window.from ?? 0;
  const lastQuarter = window.to - (window.to - from) / 4;
  return {
    songs: songs
      .filter((song) => song.firstHeard >= from)
      .toSorted((a, b) => b.countedPlays - a.countedPlays || b.latest - a.latest),
    newMusic: newMusicOf(songs, from),
    artists: rankEntityPlays(
      artists.filter((artist) => artist.firstHeard >= from),
      artists.length,
    ).map((artist) => ({ ...artist, stayed: artist.latestPlayAt >= lastQuarter })),
    sources: sourcesOf(sources),
  };
};
