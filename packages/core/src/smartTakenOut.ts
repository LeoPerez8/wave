/**
 * Songs taken out of a smart playlist (spec #2816, ticket #2821): on Forgotten
 * favorites, Just arrived and Never played the owner takes one song out of
 * that playlist only. It never enters that playlist again, whatever its rules,
 * until it is restored; with a limit, the next song takes its place. It stays
 * in the Library, its favorites, the other smart playlists and everything
 * Wave picks: it isn't a dislike.
 *
 * Each playlist keeps its own list, newest first, by recording key (Core's
 * `recordingKey`), so two phones with the same Library agree. A song not keyed
 * yet goes by its id (`#12`), as Never played's draw does. Each list is one
 * synced preference of its own, apart from the playlist's rules: going back to
 * Wave's own rules leaves it as it is.
 */

import type { MadeForYouId, MadeForYouSong } from "./madeForYou.ts";
import { isFiniteNumber } from "./storedJson.ts";
import { SYNCED_VALUE_MAX } from "./syncedBuckets.ts";

/** The smart playlists a song can be taken out of: the three whose rules the owner adjusts. */
export const TAKE_OUT_PLAYLISTS = ["forgotten-favorites", "just-arrived", "never-played"] as const;

/** A smart playlist a song can be taken out of. */
export type TakeOutId = (typeof TAKE_OUT_PLAYLISTS)[number];

/** Whether songs can be taken out of the smart playlist [id] (not Throwbacks, New releases for you or Global top). */
export const canTakeOut = (id: string): id is TakeOutId =>
  (TAKE_OUT_PLAYLISTS as readonly string[]).includes(id);

/** A song taken out of a playlist: its recording key (`#<id>` before it has one) and when. */
export interface TakenOutSong {
  readonly key: string;
  readonly at: number;
}

/** A playlist's songs taken out, newest first. */
export type TakenOutList = readonly TakenOutSong[];

/** Each playlist's songs taken out; one missing has none. */
export type TakenOutLists = { readonly [I in TakeOutId]?: TakenOutList };

/** What Made for you reads to leave the songs taken out of each playlist out of it. */
export interface MadeForYouTakenOut {
  readonly lists: TakenOutLists;
  /**
   * The recording keys of Just arrived's songs (`arrived`), by id, those keyed: its rows carry
   * none of their own.
   */
  readonly arrivedKeys: ReadonlyMap<number, string>;
}

/** What a song not keyed yet goes by: its id here. */
const idKey = (id: number): string => `#${id}`;

/**
 * Whether [song], whose recording key is [recordingKey], is taken out in [list]. A song keyed since
 * it was taken out by its id is still out.
 */
const isTakenOut = (
  keys: ReadonlySet<string>,
  song: MadeForYouSong,
  recordingKey: string | null | undefined,
): boolean => (recordingKey != null && keys.has(recordingKey)) || keys.has(idKey(song.id));

/**
 * Whether the song [songId] here, whose recording key is [recordingKey] (unknown: undefined), is
 * taken out of the playlist [id] in [lists]: a page opened before leaves it out.
 */
export const isTakenOutOf = (
  lists: TakenOutLists,
  id: string,
  songId: number,
  recordingKey: string | null | undefined,
): boolean => {
  const list = canTakeOut(id) ? lists[id] : undefined;
  if (list === undefined) return false;
  return list.some((song) => song.key === recordingKey || song.key === idKey(songId));
};

/**
 * Leaves out of the playlist [id] the songs [takenOut] lists for it; [keyOf] gives a song's
 * recording key. With nothing taken out, nothing changes.
 */
export const withoutTakenOut = <T extends MadeForYouSong>(
  id: MadeForYouId,
  songs: readonly T[],
  takenOut: MadeForYouTakenOut | undefined,
  keyOf: (song: T) => string | null | undefined,
): readonly T[] => {
  const list = canTakeOut(id) ? takenOut?.lists[id] : undefined;
  if (list === undefined || list.length === 0) return songs;
  const keys = new Set(list.map((song) => song.key));
  return songs.filter((song) => !isTakenOut(keys, song, keyOf(song)));
};

/** The key a song is taken out by: its recording key, else its id here. */
export const takenOutKey = (id: number, recordingKey: string | null): string =>
  recordingKey ?? idKey(id);

/** The song id here of a song taken out before it had a recording key (`#12`); null for a recording key. */
export const takenOutSongId = (key: string): number | null => {
  const match = /^#(\d+)$/u.exec(key);
  return match === null ? null : Number(match[1]);
};

/** Where the playlist [id]'s songs taken out are kept: a synced preference of its own. */
export const takenOutSetting = (id: TakeOutId): string => `settings.smartTakenOut.${id}`;

/** A list from what's stored: anything but a list of songs reads as none taken out. */
export const parseTakenOut = (stored: string | null): TakenOutList => {
  if (stored === null || stored === "") return [];
  let value: unknown;
  try {
    value = JSON.parse(stored);
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  const songs: TakenOutSong[] = [];
  for (const entry of value) {
    if (!Array.isArray(entry)) continue;
    const [key, at] = entry as unknown[];
    if (typeof key !== "string" || key === "" || !isFiniteNumber(at)) continue;
    if (!songs.some((song) => song.key === key)) songs.push({ key, at });
  }
  return songs;
};

/** What to store for [list]: null (nothing) when it's empty, else `[[key, at], …]`, newest first. */
export const storedTakenOut = (list: TakenOutList): string | null =>
  list.length === 0 ? null : JSON.stringify(list.map(({ key, at }) => [key, at]));

/** Whether two lists hold the same songs, taken out at the same moments, in the same order. */
export const sameTakenOut = (a: TakenOutList, b: TakenOutList): boolean =>
  a.length === b.length &&
  a.every((song, index) => song.key === b[index]!.key && song.at === b[index]!.at);

/**
 * [list] with the song [key] taken out at [at], first; one already out moves first. Null when
 * the list would no longer fit in one synced preference (`SYNCED_VALUE_MAX` characters): the song
 * stays in.
 */
export const takeOutSong = (list: TakenOutList, key: string, at: number): TakenOutList | null => {
  const next = [{ key, at }, ...list.filter((song) => song.key !== key)];
  return (storedTakenOut(next)?.length ?? 0) > SYNCED_VALUE_MAX ? null : next;
};

/** [list] with the songs [keys] back in their playlist. */
export const restoreTakenOut = (list: TakenOutList, keys: readonly string[]): TakenOutList => {
  const back = new Set(keys);
  return list.some((song) => back.has(song.key))
    ? list.filter((song) => !back.has(song.key))
    : list;
};
