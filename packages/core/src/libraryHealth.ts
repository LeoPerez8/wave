/**
 * Library health: what is missing or doubled in the Library, counted from the index, and what
 * each count's row offers. It adds no tool of its own: covers, genres, lyrics, years and track
 * numbers go to Fix Songs (the same criteria, `songLacks`), duplicates to the merge the
 * duplicate check already does (`DuplicateMerge`).
 */

import { en, type Catalogue } from "./catalogueEn.ts";
import { songLacks, type IndexedTags } from "./lyricsAndGenre.ts";
import type { DuplicateMerge } from "./replacementDuplicates.ts";
import { RECORDING_LENGTH_TOLERANCE_MS } from "./sync.ts";

/** A count on the page, in its order. */
export type HealthProblem = "cover" | "genre" | "lyrics" | "place" | "duplicates" | "videos";

/** The page's rows, top to bottom. */
export const HEALTH_PROBLEMS: readonly HealthProblem[] = [
  "cover",
  "genre",
  "lyrics",
  "place",
  "duplicates",
  "videos",
];

/** The problems Fix Songs fixes online. */
export const ONLINE_PROBLEMS: readonly HealthProblem[] = ["cover", "genre", "lyrics", "place"];

/** A Library file as the count sees it: what the index already holds. */
export interface HealthSong extends IndexedTags {
  readonly id: number;
  readonly path: string;
  readonly albumId: number;
  /** Core's `recordingKey` (album, title, disc and track); null while the Library isn't keyed. */
  readonly recordingKey: string | null;
  readonly durationMs: number;
  /**
   * A music video downloaded as a song (its recorded or inferred video type, `isMusicVideo`)
   * whose original a background search found: Music Videos lists it, and only then.
   */
  readonly originalFound?: boolean;
}

/**
 * Leave as is: one problem set aside for one recording (an instrumental has no lyrics, a home
 * recording no cover). Kept by recording key, so it holds on every phone of the account.
 */
export const healthMark = (problem: HealthProblem, song: HealthSong): string =>
  `${problem}\u001f${song.recordingKey ?? song.path}`;

/** One problem's count: the songs it holds (by id), and those left as they are. */
export interface HealthCount {
  readonly ids: readonly number[];
  readonly left: readonly number[];
}

/** One recording the Library holds more than one file of: its files, by id. */
export interface DuplicateGroup {
  readonly ids: readonly number[];
}

/** The Library's health: each problem's count, the total and the share of songs in order. */
export interface LibraryHealth {
  readonly total: number;
  readonly inOrder: number;
  /** Songs in order ÷ total, rounded down: never 100 with something left. */
  readonly percent: number;
  readonly counts: { readonly [P in HealthProblem]: HealthCount };
  readonly duplicates: readonly DuplicateGroup[];
}

/** Whether [song] is on an album: a duplicate is the same recording on the same album. */
const onAlbum = (song: HealthSong): boolean => song.albumless == null;

/**
 * The recordings [songs] holds twice or more: the same recording key (album, title, disc and
 * track) and lengths within 3 s. The same song on another album (a single, a compilation, a live
 * album) isn't a duplicate.
 */
export const duplicateGroups = (songs: readonly HealthSong[]): DuplicateGroup[] => {
  const byKey = new Map<string, HealthSong[]>();
  for (const song of songs) {
    if (song.recordingKey === null || !onAlbum(song)) continue;
    const list = byKey.get(song.recordingKey);
    if (list === undefined) byKey.set(song.recordingKey, [song]);
    else list.push(song);
  }
  const groups: DuplicateGroup[] = [];
  for (const list of byKey.values()) {
    if (list.length < 2) continue;
    // oxlint-disable-next-line unicorn/no-array-sort -- sorts the map's own array; Hermes lacks toSorted
    list.sort((a, b) => a.durationMs - b.durationMs || a.id - b.id);
    let run: HealthSong[] = [];
    for (const song of list) {
      const last = run.at(-1);
      if (last !== undefined && song.durationMs - last.durationMs > RECORDING_LENGTH_TOLERANCE_MS) {
        if (run.length > 1) groups.push({ ids: run.map((s) => s.id) });
        run = [];
      }
      run.push(song);
    }
    if (run.length > 1) groups.push({ ids: run.map((s) => s.id) });
  }
  // oxlint-disable-next-line unicorn/no-array-sort -- sorts the fresh array built above
  return groups.sort((a, b) => (a.ids[0] ?? 0) - (b.ids[0] ?? 0));
};

/**
 * Counts [songs]: per problem, the songs that have it (Fix Songs' own criteria, `songLacks`)
 * and those [marks] leave as they are (`healthMark`), which count as in order. A duplicate
 * group's copies count against the share in order, except the one that would stay.
 */
export const libraryHealth = (
  songs: readonly HealthSong[],
  marks: ReadonlySet<string> = new Set(),
): LibraryHealth => {
  const counts = {
    cover: { ids: [] as number[], left: [] as number[] },
    genre: { ids: [] as number[], left: [] as number[] },
    lyrics: { ids: [] as number[], left: [] as number[] },
    place: { ids: [] as number[], left: [] as number[] },
    duplicates: { ids: [] as number[], left: [] as number[] },
    videos: { ids: [] as number[], left: [] as number[] },
  };
  const unwell = new Set<number>();
  for (const song of songs) {
    const lacks = songLacks(song);
    for (const problem of ONLINE_PROBLEMS) {
      if (!lacks[problem as keyof typeof lacks]) continue;
      const count = counts[problem];
      if (marks.has(healthMark(problem, song))) count.left.push(song.id);
      else {
        count.ids.push(song.id);
        unwell.add(song.id);
      }
    }
  }
  for (const song of songs) {
    if (song.originalFound !== true) continue;
    counts.videos.ids.push(song.id);
    unwell.add(song.id);
  }
  const byId = new Map(songs.map((song) => [song.id, song]));
  const duplicates: DuplicateGroup[] = [];
  for (const group of duplicateGroups(songs)) {
    const first = byId.get(group.ids[0] ?? -1);
    if (first !== undefined && marks.has(healthMark("duplicates", first))) {
      counts.duplicates.left.push(...group.ids);
      continue;
    }
    duplicates.push(group);
    counts.duplicates.ids.push(...group.ids);
    for (const id of group.ids.slice(1)) unwell.add(id);
  }
  const total = songs.length;
  const inOrder = total - unwell.size;
  return {
    total,
    inOrder,
    percent: total === 0 ? 100 : Math.floor((inOrder * 100) / total),
    counts,
    duplicates,
  };
};

/** How many a problem's row shows: songs, or for duplicates the recordings held twice. */
export const healthCount = (health: LibraryHealth, problem: HealthProblem): number =>
  problem === "duplicates" ? health.duplicates.length : health.counts[problem].ids.length;

/** The songs Fix all sends to Fix Songs: every online problem's, each once. */
export const healthFixIds = (
  health: LibraryHealth,
  problems: readonly HealthProblem[] = ONLINE_PROBLEMS,
): number[] => {
  const ids = new Set<number>();
  for (const problem of problems)
    if (problem !== "duplicates") for (const id of health.counts[problem].ids) ids.add(id);
  return [...ids];
};

/** How many songs are left as they are, each once. */
export const healthLeftCount = (health: LibraryHealth): number => {
  const ids = new Set<number>();
  for (const problem of HEALTH_PROBLEMS) for (const id of health.counts[problem].left) ids.add(id);
  return ids.size;
};

/** An album missing its cover, with how many of its songs are counted. */
export interface CoverAlbum {
  readonly albumId: number;
  readonly songs: number;
}

/** No cover is an album's (embedded or the folder's): the albums the count holds, most songs first. */
export const coverAlbums = (health: LibraryHealth, songs: readonly HealthSong[]): CoverAlbum[] => {
  const albumOf = new Map(songs.map((song) => [song.id, song.albumId]));
  const counts = new Map<number, number>();
  for (const id of health.counts.cover.ids) {
    const album = albumOf.get(id);
    if (album !== undefined) counts.set(album, (counts.get(album) ?? 0) + 1);
  }
  return (
    [...counts]
      .map(([albumId, n]) => ({ albumId, songs: n }))
      // oxlint-disable-next-line unicorn/no-array-sort -- sorts the fresh array built above
      .sort((a, b) => b.songs - a.songs || a.albumId - b.albumId)
  );
};

/**
 * Marks to keep: a mark whose problem is gone (the song got lyrics another way) goes too, so a
 * later loss counts again.
 */
export const liveHealthMarks = (
  songs: readonly HealthSong[],
  marks: ReadonlySet<string>,
): Set<string> => {
  const live = new Set<string>();
  for (const song of songs) {
    const lacks = songLacks(song);
    for (const problem of ONLINE_PROBLEMS) {
      const mark = healthMark(problem, song);
      if (lacks[problem as keyof typeof lacks] && marks.has(mark)) live.add(mark);
    }
  }
  for (const group of duplicateGroups(songs)) {
    const first = songs.find((song) => song.id === group.ids[0]);
    if (first !== undefined && marks.has(healthMark("duplicates", first)))
      live.add(healthMark("duplicates", first));
  }
  return live;
};

/** A file of a duplicate group as the choice of the copy that stays sees it. */
export interface DuplicateCopy {
  readonly id: number;
  readonly path: string;
  readonly bitrateKbps: number | null;
  readonly sizeBytes: number;
  readonly plays: number;
  readonly favorite: boolean;
  /** The playlists holding an entry of it, by id. */
  readonly playlists: readonly number[];
}

/** Formats that lose nothing. */
const LOSSLESS = /\.(?:flac|wav|aiff?|ape|wv|alac)$/i;

/** Whether [copy]'s file loses nothing. */
export const isLossless = (copy: Pick<DuplicateCopy, "path">): boolean => LOSSLESS.test(copy.path);

/** A copy's format as its row says it: the file's extension in capitals ("FLAC", "M4A"). */
export const copyFormat = (copy: Pick<DuplicateCopy, "path">): string =>
  /\.([a-z0-9]+)$/i.exec(copy.path)?.[1]?.toUpperCase() ?? "";

/** The bytes resolving [choices] frees: the size of every copy that goes. */
export const freedBytes = (choices: readonly DuplicateChoice[]): number =>
  choices.reduce((sum, choice) => sum + choice.drop.reduce((s, d) => s + d.copy.sizeBytes, 0), 0);

/** Lower is better: lossless, then bitrate, plays, a star, then the oldest. */
const rank = (copy: DuplicateCopy): readonly number[] => [
  isLossless(copy) ? 0 : 1,
  -(copy.bitrateKbps ?? 0),
  -copy.plays,
  copy.favorite ? 0 : 1,
  copy.id,
];

const better = (a: DuplicateCopy, b: DuplicateCopy): boolean => {
  const ra = rank(a);
  const rb = rank(b);
  for (let i = 0; i < ra.length; i += 1) {
    const x = ra[i] ?? 0;
    const y = rb[i] ?? 0;
    if (x !== y) return x < y;
  }
  return false;
};

/** What [drop] hands to [keep]: its star, its plays, its playlist entries (none twice). */
export const duplicateMerge = (keep: DuplicateCopy, drop: DuplicateCopy): DuplicateMerge | null => {
  const kept = new Set(keep.playlists);
  const merge: DuplicateMerge = {
    star: drop.favorite && !keep.favorite,
    movePlays: drop.plays > 0,
    repoint: drop.playlists.filter((id) => !kept.has(id)),
    remove: drop.playlists.filter((id) => kept.has(id)),
  };
  return merge.star || merge.movePlays || merge.repoint.length > 0 || merge.remove.length > 0
    ? merge
    : null;
};

/** A group's decision: the copy that stays, and each that goes with what it hands over. */
export interface DuplicateChoice<C extends DuplicateCopy = DuplicateCopy> {
  readonly keep: C;
  readonly drop: readonly { readonly copy: C; readonly merge: DuplicateMerge | null }[];
}

/**
 * Which of [copies] stays: lossless first, then the higher bitrate, then more plays, then a
 * star, then the oldest (lowest id). [chosen] (a tap on Goes) overrides it.
 */
export const bestCopy = <C extends DuplicateCopy>(
  copies: readonly C[],
  chosen?: number,
): DuplicateChoice<C> => {
  let keep = copies.find((copy) => copy.id === chosen) ?? copies[0];
  if (keep === undefined) throw new Error("bestCopy needs at least one copy");
  if (chosen === undefined) for (const copy of copies) if (better(copy, keep)) keep = copy;
  const stays = keep;
  return {
    keep: stays,
    drop: copies
      .filter((copy) => copy.id !== stays.id)
      .map((copy) => ({ copy, merge: duplicateMerge(stays, copy) })),
  };
};

/** What a problem's row says under its name. */
export type HealthSource =
  | "deezer"
  | "lrclib"
  | "bestCopy"
  | "swap"
  | "swapping"
  | "none"
  | "notFound"
  | "fixing"
  | "queued"
  | "stopped";

/** What a problem's row button does. */
export type HealthAction = "fix" | "see" | "retry";

/** What the page knows besides the counts. */
export interface HealthContext {
  readonly online: boolean;
  /** Settings › Lyrics and tags › Fix songs online. */
  readonly lookupsOn: boolean;
  /** The Fix Songs run going on: the problems it is on now, and those still waiting. */
  readonly run: {
    readonly fixing: readonly HealthProblem[];
    readonly queued: readonly HealthProblem[];
  } | null;
  /** Problems a finished run looked up: what's left wasn't found, and asking again finds the same. */
  readonly lookedUp: readonly HealthProblem[];
  /** A problem whose run stopped after failures in a row (Deezer or LRCLIB didn't answer). */
  readonly stopped: HealthProblem | null;
  /** Swap for the Original going on over Music Videos. */
  readonly swapping?: boolean;
}

/** A problem's row: what it says under its name and its button (null: none). */
export interface HealthRow {
  readonly source: HealthSource;
  readonly action: HealthAction | null;
  /** Shown, but needs the network the phone hasn't. */
  readonly disabled: boolean;
}

const ONLINE_SOURCE: { readonly [P in HealthProblem]: HealthSource } = {
  cover: "deezer",
  genre: "deezer",
  lyrics: "lrclib",
  place: "deezer",
  duplicates: "bestCopy",
  videos: "swap",
};

/** What [problem]'s row with [count] says and offers in [context]. */
export const healthRow = (
  problem: HealthProblem,
  count: number,
  context: HealthContext,
): HealthRow => {
  if (count === 0) return { source: "none", action: null, disabled: false };
  if (problem === "duplicates") return { source: "bestCopy", action: "see", disabled: false };
  if (problem === "videos")
    return context.swapping === true
      ? { source: "swapping", action: null, disabled: false }
      : { source: "swap", action: "see", disabled: false };
  if (context.run?.fixing.includes(problem) === true)
    return { source: "fixing", action: null, disabled: false };
  if (context.run?.queued.includes(problem) === true)
    return { source: "queued", action: null, disabled: false };
  if (!context.lookupsOn) return { source: ONLINE_SOURCE[problem], action: null, disabled: false };
  if (context.stopped === problem)
    return { source: "stopped", action: "retry", disabled: !context.online };
  if (context.lookedUp.includes(problem))
    return { source: "notFound", action: "see", disabled: false };
  return { source: ONLINE_SOURCE[problem], action: "fix", disabled: !context.online };
};

/** Whether the page has nothing to see: every count is zero. */
export const healthAllInOrder = (health: LibraryHealth): boolean =>
  HEALTH_PROBLEMS.every((problem) => healthCount(health, problem) === 0);

/**
 * Settings › Library's row for the page: the share in order and how many songs to see, all in
 * order, or waiting for a scan, in [catalogue]'s language.
 */
export const healthSummary = (
  health: LibraryHealth | null,
  scanning: boolean,
  { libraryHealth: copy }: Catalogue = en,
): string => {
  if (scanning || health === null) return copy.waitingForScan;
  const toSee = health.total - health.inOrder;
  return toSee === 0 ? copy.allInOrder : copy.summary(health.percent, toSee);
};
