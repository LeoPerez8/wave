import { songLength, sumLengths } from "./selectionLength.ts";
import { listDuration, type ListDurationText } from "./time.ts";

/** A "Disc n" head an album's tracklist shows before the row at [at]. */
export interface DiscHead {
  readonly disc: number;
  readonly at: number;
}

/**
 * Where an album's tracklist shows its "Disc n" heads (docs/spec.md, Album page), given each
 * row's disc in the order shown: a Library track's disc number (null: untagged, so disc 1), or
 * undefined for a streamed song, which neither leads a disc nor ends one. An album with one
 * disc shows none.
 */
export const albumDiscHeads = (discs: readonly (number | null | undefined)[]): DiscHead[] => {
  const known = discs.filter((disc) => disc !== undefined).map((disc) => disc ?? 1);
  if (new Set(known).size < 2) return [];
  const heads: DiscHead[] = [];
  let current: number | null = null;
  discs.forEach((tagged, at) => {
    if (tagged === undefined) return;
    const disc = tagged ?? 1;
    if (disc !== current) heads.push({ disc, at });
    current = disc;
  });
  return heads;
};

/** The songs of an album's disc [disc], in album order: its Library tracks, an untagged one on disc 1. */
export const albumDiscSongs = <T extends { readonly discNumber: number | null }>(
  tracks: readonly T[],
  disc: number,
): T[] => tracks.filter((track) => (track.discNumber ?? 1) === disc);

/** The words a disc's head is read in: Core's catalogue `library`. */
export interface DiscHeadWords extends ListDurationText {
  readonly disc: (disc: number) => string;
  /** "Disc 2 · 46 min". */
  readonly discLength: (disc: number, length: string) => string;
  /** "Disc 2, 46 minutes". */
  readonly discLengthSpoken: (disc: number, length: string) => string;
  /** The head's ⋯ button: "Disc 2 options". */
  readonly discOptions: (disc: number) => string;
  /** A length as TalkBack says it, below an hour: "46 minutes". */
  readonly minutesSpoken: (count: number) => string;
  /** From an hour up: "1 hour 18 minutes". */
  readonly hoursSpoken: (hours: number, minutes: number) => string;
}

/** What a disc's head shows ([line]), what TalkBack reads for it ([spoken]) and its ⋯ button's label. */
export interface DiscHeadText {
  readonly line: string;
  readonly spoken: string;
  readonly options: string;
}

/**
 * Disc [disc]'s head (docs/spec.md, Album page) from its [songs] (`albumDiscSongs`): its number
 * and length, "Disc 2 · 46 min" (`listDuration`), or only its number when no length is known.
 */
export const discHeadText = (
  disc: number,
  songs: readonly { readonly durationMs: number | null }[],
  words: DiscHeadWords,
): DiscHeadText => {
  // Known lengths only, as a selection sums them; the head shows no "at least".
  const { ms } = sumLengths(songs.map((song) => songLength(song.durationMs)));
  const length = listDuration(ms, words);
  const spoken = listDuration(ms, { minutes: words.minutesSpoken, hours: words.hoursSpoken });
  return {
    line: length === null ? words.disc(disc) : words.discLength(disc, length),
    spoken: spoken === null ? words.disc(disc) : words.discLengthSpoken(disc, spoken),
    options: words.discOptions(disc),
  };
};
