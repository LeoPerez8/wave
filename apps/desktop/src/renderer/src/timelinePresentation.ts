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

/** A page may end inside a batch. Resume only that action before advancing the header cursor. */
export async function readTimelinePage<T extends { id: string; songs: readonly unknown[] }>(
  offset: number,
  read: (
    offset: number,
    songOffset: number,
  ) => Promise<{
    records: readonly T[];
    hiddenIds: readonly string[];
    moreSongs: boolean;
    canRecover: boolean;
  }>,
  active: () => boolean,
) {
  const first = await read(offset, 0);
  const records = [...first.records];
  const last = records.at(-1);
  if (last && first.moreSongs) {
    const songs = [...last.songs];
    while (active()) {
      const next = await read(offset + records.length - 1, songs.length);
      const part = next.records[0];
      if (!part || part.id !== last.id || !part.songs.length)
        throw new Error("Timeline changed during read");
      songs.push(...part.songs);
      if (!next.moreSongs) break;
    }
    records[records.length - 1] = { ...last, songs };
  }
  return { ...first, records };
}

const localDate = (at: number) => {
  const date = new Date(at);
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
};

export const visibleLegacyRows = <
  T extends { timelineActionId: string; removedAt: number; title: string; artist: string },
>(
  legacy: readonly T[],
  byId: ReadonlyMap<string, unknown>,
  hiddenIds: ReadonlySet<string>,
  view: "changes" | "removed",
  day: string | null,
  query: string,
) =>
  legacy.filter(
    (row) =>
      byId.has(row.timelineActionId) &&
      (view === "changes"
        ? day === null || day === localDate(row.removedAt)
        : !hiddenIds.has(row.timelineActionId)) &&
      (query.trim() === "" ||
        searchTimelineAction(
          {
            id: "legacy-search",
            at: row.removedAt,
            kind: "remove",
            authorId: null,
            before: [{ id: row.timelineActionId, title: row.title, artists: [row.artist] }],
            after: [],
          },
          query,
        ).length > 0),
  );
