import type { TimelineAction } from "@wave/core";
import { playlistTimelineDays, searchTimelineAction } from "@wave/core";
import type { StoredTimelineRecord, StoredTimelineSong } from "@wave/client";

/** Choose the day's destination before narrowing the displayed batches. */
export const timelineDaysForSearch = (records: readonly StoredTimelineRecord[], query: string) => {
  const changes = records.flatMap((record): TimelineAction<StoredTimelineSong>[] => {
    if (!record.complete || record.kind === "baseline" || record.kind === "legacy") return [];
    return [{ ...record, kind: record.kind }];
  });
  return playlistTimelineDays(changes).flatMap(({ day, actions }) => {
    const end = actions.at(-1);
    const matches = actions.filter((action) => searchTimelineAction(action, query).length > 0);
    return end && matches.length ? [{ day, endId: end.id, actions: matches.reverse() }] : [];
  });
};

/** Keep a matching action's whole changed batch visible as search context. */
export const timelineBatchSongsForSearch = <T extends TimelineAction<StoredTimelineSong>>(
  action: T,
  query: string,
): readonly StoredTimelineSong[] =>
  searchTimelineAction(action, query).length === 0 ? [] : searchTimelineAction(action, "");

/** The store already selects each missing song once. Match its exact tombstone to a batch. */
export const timelineRemovals = <T extends { readonly syncId: string }>(
  entries: readonly T[],
  records: readonly StoredTimelineRecord[],
  hiddenIds: readonly string[],
) => {
  const hidden = new Set(hiddenIds);
  const byEntry = new Map<string, StoredTimelineRecord>();
  for (const record of records) {
    if (record.kind === "legacy") {
      const id = record.id.slice("legacy:".length);
      if (!byEntry.has(id)) byEntry.set(id, record);
    } else if (record.kind === "remove" && record.complete) {
      const after = new Set(record.after.map((song) => song.id));
      for (const { id } of record.before) {
        if (after.has(id)) continue;
        const prior = byEntry.get(id);
        if (
          !prior ||
          prior.kind === "legacy" ||
          prior.at < record.at ||
          (prior.at === record.at && prior.sequence < record.sequence)
        )
          byEntry.set(id, record);
      }
    }
  }
  return entries.map((entry) => {
    const action = byEntry.get(entry.syncId);
    return { entry, action, hidden: action !== undefined && hidden.has(action.id) };
  });
};

export const visibleLegacyPlaylistTimelineRecords = (records: readonly StoredTimelineRecord[]) =>
  records.filter((record) => record.kind === "legacy");

/** A credit is shown only when its account still has a known collaborative membership name. */
export const reliableTimelineAuthorName = (
  authorId: string | null,
  members: readonly { readonly accountId: string; readonly name: string | null }[],
): string | null =>
  authorId === null
    ? null
    : (members.find((member) => member.accountId === authorId)?.name ?? null);

/** Preserve original spelling while marking the word prefixes matched by Timeline search. */
export function timelineHighlights(text: string, query: string) {
  const fold = (value: string) =>
    value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase();
  const words = fold(query).match(/[\p{L}\p{N}]+/gu) ?? [];
  const parts: { text: string; match: boolean }[] = [];
  let start = 0;
  for (const token of text.matchAll(/[\p{L}\p{N}\p{M}]+/gu)) {
    const value = fold(token[0]);
    const size = words.reduce(
      (n, word) => (value.startsWith(word) ? Math.max(n, word.length) : n),
      0,
    );
    if (!size) continue;
    if (start < token.index) parts.push({ text: text.slice(start, token.index), match: false });
    start = token.index + size;
    parts.push({ text: text.slice(token.index, start), match: true });
  }
  if (start < text.length) parts.push({ text: text.slice(start), match: false });
  return parts;
}
