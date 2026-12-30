/** Ordered, local playlist history rules shared by the phone and desktop. */

export type TimelineKind = "baseline" | "add" | "remove" | "recover" | "move";

export interface TimelineSong {
  readonly id: string;
  /** Recording identity used to collapse remove/re-add entries in the Removed view. */
  readonly songKey?: string;
  readonly title: string;
  readonly artists: readonly string[];
}

export interface TimelineAction<T extends TimelineSong = TimelineSong> {
  readonly id: string;
  readonly at: number;
  readonly sequence?: number;
  readonly kind: Exclude<TimelineKind, "baseline">;
  readonly authorId: string | null;
  readonly before: readonly T[];
  readonly after: readonly T[];
}

export interface TimelineVersion<T extends TimelineSong = TimelineSong> {
  readonly actionId: string;
  readonly side: "before" | "after";
  readonly at: number;
  readonly action: TimelineAction<T> | null;
  readonly songs: readonly T[];
}

export interface TimelineDay<T extends TimelineSong = TimelineSong> {
  readonly day: string;
  readonly actions: readonly TimelineAction<T>[];
}

/** One formatter per grouping, so a change to the local time zone applies on the next call. */
const dayKeys = (timeZone?: string): ((at: number) => string) => {
  const format = new Intl.DateTimeFormat("en", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return (at) => {
    const parts = format.formatToParts(at);
    const part = (type: string) => parts.find((value) => value.type === type)?.value ?? "";
    return `${part("year")}-${part("month")}-${part("day")}`;
  };
};

/** Classifies the visible playlist change; ties and mixed batches have deterministic precedence. */
export const playlistTimelineKind = (
  before: readonly TimelineSong[],
  after: readonly TimelineSong[],
): Exclude<TimelineKind, "baseline"> | null => {
  const a = before.map((song) => song.id);
  const b = after.map((song) => song.id);
  if (a.length === b.length && a.every((id, i) => id === b[i])) return null;
  const old = new Set(a);
  const next = new Set(b);
  if ([...next].some((id) => !old.has(id))) return "add";
  if ([...old].some((id) => !next.has(id))) return "remove";
  return "move";
};

/** Days with actions only, newest first; actions within a day are chronological. */
export const playlistTimelineDays = <T extends TimelineSong>(
  actions: readonly TimelineAction<T>[],
  timeZone?: string,
): TimelineDay<T>[] => {
  const days = new Map<string, TimelineAction<T>[]>();
  if (actions.length === 0) return [];
  const dayKey = dayKeys(timeZone);
  for (const action of actions) {
    const day = dayKey(action.at);
    const group = days.get(day) ?? [];
    group.push(action);
    days.set(day, group);
  }
  return [...days]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([day, group]) => ({
      day,
      actions: group.sort(
        (a, b) => a.at - b.at || (a.sequence ?? 0) - (b.sequence ?? 0) || a.id.localeCompare(b.id),
      ),
    }));
};

/** Search action rows by every query word in title or credited artist, preserving action order. */
export const searchTimelineAction = <T extends TimelineSong>(
  action: TimelineAction<T>,
  query: string,
): readonly T[] => {
  const words =
    query
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? [];
  let rows: T[];
  if (action.kind === "move") {
    const first = new Map<string, number>();
    for (let i = action.before.length - 1; i >= 0; i--) first.set(action.before[i]!.id, i);
    rows = action.after.filter(({ id }, i) => {
      const position = first.get(id);
      if (position === undefined) return false;
      first.delete(id);
      return position !== i;
    });
  } else {
    const remove = action.kind === "remove";
    const excluded = new Set((remove ? action.after : action.before).map((song) => song.id));
    rows = (remove ? action.before : action.after).filter((song) => !excluded.has(song.id));
  }
  const seen = new Set<string>();
  if (words.length === 0)
    return rows.filter((song) => {
      if (seen.has(song.id)) return false;
      seen.add(song.id);
      return true;
    });
  return rows.filter((song) => {
    if (seen.has(song.id)) return false;
    seen.add(song.id);
    const text = `${song.title} ${song.artists.join(" ")}`
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase();
    const starts = text.match(/[\p{L}\p{N}]+/gu) ?? [];
    return words.every((word) => starts.some((candidate) => candidate.startsWith(word)));
  });
};

const identity = (song: TimelineSong) => song.songKey ?? song.id;

/** One current removal per absent song, with the newest removal retained. */
export const latestMissingTimelineRemovals = <T extends TimelineSong>(
  actions: readonly TimelineAction<T>[],
  current: readonly T[],
  hiddenActionIds: ReadonlySet<string> = new Set(),
): { actionId: string; at: number; song: T }[] => {
  const held = new Set(current.map(identity));
  const latest = new Map<
    string,
    { at: number; sequence?: number | undefined; song: T; actionId: string }
  >();
  for (const action of actions)
    if (action.kind === "remove") {
      const after = new Set(action.after.map(identity));
      for (const song of action.before)
        if (!after.has(identity(song)) && !held.has(identity(song))) {
          const key = identity(song);
          const previous = latest.get(key);
          if (
            previous === undefined ||
            previous.at < action.at ||
            (previous.at === action.at && (previous.sequence ?? 0) < (action.sequence ?? 0))
          )
            latest.set(key, {
              at: action.at,
              sequence: action.sequence,
              song,
              actionId: action.id,
            });
        }
    }
  return [...latest.values()]
    .filter(({ actionId }) => !hiddenActionIds.has(actionId))
    .sort((a, b) => b.at - a.at);
};

export const latestMissingTimelineSongs = <T extends TimelineSong>(
  actions: readonly TimelineAction<T>[],
  current: readonly T[],
  hiddenActionIds?: ReadonlySet<string>,
): T[] => latestMissingTimelineRemovals(actions, current, hiddenActionIds).map(({ song }) => song);

/** Recover selected absent songs, inserting beside surviving historical neighbours, then append. */
export const recoverTimelineSongs = <T extends TimelineSong>(
  current: readonly T[],
  historical: readonly T[],
  selectedIds: readonly string[],
): T[] => {
  const selected = new Set(selectedIds);
  const positions = new Map<string, number>();
  for (let i = current.length - 1; i >= 0; i--) positions.set(current[i]!.id, i);
  const recordings = new Set(current.map(identity));
  const visited = new Set<string>();
  // Each run belongs immediately after its surviving neighbour on the left.
  // The initial run goes before the first survivor, or at the end if none survived.
  const runs = new Map<number, T[]>();
  const initial: T[] = [];
  let first = current.length;
  let left = -1;
  for (const song of historical) {
    if (visited.has(song.id)) return recoverRepeatedIds(current, historical, selected);
    visited.add(song.id);
    const position = positions.get(song.id);
    if (position !== undefined) {
      if (left === -1) first = position;
      left = position;
      continue;
    }
    if (!selected.has(song.id) || recordings.has(identity(song))) continue;
    recordings.add(identity(song));
    if (left === -1) initial.push(song);
    else {
      const run = runs.get(left) ?? [];
      run.push(song);
      runs.set(left, run);
    }
  }
  const result: T[] = [];
  for (let i = 0; i <= current.length; i++) {
    for (const song of runs.get(i - 1) ?? []) result.push(song);
    if (i === first) for (const song of initial) result.push(song);
    if (i < current.length) result.push(current[i]!);
  }
  return result;
};

// With repeated entry ids, even a later occurrence can anchor a previous insertion.
const recoverRepeatedIds = <T extends TimelineSong>(
  current: readonly T[],
  historical: readonly T[],
  selected: ReadonlySet<string>,
): T[] => {
  const result = [...current];
  const known = new Set(result.map((song) => song.id));
  const recordings = new Set(current.map(identity));
  for (const song of historical) {
    if (!selected.has(song.id) || known.has(song.id) || recordings.has(identity(song))) continue;
    recordings.add(identity(song));
    const at = historical.findIndex((candidate) => candidate.id === song.id);
    const left = historical
      .slice(0, at)
      .findLast((candidate) => result.some((held) => held.id === candidate.id));
    const right = historical
      .slice(at + 1)
      .find((candidate) => result.some((held) => held.id === candidate.id));
    if (left !== undefined)
      result.splice(result.findIndex((held) => held.id === left.id) + 1, 0, song);
    else if (right !== undefined)
      result.splice(
        result.findIndex((held) => held.id === right.id),
        0,
        song,
      );
    else result.push(song);
    known.add(song.id);
  }
  return result;
};

/** A copy has detached identities, preventing edits to it from touching the source timeline. */
export const timelineCopySongs = <T extends TimelineSong>(songs: readonly T[]): T[] =>
  songs.map((song, index) => ({
    ...song,
    id: `copy:${index}:${song.id}`,
    artists: [...song.artists],
  }));

/** Selected recovery is valid only while the current playlist still matches the checked version. */
export const timelineRecoveryIsCurrent = (
  checkedIds: readonly string[],
  currentIds: readonly string[],
): boolean =>
  checkedIds.length === currentIds.length &&
  checkedIds.every((id, index) => id === currentIds[index]);

/** A historical entry may already be back under another entry id. */
export function canRecoverTimelineSong(
  song: { readonly id: string; readonly songKey?: string | undefined; readonly source: string },
  currentIds: ReadonlySet<string>,
  currentKeys: ReadonlySet<string>,
): boolean {
  return (
    song.source !== "unavailable" &&
    !currentIds.has(song.id) &&
    !currentKeys.has(song.songKey ?? song.id)
  );
}
