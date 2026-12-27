import {
  searchTimelineAction,
  type TimelineAction,
  type TimelineDay,
  type TimelineSong,
} from "@wave/core";

/** Desktop presents each day's actions newest first while Core retains their chronological order. */
export const desktopTimelineDays = <T extends TimelineSong>(
  days: readonly TimelineDay<T>[],
  day: string | null,
  query: string,
  matches: (action: TimelineAction<T>) => boolean = (action) =>
    searchTimelineAction(action, query).length > 0,
): (TimelineDay<T> & { readonly endOfDay: TimelineAction<T> })[] =>
  days.flatMap((group) => {
    if (day !== null && group.day !== day) return [];
    const matching = group.actions.filter(matches);
    const endOfDay = timelineDayEnd(group);
    return !endOfDay || matching.length === 0
      ? []
      : [{ ...group, endOfDay, actions: matching.reverse() }];
  });

/** The end of a day is its last chronological action, before presentation filters are applied. */
export const timelineDayEnd = <T extends TimelineSong>(
  day: TimelineDay<T> | undefined,
): TimelineAction<T> | undefined => day?.actions.at(-1);

export const missingFromPlaylist = (song: TimelineSong, held: ReadonlySet<string>) =>
  !held.has(song.songKey ?? song.id);

export const readLegacyPages = async <T extends { timelineActionId: string }>(
  read: (offset: number, limit: number) => Promise<{ items: readonly T[]; total: number }>,
  active: () => boolean,
) => {
  const rows: T[] = [];
  for (let offset = 0; active(); offset += 200) {
    const page = await read(offset, 200);
    rows.push(...page.items.filter((row) => row.timelineActionId !== ""));
    if (offset + 200 >= page.total) break;
  }
  return rows;
};
