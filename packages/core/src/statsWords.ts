/** How Stats' pages write lengths of time and short names, in the listener's language. */
import { catalogueOf, type AppLanguage } from "./localisation.ts";
import { listDuration } from "./time.ts";

/** A length of time as it is shown ("1 h 20 min") and as a screen reader says it. */
export const lengths = (language: AppLanguage) => {
  const { minutes, hours, minutesSpoken, hoursSpoken } = catalogueOf(language).library;
  return {
    shown: (ms: number) => listDuration(ms, { minutes, hours }) ?? minutes(0),
    spoken: (ms: number) =>
      listDuration(ms, { minutes: minutesSpoken, hours: hoursSpoken }) ?? minutesSpoken(0),
  };
};

/** Short names without the full stop Portuguese ends them with: they stand alone. */
export const bare = (name: string | undefined): string => (name ?? "").replace(".", "");
