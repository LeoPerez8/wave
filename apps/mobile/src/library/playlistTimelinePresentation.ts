import type { TimelineAction } from "@wave/core";
import {
  latestMissingTimelineRemovals,
  playlistTimelineDays,
  searchTimelineAction,
} from "@wave/core";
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

/** Search the displayed tombstones as one removal batch, including pre-Timeline songs. */
export const timelineRemovals = <
  T extends {
    readonly syncId: string;
    readonly title: string;
    readonly artists: readonly string[];
  },
>(
  entries: readonly T[],
  records: readonly StoredTimelineRecord[],
  hiddenIds: readonly string[],
  query = "",
) => {
  const hidden = new Set(hiddenIds);
  const keys = new Map<string, string>();
  const byRecording = new Map<string, StoredTimelineRecord>();
  const removals = records.flatMap((record): TimelineAction<StoredTimelineSong>[] => {
    if (record.kind === "legacy") byRecording.set(record.id.slice("legacy:".length), record);
    if (record.kind === "remove" && record.complete)
      for (const song of record.before) keys.set(song.id, song.songKey ?? song.id);
    return record.complete && record.kind === "remove" ? [{ ...record, kind: record.kind }] : [];
  });
  const byId = new Map(records.map((record) => [record.id, record]));
  // Keep hidden rows available for Unhide. The graveyard already excludes live songs.
  for (const { actionId, song } of latestMissingTimelineRemovals(removals, [])) {
    const action = byId.get(actionId);
    if (action) byRecording.set(song.songKey ?? song.id, action);
  }
  const batch = entries.map((entry) => ({ ...entry, id: keys.get(entry.syncId) ?? entry.syncId }));
  return searchTimelineAction(
    { id: "removed", kind: "remove", at: 0, authorId: null, before: batch, after: [] },
    query,
  ).map((entry) => {
    const action = byRecording.get(entry.id) ?? byRecording.get(entry.syncId);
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

export const recoverableTimelineIds = (
  historical: readonly StoredTimelineSong[],
  current: readonly StoredTimelineSong[],
) => {
  const ids = new Set(current.map((song) => song.id));
  const held = new Set(current.map((song) => song.songKey ?? song.id));
  return new Set(
    historical
      .filter(
        (song) =>
          song.source !== "unavailable" && !ids.has(song.id) && !held.has(song.songKey ?? song.id),
      )
      .map((song) => song.id),
  );
};
