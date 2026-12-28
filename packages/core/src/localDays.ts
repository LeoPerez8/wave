import { formatDate } from "./formatting.ts";
import { catalogueOf, type AppLanguage } from "./localisation.ts";

// Comparing calendar dates avoids treating a daylight-saving day as 24 hours.
const calendarDay = (date: Date): number =>
  Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;

// Portuguese writes weekdays and months in lower case; a heading starts with a capital.
export const capitalized = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** A local calendar day's items, in the order they were given. */
export interface LocalDay<T> {
  readonly key: string;
  readonly title: string;
  readonly items: readonly T[];
}

/**
 * What the local calendar day of [time] is called in the phone's timezone: "Today", "Yesterday",
 * the weekday within the week when [weekdays], then the date in [language], with its year when it
 * isn't [now]'s.
 */
export const localDayTitle = (
  time: number,
  now: number,
  language: AppLanguage,
  weekdays = false,
  monthInTitle = true,
): string => {
  const date = new Date(time);
  const today = new Date(now);
  const strings = catalogueOf(language).listeningHistory;
  const age = calendarDay(today) - calendarDay(date);
  if (age === 0) return strings.today;
  if (age === 1) return strings.yesterday;
  if (weekdays && age > 1 && age < 7) {
    return capitalized(formatDate(language, date, { weekday: "long" }));
  }
  return monthInTitle ? calendarTitle(date, today, language) : String(date.getDate());
};

const calendarTitle = (date: Date, today: Date, language: AppLanguage): string =>
  capitalized(
    formatDate(language, date, {
      month: "long",
      day: "numeric",
      ...(date.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }),
    }),
  );

/**
 * [items], already newest first, by local calendar day, each named as
 * `localDayTitle` names it. Compact History headings show the date once per older month.
 */
export const localDays = <T>(
  items: readonly T[],
  timeOf: (item: T) => number,
  now: number,
  language: AppLanguage,
  weekdays: boolean,
  monthInTitle = true,
): readonly LocalDay<T>[] => {
  const groups = new Map<number, { key: string; title: string; items: T[] }>();
  let previousMonth: number | undefined;
  for (const item of items) {
    const time = timeOf(item);
    const date = new Date(time);
    const day = calendarDay(date);
    let group = groups.get(day);
    if (group === undefined) {
      const month = monthInTitle ? undefined : date.getFullYear() * 12 + date.getMonth();
      const boundary = previousMonth !== undefined && month !== previousMonth;
      previousMonth = month;
      group = {
        key: String(day),
        title: boundary
          ? calendarTitle(date, new Date(now), language)
          : localDayTitle(time, now, language, weekdays, monthInTitle),
        items: [],
      };
      groups.set(day, group);
    }
    group.items.push(item);
  }
  return [...groups.values()];
};
