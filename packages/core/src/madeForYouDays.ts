/**
 * The local calendar Made for you's playlists count in, and its daily draw:
 * shared by the fixed rules (`madeForYou.ts`) and the owner's own rules
 * (`smartRules.ts`), so a period or a Random pick means the same in both.
 */

/** A Library song as the rules order it: its id and when it entered the Library. */
interface Added {
  readonly id: number;
  readonly addedAt: number;
}

/** Newest added first, then the id: every order's last tie-break. */
export const byAdded = (a: Added, b: Added): number => b.addedAt - a.addedAt || a.id - b.id;

/** Local midnight [days] days before [now]'s day: daylight saving moves nothing. */
export const localDayStart = (now: number, days = 0): number => {
  const today = new Date(now);
  return new Date(today.getFullYear(), today.getMonth(), today.getDate() - days).getTime();
};

/**
 * The local day [months] calendar months before [now]'s, a day that month
 * lacks becoming its last (31 Aug − 6 months = 28 Feb; 29 Feb − 12 = 28 Feb):
 * its year, month (below 0 for an earlier year, as `Date` takes it) and day.
 */
export const monthsBefore = (now: number, months: number) => {
  const today = new Date(now);
  const year = today.getFullYear();
  const month = today.getMonth() - months;
  const lastDay = new Date(year, month + 1, 0).getDate();
  return { year, month, day: Math.min(today.getDate(), lastDay) };
};

/** A string's hash, an unsigned 32-bit number (FNV-1a): the daily draw. */
export const hash = (text: string): number => {
  let value = 0x81_1c_9d_c5;
  for (let index = 0; index < text.length; index++) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 0x01_00_01_93);
  }
  return value >>> 0;
};

/** [ms]'s local day as `2026-12-19`, the same on every phone: the daily draw's seed. */
const daySeed = (ms: number): string => {
  const date = new Date(ms);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
};

/**
 * A song's score in [now]'s daily draw, lowest drawn first: `hash(seed +
 * recording key)`, the seed being the local day, so the draw holds all day
 * and two phones with the same Library draw the same songs. A song not keyed
 * yet scores by its id.
 */
export const dailyDrawScore = (
  now: number,
  song: { readonly id: number; readonly recordingKey: string | null },
): number => hash(daySeed(now) + (song.recordingKey ?? `#${song.id}`));
