/**
 * A recording's genre decided from its evidence (spec #2079, the genre evidence pilot).
 * The listener's own choice comes first: a manual primary, then a valid file tag. Without one,
 * catalog claims decide: a reliable source for the exact recording, or two independent sources
 * agreeing on the genre and the exact album edition, confirm; one album source or artist
 * evidence alone stays provisional; confirming-strength sources that disagree conflict.
 * Copies of one claim from a common origin count once, and a broad family never yields a
 * specific style: two sources that agree only on the family confirm the family.
 */

import { genreFamily, genreTagParts } from "./genreMixes.ts";
import { parseGenre } from "./library.ts";

/** What a claim is about: the exact recording, one album edition holding it, or its artist. */
export type GenreEvidenceScope = "recording" | "albumEdition" | "artist";

/** One catalog source's claim about a recording's genres. */
export interface GenreClaim {
  /** Where Wave read the claim (a catalog, a database, a dump). */
  readonly source: string;
  /** Where the claim was first made; copies of one claim share it and count once. */
  readonly origin: string;
  /** The version of the source's data the claim was read from. */
  readonly version: string;
  /** The terms the claim was read under, as the source review records them. */
  readonly rights: string;
  readonly scope: GenreEvidenceScope;
  /** For an album edition claim: the exact edition, so two claims can agree on it. */
  readonly edition?: string | null | undefined;
  /** For a recording claim: the source is reliable for exact recordings, so it confirms alone. */
  readonly reliable?: boolean | undefined;
  /**
   * The claim is some listener's own choice (a manual primary or a file tag), passed on by a
   * catalog: never independent proof for anyone else, so it is provisional at most.
   */
  readonly local?: boolean | undefined;
  readonly genres: readonly string[];
}

/** Everything known about one recording's genre. */
export interface GenreEvidence {
  /** The genre the listener picked by hand. */
  readonly manualPrimary?: string | null | undefined;
  /** The values of the file's genre tag. */
  readonly fileTag?: readonly string[] | null | undefined;
  readonly claims: readonly GenreClaim[];
}

/** How sure a decision is. */
export type GenreOutcome = "confirmed" | "provisional" | "conflicting" | "unknown";

/** Why a decision came out as it did. */
export type GenreDecisionReason =
  /** The listener's manual primary, kept as it is. */
  | "manualPrimary"
  /** The file's valid genre tag, kept as it is. */
  | "fileTag"
  /** A reliable source for the exact recording. */
  | "exactRecording"
  /** Two independent sources agreeing on the genre and the exact album edition. */
  | "agreeingEdition"
  /** Confirming-strength sources that share no genre family. */
  | "conflictingSources"
  /** Recording claims from sources not reliable for exact recordings. */
  | "unconfirmedRecording"
  /** Album sources that don't confirm: one alone, or several on different editions. */
  | "albumOnly"
  /** Artist evidence alone. */
  | "artistOnly"
  /** Other listeners' own choices alone. */
  | "localOnly"
  /** No valid genre anywhere. */
  | "noEvidence";

/** The reasons in the order a report lists them. */
export const GENRE_DECISION_REASONS: readonly GenreDecisionReason[] = [
  "manualPrimary",
  "fileTag",
  "exactRecording",
  "agreeingEdition",
  "conflictingSources",
  "unconfirmedRecording",
  "albumOnly",
  "artistOnly",
  "localOnly",
  "noEvidence",
];

/** One piece of evidence a decision used. */
export interface GenreEvidenceUsed {
  readonly source: string;
  readonly origin: string;
  /** Null for the listener's own choice. */
  readonly version: string | null;
  /** The claim's terms; `"listener"` for the listener's own choice, which is theirs alone. */
  readonly rights: string;
  readonly scope: GenreEvidenceScope;
}

/** A recording's genre as its evidence decides it. */
export interface GenreDecision {
  readonly outcome: GenreOutcome;
  /** The decided genres, best supported first, ties kept, at most `DECIDED_GENRES_MAX`. */
  readonly genres: readonly string[];
  readonly evidence: readonly GenreEvidenceUsed[];
  readonly reason: GenreDecisionReason;
  /**
   * The decision preserves the listener's own choice (a manual primary or a valid file tag):
   * never overwritten, and never independent proof for other listeners.
   */
  readonly local: boolean;
}

/** The most genres one decision keeps. */
export const DECIDED_GENRES_MAX = 5;

/** The version of these rules, for a pilot run to record beside its decisions. */
export const GENRE_EVIDENCE_RULES = "1";

/** A tag as compared: lowercase letters and digits alone. */
const tagKey = (tag: string): string =>
  tag
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");

/** The valid genre labels in [values]: placeholders dropped, joined values split, each once. */
const validGenres = (values: readonly string[]): string[] => {
  const seen = new Set<string>();
  const genres: string[] = [];
  for (const value of values) {
    const genre = parseGenre(value);
    if (genre === null) continue;
    for (const part of genreTagParts(genre)) {
      const label = parseGenre(part);
      if (label === null) continue;
      const key = tagKey(label);
      if (key === "" || seen.has(key)) continue;
      seen.add(key);
      genres.push(label);
    }
  }
  return genres;
};

const LISTENER = "listener";

const localDecision = (
  reason: "manualPrimary" | "fileTag",
  genres: readonly string[],
): GenreDecision => ({
  outcome: "confirmed",
  genres: genres.slice(0, DECIDED_GENRES_MAX),
  evidence: [
    { source: reason, origin: LISTENER, version: null, rights: LISTENER, scope: "recording" },
  ],
  reason,
  local: true,
});

/**
 * Decides [evidence]'s genre: the listener's manual primary, else a valid file tag (both kept
 * as they are), else what the catalog claims establish.
 */
export const decideGenre = (evidence: GenreEvidence): GenreDecision => {
  const manual = parseGenre(evidence.manualPrimary);
  if (manual !== null) return localDecision("manualPrimary", [manual]);
  const tagged = validGenres(evidence.fileTag ?? []);
  if (tagged.length > 0) return localDecision("fileTag", tagged);
  return catalogDecision(evidence.claims);
};

/** One origin's claim at one scope (and edition): its copies merged, so it counts once. */
interface Unit {
  readonly origin: string;
  readonly scope: GenreEvidenceScope;
  readonly edition: string | null;
  readonly local: boolean;
  reliable: boolean;
  readonly genres: string[];
  readonly claims: GenreClaim[];
}

const unitsOf = (claims: readonly GenreClaim[]): Unit[] => {
  const units = new Map<string, Unit>();
  for (const claim of claims) {
    const genres = validGenres(claim.genres);
    if (genres.length === 0) continue;
    const local = claim.local === true;
    const edition = claim.scope === "albumEdition" ? (claim.edition ?? null) : null;
    const id = JSON.stringify([claim.origin, claim.scope, edition, local]);
    let unit = units.get(id);
    if (unit === undefined) {
      unit = {
        origin: claim.origin,
        scope: claim.scope,
        edition,
        local,
        reliable: false,
        genres: [],
        claims: [],
      };
      units.set(id, unit);
    }
    unit.reliable ||= claim.reliable === true;
    unit.claims.push(claim);
    const keys = new Set(unit.genres.map(tagKey));
    for (const genre of genres) if (!keys.has(tagKey(genre))) unit.genres.push(genre);
  }
  return [...units.values()];
};

/** The family [genre] belongs to; a tag with none (`Rap/Funk Brasileiro`) is its own. */
const familyKey = (genre: string): string => genreFamily(genre)?.key ?? tagKey(genre);

/**
 * What [a] and [b] agree on: in each family both name, the tags both name, else the family
 * itself (so a broad label never becomes a style, and two styles agree on their family).
 */
const agreement = (a: Unit, b: Unit): string[] => {
  const bTags = new Set(b.genres.map(tagKey));
  const bFamilies = new Set(b.genres.map(familyKey));
  const agreed: string[] = [];
  const families = new Set<string>();
  for (const genre of a.genres) {
    const family = familyKey(genre);
    if (!bFamilies.has(family) || families.has(family)) continue;
    families.add(family);
    const inFamily = (tag: string) => familyKey(tag) === family;
    const tags = a.genres.filter((tag) => inFamily(tag) && bTags.has(tagKey(tag)));
    agreed.push(...(tags.length > 0 ? tags : [genreFamily(genre)?.name ?? genre]));
  }
  return agreed;
};

/** Genres and the units supporting each, ranked by how many origins support them. */
class Support {
  private readonly byKey = new Map<string, { genre: string; units: Set<Unit> }>();

  add(genre: string, ...units: Unit[]): void {
    const key = tagKey(genre);
    let entry = this.byKey.get(key);
    if (entry === undefined) {
      entry = { genre, units: new Set() };
      this.byKey.set(key, entry);
    }
    for (const unit of units) entry.units.add(unit);
  }

  get size(): number {
    return this.byKey.size;
  }

  /** A family's own name, dropped when a tag of that family is here too. */
  withoutRedundantFamilies(): void {
    for (const [key, { genre }] of this.byKey) {
      const family = familyKey(genre);
      if (key !== family) continue;
      for (const other of this.byKey.keys())
        if (other !== key && familyKey(this.byKey.get(other)!.genre) === family) {
          this.byKey.delete(key);
          break;
        }
    }
  }

  /** The best supported genres (ties in the order met), at most `DECIDED_GENRES_MAX`, and their units. */
  ranked(): { genres: string[]; units: Set<Unit> } {
    const origins = (units: Set<Unit>) => new Set([...units].map((unit) => unit.origin)).size;
    const kept = [...this.byKey.values()]
      .map((entry, at) => ({ ...entry, at, support: origins(entry.units) }))
      // oxlint-disable-next-line unicorn/no-array-sort -- sorts the fresh array map made; Hermes lacks toSorted
      .sort((a, b) => b.support - a.support || a.at - b.at)
      .slice(0, DECIDED_GENRES_MAX);
    return {
      genres: kept.map((entry) => entry.genre),
      units: new Set(kept.flatMap((entry) => [...entry.units])),
    };
  }
}

/** The evidence [units] hold, in the order their claims came, each once. */
const evidenceOf = (claims: readonly GenreClaim[], units: Set<Unit>): GenreEvidenceUsed[] => {
  const used = new Set([...units].flatMap((unit) => unit.claims));
  const seen = new Set<string>();
  return claims.flatMap((claim) => {
    if (!used.has(claim)) return [];
    const { source, origin, version, rights, scope } = claim;
    const id = JSON.stringify([source, origin, version, rights, scope]);
    if (seen.has(id)) return [];
    seen.add(id);
    return [{ source, origin, version, rights, scope }];
  });
};

const decided = (
  claims: readonly GenreClaim[],
  outcome: GenreOutcome,
  reason: GenreDecisionReason,
  support: Support,
): GenreDecision => {
  const { genres, units } = support.ranked();
  return { outcome, genres, evidence: evidenceOf(claims, units), reason, local: false };
};

const supportOf = (units: readonly Unit[]): Support => {
  const support = new Support();
  for (const unit of units) for (const genre of unit.genres) support.add(genre, unit);
  return support;
};

const PROVISIONAL: readonly (readonly [GenreDecisionReason, (unit: Unit) => boolean])[] = [
  ["unconfirmedRecording", (unit) => !unit.local && unit.scope === "recording"],
  ["albumOnly", (unit) => !unit.local && unit.scope === "albumEdition"],
  ["artistOnly", (unit) => !unit.local && unit.scope === "artist"],
  ["localOnly", (unit) => unit.local],
];

const catalogDecision = (claims: readonly GenreClaim[]): GenreDecision => {
  const units = unitsOf(claims);
  const exact = units.filter((unit) => !unit.local && unit.scope === "recording" && unit.reliable);
  const editions = units.filter((unit) => !unit.local && unit.edition !== null);
  const pairs = editions.flatMap((a, at) =>
    editions
      .slice(at + 1)
      .filter((b) => b.edition === a.edition && b.origin !== a.origin)
      .map((b) => [a, b] as const),
  );
  const confirming = [...new Set([...exact, ...pairs.flat()])];

  const conflicts = confirming.some((a, at) =>
    confirming.slice(at + 1).some((b) => {
      if (a.origin === b.origin) return false;
      const families = new Set(a.genres.map(familyKey));
      return !b.genres.some((genre) => families.has(familyKey(genre)));
    }),
  );
  if (conflicts) return decided(claims, "conflicting", "conflictingSources", supportOf(confirming));

  const confirmed = new Support();
  for (const unit of exact) for (const genre of unit.genres) confirmed.add(genre, unit);
  for (const [a, b] of pairs) for (const genre of agreement(a, b)) confirmed.add(genre, a, b);
  if (confirmed.size > 0) {
    confirmed.withoutRedundantFamilies();
    const ranked = confirmed.ranked();
    const reason = [...ranked.units].some((unit) => exact.includes(unit))
      ? "exactRecording"
      : "agreeingEdition";
    return decided(claims, "confirmed", reason, confirmed);
  }

  for (const [reason, inTier] of PROVISIONAL) {
    const tier = units.filter(inTier);
    if (tier.length > 0) return decided(claims, "provisional", reason, supportOf(tier));
  }
  return { outcome: "unknown", genres: [], evidence: [], reason: "noEvidence", local: false };
};
