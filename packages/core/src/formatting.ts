/**
 * Numbers, dates and times in the interface's language, written out rather than asked of `Intl`:
 * on Android's Hermes each `Intl` object is built in Java from ICU's locale data, which held a
 * weak phone's first render of a date or a count (#2705). The tests compare them with `Intl`.
 */
import type { AppLanguage } from "./localisation.ts";

const SEPARATORS = {
  en: { group: ",", decimal: "." },
  "pt-BR": { group: ".", decimal: "," },
} as const satisfies Record<AppLanguage, unknown>;

/** What `Intl.NumberFormat` shows without rounding: up to three decimals, no exponent. */
const PLAIN_NUMBER = /^(\d+)(?:\.(\d{1,3}))?$/;
const THOUSANDS = /\B(?=(?:\d{3})+$)/g;

/** Grouped numbers in the interface's language, including decimal separators. */
export const formatNumber = (language: AppLanguage, value: number): string => {
  const plain = PLAIN_NUMBER.exec(String(Math.abs(value)));
  // A number to round, or past what digits write: none that Wave shows on a first render.
  if (plain === null) return new Intl.NumberFormat(language).format(value);
  const { group, decimal } = SEPARATORS[language];
  const whole = plain[1]!;
  const sign = value < 0 || Object.is(value, -0) ? "-" : "";
  const grouped = whole.length > 3 ? whole.replace(THOUSANDS, group) : whole;
  return `${sign}${grouped}${plain[2] === undefined ? "" : decimal + plain[2]}`;
};

type NameLength = "long" | "short";

/** The shapes a date is shown in: a weekday or a month alone, or a month with its day or year. */
export type DateShape =
  | { readonly weekday: NameLength; readonly month?: never }
  | { readonly weekday?: never; readonly month: NameLength; readonly year?: "numeric" }
  | {
      readonly weekday?: NameLength;
      readonly month: NameLength;
      readonly day: "numeric";
      readonly year?: "numeric";
    };

interface DateNames {
  readonly month: Record<NameLength, readonly string[]>;
  /** From Sunday, as `Date.getDay` counts. */
  readonly weekday: Record<NameLength, readonly string[]>;
}

// not UI text: the names CLDR gives, which the tests check against `Intl`
const NAMES: Record<AppLanguage, DateNames> = {
  en: {
    month: {
      long: "January February March April May June July August September October November December".split(
        " ",
      ),
      short: "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" "),
    },
    weekday: {
      long: "Sunday Monday Tuesday Wednesday Thursday Friday Saturday".split(" "),
      short: "Sun Mon Tue Wed Thu Fri Sat".split(" "),
    },
  },
  "pt-BR": {
    month: {
      long: "janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro".split(
        " ",
      ),
      short: "jan. fev. mar. abr. mai. jun. jul. ago. set. out. nov. dez.".split(" "),
    },
    weekday: {
      long: "domingo segunda-feira terça-feira quarta-feira quinta-feira sexta-feira sábado".split(
        " ",
      ),
      short: "dom. seg. ter. qua. qui. sex. sáb.".split(" "),
    },
  },
};

/** [value] as a date; one that isn't throws, as `Intl` does. */
const dateOf = (value: Date | number): Date => {
  const date = typeof value === "number" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) throw new RangeError("Invalid time value");
  return date;
};

const twoDigits = (value: number): string => (value < 10 ? `0${value}` : String(value));

/** Listening History's local clock: 2:05 PM in English, 14:05 in Portuguese. */
export const formatTime = (language: AppLanguage, value: Date | number): string => {
  const date = dateOf(value);
  const hour = date.getHours();
  const minute = twoDigits(date.getMinutes());
  return language === "en"
    ? `${hour % 12 || 12}:${minute} ${hour < 12 ? "AM" : "PM"}`
    : `${twoDigits(hour)}:${minute}`;
};

/** The fields of a local calendar date that [shape] asks for. */
export const formatDateParts = (
  language: AppLanguage,
  value: Date | number,
  shape: DateShape,
): {
  readonly weekday?: string;
  readonly month?: string;
  readonly day?: string;
  readonly year?: string;
} => {
  const date = dateOf(value);
  const names = NAMES[language];
  return {
    ...(shape.weekday && { weekday: names.weekday[shape.weekday][date.getDay()]! }),
    ...(shape.month && { month: names.month[shape.month][date.getMonth()]! }),
    ...("day" in shape && { day: String(date.getDate()) }),
    ...("year" in shape && shape.year && { year: String(date.getFullYear()) }),
  };
};

/** Local calendar date, in the [shape] each screen shows ("Oct 28", "28 de out." unless given). */
export const formatDate = (
  language: AppLanguage,
  value: Date | number,
  shape: DateShape = { month: "short", day: "numeric" },
): string => {
  const { weekday, month, day, year } = formatDateParts(language, value, shape);
  if (month === undefined) return weekday ?? "";
  if (language === "pt-BR") {
    const date = [day, month, year].filter((part) => part !== undefined).join(" de ");
    return weekday === undefined ? date : `${weekday}, ${date}`;
  }
  const monthDay = day === undefined ? month : `${month} ${day}`;
  const date = year === undefined ? monthDay : `${monthDay}${day === undefined ? "" : ","} ${year}`;
  return weekday === undefined ? date : `${weekday}, ${date}`;
};
