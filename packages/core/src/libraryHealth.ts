/**
 * Library health: what is missing or doubled in the Library, counted from the index, and what
 * each count's row offers. It adds no tool of its own: covers, genres, lyrics, years and track
 * numbers go to Fix Songs (the same criteria, `songLacks`), duplicates to the merge the
 * duplicate check already does (`DuplicateMerge`), and a music video whose original the
 * background search found to the same merge, after the original's download.
 */

import { en, type Catalogue } from "./catalogueEn.ts";
import { libraryLookupProgress } from "./libraryLookup.ts";
import { inferredTrackVideoType, isMusicVideo, type VideoType } from "./musicVideoSwap.ts";
import { readPlaylistYtSong } from "./playlistEntries.ts";
import { catalogueOf, type AppLanguage } from "./localisation.ts";
import { formatStorageSize } from "./qualityReplacement.ts";
import type { LibraryChange } from "./libraryQueries.ts";
import { songLacks, type FixSongsService, type IndexedTags } from "./lyricsAndGenre.ts";
import type { DuplicateMerge } from "./replacementDuplicates.ts";
import { RECORDING_LENGTH_TOLERANCE_MS } from "./sync.ts";
import type { YtAlbumSong } from "./ytDiscover.ts";
import {
  readSyncedBucket,
  storedSyncedBucket,
  syncedBucket,
  SYNCED_VALUE_MAX,
} from "./syncedBuckets.ts";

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

/** Stable key shared by a duplicate group and the copy choice kept for it. */
export const duplicateGroupKey = (ids: readonly number[]): number => Math.min(...ids);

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
  /** What kind of video the file was downloaded from (`tracks.video_type`); absent when unknown. */
  readonly videoType?: VideoType | null;
  /**
   * The original the background search found for the file's video, as `video_originals` stores
   * it (Core's `writePlaylistYtSong`); null or absent when none was found or the file has none.
   */
  readonly original?: string | null;
  /**
   * The genre Wave keeps beside the song's own, confirmed or probable (`track_genre_decisions`):
   * a song without a tag that has one isn't counted in No Genre. Null or absent without one.
   */
  readonly besideGenre?: string | null;
}

/**
 * The original of [song] Music Videos offers to swap it for: the one the background search
 * found, when the file is a music video (its recorded kind, or inferred, `isMusicVideo`); null
 * otherwise, so the page never offers a swap it can't make.
 */
export const healthVideoOriginal = (
  song: Pick<HealthSong, "videoType" | "albumless" | "original">,
): YtAlbumSong | null => {
  if (song.original == null) return null;
  const type = inferredTrackVideoType({
    videoType: song.videoType ?? null,
    albumless: song.albumless ?? null,
  });
  return isMusicVideo(type) ? readPlaylistYtSong(song.original) : null;
};

/**
 * Leave as is: one problem set aside for one recording (an instrumental has no lyrics, a home
 * recording no cover). Kept by recording key, so it holds on every phone of the account.
 */
export const healthMark = (problem: HealthProblem, song: HealthSong): string =>
  markOf(problem, song.recordingKey ?? song.path);

const MARK_SEPARATOR = "\u001f";

const markOf = (problem: string, recording: string): string =>
  `${problem}${MARK_SEPARATOR}${recording}`;

/** A mark's problem and recording (a recording key holds the separator too, a problem never). */
const markParts = (mark: string): { readonly problem: string; readonly recording: string } => {
  const at = mark.indexOf(MARK_SEPARATOR);
  return at < 0
    ? { problem: "", recording: mark }
    : { problem: mark.slice(0, at), recording: mark.slice(at + 1) };
};

/**
 * How many synced preferences hold the marks (Core's `syncedBucket`, by recording): each is
 * one value the Wave account caps at 16,384 characters, out of the 200 preferences it keeps.
 * A mark takes about 100 characters, so they hold some 2,500 recordings.
 */
export const HEALTH_MARK_BUCKETS = 16;

/**
 * [marks] spread over the `HEALTH_MARK_BUCKETS` synced preferences, each recording's marks in
 * the same one always, so a change touches only its own. Null when one would grow past
 * `SYNCED_VALUE_MAX`.
 */
export const healthMarkBuckets = (marks: ReadonlySet<string>): Set<string>[] | null => {
  const buckets = Array.from({ length: HEALTH_MARK_BUCKETS }, () => new Set<string>());
  for (const mark of marks)
    buckets[syncedBucket(markParts(mark).recording, HEALTH_MARK_BUCKETS)]?.add(mark);
  return buckets.every(
    (bucket) => (storedHealthMarkBucket(bucket)?.length ?? 0) <= SYNCED_VALUE_MAX,
  )
    ? buckets
    : null;
};

/** What a preference stores for [marks]: per recording, the problems left as is; null for none. */
export const storedHealthMarkBucket = (marks: Iterable<string>): string | null => {
  const byRecording: Record<string, string[]> = {};
  for (const mark of [...marks].sort()) {
    const { problem, recording } = markParts(mark);
    (byRecording[recording] ??= []).push(problem);
  }
  return storedSyncedBucket(byRecording);
};

/**
 * The marks a preference stores. A problem this Wave doesn't count (a newer Wave's) is kept,
 * so writing the preference back never drops it.
 */
export const readHealthMarkBucket = (stored: string | null): Set<string> => {
  const byRecording = readSyncedBucket(stored, (problems) =>
    Array.isArray(problems) && problems.every((problem) => typeof problem === "string")
      ? (problems as string[])
      : null,
  );
  const marks = new Set<string>();
  for (const [recording, problems] of Object.entries(byRecording))
    for (const problem of problems) marks.add(markOf(problem, recording));
  return marks;
};

/** [marks] with [problem] left as is for each of [songs]' recordings. */
export const markHealth = (
  marks: ReadonlySet<string>,
  problem: HealthProblem,
  songs: readonly HealthSong[],
): Set<string> => {
  const next = new Set(marks);
  for (const song of songs) next.add(healthMark(problem, song));
  return next;
};

/** Undo: [marks] without any problem [song]'s recording was left as is for. */
export const unmarkHealth = (marks: ReadonlySet<string>, song: HealthSong): Set<string> => {
  const next = new Set(marks);
  for (const problem of HEALTH_PROBLEMS) next.delete(healthMark(problem, song));
  return next;
};

/**
 * [marks] after a fix changed [before] into [after]: a track number is part of the recording key,
 * so what the song was left as is for holds under its new key too. The old one stays, for its
 * other copies and phones.
 */
export const carryHealthMarks = (
  marks: ReadonlySet<string>,
  before: HealthSong,
  after: HealthSong,
): ReadonlySet<string> => {
  const carried = HEALTH_PROBLEMS.filter(
    (problem) => marks.has(healthMark(problem, before)) && !marks.has(healthMark(problem, after)),
  ).map((problem) => healthMark(problem, after));
  return carried.length === 0 ? marks : new Set([...marks, ...carried]);
};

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
  /** The songs of `counts.genre` whose own genre has another waiting to replace it. */
  readonly replacements: readonly number[];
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
  return groups.sort((a, b) => (a.ids[0] ?? 0) - (b.ids[0] ?? 0));
};

/**
 * Counts [songs]: per problem, the songs that have it (Fix Songs' own criteria, `songLacks`,
 * except that a song with a genre beside its missing tag has one, `besideGenre`)
 * and those [marks] leave as they are (`healthMark`), which count as in order. Music Videos
 * holds the music videos whose original was found (`healthVideoOriginal`). A duplicate
 * group's copies count against the share in order, except the one that would stay: Keep the
 * Best's pick of [copies] (`bestCopy`), or the group's first while they aren't all read.
 */
export const libraryHealth = (
  songs: readonly HealthSong[],
  marks: ReadonlySet<string> = new Set(),
  copies?: ReadonlyMap<number, DuplicateCopy>,
): LibraryHealth => {
  const counts = {
    cover: { ids: [] as number[], left: [] as number[] },
    genre: { ids: [] as number[], left: [] as number[] },
    lyrics: { ids: [] as number[], left: [] as number[] },
    place: { ids: [] as number[], left: [] as number[] },
    duplicates: { ids: [] as number[], left: [] as number[] },
    videos: { ids: [] as number[], left: [] as number[] },
  };
  for (const song of songs) {
    if (healthVideoOriginal(song) !== null) counts.videos.ids.push(song.id);
    const lacks = songLacks(song);
    for (const problem of ONLINE_PROBLEMS) {
      if (!lacks[problem as keyof typeof lacks]) continue;
      if (problem === "genre" && song.besideGenre && !song.genreReplacement) continue;
      const count = counts[problem];
      if (marks.has(healthMark(problem, song))) count.left.push(song.id);
      else count.ids.push(song.id);
    }
  }
  const waiting = new Set(counts.genre.ids);
  const replacements = songs
    .filter((song) => song.genreReplacement && waiting.has(song.id))
    .map((song) => song.id);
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
  }
  return healthWithCopies(
    { total: songs.length, inOrder: 0, percent: 0, counts, duplicates, replacements },
    copies,
  );
};

/** The copy of [group] that would stay: Keep the Best's pick of [copies], else its first. */
const stayingCopy = (
  group: DuplicateGroup,
  copies: ReadonlyMap<number, DuplicateCopy> | undefined,
): number | undefined => {
  const read = group.ids.flatMap((id) => copies?.get(id) ?? []);
  return read.length === group.ids.length && read.length > 0
    ? bestCopy(read).keep.id
    : group.ids[0];
};

/**
 * [health]'s share in order, with each duplicate group sparing the copy that would stay of
 * [copies] (`libraryHealth`): for a count made before its copies' plays and stars were read.
 */
export const healthWithCopies = (
  health: LibraryHealth,
  copies?: ReadonlyMap<number, DuplicateCopy>,
): LibraryHealth => {
  const unwell = new Set<number>();
  for (const problem of ONLINE_PROBLEMS)
    for (const id of health.counts[problem].ids) unwell.add(id);
  for (const id of health.counts.videos.ids) unwell.add(id);
  for (const group of health.duplicates) {
    const stays = stayingCopy(group, copies);
    for (const id of group.ids) if (id !== stays) unwell.add(id);
  }
  const inOrder = health.total - unwell.size;
  return {
    ...health,
    inOrder,
    percent: health.total === 0 ? 100 : Math.floor((inOrder * 100) / health.total),
  };
};

/** How many a problem's row shows: songs, or for duplicates the recordings held twice. */
export const healthCount = (health: LibraryHealth, problem: HealthProblem): number =>
  problem === "duplicates" ? health.duplicates.length : health.counts[problem].ids.length;

/** An unchanged gaps line is written again after this, so any stretch of the app log has one. */
const GAPS_LINE_AGAIN_MS = 24 * 60 * 60 * 1000;

/** The last gaps line written to the app log, and when. */
export interface HealthGapsLogged {
  readonly line: string;
  readonly at: number;
}

/**
 * [health] as the app log says it, naming no song: what each problem still counts, the share in
 * order and the total. Null when [last] said the same less than a day before [now].
 */
export const healthGapsToLog = (
  health: LibraryHealth,
  last: HealthGapsLogged | null,
  now: number,
): HealthGapsLogged | null => {
  const gaps = HEALTH_PROBLEMS.map((problem) => `${problem}=${healthCount(health, problem)}`);
  const line = `Remaining gaps: ${gaps.join(", ")}; ${health.percent}% in order of ${health.total} songs`;
  // A clock set back since doesn't keep the line quiet until it catches up.
  const recent = last !== null && Math.abs(now - last.at) < GAPS_LINE_AGAIN_MS;
  return recent && last.line === line ? null : { line, at: now };
};

/** The songs Fix all sends to Fix Songs: every online problem's, each once. */
export const healthFixIds = (
  health: LibraryHealth,
  problems: readonly HealthProblem[] = ONLINE_PROBLEMS,
): number[] => {
  const ids = new Set<number>();
  for (const problem of problems)
    if (ONLINE_PROBLEMS.includes(problem)) for (const id of health.counts[problem].ids) ids.add(id);
  return [...ids];
};

/** How many songs are left as they are, each once. */
export const healthLeftCount = (health: LibraryHealth): number => {
  const ids = new Set<number>();
  for (const problem of HEALTH_PROBLEMS) for (const id of health.counts[problem].left) ids.add(id);
  return ids.size;
};

/** What a song's menu in a problem's list leaves as is: the song, and its album's songs. */
export interface HealthLeaveChoices {
  readonly song: readonly number[];
  /** The album's songs [problem] counts, when another than this one is among them; else null. */
  readonly album: readonly number[] | null;
}

/**
 * Leave as Is for song [id] in [problem]'s list, and Leave Album as Is when another song of
 * its album is counted for the same problem (one already left as is isn't).
 */
export const healthLeaveChoices = (
  health: LibraryHealth,
  songs: readonly HealthSong[],
  problem: HealthProblem,
  id: number,
): HealthLeaveChoices => {
  const albumOf = new Map(songs.map((song) => [song.id, song.albumId]));
  const album = albumOf.get(id);
  const same =
    album === undefined
      ? []
      : health.counts[problem].ids.filter((other) => albumOf.get(other) === album);
  return { song: [id], album: same.length > 1 ? same : null };
};

/** A song left as is, with the problems it was left for, in the page's order. */
export interface HealthLeftSong {
  readonly id: number;
  readonly problems: readonly HealthProblem[];
}

/** The songs left as they are (Left as Is' list), each once, in the order they were counted. */
export const healthLeftSongs = (health: LibraryHealth): HealthLeftSong[] => {
  const left = new Map<number, HealthProblem[]>();
  for (const problem of HEALTH_PROBLEMS)
    for (const id of health.counts[problem].left) {
      const problems = left.get(id);
      if (problems === undefined) left.set(id, [problem]);
      else problems.push(problem);
    }
  return [...left].map(([id, problems]) => ({ id, problems }));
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
  return [...counts]
    .map(([albumId, n]) => ({ albumId, songs: n }))
    .sort((a, b) => b.songs - a.songs || a.albumId - b.albumId);
};

/**
 * Marks to keep: a mark whose problem is gone from [songs] (the song got lyrics another way)
 * goes too, so a later loss counts again. A mark for a recording [songs] don't have (another
 * phone's) or for a problem this Wave doesn't count (a newer Wave's) stays as it is.
 */
export const liveHealthMarks = (
  songs: readonly HealthSong[],
  marks: ReadonlySet<string>,
): Set<string> => {
  const here = new Set(songs.map((song) => song.recordingKey ?? song.path));
  const counted = new Set<string>(HEALTH_PROBLEMS);
  const live = new Set<string>();
  for (const mark of marks) {
    const { problem, recording } = markParts(mark);
    if (!here.has(recording) || !counted.has(problem)) live.add(mark);
  }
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
 * star, then the oldest (lowest id). [chosen] (a tap on Goes) overrides it. Each copy that goes
 * hands over to the one that stays as the copies before it left it (starred, in their
 * playlists), so no playlist holds it twice.
 */
export const bestCopy = <C extends DuplicateCopy>(
  copies: readonly C[],
  chosen?: number,
): DuplicateChoice<C> => {
  let keep = copies.find((copy) => copy.id === chosen) ?? copies[0];
  if (keep === undefined) throw new Error("bestCopy needs at least one copy");
  if (chosen === undefined) for (const copy of copies) if (better(copy, keep)) keep = copy;
  const stays = keep;
  let now: DuplicateCopy = stays;
  const drop = copies
    .filter((copy) => copy.id !== stays.id)
    .map((copy) => {
      const merge = duplicateMerge(now, copy);
      if (merge !== null)
        now = {
          ...now,
          favorite: now.favorite || merge.star,
          playlists: [...now.playlists, ...merge.repoint],
        };
      return { copy, merge };
    });
  return { keep: stays, drop };
};

/** The files resolving [choices] asks Android to move to the trash: every copy that goes. */
export const duplicatesToTrash = (choices: readonly DuplicateChoice[]): string[] =>
  choices.flatMap((choice) => choice.drop.map((d) => d.copy.path));

/** Android's answer to the trash request: allowed, refused, or it couldn't ask. */
export type TrashAnswer = "granted" | "denied" | "failed" | "busy";

/** What follows Android's answer: whether to undo the merge, the copies that leave, the toast. */
export interface DuplicatesResolved {
  readonly undo: boolean;
  /** The copies that leave the Library, by id: their files are in the trash. */
  readonly leave: readonly number[];
  readonly toast: string;
}

/**
 * What resolving [choices] (merged already) comes to once Android answered [answer]: granted,
 * the copies that go leave the Library and the toast says how many groups and the space freed;
 * otherwise the merge is undone, nothing goes and the toast says no file was deleted.
 */
export const duplicatesResolved = (
  choices: readonly DuplicateChoice[],
  answer: TrashAnswer,
  language: AppLanguage = "en",
): DuplicatesResolved => {
  const copy = catalogueOf(language).libraryHealth;
  if (choices.length === 0) return { undo: false, leave: [], toast: copy.nothingDeleted };
  if (answer !== "granted") return { undo: true, leave: [], toast: copy.nothingDeleted };
  return {
    undo: false,
    leave: choices.flatMap((choice) => choice.drop.map((d) => d.copy.id)),
    toast: copy.resolved(choices.length, formatStorageSize(freedBytes(choices), language)),
  };
};

/** What a problem's row says under its name. */
export type HealthSource =
  | "deezer"
  | "genres"
  | "lrclib"
  | "bestCopy"
  | "swap"
  | "swapping"
  | "none"
  | "noneVideos"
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
  /** A problem whose run stopped after failures in a row, and the service that didn't answer. */
  readonly stopped: HealthStop | null;
  /** Swap for the Original going on over Music Videos: [done] of [total] videos. */
  readonly videoSwap?: HealthRunProgress | null;
}

/** Where a Fix Songs run stopped on failures in a row: the row, and the service that didn't answer. */
export interface HealthStop {
  readonly problem: HealthProblem;
  readonly service: FixSongsService;
}

/** A problem's row: what it says under its name and its button (null: none). */
export interface HealthRow {
  readonly source: HealthSource;
  readonly action: HealthAction | null;
  /** Shown, but needs the network the phone hasn't. */
  readonly disabled: boolean;
  /** A stopped row: the service that didn't answer. */
  readonly stoppedBy?: FixSongsService;
  /** A swapping row: how far Swap for the Original is. */
  readonly progress?: HealthRunProgress;
}

const ONLINE_SOURCE: { readonly [P in HealthProblem]: HealthSource } = {
  cover: "deezer",
  genre: "genres",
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
  if (problem === "videos") {
    // Swap needs the network: the list's Swap fades offline, See stays.
    if (context.videoSwap != null)
      return { source: "swapping", action: null, disabled: false, progress: context.videoSwap };
    if (count === 0) return { source: "noneVideos", action: null, disabled: false };
    return { source: "swap", action: "see", disabled: false };
  }
  if (count === 0) return { source: "none", action: null, disabled: false };
  if (problem === "duplicates") return { source: "bestCopy", action: "see", disabled: false };
  if (context.run?.fixing.includes(problem) === true)
    return { source: "fixing", action: null, disabled: false };
  if (context.run?.queued.includes(problem) === true)
    return { source: "queued", action: null, disabled: false };
  if (!context.lookupsOn) return { source: ONLINE_SOURCE[problem], action: null, disabled: false };
  if (context.stopped?.problem === problem)
    return {
      source: "stopped",
      action: "retry",
      disabled: !context.online,
      stoppedBy: context.stopped.service,
    };
  if (context.lookedUp.includes(problem))
    return { source: "notFound", action: "see", disabled: false };
  return { source: ONLINE_SOURCE[problem], action: "fix", disabled: !context.online };
};

/** What [row] says under its problem's name, in [copy]'s language. */
export const healthSourceLine = (row: HealthRow, copy: Catalogue["libraryHealth"]): string => {
  if (row.source === "stopped") return copy.sources.stopped(row.stoppedBy ?? "Deezer");
  if (row.source === "swapping" && row.progress !== undefined)
    return copy.videos.progress(row.progress.done, row.progress.total);
  return copy.sources[row.source];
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

/** A Fix Songs run's progress: [done] of [total] songs. */
export interface HealthRunProgress {
  readonly done: number;
  readonly total: number;
}

/** What the page's header line is about: its words fade when this changes, never at each count. */
export type HealthHeaderKind = "counting" | "running" | "offline" | "clear" | "share";

export const healthHeaderKind = (
  health: LibraryHealth | null,
  {
    run,
    online,
    lookupsOn,
  }: {
    readonly run: HealthRunProgress | null;
    readonly online: boolean;
    readonly lookupsOn: boolean;
  },
): HealthHeaderKind => {
  if (health === null) return "counting";
  if (run !== null) return "running";
  if (healthAllInOrder(health)) return "clear";
  return !online && lookupsOn ? "offline" : "share";
};

/**
 * The page's header line: the run's progress while the page's run goes on; offline while Fix
 * would have something to do; else the total and the share in order, just the total when
 * everything is in order. Counting while nothing is in memory yet.
 */
export const healthHeader = (
  health: LibraryHealth | null,
  context: Parameters<typeof healthHeaderKind>[1],
  strings: Catalogue = en,
): string => {
  const copy = strings.libraryHealth;
  const { run } = context;
  if (health === null) return copy.headerCounting(null);
  if (run !== null) return libraryLookupProgress(run.done, run.total, strings).line;
  const kind = healthHeaderKind(health, context);
  if (kind === "offline") return copy.offline;
  return kind === "clear"
    ? copy.headerTotal(health.total)
    : copy.header(health.total, health.percent);
};

/** How full the header's bar is: the share in order, or the run's progress while it runs. */
export const healthBarPercent = (
  health: LibraryHealth | null,
  run: HealthRunProgress | null,
): number => {
  if (run !== null) return run.total === 0 ? 0 : Math.floor((run.done * 100) / run.total);
  return health?.percent ?? 0;
};

/** Songs by problem: those a run from the page was sent, or looked up. */
export type HealthIds = { readonly [P in HealthProblem]?: readonly number[] };

/**
 * The page's own state around the Fix Songs runs it starts: the songs each problem sent to the
 * run going on, those a finished run looked up (what's left of them wasn't found), and the
 * problem whose run stopped after failures in a row.
 */
export interface HealthRunState {
  readonly sent: HealthIds;
  readonly lookedUp: HealthIds;
  readonly stopped: HealthStop | null;
}

export const NO_HEALTH_RUN: HealthRunState = { sent: {}, lookedUp: {}, stopped: null };

const union = (a: readonly number[] = [], b: readonly number[] = []): number[] => [
  ...new Set([...a, ...b]),
];

/**
 * Fix on [problems] from the page: the songs to send to Fix Songs (each once; a run going on
 * takes them in), and the state that follows them. Try Again clears the stop.
 */
export const healthFixStarted = (
  state: HealthRunState,
  health: LibraryHealth,
  problems: readonly HealthProblem[],
): { readonly state: HealthRunState; readonly ids: number[] } => {
  const sent: { [P in HealthProblem]?: readonly number[] } = { ...state.sent };
  for (const problem of problems)
    if (ONLINE_PROBLEMS.includes(problem))
      sent[problem] = union(sent[problem], health.counts[problem].ids);
  return {
    state: {
      ...state,
      sent,
      stopped:
        state.stopped !== null && problems.includes(state.stopped.problem) ? null : state.stopped,
    },
    ids: healthFixIds(health, problems),
  };
};

/** How a Fix Songs run ended: stopped on failures in a row names the services that didn't answer. */
export type HealthRunEnd =
  "done" | "cancelled" | "failed" | { readonly unreachable: readonly FixSongsService[] };

/** The service each online problem's lookup asks. */
const LOOKUP_SERVICE: { readonly [P in HealthProblem]?: FixSongsService } = {
  cover: "Deezer",
  genre: "Deezer",
  lyrics: "LRCLIB",
  place: "Deezer",
};

/**
 * Where a run sent [state]'s songs stopped, [services] not answering: the first row with songs
 * left whose service is one of them (else the first with songs left), and that service.
 */
const stopOf = (
  state: HealthRunState,
  health: LibraryHealth,
  services: readonly FixSongsService[],
): HealthStop | null => {
  const left = ONLINE_PROBLEMS.filter(
    (problem) => state.sent[problem] !== undefined && healthCount(health, problem) > 0,
  );
  const failed = (problem: HealthProblem): boolean => {
    const service = LOOKUP_SERVICE[problem];
    return service !== undefined && services.includes(service);
  };
  const problem = left.find(failed) ?? left[0];
  if (problem === undefined) return null;
  const service = failed(problem)
    ? LOOKUP_SERVICE[problem]
    : (services[0] ?? LOOKUP_SERVICE[problem]);
  return service === undefined ? null : { problem, service };
};

/**
 * The state after the run ended [end], over the [health] counted after it: done, every song it
 * was sent was looked up; stopped on failures in a row, the row whose service didn't answer says
 * so; cancelled or failed, the rows are as before the run. The songs it [failed] at weren't looked
 * up, so Fix offers them again. [since] is what another run was sent while this one was counted,
 * which that run goes on with.
 */
export const healthRunEnded = (
  state: HealthRunState,
  health: LibraryHealth,
  end: HealthRunEnd,
  { failed = {}, since = {} }: { readonly failed?: HealthIds; readonly since?: HealthIds } = {},
): HealthRunState => {
  const lookedUp: { [P in HealthProblem]?: readonly number[] } = { ...state.lookedUp };
  if (end === "done")
    for (const problem of ONLINE_PROBLEMS)
      if (state.sent[problem] !== undefined)
        lookedUp[problem] = union(lookedUp[problem], state.sent[problem]);
  for (const problem of ONLINE_PROBLEMS) {
    const lost = new Set(failed[problem]);
    if (lost.size > 0) lookedUp[problem] = lookedUp[problem]?.filter((id) => !lost.has(id)) ?? [];
  }
  const stopped =
    typeof end === "object"
      ? (stopOf(state, health, end.unreachable) ?? state.stopped)
      : state.stopped;
  const retried = stopped !== null && since[stopped.problem] !== undefined;
  return { sent: since, lookedUp, stopped: retried ? null : stopped };
};

/**
 * What the rows need besides the counts: the run as they show it (the first problem sent with
 * songs left is Fixing…, the others Queued; none while no run goes on, [running]), and the
 * problems a finished run looked up, as long as each song left in them was one it looked up and
 * none has a genre waiting to replace its own (`replacements`), which Fix can still write.
 */
export const healthContext = (
  state: HealthRunState,
  health: LibraryHealth,
  {
    online,
    lookupsOn,
    running,
    videoSwap = null,
  }: {
    readonly online: boolean;
    readonly lookupsOn: boolean;
    readonly running: boolean;
    /** Swap for the Original's progress while it runs. */
    readonly videoSwap?: HealthRunProgress | null;
  },
): HealthContext => {
  const left = ONLINE_PROBLEMS.filter(
    (problem) => state.sent[problem] !== undefined && healthCount(health, problem) > 0,
  );
  const lookedUp = ONLINE_PROBLEMS.filter((problem) => {
    const seen = state.lookedUp[problem];
    if (seen === undefined) return false;
    const ids = new Set(seen);
    if (problem === "genre") for (const id of health.replacements) ids.delete(id);
    return health.counts[problem].ids.every((id) => ids.has(id));
  });
  return {
    online,
    lookupsOn,
    run: running && left.length > 0 ? { fixing: left.slice(0, 1), queued: left.slice(1) } : null,
    lookedUp,
    stopped: state.stopped,
    videoSwap,
  };
};

/** The online problems Fix all sends: those with songs that a finished run hasn't looked up. */
export const healthToFix = (health: LibraryHealth, context: HealthContext): HealthProblem[] =>
  ONLINE_PROBLEMS.filter(
    (problem) => !context.lookedUp.includes(problem) && healthCount(health, problem) > 0,
  );

/**
 * What a Library change does to the count: a download landing counts again; a scan's batch
 * waits for the scan's end (which counts); a song a Fix Songs run just wrote is read again on
 * its own, so the counts fall as the run goes; any other edit leaves the count stale, counted
 * again when the page or its row opens.
 */
export const healthAfterChange = (
  change: LibraryChange,
  fixing: boolean,
): "count" | "patch" | "stale" | "none" => {
  if (change.kind !== "tracks") return "none";
  if (change.scanned === true) return "stale";
  if (change.burst === true) return "count";
  return fixing && change.ids !== undefined ? "patch" : "stale";
};

/**
 * [files] with the songs [ids] read again as [fresh]: each in its place, those no longer found
 * gone, the new ones at the end.
 */
export const healthPatch = <F extends { readonly id: number }>(
  files: readonly F[],
  fresh: readonly F[],
  ids: readonly number[],
): F[] => {
  const read = new Map(fresh.map((file) => [file.id, file]));
  const asked = new Set(ids);
  const patched: F[] = [];
  for (const file of files) {
    if (!asked.has(file.id)) patched.push(file);
    else {
      const now = read.get(file.id);
      if (now !== undefined) patched.push(now);
      read.delete(file.id);
    }
  }
  for (const file of read.values()) patched.push(file);
  return patched;
};

// ---------------------------------------------------------------------------
// Swap for the Original: Music Videos' run

/**
 * Swap for the Original going on: the videos it was given, in order, how many it has been
 * through ([done]: swapped or not), and those swapped (their originals downloaded and the
 * plays, star and playlist entries moved), whose files Android is asked to trash at the end.
 */
export interface VideoSwapRun {
  readonly ids: readonly number[];
  readonly done: number;
  readonly swapped: readonly number[];
}

/** A run over [ids], none done yet. */
export const videoSwapStarted = (ids: readonly number[]): VideoSwapRun => ({
  ids: [...new Set(ids)],
  done: 0,
  swapped: [],
});

/** The run after its next video: swapped (its original in the Library, the history moved) or not. */
export const videoSwapStep = (run: VideoSwapRun, swapped: boolean): VideoSwapRun => {
  const id = run.ids[run.done];
  if (id === undefined) return run;
  return { ...run, done: run.done + 1, swapped: swapped ? [...run.swapped, id] : run.swapped };
};

/** Cancel: the video in progress finishes, the ones queued after it stay as they are. */
export const videoSwapCancelled = (run: VideoSwapRun): VideoSwapRun => ({
  ...run,
  ids: run.ids.slice(0, run.done + 1),
});

/** The video the run is on, or null once it went through every one. */
export const videoSwapNext = (run: VideoSwapRun): number | null => run.ids[run.done] ?? null;

/**
 * How far [run] is, as its row and list say it: the video it's on counts, so "1 of 3" while the
 * first one downloads, and never past its total.
 */
export const videoSwapProgress = (run: VideoSwapRun): HealthRunProgress => ({
  done: Math.min(run.done + 1, run.ids.length),
  total: run.ids.length,
});

/** What a video's row in Music Videos says while a run goes on. */
type VideoSwapState = "downloading" | "queued" | null;

/** One video of Music Videos' list as a run leaves it. */
interface VideoSwapRow {
  readonly id: number;
  readonly state: VideoSwapState;
}

/**
 * Music Videos' list from [ids] (the count's) while [run] goes on (null: none): the videos it
 * swapped leave, the one it is on downloads its original, those after it are queued.
 */
export const videoSwapRows = (ids: readonly number[], run: VideoSwapRun | null): VideoSwapRow[] => {
  if (run === null) return ids.map((id) => ({ id, state: null }));
  const swapped = new Set(run.swapped);
  const now = videoSwapNext(run);
  const queued = new Set(run.ids.slice(run.done + 1));
  return ids
    .filter((id) => !swapped.has(id))
    .map((id) => ({
      id,
      state: id === now ? "downloading" : queued.has(id) ? "queued" : null,
    }));
};

/** What follows Android's answer to trashing the swapped videos: undo everything or not, the toast. */
export interface VideosSwapped {
  readonly undo: boolean;
  /** The videos that leave the Library: their files are in the trash. */
  readonly leave: readonly number[];
  readonly toast: string;
}

/**
 * What a run that swapped [swapped] comes to once Android answered [answer] (null: it wasn't
 * asked, nothing was swapped). Allowed, the videos leave the Library and the toast says how many
 * were swapped. Otherwise everything is undone, as Duplicates are: the originals just downloaded
 * are deleted, the plays, star and entries move back, and the toast says no video was swapped.
 */
export const videosSwapped = (
  swapped: readonly number[],
  answer: TrashAnswer | null,
  language: AppLanguage = "en",
): VideosSwapped => {
  const copy = catalogueOf(language).libraryHealth.videos;
  if (swapped.length === 0) return { undo: false, leave: [], toast: copy.nothingSwapped };
  if (answer !== "granted") return { undo: true, leave: [], toast: copy.nothingSwapped };
  return { undo: false, leave: swapped, toast: copy.swapped(swapped.length) };
};
