/**
 * What the fields of a smart playlist's rules share (`smartRules.ts`): the moment a rule runs at,
 * the kinds of value an operator takes, and what a field defines. Kept apart so each group of
 * fields can live in a module of its own (`smartSongRules.ts`) without importing the rules'
 * module back.
 */

/** The moment the rules run at, and where a period before it starts and ends. */
export interface Day {
  /** Local midnight of today. */
  readonly today: number;
  /** Local midnight of the day [period] before today. */
  readonly start: (period: { readonly count: number; readonly unit: PeriodUnit }) => number;
  /** Local midnight after that day: a moment on that day or earlier is "more than" it. */
  readonly end: (period: { readonly count: number; readonly unit: PeriodUnit }) => number;
}

export type PeriodUnit = "day" | "week" | "month" | "year";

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
 * What a field does: its operators, each with the kind of value it takes, the rule Add Rule
 * starts it with, and which songs a rule of it matches at [day].
 */
export interface FieldDefinition<R, S> {
  readonly ops: Readonly<Record<string, ValueKind>>;
  readonly added: R;
  readonly matches: (rule: R, day: Day) => (song: S) => boolean;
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
