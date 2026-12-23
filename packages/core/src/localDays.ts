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
 * [items], already newest first, by local calendar day in the phone's timezone: "Today",
 * "Yesterday", the weekday within the week when [weekdays], then the date in [language], with
 * its year when it isn't [now]'s.
 */
export const localDays = <T>(
  items: readonly T[],
  timeOf: (item: T) => number,
  now: number,
  language: AppLanguage,
  weekdays: boolean,
): readonly LocalDay<T>[] => {
  const today = new Date(now);
  const strings = catalogueOf(language).listeningHistory;
  const groups = new Map<number, { key: string; title: string; items: T[] }>();
  for (const item of items) {
    const date = new Date(timeOf(item));
    const day = calendarDay(date);
    let group = groups.get(day);
    if (group === undefined) {
      const age = calendarDay(today) - day;
      const title =
        age === 0
          ? strings.today
          : age === 1
            ? strings.yesterday
            : weekdays && age > 1 && age < 7
              ? capitalized(formatDate(language, date, { weekday: "long" }))
              : capitalized(
                  formatDate(language, date, {
                    month: "long",
                    day: "numeric",
                    ...(date.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }),
                  }),
                );
      group = { key: String(day), title, items: [] };
      groups.set(day, group);
    }
    group.items.push(item);
  }
  return [...groups.values()];
};
