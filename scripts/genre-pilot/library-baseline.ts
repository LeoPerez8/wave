/**
 * The whole-Library musical profile baseline (#2152): a device's Library copies, grouped into
 * recordings by the pilot's strict identity (Core's `strictRecordingIdentity`), and how many of
 * them have each sound field and a track-supported style. Aggregates only: no copy, title or
 * recording key leaves this module.
 */
import {
  genrePilotBaseline,
  songVersionsOf,
  strictRecordingIdentity,
  type PilotCopy,
} from "../../packages/core/src/index.ts";

/** The primary profile (energy, acousticness, valence) first, then the seven secondary fields. */
export const PROFILE_FIELDS = [
  "energy",
  "acousticness",
  "valence",
  "tempo",
  "danceability",
  "instrumentalness",
  "speechiness",
  "liveness",
  "key",
  "mode",
] as const;
export type ProfileField = (typeof PROFILE_FIELDS)[number];
const CORE_FIELDS = ["energy", "acousticness", "valence"] as const;

/**
 * A field's state in a feature cache that exists. A value counts as available; miss is a lookup
 * that answered without the field, pending one that hasn't answered, cleared the listener's (or
 * Wave's) explicit clear, unknown a recording the cache holds nothing about.
 */
export type FieldState = "miss" | "pending" | "cleared" | "unknown";

/**
 * How the device holds a copy: a file Wave downloaded (named by its download journal), a file it
 * imported (a file the journal doesn't name), a file whose source can't be told, a Library song
 * this device plays by streaming (no file here), or a copy from a source that keeps no origin.
 */
export type CopySource = "download" | "import" | "file" | "saved-stream" | "unknown";

/** One Library copy: Core's pilot copy, where it came from, and what the device knows of it. */
export interface LibraryCopy extends PilotCopy {
  readonly source: CopySource;
  /** Specific styles supported by this recording, by the origin that supports them. */
  readonly styleClaims?: readonly { readonly origin: string; readonly styles: readonly string[] }[];
  readonly fields?: Partial<Record<ProfileField, number | null>>;
  readonly states?: Partial<Record<ProfileField, FieldState>>;
}

export type FieldCounts = Record<"available" | FieldState | "unavailable", number>;

export interface LibraryBaseline {
  readonly copies: number;
  readonly identifiedRecordings: number;
  /** Copies of an identified recording beyond its first. */
  readonly duplicateCopies: number;
  readonly unresolvedGroups: number;
  readonly unresolvedCopies: number;
  /** Per source: its copies, the identified recordings with one, the unresolved groups with one. */
  readonly bySource: Readonly<
    Record<string, { copies: number; recordings: number; unresolvedGroups: number }>
  >;
  /** Identified recordings by the exact set of sources their copies come from ("a+b"). */
  readonly sourceOverlaps: Readonly<Record<string, number>>;
  /** Identified recordings whose title marks a version (Core's `songVersionsOf`). */
  readonly versionMarked: Readonly<Record<string, number>>;
  /**
   * Identified recordings with energy, acousticness and valence all known. The lower bound counts
   * every unresolved copy as a recording without a profile; the upper bound counts each unresolved
   * group as one recording with a profile, and so does any recording the cache might still fill.
   * Null when its denominator is 0.
   */
  readonly completeCoreProfile: {
    readonly recordings: number;
    readonly ofIdentified: number | null;
    readonly lowerBound: number | null;
    readonly upperBound: number | null;
    readonly lowerDenominator: number;
    readonly upperDenominator: number;
  };
  /** Identified recordings by each field's state. */
  readonly fields: Readonly<Record<ProfileField, FieldCounts>>;
  readonly styles: {
    /** Identified recordings with at least one supported style. */
    readonly recordings: number;
    /** Per evidence origin: the recordings it supports a style for, and its distinct style names. */
    readonly byOrigin: Readonly<Record<string, { recordings: number; styles: number }>>;
    /** Recordings whose styles come from more than one origin. */
    readonly multipleOrigins: number;
  };
}

const share = (part: number, whole: number): number | null => (whole === 0 ? null : part / whole);

const sortedRecord = <T>(entries: Iterable<readonly [string, T]>): Record<string, T> =>
  Object.fromEntries([...entries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

const hasValue = (value: number | null | undefined): value is number =>
  typeof value === "number" && Number.isFinite(value);

/** A recording's state for [field] across its copies: a clear outranks a value, then the rest. */
const fieldState = (
  rows: readonly LibraryCopy[],
  field: ProfileField,
  featureCache: boolean,
): keyof FieldCounts => {
  if (!featureCache) return "unavailable";
  const states = new Set(rows.map((row) => row.states?.[field]));
  if (states.has("cleared")) return "cleared";
  if (rows.some((row) => hasValue(row.fields?.[field]))) return "available";
  if (states.has("pending")) return "pending";
  if (states.has("miss")) return "miss";
  return "unknown";
};

/**
 * The baseline of [copies]. Copies are grouped as Core's strict identity groups them, so a file,
 * a download and a saved stream of one recording count once, and a live, remix or edit title
 * stays a recording of its own. With [featureCache] false the device has no feature cache, and
 * every field is unavailable rather than missed. The same copies in any order give the same
 * baseline.
 */
export const summarizeLibraryBaseline = (
  copies: readonly LibraryCopy[],
  { featureCache }: { readonly featureCache: boolean },
): LibraryBaseline => {
  const grouped = genrePilotBaseline(copies, strictRecordingIdentity).recordings;
  const identified = grouped
    .filter((group) => group.status === "identified")
    .map((group) => group.copies.map((index) => copies[index]!));
  const unresolved = grouped
    .filter((group) => group.status === "unresolved")
    .map((group) => group.copies.map((index) => copies[index]!));

  const bySource = new Map<
    string,
    { copies: number; recordings: number; unresolvedGroups: number }
  >();
  const sourceEntry = (source: string) => {
    const entry = bySource.get(source) ?? { copies: 0, recordings: 0, unresolvedGroups: 0 };
    bySource.set(source, entry);
    return entry;
  };
  for (const row of copies) sourceEntry(row.source).copies++;
  const overlaps = new Map<string, number>();
  for (const rows of identified) {
    const sources = [...new Set(rows.map((row) => row.source))].sort();
    for (const source of sources) sourceEntry(source).recordings++;
    const key = sources.join("+");
    overlaps.set(key, (overlaps.get(key) ?? 0) + 1);
  }
  for (const rows of unresolved)
    for (const source of new Set(rows.map((row) => row.source)))
      sourceEntry(source).unresolvedGroups++;

  const versions = new Map<string, number>();
  for (const rows of identified)
    for (const version of songVersionsOf({ title: rows[0]!.title, artists: [rows[0]!.credit] }))
      versions.set(version, (versions.get(version) ?? 0) + 1);

  const fields = Object.fromEntries(
    PROFILE_FIELDS.map((field) => {
      const counts: FieldCounts = {
        available: 0,
        miss: 0,
        pending: 0,
        cleared: 0,
        unknown: 0,
        unavailable: 0,
      };
      for (const rows of identified) counts[fieldState(rows, field, featureCache)]++;
      return [field, counts];
    }),
  ) as Record<ProfileField, FieldCounts>;

  let complete = 0;
  let possible = 0;
  for (const rows of identified) {
    const states = CORE_FIELDS.map((field) => fieldState(rows, field, featureCache));
    if (states.every((state) => state === "available")) complete++;
    if (states.every((state) => state !== "miss" && state !== "cleared")) possible++;
  }
  const lowerDenominator =
    identified.length + unresolved.reduce((sum, rows) => sum + rows.length, 0);
  const upperDenominator = identified.length + unresolved.length;

  const styleOrigins = new Map<string, { recordings: number; styles: Set<string> }>();
  let styled = 0;
  let multipleOrigins = 0;
  for (const rows of identified) {
    const origins = new Set<string>();
    for (const row of rows)
      for (const claim of row.styleClaims ?? []) {
        if (claim.styles.length === 0) continue;
        const entry = styleOrigins.get(claim.origin) ?? {
          recordings: 0,
          styles: new Set<string>(),
        };
        styleOrigins.set(claim.origin, entry);
        for (const style of claim.styles) entry.styles.add(style);
        origins.add(claim.origin);
      }
    for (const origin of origins) styleOrigins.get(origin)!.recordings++;
    if (origins.size > 0) styled++;
    if (origins.size > 1) multipleOrigins++;
  }

  return {
    copies: copies.length,
    identifiedRecordings: identified.length,
    duplicateCopies: identified.reduce((sum, rows) => sum + rows.length - 1, 0),
    unresolvedGroups: unresolved.length,
    unresolvedCopies: lowerDenominator - identified.length,
    bySource: sortedRecord(bySource),
    sourceOverlaps: sortedRecord(overlaps),
    versionMarked: sortedRecord(versions),
    completeCoreProfile: {
      recordings: complete,
      ofIdentified: share(complete, identified.length),
      lowerBound: share(complete, lowerDenominator),
      upperBound: share(possible + unresolved.length, upperDenominator),
      lowerDenominator,
      upperDenominator,
    },
    fields,
    styles: {
      recordings: styled,
      byOrigin: sortedRecord(
        [...styleOrigins].map(([origin, entry]) => [
          origin,
          { recordings: entry.recordings, styles: entry.styles.size },
        ]),
      ),
      multipleOrigins,
    },
  };
};

/**
 * How a grown Library compares with a frozen cohort, by recording under Core's strict identity:
 * recordings in both, only in the cohort (left the Library), only in the Library (new), and groups
 * of copies whose identity neither settles. Sources and order of the copies don't matter.
 */
export const compareCohorts = (
  frozen: readonly PilotCopy[],
  current: readonly PilotCopy[],
): { shared: number; onlyFrozen: number; onlyCurrent: number; unresolvedGroups: number } => {
  const all = [...frozen, ...current];
  const counts = { shared: 0, onlyFrozen: 0, onlyCurrent: 0, unresolvedGroups: 0 };
  for (const group of genrePilotBaseline(all, strictRecordingIdentity).recordings) {
    if (group.status === "unresolved") {
      counts.unresolvedGroups++;
      continue;
    }
    const inFrozen = group.copies.some((index) => index < frozen.length);
    const inCurrent = group.copies.some((index) => index >= frozen.length);
    if (inFrozen && inCurrent) counts.shared++;
    else if (inFrozen) counts.onlyFrozen++;
    else counts.onlyCurrent++;
  }
  return counts;
};
