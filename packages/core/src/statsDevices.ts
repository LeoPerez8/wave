/** What was heard on the phone, in the car and on the computer (Stats, #2913). */
import { catalogueOf, type AppLanguage } from "./localisation.ts";
import type { PlaySource } from "./playEvents.ts";
import { rankPlays, type PlayTotals } from "./stats.ts";
import { listDuration } from "./time.ts";

/** A song's counted plays on one device, by its song id. */
export interface DevicePlays extends PlayTotals {
  readonly device: PlaySource;
}

export interface StatsDevice {
  readonly device: PlaySource;
  /** Its part of the time listened, from 1 to 99. */
  readonly percent: number;
  readonly listenedMs: number;
  readonly songs: readonly DevicePlays[];
}

const DEVICES: readonly PlaySource[] = ["phone", "auto", "desktop"];
const TOP_SONGS = 3;
/** From here up a time is told in whole hours: its minutes say nothing beside a share. */
const WHOLE_HOURS_MS = 10 * 3_600_000;

/** The devices music was played on, each with its time and top songs; none while there's only one. */
export const statsDevices = (plays: readonly DevicePlays[]): readonly StatsDevice[] => {
  const total = plays.reduce((sum, { listenedMs }) => sum + listenedMs, 0);
  const devices = DEVICES.flatMap((device): StatsDevice[] => {
    const own = plays.filter((played) => played.device === device && played.countedPlays > 0);
    if (own.length === 0) return [];
    const listenedMs = own.reduce((sum, played) => sum + played.listenedMs, 0);
    const percent = Math.min(99, Math.max(1, Math.round((listenedMs / total) * 100)));
    return [{ device, percent, listenedMs, songs: rankPlays(own, TOP_SONGS) }];
  });
  return devices.length < 2 ? [] : devices;
};

/** A device's line: "71% of the time, 325 h", and how a screen reader says it. */
export const statsDeviceLine = (
  { percent, listenedMs }: Pick<StatsDevice, "percent" | "listenedMs">,
  language: AppLanguage,
): { readonly text: string; readonly spoken: string } => {
  const strings = catalogueOf(language);
  const { minutes, hours, minutesSpoken, hoursSpoken } = strings.library;
  const ms =
    listenedMs < WHOLE_HOURS_MS ? listenedMs : Math.round(listenedMs / 3_600_000) * 3_600_000;
  const line = (time: string) => strings.statsTaste.deviceShare(percent, time);
  return {
    text: line(listDuration(ms, { minutes, hours }) ?? minutes(0)),
    spoken: line(
      listDuration(ms, { minutes: minutesSpoken, hours: hoursSpoken }) ?? minutesSpoken(0),
    ),
  };
};
