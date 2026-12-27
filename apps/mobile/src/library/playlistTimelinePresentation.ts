import type { TimelineAction } from "@wave/core";
import type { StoredTimelineRecord, StoredTimelineSong } from "@wave/client";

/** Complete user changes, without the initial baseline, retained legacy markers, or private hides. */
export const visiblePlaylistTimelineActions = (
  records: readonly StoredTimelineRecord[],
  hiddenIds: readonly string[],
): TimelineAction<StoredTimelineSong>[] => {
  const hidden = new Set(hiddenIds);
  return records.flatMap((record): TimelineAction<StoredTimelineSong>[] => {
    if (
      !record.complete ||
      record.kind === "baseline" ||
      record.kind === "legacy" ||
      hidden.has(record.id)
    )
      return [];
    return [{ ...record, kind: record.kind }];
  });
};
