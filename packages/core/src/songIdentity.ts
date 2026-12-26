/**
 * Song identity (#2468; docs/spec.md, Track identity, once #2471 lands): which local *song* a Library
 * file, a streamed song or a play belongs to. Plays point at songs, so a song
 * deleted and downloaded again, or only streamed, keeps its plays.
 *
 * A song is found by its aliases, strings the client keeps in an indexed
 * alias table (alias → song id, many rows per song):
 * - `t:` its current Library file (`trackId`), while the file exists;
 * - `v:` each YouTube video id it was streamed or downloaded from;
 * - `k:` each recording key it was synced under (the wire key, `recordingKey`);
 * - `r:` each recording it is: album and album artist with the title as
 *   recordings match it (`recordingMatchTitle`: remaster notes and featured
 *   credits aside, other version notes kept), with no track number, so a stream
 *   and a file tagged with one meet;
 * - `c:` each credit it was shown with: that title, the artists' names and the
 *   album, for plays from before recording keys (snapshot only); none for a
 *   credit with no title (the placeholder) or no artist, too little to tell
 *   songs apart by.
 *
 * Linking, from SQL-driven code in batches:
 * 1. `songAliases(candidate)` gives the aliases the candidate offers;
 * 2. the client looks them up (`WHERE alias IN (…)`), one `SongAliasHit` per
 *    row found, with that song's length;
 * 3. `linkSong(candidate, hits)` decides: a new song, joining one, or merging
 *    several into one;
 * 4. the client applies it before the next candidate: adds the aliases (insert
 *    or ignore), and on a merge moves the merged songs' aliases and plays to the
 *    survivor and deletes them.
 * Each candidate costs one indexed lookup of a handful of aliases, so a whole
 * history links in O(n). `songIndex` runs the same rules in memory, for a
 * one-time conversion or a batch read up front.
 *
 * The rules (#2468): the file's own song first, then a shared video, then a
 * shared recording key, recording or credit when the lengths agree within 3 s
 * (or either is unknown). Every song the candidate links to is one song, so
 * they merge. A retagged file is linked again as itself: its `t:` alias keeps
 * its song, the new key is added, and a song the new key's recording belongs to
 * merges into it. Live and original stay apart because the version note stays
 * in the title.
 *
 * A song's credit comes from its best source (`takesSongCredit`,
 * `songCreditOf`: file, then stream, then a play's snapshot), and it plays its
 * file, else its video, else a YT Music search (`songPlaySource`).
 */

import { UNKNOWN_ALBUM, UNKNOWN_SONG_TITLE, albumKey } from "./library.ts";
import { normalizeSearchText } from "./search.ts";
import { RECORDING_LENGTH_TOLERANCE_MS } from "./sync.ts";
import { artistNames, recordingMatchTitle, songSearchQuery } from "./ytMusic.ts";

/** A file, streamed song or play to link to a song; each field it lacks offers no alias. */
export interface SongCandidate {
  /** The Library file's id, for a file. */
  readonly trackId?: number | null;
  /** Its YouTube video ids: a stream's, a download's source, a pulled play's. */
  readonly videoIds?: readonly string[];
  /** Its recording key (`recordingKey`), as built or as a pulled play carries it. */
  readonly recordingKey?: string | null;
  readonly title?: string | null;
  /** The artist credit as shown ("A feat. B", or a stream's artists joined). */
  readonly artist?: string | null;
  readonly album?: string | null;
  /** The album artist; a stream's first artist. Without it there's no `r:` alias. */
  readonly albumArtist?: string | null;
  /** Null or 0 when unknown. */
  readonly durationMs: number | null;
}

/** One alias row the client found: [songId] has [alias], and the song's length. */
export interface SongAliasHit {
  readonly songId: number;
  readonly alias: string;
  readonly durationMs: number | null;
}

/** What to do with a candidate. [aliases] are all it offers, to add to the song. */
export type SongLinking =
  | { readonly kind: "new"; readonly aliases: readonly string[] }
  | { readonly kind: "join"; readonly songId: number; readonly aliases: readonly string[] }
  | {
      readonly kind: "merge";
      /** The survivor: the file's own song, else the oldest (lowest id). */
      readonly songId: number;
      /** The songs that merge into it, their plays and aliases moving over. */
      readonly merged: readonly number[];
      readonly aliases: readonly string[];
    };

const SEPARATOR = "\u001f";

/** A Library file's alias. */
export const trackAlias = (trackId: number): string => `t:${trackId}`;

/** A YouTube video's alias. */
export const videoAlias = (videoId: string): string => `v:${videoId}`;

/** A recording key's alias. */
export const recordingKeyAlias = (key: string): string => `k:${key}`;

const known = (ms: number | null | undefined): number | null =>
  ms === null || ms === undefined || ms <= 0 ? null : ms;

const albumOf = (album: string | null | undefined): string =>
  album === null || album === undefined || album === UNKNOWN_ALBUM ? "" : album;

/** The aliases [candidate] offers, each once. */
export const songAliases = (candidate: SongCandidate): string[] => {
  const aliases: string[] = [];
  if (candidate.trackId !== null && candidate.trackId !== undefined) {
    aliases.push(trackAlias(candidate.trackId));
  }
  for (const videoId of candidate.videoIds ?? []) {
    if (videoId !== "") aliases.push(videoAlias(videoId));
  }
  if (candidate.recordingKey) aliases.push(recordingKeyAlias(candidate.recordingKey));
  // A play whose snapshot kept no title (the placeholder) names no recording to meet.
  const title =
    candidate.title === UNKNOWN_SONG_TITLE ? "" : recordingMatchTitle(candidate.title ?? "");
  if (title !== "") {
    const album = albumOf(candidate.album);
    if (candidate.albumArtist !== null && candidate.albumArtist !== undefined) {
      aliases.push(`r:${albumKey(album, candidate.albumArtist)}${SEPARATOR}${title}`);
    }
    // A credit with no artist is too little to tell songs apart by.
    const artists = [...new Set(artistNames(candidate.artist ?? ""))].sort().join(",");
    if (artists !== "") {
      aliases.push(`c:${title}${SEPARATOR}${artists}${SEPARATOR}${normalizeSearchText(album)}`);
    }
  }
  return [...new Set(aliases)];
};

/**
 * The credit aliases (`c:`) of every song shown with [title], whoever sings it and on whatever
 * album: from [from] up to [to], a range of the alias index. Null for a title that says nothing.
 */
export const titleAliasRange = (
  title: string,
): { readonly from: string; readonly to: string } | null => {
  const matched = title === UNKNOWN_SONG_TITLE ? "" : recordingMatchTitle(title);
  // A space comes right after the separator.
  return matched === "" ? null : { from: `c:${matched}${SEPARATOR}`, to: `c:${matched} ` };
};

/** Whether a hit on [alias] needs the lengths to agree: all but a file or a video. */
const lengthGated = (alias: string): boolean => !alias.startsWith("t:") && !alias.startsWith("v:");

/**
 * Which song [candidate] belongs to, given the alias rows ([hits]) found for
 * its `songAliases`. Hits on aliases it doesn't offer are ignored; a key,
 * recording or credit hit counts only when the lengths agree within 3 s or
 * either is unknown.
 */
export const linkSong = (candidate: SongCandidate, hits: readonly SongAliasHit[]): SongLinking => {
  const aliases = songAliases(candidate);
  const offered = new Set(aliases);
  const length = known(candidate.durationMs);
  let fileSong: number | null = null;
  const songs = new Set<number>();
  for (const hit of hits) {
    if (!offered.has(hit.alias)) continue;
    if (lengthGated(hit.alias)) {
      const other = known(hit.durationMs);
      if (
        length !== null &&
        other !== null &&
        Math.abs(length - other) > RECORDING_LENGTH_TOLERANCE_MS
      ) {
        continue;
      }
    } else if (hit.alias.startsWith("t:")) {
      fileSong = hit.songId;
    }
    songs.add(hit.songId);
  }
  if (songs.size === 0) return { kind: "new", aliases };
  const songId = fileSong ?? Math.min(...songs);
  if (songs.size === 1) return { kind: "join", songId, aliases };
  const merged = [...songs].filter((id) => id !== songId).sort((a, b) => a - b);
  return { kind: "merge", songId, merged, aliases };
};

/** Where a song's credit came from, best first. */
export type SongCreditSource = "file" | "stream" | "play";

const CREDIT_RANK: Record<SongCreditSource, number> = { file: 3, stream: 2, play: 1 };

/**
 * Whether a song credited from [current] (null: no credit yet) takes the
 * credit a newly linked [offered] source shows: a better or equal source wins,
 * so a retagged file's new tags replace its old ones.
 */
export const takesSongCredit = (
  current: SongCreditSource | null,
  offered: SongCreditSource,
): boolean => current === null || CREDIT_RANK[offered] >= CREDIT_RANK[current];

/** The credit a merged song keeps: the best source's, the first of [credits] on a tie (the survivor's). */
export const songCreditOf = <C extends { readonly source: SongCreditSource }>(
  credits: readonly C[],
): C | null =>
  credits.reduce<C | null>(
    (best, credit) =>
      best === null || CREDIT_RANK[credit.source] > CREDIT_RANK[best.source] ? credit : best,
    null,
  );

/** What tapping a song plays: its file, else its first video, else a YT Music search. */
export type SongPlaySource =
  | { readonly kind: "file"; readonly trackId: number }
  | { readonly kind: "stream"; readonly videoId: string }
  | { readonly kind: "search"; readonly query: string };

export const songPlaySource = (song: {
  readonly trackId: number | null;
  readonly videoIds: readonly string[];
  readonly title: string;
  readonly artist: string;
}): SongPlaySource => {
  if (song.trackId !== null) return { kind: "file", trackId: song.trackId };
  const videoId = song.videoIds[0];
  if (videoId !== undefined) return { kind: "stream", videoId };
  return {
    kind: "search",
    query: songSearchQuery({ title: song.title, artists: [song.artist], durationMs: null }),
  };
};

/** A song as `songIndex` keeps it. */
export interface IndexedSong {
  readonly id: number;
  readonly aliases: ReadonlySet<string>;
  /** Its first known length. */
  readonly durationMs: number | null;
}

/** The linking rules over an in-memory alias table. */
export interface SongIndex {
  /** Links [candidate] (`linkSong`), applies the result and returns its song's id. */
  link(candidate: SongCandidate): number;
  /** The alias rows [candidate]'s aliases find, as the client's lookup would. */
  hits(candidate: SongCandidate): SongAliasHit[];
  /** The song [songId] is now, following merges. */
  resolve(songId: number): number;
  /** The songs left, oldest first. */
  songs(): IndexedSong[];
}

/**
 * `linkSong` over an in-memory alias table: [start] seeds it with existing
 * songs' alias rows, new songs take ids from [nextId] up. Each link costs a
 * lookup per alias, so a whole history converts in O(n).
 */
export const songIndex = (
  start: { readonly aliases?: Iterable<SongAliasHit>; readonly nextId?: number } = {},
): SongIndex => {
  const byAlias = new Map<string, Set<number>>();
  const songs = new Map<number, { aliases: Set<string>; durationMs: number | null }>();
  const mergedInto = new Map<number, number>();
  let nextId = start.nextId ?? 1;

  const song = (id: number, durationMs: number | null) => {
    let entry = songs.get(id);
    if (entry === undefined) {
      entry = { aliases: new Set(), durationMs: known(durationMs) };
      songs.set(id, entry);
      nextId = Math.max(nextId, id + 1);
    } else if (entry.durationMs === null) {
      entry.durationMs = known(durationMs);
    }
    return entry;
  };
  const addAlias = (id: number, alias: string, durationMs: number | null) => {
    song(id, durationMs).aliases.add(alias);
    const ids = byAlias.get(alias) ?? new Set<number>();
    ids.add(id);
    byAlias.set(alias, ids);
  };
  for (const hit of start.aliases ?? []) addAlias(hit.songId, hit.alias, hit.durationMs);

  const hits = (candidate: SongCandidate): SongAliasHit[] =>
    songAliases(candidate).flatMap((alias) =>
      [...(byAlias.get(alias) ?? [])].map((songId) => ({
        songId,
        alias,
        durationMs: songs.get(songId)?.durationMs ?? null,
      })),
    );

  const resolve = (songId: number): number => {
    let id = songId;
    for (let next = mergedInto.get(id); next !== undefined; next = mergedInto.get(id)) id = next;
    return id;
  };

  const link = (candidate: SongCandidate): number => {
    const result = linkSong(candidate, hits(candidate));
    const id = result.kind === "new" ? nextId : result.songId;
    if (result.kind === "merge") {
      for (const other of result.merged) {
        const gone = songs.get(other);
        if (gone === undefined) continue;
        for (const alias of gone.aliases) {
          byAlias.get(alias)?.delete(other);
          addAlias(id, alias, gone.durationMs);
        }
        songs.delete(other);
        mergedInto.set(other, id);
      }
    }
    song(id, candidate.durationMs);
    for (const alias of result.aliases) addAlias(id, alias, candidate.durationMs);
    return id;
  };

  return {
    link,
    hits,
    resolve,
    songs: () =>
      [...songs.entries()]
        .sort(([a], [b]) => a - b)
        .map(([id, entry]) => ({ id, aliases: entry.aliases, durationMs: entry.durationMs })),
  };
};
