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
): (TimelineDay<T> & { readonly endOfDay: TimelineAction<T> })[] =>
  days.flatMap((group) => {
    if (day !== null && group.day !== day) return [];
    const matching = group.actions.filter(
      (action) => searchTimelineAction(action, query).length > 0,
    );
    const endOfDay = timelineDayEnd(group);
    return !endOfDay || matching.length === 0
      ? []
      : [{ ...group, endOfDay, actions: matching.reverse() }];
  });

/** The end of a day is its last chronological action, before presentation filters are applied. */
export const timelineDayEnd = <T extends TimelineSong>(
  day: TimelineDay<T> | undefined,
): TimelineAction<T> | undefined => day?.actions.at(-1);
