import type { TimelineAction } from "@wave/core";
import {
  canRecoverTimelineSong,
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

type ChangeDay = ReturnType<typeof timelineDaysForSearch>[number];
type ChangeRow =
  | { type: "day"; key: string; group: ChangeDay }
  | { type: "action"; key: string; action: ChangeDay["actions"][number] }
  | { type: "song"; key: string; song: StoredTimelineSong }
  | { type: "versions"; key: string; actionId: string };

/** Even one action can contain the entire playlist. Only mount its visible songs. */
export function timelineChangeRows(days: readonly ChangeDay[]) {
  const rows: ChangeRow[] = [];
  for (const group of days) {
    rows.push({ type: "day", key: "day:" + group.day, group });
    for (const action of group.actions) {
      rows.push({ type: "action", key: "action:" + action.id, action });
      for (const song of searchTimelineAction(action, "")) {
        rows.push({ type: "song", key: JSON.stringify([action.id, song.id]), song });
      }
      rows.push({ type: "versions", key: "versions:" + action.id, actionId: action.id });
    }
  }
  return rows;
}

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

export function legacyTimelineRows(
  records: readonly StoredTimelineRecord[],
  entries: readonly {
    readonly syncId: string;
    readonly title: string;
    readonly artists: readonly string[];
  }[],
  query: string,
) {
  const songs = new Map(entries.map((entry) => ["legacy:" + entry.syncId, entry]));
  const rows = visibleLegacyPlaylistTimelineRecords(records).map((record) => ({
    record,
    song: record.before[0] ?? songs.get(record.id),
  }));
  if (!query.trim()) return rows;
  const before = rows.flatMap(({ record, song }) => (song ? [{ ...song, id: record.id }] : []));
  const matches = searchTimelineAction(
    { id: "legacy", kind: "remove", at: 0, authorId: null, before, after: [] },
    query,
  );
  const ids = new Set(matches.map((song) => song.id));
  return rows.filter(({ record }) => ids.has(record.id));
}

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
    historical.filter((song) => canRecoverTimelineSong(song, ids, held)).map((song) => song.id),
  );
};

/** A version is immutable. Reuse the ordered songs already shown by the parent route. */
export function timelineVersionFromHistory(
  records: readonly StoredTimelineRecord[],
  actionId: string,
  side: "before" | "after",
) {
  const action = records.find((record) => record.id === actionId);
  if (
    !action?.complete ||
    action.kind === "legacy" ||
    (action.kind === "baseline" && side === "before")
  )
    return undefined;
  const { at, kind, authorId } = action;
  return { actionId, side, at, kind, authorId, songs: action[side] };
}
