/**
 * The genre names catalogue sources return (Apple's iTunes Search API on the Brazilian storefront,
 * Deezer), read as Wave's genre labels before `decideGenre` weighs them (spec #2100, "Names to
 * families"). Most names, Portuguese or English, are aliases in Genre mixes' family table
 * (`genreFamily`), so the Library reads them the same way. This module adds the two rules a table
 * can't hold: names that claim nothing are dropped, and the funk names become Brazilian funk only
 * when a second signal says so.
 */

import { BRAZILIAN_FUNK_FAMILY, genreFamily, genreTagParts } from "./genreMixes.ts";
import { parseGenre } from "./library.ts";

/**
 * Names a source gives that say nothing about the sound: a market or region (Brasileira, Música do
 * mundo, Música asiática), a season or audience (Natal, Infantil) or a mood (Ligeira, New Age,
 * Relaxamento). They are dropped, so the recording's other evidence decides.
 */
export const GENRE_NAMES_WITHOUT_CLAIM: readonly string[] = [
  "Brasileira",
  "Música do mundo",
  "Música asiática",
  "Ligeira",
  "Natal",
  "New Age",
  "Relaxamento",
  "Infantil",
];

/** A name as compared: lowercase letters and digits alone, accents dropped. */
const nameKey = (name: string): string =>
  name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");

const WITHOUT_CLAIM: ReadonlySet<string> = new Set(GENRE_NAMES_WITHOUT_CLAIM.map(nameKey));

/**
 * Names the stores give Brazilian funk among other music: Deezer's "Soul & Funk", Apple's "Funk"
 * and "Baile Funk".
 */
const FUNK_NAMES: ReadonlySet<string> = new Set(["Soul & Funk", "Funk", "Baile Funk"].map(nameKey));

const BRAZILIAN_FUNK = BRAZILIAN_FUNK_FAMILY.name;
const BRAZILIAN_FUNK_KEY = BRAZILIAN_FUNK_FAMILY.key;

/** What else says a recording with a funk name is Brazilian funk. */
export interface BrazilianFunkSignals {
  /** The recording's credited artists, as the credit names them ("MC Livinho"). */
  readonly artists: readonly string[];
  /** The artist leans to Brazilian funk: in the Library's genres, or another of their songs is. */
  readonly artistLean?: boolean | undefined;
  /** Another source names Brazilian funk for this recording. */
  readonly otherSource?: boolean | undefined;
}

/** A source's genre names as Wave reads them. */
export interface SourceGenreLabels {
  /** The labels the source's claim carries. */
  readonly genres: readonly string[];
  /**
   * Labels the evidence suggests but doesn't support enough to confirm, when the names give no
   * genre of their own: pass them as the source's claim without `reliable` or an edition, so they
   * stay provisional. Empty whenever [genres] isn't.
   */
  readonly hints: readonly string[];
}

/** An artist credited as an MC or a DJ ("MC Kevin", "Mc Livinho", "DJ Arana"). */
const isMcOrDj = (artist: string): boolean => /^\s*(mc|dj)\.?\s+\S/i.test(artist);

/**
 * How strongly [names] (funk names) and [signals] say Brazilian funk: `confirmed` with a second
 * signal (the artist's lean, or another source); `hint` with only a first one (a Brazilian funk
 * name such as "Baile Funk", or an MC or DJ credit); `none` otherwise.
 */
const funkStrength = (
  names: readonly string[],
  signals: BrazilianFunkSignals | undefined,
): "confirmed" | "hint" | "none" => {
  if (names.length === 0) return "none";
  if (signals?.artistLean === true || signals?.otherSource === true) return "confirmed";
  const first =
    signals?.artists.some(isMcOrDj) === true ||
    names.some((name) => genreFamily(name)?.key === BRAZILIAN_FUNK_KEY);
  return first ? "hint" : "none";
};

/**
 * [names], one source's answer for a recording, as Wave's genre labels: each name split as the
 * Library splits a tag ("Techno/House"), names that claim nothing dropped
 * (`GENRE_NAMES_WITHOUT_CLAIM`), each label once.
 *
 * A funk name (Deezer "Soul & Funk", Apple "Funk" or "Baile Funk") is Brazilian funk only with a
 * second signal: the artist's lean in the Library (its genres, or another of its songs) or another
 * source (`BrazilianFunkSignals`). With only an MC or DJ credit, or a Brazilian funk name such as
 * "Baile Funk", it is a Brazilian funk hint, neither R&B nor a claim; the hint is dropped when
 * another name gives a genre. With neither, "Soul & Funk" and "Funk" stay R&B.
 */
export const sourceGenreLabels = (
  names: readonly string[],
  signals?: BrazilianFunkSignals,
): SourceGenreLabels => {
  const valid = names.flatMap((name) => parseGenre(name) ?? []);
  const strength = funkStrength(
    valid.filter((name) => FUNK_NAMES.has(nameKey(name))),
    signals,
  );
  const genres: string[] = [];
  const hints: string[] = [];
  const seen = new Set<string>();
  const add = (to: string[], label: string) => {
    const key = nameKey(label);
    if (seen.has(key)) return;
    seen.add(key);
    to.push(label);
  };
  for (const name of valid) {
    if (FUNK_NAMES.has(nameKey(name)) && strength !== "none") {
      const label = genreFamily(name)?.key === BRAZILIAN_FUNK_KEY ? name : BRAZILIAN_FUNK;
      add(strength === "confirmed" ? genres : hints, label);
      continue;
    }
    for (const part of genreTagParts(name)) {
      const label = parseGenre(part);
      if (label !== null && !WITHOUT_CLAIM.has(nameKey(label))) add(genres, label);
    }
  }
  return { genres, hints: genres.length > 0 ? [] : hints };
};
