/**
 * Four fields of a smart playlist's rules (`smartRules.ts`, ticket #2820): **Release date**
 * (before, after or between years, by the year of the date Wave shows the song with, one the
 * owner typed winning), **Duration** (more or less than a number of minutes), **File quality**
 * (lossless, below or from a bitrate) and **Plays** (more or fewer counted plays than a number,
 * over all time, the last 30 or 90 days or this year, as Stats counts them). A song missing the
 * value (no date, no known length, no file here) matches no rule of that field. The light row
 * carries each song's facts (`SmartSongFacts`); the windows' edges are local calendar days
 * (`smartPlayWindows`), so the read and the rules agree.
 */

import type { Catalogue } from "./catalogueEn.ts";
import { localDayStart } from "./madeForYouDays.ts";
import type { ReleaseDate } from "./releaseDate.ts";
import {
  hasKeys,
  isWhole,
  NO_VALUE,
  type FieldDefinition,
  type ValueKind,
} from "./smartRuleKinds.ts";
import { typedReleaseDateOf, type ReleaseKeySong } from "./typedReleaseDate.ts";

/** Two years, the first no later than the second: Release date between them, both included. */
export interface SmartYears {
  readonly from: number;
  readonly to: number;
}

/** What Plays counts over: every counted play, or those since a window's first local midnight. */
export type SmartPlayWindow = "allTime" | "days30" | "days90" | "thisYear";

/** The windows Plays offers, in its card's order. */
export const SMART_PLAY_WINDOWS: readonly SmartPlayWindow[] = [
  "allTime",
  "days30",
  "days90",
  "thisYear",
];

/** Plays' value: a number of counted plays, over a window. */
export interface SmartPlays {
  readonly count: number;
  readonly window: SmartPlayWindow;
}

/**
 * A rule on the song itself or on how often it was played.
 * - Release date: before a year, after one, between two (both included).
 * - Duration: more or less than a number of minutes.
 * - File quality: lossless; below a bitrate (kbps); from a bitrate (a lossless file is from any).
 * - Plays: more or fewer counted plays than a number, over a window.
 */
export type SmartSongRule =
  | { readonly field: "released"; readonly op: "before" | "after"; readonly value: number }
  | { readonly field: "released"; readonly op: "between"; readonly value: SmartYears }
  | { readonly field: "duration"; readonly op: "moreThan" | "lessThan"; readonly value: number }
  | { readonly field: "quality"; readonly op: "lossless"; readonly value: null }
  | { readonly field: "quality"; readonly op: "below" | "from"; readonly value: number }
  | { readonly field: "plays"; readonly op: "moreThan" | "lessThan"; readonly value: SmartPlays };

/** A song's file here, as File quality reads it. */
export interface SmartSongFile {
  /** A lossless format (FLAC and the like, Core's `isLosslessFile`). */
  readonly lossless: boolean;
  /** Its bitrate; null when unknown. */
  readonly bitrateKbps: number | null;
}

/**
 * A song's counted plays as Stats counts them (every file's, its streams', other phones' and
 * imported ones): in all, and since each window's start (`smartPlayWindows`).
 */
export interface SmartPlayCounts {
  readonly allTime: number;
  readonly days30: number;
  readonly days90: number;
  readonly thisYear: number;
}

/**
 * What a song's light row carries for these fields; one not read (undefined) or unknown (null)
 * matches no rule of its field. Its length is the light row's `durationMs` (0 when unknown).
 */
export interface SmartSongFacts {
  /** The date Wave shows it with (Core's `releaseShownDate`, a typed one first); null for none. */
  readonly released?: ReleaseDate | null | undefined;
  /** Its file here; null for a missing song. */
  readonly file?: SmartSongFile | null | undefined;
  readonly playCounts?: SmartPlayCounts | undefined;
}

type Song = SmartSongFacts & { readonly durationMs: number };

/** Where each Plays window starts at [now]: local midnight 30 and 90 days back, and 1 January. */
export const smartPlayWindows = (
  now: number,
): { readonly days30: number; readonly days90: number; readonly thisYear: number } => ({
  days30: localDayStart(now, 30),
  days90: localDayStart(now, 90),
  thisYear: new Date(new Date(now).getFullYear(), 0, 1).getTime(),
});

// ── Values ──────────────────────────────────────────────────────────────────

const MAX_YEAR = 9999;
const MAX_MINUTES = 600;
const MAX_KBPS = 10_000;
const MAX_PLAYS = 100_000;

const isYear = (value: unknown): value is number => isWhole(value, 1000, MAX_YEAR);

const readYears = (value: unknown): SmartYears | undefined =>
  typeof value === "object" &&
  value !== null &&
  hasKeys(value as Record<string, unknown>, ["from", "to"]) &&
  isYear((value as SmartYears).from) &&
  isYear((value as SmartYears).to) &&
  (value as SmartYears).from <= (value as SmartYears).to
    ? { from: (value as SmartYears).from, to: (value as SmartYears).to }
    : undefined;

const YEAR: ValueKind = {
  read: (value) => (isYear(value) ? value : undefined),
  carry: (old) => (isYear(old) ? old : (readYears(old)?.from ?? 2000)),
};

const YEARS: ValueKind = {
  read: readYears,
  carry: (old) =>
    readYears(old) ??
    (isYear(old) ? { from: old, to: Math.min(old + 9, MAX_YEAR) } : { from: 1990, to: 1999 }),
};

/** A whole number from 1 to [max], [fallback] when switched to with none. */
const number = (max: number, fallback: number): ValueKind => ({
  read: (value) => (isWhole(value, 1, max) ? value : undefined),
  carry: (old) => (isWhole(old, 1, max) ? old : fallback),
});

const readPlays = (value: unknown): SmartPlays | undefined =>
  typeof value === "object" &&
  value !== null &&
  hasKeys(value as Record<string, unknown>, ["count", "window"]) &&
  isWhole((value as SmartPlays).count, 0, MAX_PLAYS) &&
  (SMART_PLAY_WINDOWS as readonly unknown[]).includes((value as SmartPlays).window)
    ? { count: (value as SmartPlays).count, window: (value as SmartPlays).window }
    : undefined;

const PLAYS: ValueKind = {
  read: readPlays,
  carry: (old) => readPlays(old) ?? { count: 5, window: "allTime" },
};

// ── Fields ──────────────────────────────────────────────────────────────────

/** The year of [date] (`1985`, `1985-06` or `1985-06-21`). */
const yearOf = (date: ReleaseDate): number => Number(date.slice(0, 4));

type Rule<F extends SmartSongRule["field"]> = Extract<SmartSongRule, { field: F }>;

const released: FieldDefinition<Rule<"released">, Song> = {
  ops: { before: YEAR, after: YEAR, between: YEARS },
  added: { field: "released", op: "before", value: 2000 },
  matches: (rule) => {
    const test =
      rule.op === "between"
        ? (year: number) => year >= rule.value.from && year <= rule.value.to
        : rule.op === "before"
          ? (year: number) => year < rule.value
          : (year: number) => year > rule.value;
    return (song) =>
      song.released !== null && song.released !== undefined && test(yearOf(song.released));
  },
};

const MINUTE = 60_000;

const duration: FieldDefinition<Rule<"duration">, Song> = {
  ops: { moreThan: number(MAX_MINUTES, 5), lessThan: number(MAX_MINUTES, 5) },
  added: { field: "duration", op: "moreThan", value: 5 },
  matches: (rule) => {
    const ms = rule.value * MINUTE;
    return (song) =>
      song.durationMs > 0 && (rule.op === "moreThan" ? song.durationMs > ms : song.durationMs < ms);
  },
};

const quality: FieldDefinition<Rule<"quality">, Song> = {
  ops: { lossless: NO_VALUE, below: number(MAX_KBPS, 256), from: number(MAX_KBPS, 256) },
  added: { field: "quality", op: "lossless", value: null },
  matches: (rule) => (song) => {
    const file = song.file;
    if (file === null || file === undefined) return false;
    if (rule.op === "lossless") return file.lossless;
    // A lossless file is as good as any bitrate: from every one, below none.
    if (file.lossless) return rule.op === "from";
    if (file.bitrateKbps === null) return false;
    return rule.op === "below" ? file.bitrateKbps < rule.value : file.bitrateKbps >= rule.value;
  },
};

const plays: FieldDefinition<Rule<"plays">, Song> = {
  ops: { moreThan: PLAYS, lessThan: PLAYS },
  added: { field: "plays", op: "lessThan", value: { count: 5, window: "allTime" } },
  matches: (rule) => (song) => {
    const counted = song.playCounts?.[rule.value.window];
    if (counted === undefined) return false;
    return rule.op === "moreThan" ? counted > rule.value.count : counted < rule.value.count;
  },
};

/** The four fields' definitions, for `smartRules.ts`'s table. */
export const SONG_FIELDS = { released, duration, quality, plays } as const;

// ── The date Wave shows ────────────────────────────────────────────────────

/**
 * [songs] with the date the owner typed for each, among [typed] (Core's `typedReleaseDateOf`),
 * in place of the one it had: a typed date wins, here or from another phone. With none typed,
 * [songs] as they are.
 */
export const smartSongsWithTypedDates = <T extends SmartSongFacts & ReleaseKeySong>(
  songs: readonly T[],
  typed: Readonly<Record<string, string>>,
): readonly T[] => {
  if (Object.keys(typed).length === 0) return songs;
  return songs.map((song) => {
    const date = typedReleaseDateOf(typed, song);
    return date === null || date === song.released ? song : { ...song, released: date };
  });
};

// ── Texts ───────────────────────────────────────────────────────────────────

/** How the ✦ line names [rule], lowercase, in [strings]' language. */
export const smartSongRulePhrase = (rule: SmartSongRule, strings: Catalogue): string => {
  const line = strings.smartRules.song.line;
  switch (rule.field) {
    case "released":
      return rule.op === "between"
        ? line.released.between(rule.value.from, rule.value.to)
        : line.released[rule.op](rule.value);
    case "duration":
      return line.duration[rule.op](rule.value);
    case "quality":
      return rule.op === "lossless" ? line.quality.lossless : line.quality[rule.op](rule.value);
    case "plays":
      return line.plays[rule.op](rule.value.count, rule.value.window);
  }
};

/** [rule]'s value as its row shows it under the field's name. */
export const smartSongRuleValue = (rule: SmartSongRule, strings: Catalogue): string => {
  const value = strings.smartRules.song.value;
  switch (rule.field) {
    case "released":
      return rule.op === "between"
        ? value.released.between(rule.value.from, rule.value.to)
        : value.released[rule.op](rule.value);
    case "duration":
      return value.duration[rule.op](rule.value);
    case "quality":
      return rule.op === "lossless" ? value.quality.lossless : value.quality[rule.op](rule.value);
    case "plays":
      return value.plays[rule.op](rule.value.count, rule.value.window);
  }
};

// ── The value cards' choices ────────────────────────────────────────────────

/** [choices] with [current] in its place when it isn't one of them. */
const withCurrent = (choices: readonly number[], current: number | null): readonly number[] =>
  current === null || choices.includes(current)
    ? choices
    : [...choices, current].sort((a, b) => a - b);

/** Duration's minutes: 2, 3, 4, 5, 6, 8, 10 and 15, and the rule's own in its place. */
export const smartMinuteChoices = (current: number | null): readonly number[] =>
  withCurrent([2, 3, 4, 5, 6, 8, 10, 15], current);

/** File quality's bitrates: 128, 192, 256 and 320 kbps, and the rule's own in its place. */
export const smartBitrateChoices = (current: number | null): readonly number[] =>
  withCurrent([128, 192, 256, 320], current);

/** Plays' numbers: 1, 3, 5, 10, 25, 50 and 100 (0 too for "more than"), the rule's own in place. */
export const smartPlayCountChoices = (
  op: Rule<"plays">["op"],
  current: number | null,
): readonly number[] =>
  withCurrent(
    op === "moreThan" ? [0, 1, 3, 5, 10, 25, 50, 100] : [1, 3, 5, 10, 25, 50, 100],
    current,
  );

/**
 * The Release date rule the card's typed years make with [op] (before and after read [from]
 * alone), or null while they aren't years (four digits); two years in either order are between.
 */
export const smartReleasedRule = (
  op: Rule<"released">["op"],
  from: string,
  to: string,
): Rule<"released"> | null => {
  const year = (text: string): number | null => {
    const trimmed = text.trim();
    return /^\d{4}$/.test(trimmed) && isYear(Number(trimmed)) ? Number(trimmed) : null;
  };
  const first = year(from);
  if (first === null) return null;
  if (op !== "between") return { field: "released", op, value: first };
  const second = year(to);
  if (second === null) return null;
  return {
    field: "released",
    op,
    value: { from: Math.min(first, second), to: Math.max(first, second) },
  };
};
