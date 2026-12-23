import { formatDate } from "./formatting.ts";
import { capitalized } from "./localDays.ts";
import type { AppLanguage } from "./localisation.ts";

/** A calendar month in the phone's timezone: from [start] until just before [end], in ms. */
export interface HistoryMonth {
  readonly start: number;
  readonly end: number;
}

/** The month [time] falls in, as the day heads tell days: by the phone's local calendar. */
export const historyMonthOf = (time: number): HistoryMonth => {
  const date = new Date(time);
  const [year, month] = [date.getFullYear(), date.getMonth()];
  return {
    start: new Date(year, month, 1).getTime(),
    end: new Date(year, month + 1, 1).getTime(),
  };
};

/** Every month from [oldest]'s to [newest]'s, newest first. */
export const historyMonthsBetween = (oldest: number, newest: number): readonly HistoryMonth[] => {
  const months: HistoryMonth[] = [];
  for (
    let month = historyMonthOf(newest);
    month.end > oldest;
    month = historyMonthOf(month.start - 1)
  )
    months.push(month);
  return months;
};

/** A month's name with its year in [language]: "December 2026", "Dezembro de 2026". */
export const historyMonthTitle = (start: number, language: AppLanguage = "en"): string =>
  capitalized(formatDate(language, start, { month: "long", year: "numeric" }));
