/**
 * The genre pilot's strict recording identity (#2079, #2085): which copies of the frozen sample
 * are one recording, which are different recordings, and which can't be told apart and stay
 * unresolved with a reason. Pilot only: the app keeps one entry per song with `sameEntrySong`.
 *
 * No single signal proves two copies are one recording. Proof is either
 * - the same video id, a title that agrees (`recordingMatchTitle`), and nothing against it:
 *   an artist in common when both credits name one, lengths within 3 s when both are known; or
 * - without a shared video id, everything at once: the same title, the same first artist, both
 *   lengths known and within 3 s, and albums that mark the same versions (live, acoustic,
 *   instrumental, a cappella, remix, karaoke, demo, slowed, sped up). A local copy and a
 *   streamed copy match this way, and so do two copies without a video id.
 * Copies are different recordings when, without a shared video id, their titles differ (a title
 * keeps its "(Live)", "- Acapella" or "(Remix)" note, only a remaster note or a featured credit
 * aside), they share no artist, or their lengths are more than 3 s apart.
 */

import { splitCredit } from "./credits.ts";
import type { PilotCopy, RecordingIdentity } from "./genrePilot.ts";
import { UNKNOWN_ARTIST } from "./library.ts";
import { normalizeSearchText } from "./search.ts";
import { recordingMatchTitle } from "./ytMusic.ts";

/** Why two copies linked by a video id or a title can't be called one recording or two. */
export type UnresolvedIdentityReason =
  /** One video id, but the titles disagree. */
  | "videoIdTitleConflict"
  /** One video id, but the credits share no artist. */
  | "videoIdCreditConflict"
  /** One video id, but the lengths are more than 3 s apart. */
  | "videoIdLengthConflict"
  /** Title, credit and album agree, but a copy's length is unknown. */
  | "lengthUnknown"
  /** Title and length agree, but a credit names no artist or the first artists differ. */
  | "creditUnclear"
  /** Title, credit and length agree, but one album marks a version the other doesn't. */
  | "albumVersion"
  /** Each copy is linked to another, but two of them are different recordings. */
  | "chain";

/** The reasons in the order a report lists them. */
export const UNRESOLVED_IDENTITY_REASONS: readonly UnresolvedIdentityReason[] = [
  "videoIdTitleConflict",
  "videoIdCreditConflict",
  "videoIdLengthConflict",
  "lengthUnknown",
  "creditUnclear",
  "albumVersion",
  "chain",
];

/** Two copies compared: one recording, two, or not settled and why. */
export type RecordingComparison =
  | { readonly verdict: "same" }
  | { readonly verdict: "different" }
  | { readonly verdict: "unresolved"; readonly reason: UnresolvedIdentityReason };

const SAME: RecordingComparison = { verdict: "same" };
const DIFFERENT: RecordingComparison = { verdict: "different" };
const unresolved = (reason: UnresolvedIdentityReason): RecordingComparison => ({
  verdict: "unresolved",
  reason,
});

/** Lengths this close are one recording, as Wave's matching allows (`recordingMatches`). */
const SAME_LENGTH_MS = 3000;

const PLUS = /\s*\+\s*/u;
const UNKNOWN = normalizeSearchText(UNKNOWN_ARTIST);

/** The artists a credit names, first first, as Wave's matching splits and compares them. */
export const artistNames = (credit: string): string[] =>
  credit
    .split(PLUS)
    .flatMap((part) => splitCredit(part))
    .map(normalizeSearchText)
    .filter((name) => name !== "" && name !== UNKNOWN);

/**
 * Album words that mark another version of its songs. `songVersionsOf` reads song titles, where
 * "live" counts only in a note; an album title says it plainly ("Live at Wembley", "Acapellas and
 * Instrumentals"), so whole words anywhere in it count, plurals too.
 */
const ALBUM_VERSION_WORDS: readonly (readonly [string, string])[] = [
  ["live", "live"],
  ["ao vivo", "live"],
  ["en vivo", "live"],
  ["acoustic", "acoustic"],
  ["acustico", "acoustic"],
  ["unplugged", "acoustic"],
  ["instrumental", "instrumental"],
  ["instrumentals", "instrumental"],
  ["acapella", "acapella"],
  ["acapellas", "acapella"],
  ["a cappella", "acapella"],
  ["acappella", "acapella"],
  ["remix", "remix"],
  ["remixes", "remix"],
  ["remixed", "remix"],
  ["karaoke", "karaoke"],
  ["demo", "demo"],
  ["demos", "demo"],
  ["slowed", "slowed"],
  ["sped up", "spedUp"],
];

/** The versions [album] marks, in the list's order, as one string to compare. */
const albumVersions = (album: string | null): string => {
  if (album === null) return "";
  const text = ` ${normalizeSearchText(album)} `;
  const marked = new Set(
    ALBUM_VERSION_WORDS.flatMap(([words, version]) =>
      text.includes(` ${words} `) ? [version] : [],
    ),
  );
  return [...marked].join(" ");
};

const lengthsApart = (a: number, b: number): boolean => Math.abs(a - b) > SAME_LENGTH_MS;

/**
 * Whether [a] and [b] are one recording, two, or can't be told (see the module's rules). A video
 * id, a title or a credit alone never makes them one.
 */
export const compareRecordingCopies = (a: PilotCopy, b: PilotCopy): RecordingComparison => {
  const titleA = recordingMatchTitle(a.title);
  const sameTitle = titleA !== "" && titleA === recordingMatchTitle(b.title);
  const artistsA = artistNames(a.credit);
  const artistsB = artistNames(b.credit);
  const bothCredited = artistsA.length > 0 && artistsB.length > 0;
  const shareArtist = artistsA.some((name) => artistsB.includes(name));
  const bothLengths = a.durationMs !== null && b.durationMs !== null;
  const lengthsDiffer = bothLengths && lengthsApart(a.durationMs!, b.durationMs!);

  if (a.videoId !== null && a.videoId === b.videoId) {
    if (!sameTitle) return unresolved("videoIdTitleConflict");
    if (bothCredited && !shareArtist) return unresolved("videoIdCreditConflict");
    if (lengthsDiffer) return unresolved("videoIdLengthConflict");
    return SAME;
  }
  if (!sameTitle || (bothCredited && !shareArtist) || lengthsDiffer) return DIFFERENT;
  if (!bothCredited || artistsA[0] !== artistsB[0]) return unresolved("creditUnclear");
  if (!bothLengths) return unresolved("lengthUnknown");
  if (albumVersions(a.album) !== albumVersions(b.album)) return unresolved("albumVersion");
  return SAME;
};

/**
 * The pilot's recording identity: copies are compared when they share a video id or a title
 * (`recordingMatchTitle`), and settled by `compareRecordingCopies`.
 */
export const strictRecordingIdentity: RecordingIdentity = {
  keys: (copy) => {
    const title = recordingMatchTitle(copy.title);
    return [
      ...(copy.videoId === null ? [] : [`video\u001f${copy.videoId}`]),
      ...(title === "" ? [] : [`title\u001f${title}`]),
    ];
  },
  compare: compareRecordingCopies,
};
