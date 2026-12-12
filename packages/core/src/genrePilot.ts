/**
 * The genre evidence pilot's baseline (#2079, #2082): the frozen sample's copies, grouped into
 * recordings by a recording identity (the pilot's strict one, or Wave's current one to compare),
 * and where their genres stand today.
 * Offline and read-only: the pilot's command reads and writes the files, Core decides.
 */

import { identityKey, normalizeTrack } from "./library.ts";
import { sameEntrySong, type EntrySong } from "./oneEntryPerSong.ts";
import {
  UNRESOLVED_IDENTITY_REASONS,
  strictRecordingIdentity,
  type RecordingComparison,
  type UnresolvedIdentityReason,
} from "./strictRecordingIdentity.ts";
import { recordingMatchTitle } from "./ytMusic.ts";

/**
 * The version of the rules this module applies. Bump it whenever a change would give another
 * decision or total for the same frozen sample, so two reports name the rules they came from.
 */
export const GENRE_PILOT_RULES_VERSION = "genre-pilot/3";

/** One copy of a song in the sample: only what the pilot needs, no account, path or play. */
export interface PilotCopy {
  /** The YouTube video id; null for a copy without one. */
  readonly videoId: string | null;
  readonly title: string;
  readonly credit: string;
  /** The album title as tagged; null without one. */
  readonly album: string | null;
  /** The length in ms; null when unknown. */
  readonly durationMs: number | null;
  /** The genre tag as stored, unparsed; null without one. */
  readonly genre: string | null;
}

/** A copy as the frozen file stores it: `[videoId, title, credit, album, durationMs, genre]`. */
export type FrozenPilotRow = readonly [
  string | null,
  string,
  string,
  string | null,
  number | null,
  string | null,
];

const textOrNull = (value: unknown): string | null | undefined =>
  value === null ? null : typeof value === "string" ? (value === "" ? null : value) : undefined;

const lengthOf = (value: unknown): number | null | undefined => {
  if (value === null) return null;
  const ms = typeof value === "string" ? Number(value) : value;
  if (typeof ms !== "number" || !Number.isFinite(ms)) return undefined;
  return ms > 0 ? Math.round(ms) : null;
};

const readCopy = (row: unknown): PilotCopy | null => {
  if (!Array.isArray(row) || row.length < 6) return null;
  // A seventh column (the aggregate's occurrence count) only chose the sample: it is dropped.
  const [videoId, title, credit, album, durationMs, genre] = row.map((value, i) =>
    i === 4 ? lengthOf(value) : textOrNull(value),
  );
  if (typeof title !== "string" || typeof credit !== "string") return null;
  if (videoId === undefined || album === undefined || genre === undefined) return null;
  if (durationMs === undefined) return null;
  return {
    videoId: videoId as string | null,
    title,
    credit,
    album: album as string | null,
    durationMs: durationMs as number | null,
    genre: genre as string | null,
  };
};

const compareText = (a: string | null, b: string | null): number =>
  (a ?? "") < (b ?? "") ? -1 : (a ?? "") > (b ?? "") ? 1 : 0;

const compareCopies = (a: PilotCopy, b: PilotCopy): number =>
  compareText(a.videoId, b.videoId) ||
  compareText(a.title, b.title) ||
  compareText(a.credit, b.credit) ||
  compareText(a.album, b.album) ||
  (a.durationMs ?? 0) - (b.durationMs ?? 0) ||
  compareText(a.genre, b.genre);

/**
 * The copies [rows] give, in one fixed order whatever order they came in, and how many rows
 * weren't copies (fewer than six columns, or a title or credit that isn't text). Takes the
 * Library aggregate's rows (`[videoId, title, credit, album, durationMs, genre, count]`) or a
 * frozen file's (`frozenGenrePilotRows`); null when [rows] isn't a list.
 */
export const genrePilotCopies = (
  rows: unknown,
): { copies: PilotCopy[]; skipped: number } | null => {
  if (!Array.isArray(rows)) return null;
  const copies = rows.flatMap((row) => readCopy(row) ?? []);
  // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh array; Hermes lacks toSorted
  copies.sort(compareCopies);
  return { copies, skipped: rows.length - copies.length };
};

/** [copies] as the frozen file stores them. */
export const frozenGenrePilotRows = (copies: readonly PilotCopy[]): FrozenPilotRow[] =>
  copies.map((c) => [c.videoId, c.title, c.credit, c.album, c.durationMs, c.genre]);

/**
 * How copies are told to be one recording: Wave's current rule (`currentRecordingIdentity`) or
 * the pilot's strict one (`strictRecordingIdentity`, #2085). Two copies of one recording share
 * at least one of their [keys]; copies sharing none are never compared. [compare] is asked of
 * each pair that shares one: copies it calls the same or can't settle are linked, and a group of
 * linked copies is one recording only when every pair in it is the same.
 */
export interface RecordingIdentity {
  readonly keys: (copy: PilotCopy) => readonly string[];
  readonly compare: (a: PilotCopy, b: PilotCopy) => RecordingComparison;
}

const entrySong = (copy: PilotCopy): EntrySong => ({
  recordingKey: null,
  videoId: copy.videoId,
  title: copy.title,
  artists: copy.credit === "" ? [] : [copy.credit],
  durationMs: copy.durationMs,
});

/**
 * Wave's recording identity today, as one playlist keeps one entry per song (`sameEntrySong`):
 * one video id, or the same title (`recordingMatchTitle`), a shared artist and lengths within
 * 3 seconds.
 */
export const currentRecordingIdentity: RecordingIdentity = {
  keys: (copy) => {
    const title = recordingMatchTitle(copy.title);
    return [
      ...(copy.videoId === null ? [] : [`video\u001f${copy.videoId}`]),
      ...(title === "" ? [] : [`title\u001f${title}`]),
    ];
  },
  compare: (a, b) =>
    sameEntrySong(entrySong(a), entrySong(b)) ? { verdict: "same" } : { verdict: "different" },
};

/**
 * The genres a copy's tag gives, as the Library reads a file's genre tag (`normalizeTrack`):
 * blank and a bare ID3v1 number like "(17)" are none.
 */
const copyGenres = (copy: PilotCopy): readonly string[] =>
  copy.genre === null ? [] : normalizeTrack({ path: "", genre: copy.genre }).genres;

/** One recording of the sample, or copies whose identity the rule can't settle. */
export interface GenrePilotRecording {
  /**
   * identified: every copy is the same recording as every other. unresolved: the copies are
   * linked through one another, but some pair isn't the same recording.
   */
  readonly status: "identified" | "unresolved";
  /** Its copies, as indexes into the sample's copies, in order. */
  readonly copies: readonly number[];
  /** Every genre its copies carry, each once (case and spacing aside), first met first. */
  readonly genres: readonly string[];
  /** Why an unresolved group isn't one recording, each once, in report order; empty otherwise. */
  readonly reasons: readonly UnresolvedIdentityReason[];
}

/** The baseline report: the sample's genres as Wave classifies them today. */
export interface GenrePilotBaseline {
  readonly rulesVersion: string;
  readonly inputCopies: number;
  readonly identifiedRecordings: number;
  /** Groups of linked copies that aren't one recording, and how many copies they hold. */
  readonly unresolvedIdentities: number;
  readonly unresolvedCopies: number;
  /** How many unresolved groups give each reason (a group may give several). */
  readonly unresolvedReasons: Readonly<Record<UnresolvedIdentityReason, number>>;
  readonly identifiedWithGenre: number;
  /** Identified recordings none of whose copies has a genre: the pilot's gaps. */
  readonly identifiedMissingGenre: number;
  /** Identified recordings whose copies carry more than one genre: not an identity question. */
  readonly identifiedWithSeveralGenres: number;
  /** Every recording and unresolved group, ordered by its first copy. */
  readonly recordings: readonly GenrePilotRecording[];
}

const root = (parent: number[], i: number): number => {
  let at = i;
  while (parent[at] !== at) {
    parent[at] = parent[parent[at]!]!;
    at = parent[at]!;
  }
  return at;
};

const groupCopies = (copies: readonly PilotCopy[], identity: RecordingIdentity): number[][] => {
  const parent = copies.map((_, i) => i);
  const byKey = new Map<string, number[]>();
  copies.forEach((copy, i) => {
    for (const key of new Set(identity.keys(copy))) {
      const sharing = byKey.get(key);
      if (sharing === undefined) byKey.set(key, [i]);
      else sharing.push(i);
    }
  });
  for (const sharing of byKey.values())
    for (let a = 0; a < sharing.length; a++)
      for (let b = a + 1; b < sharing.length; b++) {
        const i = sharing[a]!;
        const j = sharing[b]!;
        const ri = root(parent, i);
        const rj = root(parent, j);
        if (ri !== rj && identity.compare(copies[i]!, copies[j]!).verdict !== "different")
          parent[Math.max(ri, rj)] = Math.min(ri, rj);
      }
  const groups = new Map<number, number[]>();
  copies.forEach((_, i) => {
    const r = root(parent, i);
    const group = groups.get(r);
    if (group === undefined) groups.set(r, [i]);
    else group.push(i);
  });
  return [...groups.values()];
};

/** Why [group] isn't one recording, in report order: empty when every pair is the same. */
const groupReasons = (
  group: readonly number[],
  copies: readonly PilotCopy[],
  identity: RecordingIdentity,
): UnresolvedIdentityReason[] => {
  const reasons = new Set<UnresolvedIdentityReason>();
  group.forEach((i, a) => {
    for (const j of group.slice(a + 1)) {
      const comparison = identity.compare(copies[i]!, copies[j]!);
      if (comparison.verdict === "unresolved") reasons.add(comparison.reason);
      else if (comparison.verdict === "different") reasons.add("chain");
    }
  });
  return UNRESOLVED_IDENTITY_REASONS.filter((reason) => reasons.has(reason));
};

/**
 * Where [copies]' genres stand today: their recordings by [identity] (the pilot's strict one by
 * default), and which identified ones have a genre. The same copies give the same answer every
 * time.
 */
export const genrePilotBaseline = (
  copies: readonly PilotCopy[],
  identity: RecordingIdentity = strictRecordingIdentity,
): GenrePilotBaseline => {
  const recordings = groupCopies(copies, identity).map((group): GenrePilotRecording => {
    const genres = new Map<string, string>();
    for (const i of group)
      for (const genre of copyGenres(copies[i]!))
        if (!genres.has(identityKey(genre))) genres.set(identityKey(genre), genre);
    const reasons = groupReasons(group, copies, identity);
    return {
      status: reasons.length === 0 ? "identified" : "unresolved",
      copies: group,
      genres: [...genres.values()],
      reasons,
    };
  });
  const identified = recordings.filter((r) => r.status === "identified");
  const unresolved = recordings.filter((r) => r.status === "unresolved");
  const withGenre = identified.filter((r) => r.genres.length > 0).length;
  return {
    rulesVersion: GENRE_PILOT_RULES_VERSION,
    inputCopies: copies.length,
    identifiedRecordings: identified.length,
    unresolvedIdentities: unresolved.length,
    unresolvedCopies: unresolved.reduce((sum, r) => sum + r.copies.length, 0),
    unresolvedReasons: Object.fromEntries(
      UNRESOLVED_IDENTITY_REASONS.map((reason) => [
        reason,
        unresolved.filter((r) => r.reasons.includes(reason)).length,
      ]),
    ) as Record<UnresolvedIdentityReason, number>,
    identifiedWithGenre: withGenre,
    identifiedMissingGenre: identified.length - withGenre,
    identifiedWithSeveralGenres: identified.filter((r) => r.genres.length > 1).length,
    recordings,
  };
};
