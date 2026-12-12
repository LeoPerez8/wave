/**
 * The genre evidence pilot's fill step (#2079, #2086): the evidence rules (`decideGenre`) applied
 * to every identified recording of the frozen sample, with only the sources the source review
 * cleared (#2083), and the coverage that gives among the recordings missing a genre today.
 *
 * The one cleared source is the Library label. A recording that has one keeps it: it is the
 * listener's own choice, preserved and never overwritten. For a recording without one, the labels
 * on other identified recordings are its evidence: a label on the same album by the same first
 * artist is an album claim, a label by the same first artist on another album an artist claim.
 * Every label shares one origin (mostly Deezer's album genre, copied in at download or by Fix
 * Song), and an album title doesn't say which edition, so the claims carry no edition: however
 * many repeat a genre, they count once and stay provisional. Only a confirmed decision would be
 * applied. Unresolved copies get no decision and lend no evidence.
 */

import {
  decideGenre,
  type GenreClaim,
  type GenreDecisionReason,
  type GenreEvidenceUsed,
  type GenreOutcome,
} from "./genreEvidence.ts";
import type { GenrePilotBaseline, PilotCopy } from "./genrePilot.ts";
import { identityKey } from "./library.ts";
import { artistNames } from "./strictRecordingIdentity.ts";

/** Where the Library labels the pilot reads come from, as the source review records it. */
export interface GenrePilotLabelSource {
  readonly source: string;
  /** The origin every label is traced to; labels sharing it count once. */
  readonly origin: string;
  readonly version: string;
  /** The terms the labels are read under: their origin's, as the source review records them. */
  readonly rights: string;
}

/** One identified recording's decision. */
export interface GenrePilotDecision {
  /** The recording, as its index in the baseline's recordings. */
  readonly recording: number;
  /** Its copies, as indexes into the sample's copies. */
  readonly copies: readonly number[];
  /** Its genres at baseline: the Library labels on its copies. */
  readonly before: readonly string[];
  readonly outcome: GenreOutcome;
  readonly reason: GenreDecisionReason;
  /** The genres the evidence supports (for a provisional decision: what it would suggest). */
  readonly genres: readonly string[];
  readonly evidence: readonly GenreEvidenceUsed[];
  /** The recordings whose labels gave its claims, by scope, as baseline indexes. */
  readonly from: { readonly albumEdition: readonly number[]; readonly artist: readonly number[] };
  /** It kept the listener's own label. */
  readonly preserved: boolean;
  /** Its genres after the pilot: the label kept, a confirmed gain, else none. */
  readonly after: readonly string[];
}

/** Among the identified recordings missing a genre at baseline, what the evidence gave them. */
export interface GenrePilotCoverage {
  readonly missingAtBaseline: number;
  /** The four outcomes, mutually exclusive: they add up to `missingAtBaseline`. */
  readonly confirmed: number;
  readonly provisional: number;
  readonly conflicting: number;
  readonly unknown: number;
  readonly confirmedShare: { readonly confirmed: number; readonly of: number };
  /** How many gaps each reason decided, in the order first met. */
  readonly reasons: Readonly<Partial<Record<GenreDecisionReason, number>>>;
}

/** What the fill step must never break. */
export interface GenrePilotChecks {
  /** Recordings with a label whose genres the pilot changed (must be empty). */
  readonly preservedChanged: readonly number[];
  /** Recordings missing a genre that gained one without a confirmed decision (must be empty). */
  readonly unconfirmedApplied: readonly number[];
  /** One decision per identified recording, and the four outcomes add up to the baseline gaps. */
  readonly outcomesAddUp: boolean;
}

export interface GenrePilotFill {
  readonly decisions: readonly GenrePilotDecision[];
  readonly coverage: GenrePilotCoverage;
  readonly checks: GenrePilotChecks;
}

const firstArtist = (copy: PilotCopy): string | null => artistNames(copy.credit)[0] ?? null;

/** The album keys (album title and first artist) and first artists [copies] give. */
const keysOf = (copies: readonly PilotCopy[]) => {
  const albums = new Set<string>();
  const artists = new Set<string>();
  for (const copy of copies) {
    const artist = firstArtist(copy);
    if (artist === null) continue;
    artists.add(artist);
    if (copy.album !== null) albums.add(`${identityKey(copy.album)}\u001f${artist}`);
  }
  return { albums, artists };
};

const addTo = (index: Map<string, number[]>, key: string, recording: number): void => {
  const list = index.get(key);
  if (list === undefined) index.set(key, [recording]);
  else list.push(recording);
};

const ascending = (a: number, b: number): number => a - b;

const sameList = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((value, i) => value === b[i]);

/** Counts [decisions]' gaps (recordings with no genre before) by outcome and reason. */
export const genrePilotCoverage = (
  decisions: readonly GenrePilotDecision[],
): GenrePilotCoverage => {
  const gaps = decisions.filter((d) => d.before.length === 0);
  const count = (outcome: GenreOutcome) => gaps.filter((d) => d.outcome === outcome).length;
  const reasons: Partial<Record<GenreDecisionReason, number>> = {};
  for (const gap of gaps) reasons[gap.reason] = (reasons[gap.reason] ?? 0) + 1;
  const confirmed = count("confirmed");
  return {
    missingAtBaseline: gaps.length,
    confirmed,
    provisional: count("provisional"),
    conflicting: count("conflicting"),
    unknown: count("unknown"),
    confirmedShare: { confirmed, of: gaps.length },
    reasons,
  };
};

/**
 * [baseline]'s identified recordings decided from the Library labels [label] describes: one
 * decision each, in the baseline's order, the coverage among its gaps, and the checks that no
 * label changed and nothing unconfirmed was applied. The same input gives the same answer.
 */
export const genrePilotFill = (
  copies: readonly PilotCopy[],
  baseline: GenrePilotBaseline,
  label: GenrePilotLabelSource,
): GenrePilotFill => {
  const recordings = baseline.recordings;
  const keys = recordings.map((r) => keysOf(r.copies.map((i) => copies[i]!)));
  const byAlbum = new Map<string, number[]>();
  const byArtist = new Map<string, number[]>();
  recordings.forEach((r, at) => {
    if (r.status !== "identified" || r.genres.length === 0) return;
    for (const album of keys[at]!.albums) addTo(byAlbum, album, at);
    for (const artist of keys[at]!.artists) addTo(byArtist, artist, at);
  });

  const claim = (scope: "albumEdition" | "artist", from: number): GenreClaim => ({
    source: label.source,
    origin: label.origin,
    version: label.version,
    rights: label.rights,
    scope,
    edition: null,
    genres: recordings[from]!.genres,
  });

  const decisions = recordings.flatMap((r, at): GenrePilotDecision[] => {
    if (r.status !== "identified") return [];
    const before = r.genres;
    const albumFrom = new Set<number>();
    const artistFrom = new Set<number>();
    if (before.length === 0) {
      for (const album of keys[at]!.albums)
        for (const from of byAlbum.get(album) ?? []) albumFrom.add(from);
      for (const artist of keys[at]!.artists)
        for (const from of byArtist.get(artist) ?? [])
          if (!albumFrom.has(from)) artistFrom.add(from);
    }
    const from = {
      // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh array; Hermes lacks toSorted
      albumEdition: [...albumFrom].sort(ascending),
      // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh array; Hermes lacks toSorted
      artist: [...artistFrom].sort(ascending),
    };
    const decision = decideGenre({
      fileTag: before,
      claims: [
        ...from.albumEdition.map((i) => claim("albumEdition", i)),
        ...from.artist.map((i) => claim("artist", i)),
      ],
    });
    const after = decision.local ? before : decision.outcome === "confirmed" ? decision.genres : [];
    return [
      {
        recording: at,
        copies: r.copies,
        before,
        outcome: decision.outcome,
        reason: decision.reason,
        genres: decision.genres,
        evidence: decision.evidence,
        from,
        preserved: decision.local,
        after,
      },
    ];
  });

  const coverage = genrePilotCoverage(decisions);
  const added = coverage.confirmed + coverage.provisional + coverage.conflicting + coverage.unknown;
  return {
    decisions,
    coverage,
    checks: {
      preservedChanged: decisions
        .filter((d) => d.before.length > 0 && (!d.preserved || !sameList(d.after, d.before)))
        .map((d) => d.recording),
      unconfirmedApplied: decisions
        .filter((d) => d.before.length === 0 && d.outcome !== "confirmed" && d.after.length > 0)
        .map((d) => d.recording),
      outcomesAddUp:
        decisions.length === baseline.identifiedRecordings &&
        coverage.missingAtBaseline === baseline.identifiedMissingGenre &&
        added === baseline.identifiedMissingGenre,
    },
  };
};
