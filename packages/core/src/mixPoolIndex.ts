/**
 * What a mix's familiar share looks up its seed's known songs in (#1586): the
 * Library's songs and the known non-D songs by artist, and the Library songs'
 * plays. Built once per mix-inputs read instead of walking every Library song,
 * Library artist and non-D song per seed; each part is built again only when
 * the rows it was made of change (`mixPoolIndexSteps` with the last index).
 */

import { splitCredit } from "./credits.ts";
import type {
  DiscoverLibrarySong,
  DiscoverSeedArtist,
  DiscoverSongPlays,
} from "./discoverMixes.ts";
import { interned } from "./interned.ts";
import { identityKey } from "./library.ts";
import type { KnownNonDSong } from "./mixKnownSongs.ts";

/** The rows a familiar share reads: a mix build's Library and the known non-D songs. */
export interface MixPoolRows {
  readonly songs: readonly DiscoverLibrarySong[];
  readonly artists: readonly DiscoverSeedArtist[];
  readonly plays?: readonly DiscoverSongPlays[];
}

/** No plays: what a Library without [plays] is indexed by. */
const NO_PLAYS: readonly DiscoverSongPlays[] = [];

/** A mix's familiar-share index (`mixPoolIndexSteps`). Never change its parts. */
export interface MixPoolIndex {
  // The rows each part was made of, by identity: a part is used only with them.
  readonly songs: readonly DiscoverLibrarySong[];
  readonly artists: readonly DiscoverSeedArtist[];
  readonly playRows: readonly DiscoverSongPlays[];
  readonly nonD: readonly KnownNonDSong[];
  /** The Library songs' counted plays, by id. */
  readonly plays: ReadonlyMap<number, number>;
  /** The Library's songs by an artist (`identityKey` of its name), in the Library's order, each once. */
  readonly songsByArtist: ReadonlyMap<string, readonly DiscoverLibrarySong[]>;
  /**
   * The non-D songs crediting an artist (`identityKey` of a credit's part), as
   * places in [nonD], ascending, each once.
   */
  readonly nonDByArtist: ReadonlyMap<string, readonly number[]>;
}

/**
 * Where the mix inputs keep their index between builds (`mixPoolKeep`): empty
 * until the first build that needs it makes one, which later builds reuse
 * while it fits their rows. Reading the inputs makes none, so a launch that
 * builds no mix pays nothing for it.
 */
export interface MixPoolKeep {
  index: MixPoolIndex | null;
}

/** An empty keep, for one set of mix inputs. */
export const mixPoolKeep = (): MixPoolKeep => ({ index: null });

/**
 * The index of [rows] and [nonD], reusing each part of [kept] whose rows are
 * the same arrays: the Library's songs and artists, its plays, the non-D songs.
 * A step per row it walks.
 */
export function* mixPoolIndexSteps(
  rows: MixPoolRows,
  nonD: readonly KnownNonDSong[],
  kept: MixPoolIndex | null = null,
): Generator<void, MixPoolIndex> {
  const playRows = rows.plays ?? NO_PLAYS;
  let plays = kept?.plays;
  if (kept === null || kept.playRows !== playRows) {
    const byId = new Map<number, number>();
    for (const entry of playRows) {
      byId.set(entry.id, entry.countedPlays);
      yield;
    }
    plays = byId;
  }
  let songsByArtist = kept?.songsByArtist;
  if (kept === null || kept.songs !== rows.songs || kept.artists !== rows.artists)
    songsByArtist = yield* songsByArtistSteps(rows);
  let nonDByArtist = kept?.nonDByArtist;
  if (kept === null || kept.nonD !== nonD) nonDByArtist = yield* nonDByArtistSteps(nonD);
  return {
    songs: rows.songs,
    artists: rows.artists,
    playRows,
    nonD,
    plays: plays!,
    songsByArtist: songsByArtist!,
    nonDByArtist: nonDByArtist!,
  };
}

/**
 * [index] when it was made of [rows] and [nonD], else one made of them
 * (reusing [index]'s parts that still hold): what a build's seeds share.
 */
export function* mixPoolIndexOfSteps(
  rows: MixPoolRows,
  nonD: readonly KnownNonDSong[],
  index: MixPoolIndex | null | undefined,
): Generator<void, MixPoolIndex> {
  if (index != null && mixPoolIndexFits(index, rows, nonD)) return index;
  return yield* mixPoolIndexSteps(rows, nonD, index ?? null);
}

/** Whether [index] was made of [rows] and [nonD]. */
export const mixPoolIndexFits = (
  index: MixPoolIndex,
  rows: MixPoolRows,
  nonD: readonly KnownNonDSong[],
): boolean =>
  index.songs === rows.songs &&
  index.artists === rows.artists &&
  index.playRows === (rows.plays ?? NO_PLAYS) &&
  index.nonD === nonD;

function* songsByArtistSteps({
  songs,
  artists,
}: MixPoolRows): Generator<void, Map<string, DiscoverLibrarySong[]>> {
  const keysById = new Map<number, string[]>();
  for (const artist of artists) {
    const key = identityKey(artist.name);
    const keys = keysById.get(artist.id);
    if (keys === undefined) keysById.set(artist.id, [key]);
    else if (!keys.includes(key)) keys.push(key);
    yield;
  }
  const byArtist = new Map<string, DiscoverLibrarySong[]>();
  for (const song of songs) {
    const seen = new Set<string>();
    for (const id of song.artistIds)
      for (const key of keysById.get(id) ?? []) {
        if (seen.has(key)) continue;
        seen.add(key);
        const list = byArtist.get(key);
        if (list === undefined) byArtist.set(key, [song]);
        else list.push(song);
      }
    yield;
  }
  return byArtist;
}

function* nonDByArtistSteps(
  nonD: readonly KnownNonDSong[],
): Generator<void, Map<string, number[]>> {
  const keysOf = interned((credit) => splitCredit(credit).map(identityKey));
  const byArtist = new Map<string, number[]>();
  for (let at = 0; at < nonD.length; at++) {
    for (const credit of nonD[at]!.song.artists)
      for (const key of keysOf(credit)) {
        const list = byArtist.get(key);
        if (list === undefined) byArtist.set(key, [at]);
        else if (list[list.length - 1] !== at) list.push(at);
      }
    yield;
  }
  return byArtist;
}

/** The places in the index's non-D songs crediting any of [keys], ascending, each once. */
export const nonDPlacesOf = (index: MixPoolIndex, keys: Iterable<string>): number[] => {
  const lists: (readonly number[])[] = [];
  for (const key of new Set(keys)) {
    const list = index.nonDByArtist.get(key);
    if (list !== undefined) lists.push(list);
  }
  if (lists.length === 1) return [...lists[0]!];
  const places = lists.flat().sort((a, b) => a - b);
  return places.filter((place, at) => at === 0 || places[at - 1] !== place);
};

/** A seed's walk of its family's non-D songs: the next one, null for one of another family, undefined at the end. */
export interface FamilyNonDWalk {
  readonly next: () => KnownNonDSong | null | undefined;
}

/** The known non-D songs by genre family, found as a build's Genre mixes ask (`familyNonD`). */
export interface FamilyNonD {
  /** A walk of [family]'s non-D songs, in the non-D order. */
  readonly walk: (family: string) => FamilyNonDWalk;
  /** Whether a walk has classified [videoId]'s non-D song: reset when its families may change. */
  readonly passed: (videoId: string) => boolean;
  /** Forgets every family's songs: the next walk classifies from the first non-D song again. */
  readonly reset: () => void;
}

/**
 * [nonD] by family ([familiesOf] a song's), as a build's seeds walk it: each
 * song is classified once, when the first walk reaches it, and kept in each
 * of its families' lists, so a seed walks only its family's songs and the
 * ones no earlier walk reached. Walks classify the songs today's per-seed walk
 * of [nonD] would, and no more: a walk stops where its seed's pool fills.
 */
export const familyNonD = (
  nonD: readonly KnownNonDSong[],
  familiesOf: (song: KnownNonDSong["song"]) => readonly string[],
): FamilyNonD => {
  let lists = new Map<string, KnownNonDSong[]>();
  let reached = 0;
  let passed = new Set<string>();
  return {
    passed: (videoId) => passed.has(videoId),
    reset: () => {
      lists = new Map();
      reached = 0;
      passed = new Set();
    },
    walk: (family) => {
      let at = 0;
      return {
        next: () => {
          const list = lists.get(family);
          if (list !== undefined && at < list.length) return list[at++]!;
          if (reached >= nonD.length) return undefined;
          const entry = nonD[reached++]!;
          passed.add(entry.song.videoId);
          let found = false;
          for (const key of new Set(familiesOf(entry.song))) {
            const of = lists.get(key);
            if (of === undefined) lists.set(key, [entry]);
            else of.push(entry);
            if (key === family) found = true;
          }
          if (!found) return null;
          at++;
          return entry;
        },
      };
    },
  };
};
