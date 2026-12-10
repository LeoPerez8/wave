import { identityKey } from "@wave/core";

/** One win: its category, the year and the work it was for, when the source names one. */
export interface AwardWin {
  readonly category: string;
  readonly year: number;
  readonly work: string | null;
}

/** An award's wins for the artist (Wikidata's "award received", grouped by award). */
export interface ArtistAward {
  readonly award: string;
  readonly wins: readonly AwardWin[];
}

/**
 * The artist's awards, by artist key. A stand-in store for the proposal: the real read comes
 * from Wikidata with the artist's YouTube Music page and is saved with it (`yt_artists`).
 */
const kept = new Map<string, readonly ArtistAward[]>();

const NONE: readonly ArtistAward[] = [];

export const keepArtistAwards = (name: string, awards: readonly ArtistAward[]): void => {
  kept.set(identityKey(name), awards);
};

export const useArtistAwards = (name: string): readonly ArtistAward[] =>
  kept.get(identityKey(name)) ?? NONE;
