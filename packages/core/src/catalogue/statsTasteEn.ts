import { formatNumber } from "../formatting.ts";
import type { PlaySource } from "../playEvents.ts";
import { plural } from "../plural.ts";

/** Stats' Taste and Library page. */
export const statsTasteEn = {
  title: "Taste and Library",
  notEnough: "Not enough plays yet",
  age: "Your musical age",
  /** What stands after the age, a number alone. */
  yearsOld: "years old",
  decades: "Decades",
  /** A decade as a title, by its first year: "1990s". */
  decade: (first: number) => `${first}s`,
  mostHeard: (percent: number, first: number) =>
    `${percent}% of what you hear is from the ${first}s.`,
  decadesSummary: (from: number, to: number, percent: number, most: number) =>
    `Plays by decade, from the ${from}s to the ${to}s. The ${most}s have the most, ${percent}%.`,
  /** What a screen reader calls opening a decade's bar; [plays] is "12 plays". */
  openDecade: (first: number, plays: string) => `Open the ${first}s, ${plays}`,
  genreMonths: "Genres in 12 months",
  otherGenres: "Other",
  /** The chart as a screen reader hears it; [shares] is "Rock 40%, Pop 20%, Other 40%". */
  genreMonthsSummary: (from: string, to: string, shares: string) =>
    `Genres by month, from ${from} to ${to}. Over all of them: ${shares}.`,
  genreShare: (name: string, percent: number) => `${name} ${percent}%`,
  libraryHeard: "Library heard",
  songsHeard: (heard: number, songs: number) =>
    plural("en", songs, {
      one: `You have heard ${formatNumber("en", heard)} of ${formatNumber("en", songs)} song.`,
      other: `You have heard ${formatNumber("en", heard)} of ${formatNumber("en", songs)} songs.`,
    }),
  neverPlayed: "Never played",
  devices: "Phone, car and computer",
  /** The tabs' group, as TalkBack names it. */
  deviceTabs: "Device",
  device: { phone: "Phone", auto: "Car", desktop: "Computer" } satisfies Record<PlaySource, string>,
  deviceShare: (percent: number, time: string) => `${percent}% of the time, ${time}`,
};
