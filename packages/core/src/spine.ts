/**
 * The spine's rules: where each letter (A to Z) or date (years, or one year's months, #2660)
 * sits on it, which row a finger at any height jumps to, and how screen-reader steps move
 * through it.
 */

import { alphabetIndex, type IndexEntry } from "./browse.ts";
import { formatDate } from "./formatting.ts";
import { catalogueOf, type AppLanguage } from "./localisation.ts";
import type { ReleaseDate } from "./releaseDate.ts";

/** Every place on the spine, in the order `sortKey` files names: A to Z, then `#`. */
const ALPHABET: readonly string[] = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ", "#"];

/** Lists shorter than this fit in a couple of screens and go without a spine. */
const SPINE_MIN_ROWS = 24;

/**
 * The letters a list ordered by sort key shows on its spine, each with its
 * first row; none for a short list or one filed under a single letter.
 */
export const spineEntries = (sortKeys: readonly string[]): readonly IndexEntry[] => {
  if (sortKeys.length < SPINE_MIN_ROWS) return [];
  const entries = alphabetIndex(sortKeys);
  return entries.length > 1 ? entries : [];
};

/** What a list sorted by date files a row under: a time (epoch ms) or a release date; none for an undated row. */
export type SpineDate = number | ReleaseDate | null | undefined;

/**
 * The places of a list ordered by date (either way), each with its first row: its years
 * (`2024`), or the months of the one year it falls in (`2024-06`). A row without a date has no
 * place, nor does one known only by its year among months. None for a short list or a single
 * place, as with letters. The places name no language: `spineLabel` and `spineName` do.
 */
export const dateSpineEntries = (dates: readonly SpineDate[]): readonly IndexEntry[] => {
  if (dates.length < SPINE_MIN_ROWS) return [];
  const years: IndexEntry[] = [];
  const months: IndexEntry[] = [];
  // The month the last time read falls in: its other rows cost two comparisons, not a calendar.
  let from = 0;
  let until = 0;
  dates.forEach((date, index) => {
    if (!date) return;
    let place: string;
    if (typeof date === "number") {
      if (date >= from && date < until) return;
      const day = new Date(date);
      const year = day.getFullYear();
      const month = day.getMonth();
      from = new Date(year, month, 1).getTime();
      until = new Date(year, month + 1, 1).getTime();
      place = `${year}-${String(month + 1).padStart(2, "0")}`;
    } else place = date.slice(0, 7);
    const year = place.slice(0, 4);
    if (years.at(-1)?.letter !== year) years.push({ letter: year, index });
    if (place !== year && months.at(-1)?.letter !== place) months.push({ letter: place, index });
  });
  const entries = years.length > 1 ? years : months;
  return entries.length > 1 ? entries : [];
};

/** Whether a spine's place is a month (`2024-06`) rather than a year or a letter. */
const isMonth = (letter: string): boolean => letter.length > 4;

/** What a spine's places are, which its label and hint say: letters, years or months. */
export const spineKind = (entries: readonly IndexEntry[]): "letters" | "years" | "months" => {
  const letter = entries[0]?.letter;
  return letter === undefined || ALPHABET.includes(letter)
    ? "letters"
    : isMonth(letter)
      ? "months"
      : "years";
};

/** How a place is drawn on the spine: the letter, the year, or the month cut short ("Jun", "jun"). */
export const spineLabel = (letter: string, language: AppLanguage): string => {
  if (!isMonth(letter)) return letter;
  const [year, month] = letter.split("-").map(Number);
  return formatDate(language, new Date(year!, month! - 1, 1), { month: "short" }).replace(".", "");
};

/** A place in full, for the plate beside the finger and screen readers: "June 2024", "Junho de 2024". */
export const spineName = (letter: string, language: AppLanguage): string => {
  if (!isMonth(letter)) return letter;
  const [year, month] = letter.split("-").map(Number);
  const name = catalogueOf(language).playlists.releaseDate(year!, month!, null);
  return name.charAt(0).toUpperCase() + name.slice(1);
};

/** One fixed place on the spine. */
export interface SpineSlot {
  /** The letter or date this place stands for; a letter may be missing from the list. */
  readonly letter: string;
  /**
   * Where a finger here jumps: this letter's first row when the list has it,
   * otherwise the next letter the list has (the last one, past the end).
   */
  readonly target: IndexEntry;
  /**
   * Drawn as its letter. Otherwise it is a dot: the list doesn't have the
   * letter, or there is only room to draw every other (or every third…) place.
   */
  readonly label: boolean;
}

/** How the spine is drawn in the space it has. */
export interface SpineLayout {
  /** The places, top to bottom. */
  readonly slots: readonly SpineSlot[];
  /** The height of one place, in dp. */
  readonly slotHeight: number;
  /** The spine's whole height, in dp. */
  readonly height: number;
}

/** What the spine has to fit in, in dp. */
export interface SpineSpace {
  /** The height free for the spine. */
  readonly space: number;
  /** The height a place takes when there is room for it. */
  readonly slotHeight: number;
  /** The height a drawn letter needs (Spine type's line height at the font scale). */
  readonly labelHeight: number;
}

/**
 * The spine for a list's letters (`alphabetIndex`), every letter in a fixed place, or for its
 * dates (`dateSpineEntries`), whose places are the list's own. A list without either has no
 * places.
 */
export const spineLayout = (
  entries: readonly IndexEntry[],
  { space, slotHeight, labelHeight }: SpineSpace,
): SpineLayout => {
  const first = entries[0];
  const last = entries.at(-1);
  if (first === undefined || last === undefined) return { slots: [], slotHeight: 0, height: 0 };
  const byLetter = new Map(entries.map((entry) => [entry.letter, entry]));
  // A list sorted Z to A runs the spine the same way.
  const letters = !ALPHABET.includes(first.letter)
    ? entries.map((entry) => entry.letter)
    : ALPHABET.indexOf(first.letter) > ALPHABET.indexOf(last.letter)
      ? [...ALPHABET].reverse()
      : ALPHABET;
  const count = letters.length;
  const height = Math.max(0, Math.min(slotHeight, space / count));
  // How many places one drawn letter needs.
  const every = height > 0 ? Math.ceil(labelHeight / height) : count;
  const slots: SpineSlot[] = [];
  let next = last;
  // Walk from the end so each missing letter knows the next one present.
  for (let place = count - 1; place >= 0; place--) {
    const letter = letters[place]!;
    const present = byLetter.get(letter);
    next = present ?? next;
    slots.unshift({ letter, target: next, label: present !== undefined && place % every === 0 });
  }
  return { slots, slotHeight: height, height: height * count };
};

/** What the spine has around it on screen, in dp. */
export interface SpineRoom {
  /** The list's height, from its top to the chrome over its bottom. */
  readonly space: number;
  /** The rail's own padding, top and bottom together. */
  readonly padding: number;
  /**
   * The list head's height (find, count line, sort, Play/Shuffle), which spans the page up to
   * its margin, under the spine's touch strip.
   */
  readonly head: number;
  readonly slotHeight: number;
  readonly labelHeight: number;
}

/**
 * Where the spine goes in a list ([room]): its top `top` dp down, right under the list's head,
 * so its touch strip never takes the head's controls (the sort button), and it sits at the same
 * height whatever the chrome under the list (a tab bar or none): a section reads the same from
 * its tab and from Library (#2384). Its places thin to fit what's left.
 */
export const spinePlacement = (
  entries: readonly IndexEntry[],
  { space, padding, head, slotHeight, labelHeight }: SpineRoom,
): { readonly layout: SpineLayout; readonly top: number } => ({
  layout: spineLayout(entries, { space: space - head - padding, slotHeight, labelHeight }),
  top: head,
});

/**
 * The place a finger `y` dp below the spine's top is on. A finger above or
 * below the spine stays on its first or last place.
 */
export const spineSlotAt = (layout: SpineLayout, y: number): SpineSlot | undefined => {
  const { slots, slotHeight } = layout;
  if (slots.length === 0 || slotHeight <= 0) return undefined;
  const place = Math.min(slots.length - 1, Math.max(0, Math.floor(y / slotHeight)));
  return slots[place];
};

/** Where `entries` holds the letter row `row` is filed under; -1 for a list without letters. */
const sectionPlace = (entries: readonly IndexEntry[], row: number): number => {
  let place = entries.length === 0 ? -1 : 0;
  entries.forEach((entry, i) => {
    if (entry.index <= row) place = i;
  });
  return place;
};

/** The letter row `row` of the list is filed under, with that letter's first row. */
export const spineSection = (entries: readonly IndexEntry[], row: number): IndexEntry | undefined =>
  entries[sectionPlace(entries, row)];

/**
 * A screen reader's step on the spine: the letter after (1) or before (-1)
 * the one row `row` (the top of the list on screen) is filed under, staying on
 * the first or last letter past either end. A grid may start two letters on
 * the same row: keep the explicitly chosen letter while that row is current,
 * so a second step can leave it in either direction.
 */
export const spineStep = (
  entries: readonly IndexEntry[],
  row: number,
  direction: 1 | -1,
  chosenLetter?: string | null,
): IndexEntry | undefined => {
  let place = sectionPlace(entries, row);
  if (place < 0) return undefined;
  const chosen = entries.findIndex((entry) => entry.letter === chosenLetter);
  if (chosen >= 0 && entries[chosen]!.index === entries[place]!.index) place = chosen;
  return entries[Math.min(entries.length - 1, Math.max(0, place + direction))];
};
