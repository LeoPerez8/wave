import type { AppLanguage } from "./localisation.ts";

const numberFormats = new Map<AppLanguage, Intl.NumberFormat>();

/** Grouped numbers in the interface's language, including decimal separators. */
export const formatNumber = (language: AppLanguage, value: number): string => {
  let formatter = numberFormats.get(language);
  if (formatter === undefined) {
    formatter = new Intl.NumberFormat(language);
    numberFormats.set(language, formatter);
  }
  return formatter.format(value);
};

let timezoneOffset = new Date().getTimezoneOffset();
let localTimeZone = new Intl.DateTimeFormat().resolvedOptions().timeZone;

const currentTimeZone = (): string => {
  const offset = new Date().getTimezoneOffset();
  if (offset !== timezoneOffset) {
    timezoneOffset = offset;
    localTimeZone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  }
  return localTimeZone;
};

const timeFormats = new Map<string, Intl.DateTimeFormat>();
const dateFormats = new Map<string, Intl.DateTimeFormat>();

const dateFormatter = (
  language: AppLanguage,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat => {
  const locale = language === "en" ? "en-US" : language;
  const sortedOptions = Object.fromEntries(
    Object.entries(options).sort(([left], [right]) => left.localeCompare(right)),
  ) as Intl.DateTimeFormatOptions;
  const key = JSON.stringify([currentTimeZone(), locale, sortedOptions]);
  let formatter = dateFormats.get(key);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat(locale, sortedOptions);
    dateFormats.set(key, formatter);
  }
  return formatter;
};

/** Listening History's local clock: 2:05 PM in English, 14:05 in Portuguese. */
export const formatTime = (language: AppLanguage, value: Date | number): string => {
  const locale = language === "en" ? "en-US" : language;
  const key = JSON.stringify([currentTimeZone(), locale]);
  let formatter = timeFormats.get(key);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat(locale, {
      hour: language === "en" ? "numeric" : "2-digit",
      minute: "2-digit",
    });
    timeFormats.set(key, formatter);
  }
  // DateTimeFormat can insert a narrow no-break space before AM/PM; the old
  // toLocaleTimeString output uses a plain space.
  return formatter.format(value).replace(/\u202f/g, " ");
};

/** Local calendar date; options preserve each screen's existing date shape. */
export const formatDate = (
  language: AppLanguage,
  value: Date | number,
  options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" },
): string => dateFormatter(language, options).format(value);

/** The non-literal fields of a local calendar date, formatted in one pass. */
export const formatDateParts = (
  language: AppLanguage,
  value: Date | number,
  options: Intl.DateTimeFormatOptions,
): Readonly<Record<string, string>> => {
  const parts: Record<string, string> = {};
  for (const part of dateFormatter(language, options).formatToParts(value)) {
    if (part.type !== "literal") parts[part.type] = part.value;
  }
  return parts;
};
