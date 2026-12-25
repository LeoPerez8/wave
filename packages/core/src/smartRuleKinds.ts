/**
 * What the fields of a smart playlist's rules share (`smartRules.ts`): the moment a rule runs at,
 * the kinds of value an operator takes, and what a field defines. Kept apart so each group of
 * fields can live in a module of its own (`smartSongRules.ts`) without importing the rules'
 * module back.
 */

import type { Catalogue } from "./catalogueEn.ts";

/** The moment the rules run at, and where a period before it starts and ends. */
export interface Day {
  /** Local midnight of today. */
  readonly today: number;
  /** Local midnight of the day [period] before today. */
  readonly start: (period: Period) => number;
  /** Local midnight after that day: a moment on that day or earlier is "more than" it. */
  readonly end: (period: Period) => number;
}

/** What a period is counted in: local calendar days, weeks, months or years. */
export type PeriodUnit = "day" | "week" | "month" | "year";

/** A count of [PeriodUnit]s before today (Core's `SmartPeriod`). */
interface Period {
  readonly count: number;
  readonly unit: PeriodUnit;
}

/**
 * A kind of value an operator takes: how a stored one reads (undefined for one this Wave doesn't
 * know, which makes the rule set a newer Wave's) and what a rule switched to such an operator
 * keeps of the value it had (else the kind's own default).
 */
export interface ValueKind {
  readonly read: (value: unknown) => unknown;
  readonly carry: (old: unknown) => unknown;
}

/**
 * The value card a rule's row opens: the Library's values (genre, artist, album), Favorite's two
 * choices, a time's operators and periods (last played, date added), or one song field's.
 */
export type SmartValueCard =
  "list" | "favorite" | "time" | "released" | "duration" | "quality" | "plays";

/**
 * What a field does: its operators, each with the kind of value it takes, the rule Add Rule
 * starts it with, which songs a rule of it matches at [day], how the ✦ line and its row say a
 * rule of it, the value card its row opens and Add Rule's group it is listed in. Everything a
 * field needs is here: a new field touches nothing else.
 */
export interface FieldDefinition<R, S> {
  readonly ops: Readonly<Record<string, ValueKind>>;
  readonly added: R;
  readonly matches: (rule: R, day: Day) => (song: S) => boolean;
  /** How the ✦ line names [rule], lowercase ("played more than 3 months ago"). */
  readonly phrase: (rule: R, strings: Catalogue) => string;
  /** [rule]'s value as its row shows it under the field's name ("more than 6 months ago"). */
  readonly value: (rule: R, strings: Catalogue) => string;
  readonly card: SmartValueCard;
  /** Add Rule's group: the song's own, or the owner's listening. */
  readonly group: "song" | "listening";
}

/** Whether [record] has exactly the keys [keys]. */
export const hasKeys = (record: Readonly<Record<string, unknown>>, keys: readonly string[]) => {
  const own = Object.keys(record);
  return own.length === keys.length && keys.every((key) => own.includes(key));
};

/** Whether [value] is a whole number from [min] to [max]. */
export const isWhole = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;

/** An operator that takes no value. */
export const NO_VALUE: ValueKind = {
  read: (value) => (value === null ? null : undefined),
  carry: () => null,
};
