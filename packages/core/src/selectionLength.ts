/**
 * How long a selection plays, for selection mode's heading ("8 selected ·
 * 31 min"): the sum of its songs' lengths, songs of a selected album, artist,
 * genre or playlist included. A song whose length isn't known (a YT Music song
 * without one, a file read as 0) adds nothing and makes the sum a floor: "at
 * least 31 min".
 */

import { drawnTextScale, drawnTextSize, type DrawnTextSizes } from "./drawnTextSize.ts";
import { linesOf, textEm } from "./textFit.ts";
import { listDuration, type ListDurationText } from "./time.ts";

/** A selection's known length, and whether any of its songs' is unknown (`partial`). */
export interface SelectionLength {
  readonly ms: number;
  readonly partial: boolean;
}

/** Nothing selected. */
export const NO_LENGTH: SelectionLength = { ms: 0, partial: false };

/** An item none of whose length is known (a YT Music album, say). */
export const UNKNOWN_LENGTH: SelectionLength = { ms: 0, partial: true };

const isKnown = (ms: number | null | undefined): ms is number =>
  typeof ms === "number" && Number.isFinite(ms) && ms > 0;

/** One song's length: [ms] when known (a positive number), else unknown. */
export const songLength = (ms: number | null | undefined): SelectionLength =>
  isKnown(ms) ? { ms, partial: false } : UNKNOWN_LENGTH;

/** A list's length from its total: [ms] summed, and [unknownCount] songs with no length. */
export const listLength = (ms: number, unknownCount: number): SelectionLength => ({
  ms: isKnown(ms) ? ms : 0,
  partial: unknownCount > 0,
});

/** [lengths] summed: partial when any of them is. */
export const sumLengths = (lengths: Iterable<SelectionLength>): SelectionLength => {
  let ms = 0;
  let partial = false;
  for (const length of lengths) {
    ms += length.ms;
    partial ||= length.partial;
  }
  return { ms, partial };
};

/** The words a selection's length is shown and read in: Core's catalogue `library`. */
export interface SelectionLengthText extends ListDurationText {
  /** "at least 31 min", "at least 31 minutes". */
  readonly atLeast: (length: string) => string;
  /** A length as TalkBack says it, below an hour: "31 minutes". */
  readonly minutesSpoken: (count: number) => string;
  /** From an hour up: "2 hours 14 minutes". */
  readonly hoursSpoken: (hours: number, minutes: number) => string;
  /**
   * The count with the length: "8 selected · 31 min", a non-breaking space after the dot so a
   * heading too long for its line wraps before it.
   */
  readonly countLength: (count: string, length: string) => string;
  /** As TalkBack reads it: "8 selected, 31 minutes". */
  readonly countLengthSpoken: (count: string, length: string) => string;
}

/** Selection mode's heading, shown ("8 selected · 31 min") and read ("8 selected, 31 minutes"). */
export interface SelectionHeading {
  readonly text: string;
  readonly label: string;
}

/**
 * The heading for [count] (the catalogue's "8 selected", "3 albums") with
 * [length]: rounded to the minute as a list's length is (`listDuration`), shown
 * and spoken; the count alone when no length is known.
 */
export const selectionHeading = (
  count: string,
  length: SelectionLength,
  text: SelectionLengthText,
): SelectionHeading => {
  const shown = listDuration(length.ms, text);
  const spoken = listDuration(length.ms, { minutes: text.minutesSpoken, hours: text.hoursSpoken });
  if (shown === null || spoken === null) return { text: count, label: count };
  const floor = (words: string) => (length.partial ? text.atLeast(words) : words);
  return {
    text: text.countLength(count, floor(unbroken(shown))),
    label: text.countLengthSpoken(count, floor(spoken)),
  };
};

/**
 * A heading too long for its line (pt-BR at large text, beside All and Done) wraps where it
 * reads well: before the dot, so the count keeps its line, and never between a number and its
 * unit in the length ("1 h", "42 min"). The count itself may wrap at its space rather than break
 * a word.
 */
const unbroken = (length: string): string => length.replace(/(\d) /g, "$1\u00a0");

/** The heading's size at font scale 1 (Title 3), and its buttons' (Body). */
const HEADING_SIZE = 20;
const BUTTON_SIZE = 16;
/** A header button's least width, its touch target. */
const BUTTON_TARGET = 48;
/** The most one line of the heading grows: it fills the header's 48dp row. */
const LINE_MAX_SCALE = 1.8;
/** The least a heading shrinks to, as it would to stay within two lines. */
const LEAST_SCALE = 0.7;

/**
 * What the heading [text] scales by where the phone draws text at [sizes], judged before layout, so it stays within the
 * header it covers: as the font does while it takes one line, and no more than at font scale 1
 * once it needs two (their height then is the header's), less when two aren't enough. It has the
 * row [width] wide less its [buttons] (All and Done, by their labels) and the [gaps] between.
 */
export const selectionHeadingScale = (
  text: string,
  {
    width,
    buttons,
    gaps,
    sizes,
  }: {
    readonly width: number;
    readonly buttons: readonly string[];
    readonly gaps: number;
    readonly sizes: DrawnTextSizes;
  },
): number => {
  const grown = drawnTextScale(sizes, HEADING_SIZE);
  const taken = buttons.reduce(
    (sum, label) =>
      sum + Math.max(BUTTON_TARGET, textEm(label) * drawnTextSize(sizes, BUTTON_SIZE)),
    gaps,
  );
  const lines = (scale: number): number => linesOf(text, width - taken, HEADING_SIZE * scale);
  const line = Math.min(grown, LINE_MAX_SCALE);
  if (lines(line) === 1) return line;
  let scale = Math.min(grown, 1);
  while (scale > LEAST_SCALE && lines(scale) > 2) scale -= 0.05;
  return scale;
};

/** What the lengths need to know about a song (the client's `SongRow`). */
export interface LengthSong {
  readonly id: number;
  readonly durationMs: number;
  readonly albumId: number;
  /** Every artist its credit names. */
  readonly artistIds: readonly number[];
}

/** What the lengths need to know about an album (the client's `AlbumRow`). */
export interface LengthAlbum {
  readonly id: number;
  /** Every artist its album artist credit names. */
  readonly albumArtistIds: readonly number[];
}

/** The Library's rows in memory: its songs and albums. */
export interface LengthRows {
  readonly songs: readonly LengthSong[];
  readonly albums: readonly LengthAlbum[];
}

/** Each album's and artist's length, and any songs', from rows already in memory. */
export interface LibraryLengths {
  /** Undefined when the rows hold no song of it. */
  readonly album: (id: number) => SelectionLength | undefined;
  /** An artist's songs: credited to them, or on an album credited to them (each once). */
  readonly artist: (id: number) => SelectionLength | undefined;
  /**
   * The songs [ids], each once: a genre's as it lists them, which their own tags don't say. One the
   * rows don't hold is unknown.
   */
  readonly songs: (ids: Iterable<number>) => SelectionLength;
}

const add = <K>(map: Map<K, SelectionLength>, key: K, length: SelectionLength): void => {
  const sum = map.get(key);
  map.set(
    key,
    sum === undefined ? length : { ms: sum.ms + length.ms, partial: sum.partial || length.partial },
  );
};

/** Lengths over [rows], summed in one pass. */
export const createLibraryLengths = (rows: LengthRows): LibraryLengths => {
  const albumCredits = new Map(rows.albums.map((album) => [album.id, album.albumArtistIds]));
  const built = {
    albums: new Map<number, SelectionLength>(),
    artists: new Map<number, SelectionLength>(),
    songs: new Map<number, SelectionLength>(),
  };
  for (const song of rows.songs) {
    const length = songLength(song.durationMs);
    add(built.albums, song.albumId, length);
    built.songs.set(song.id, length);
    const artists = new Set(song.artistIds);
    for (const artistId of albumCredits.get(song.albumId) ?? []) artists.add(artistId);
    for (const artistId of artists) add(built.artists, artistId, length);
  }

  return {
    album: (id) => built.albums.get(id),
    artist: (id) => built.artists.get(id),
    songs: (ids) =>
      sumLengths([...new Set(ids)].map((id) => built.songs.get(id) ?? UNKNOWN_LENGTH)),
  };
};
