/**
 * What a playlist holds (docs/spec.md, "Playlists"): Library songs and YT
 * Music songs the Library doesn't have, side by side in the order they were
 * added. A YT Music entry keeps enough of its song to show it without asking
 * YouTube, and becomes the Library's song in its place once the Library has
 * the same recording.
 */

import { finishSteps } from "./buildSteps.ts";
import { splitCredit } from "./credits.ts";
import { catalogueOf, type AppLanguage } from "./localisation.ts";
import { pagePlayback, skipMissingSongs, type PagePlayback } from "./pagePlayback.ts";
import { planPlaylistAdd, type PlaylistAdd } from "./playlists.ts";
import type { QueueContextItem } from "./queue.ts";
import type { MixedSong, YtAlbumSong } from "./ytDiscover.ts";
import { libraryFinderSteps, ytTrackId, type LibrarySongKey, type YtSong } from "./ytMusic.ts";

/**
 * Why an imported song is unavailable: no match on YouTube Music or in the
 * Library, or a Spotify local file without an artist, never searched.
 */
export type UnavailableReason = "notFound" | "localFile";

/**
 * A song an import couldn't find, as its source listed it: it keeps its place
 * in the playlist, but doesn't play.
 */
export interface UnavailableSong {
  readonly title: string;
  readonly artists: readonly string[];
  readonly album: string | null;
  readonly durationMs: number | null;
  /** The source's cover (Spotify's album cover), when it gave one. */
  readonly artworkUrl: string | null;
  readonly reason: UnavailableReason;
}

/** A playlist's unavailable entry: a song an import couldn't find, kept in its place. */
export interface UnavailableEntry {
  readonly source: "unavailable";
  readonly song: UnavailableSong;
}

/**
 * A song a Spotify import listed that nothing has searched on YouTube Music
 * yet, as Spotify listed it: it plays, queues and joins playlists as a YT
 * Music entry does, and a search settles it (`settleUnsearched`).
 */
export type UnsearchedSong = Pick<
  YtSong,
  "title" | "artists" | "album" | "durationMs" | "artworkUrl"
>;

/** A playlist's unsearched entry: a song a Spotify import listed, not searched yet. */
export interface UnsearchedEntry {
  readonly source: "unsearched";
  readonly song: UnsearchedSong;
}

/**
 * A song a playlist holds, or is given: a Library track, a YT Music song
 * streamed, a song an import listed that nothing searched yet (unsearched),
 * or a song an import couldn't find (unavailable).
 */
export type PlaylistSong<S extends YtSong = YtSong> =
  | { readonly source: "library"; readonly trackId: number }
  | { readonly source: "stream"; readonly song: S }
  | UnsearchedEntry
  | UnavailableEntry;

/**
 * A song that plays and queues: a Library track, a YT Music song streamed,
 * or an unsearched one, searched as it's about to play.
 */
export type QueueSong<S extends YtSong = YtSong, L = unknown> = MixedSong<S, L> | UnsearchedEntry;

/**
 * A playlist's entry as its page lists it: a Library track, a YT Music song,
 * an unsearched song, or an unavailable song.
 */
export type PlaylistItem<S extends YtSong = YtSong, L = unknown> =
  QueueSong<S, L> | UnavailableEntry;

/** The prefix of the id an unsearched song goes by in the queue. */
const UNSEARCHED_PREFIX = "unsearched:";

/** The songs a playlist takes, with Library tracks named by id. */
export const toPlaylistSongs = <S extends YtSong>(
  entries: readonly QueueSong<S, { readonly id: number }>[],
): PlaylistSong<S>[] =>
  entries.map((entry) =>
    entry.source === "library" ? { source: "library", trackId: entry.track.id } : entry,
  );

/**
 * The id an unsearched song goes by in the queue and in a playlist: what
 * Spotify listed of it (title, artists, album and length), so the id alone
 * says what to search, and it never meets a Library id or a `yt:` one.
 */
export const unsearchedTrackId = ({ title, artists, album, durationMs }: UnsearchedSong): string =>
  `${UNSEARCHED_PREFIX}${JSON.stringify([title, artists, album, durationMs])}`;

/** Whether [trackId] is an unsearched song's (`unsearchedTrackId`). */
export const isUnsearchedTrackId = (trackId: string): boolean =>
  trackId.startsWith(UNSEARCHED_PREFIX);

/**
 * The song an unsearched id stands for (`unsearchedTrackId`), without its
 * cover, which the id doesn't keep; null for any other id.
 */
export const readUnsearchedTrackId = (trackId: string): UnsearchedSong | null => {
  if (!isUnsearchedTrackId(trackId)) return null;
  let value: unknown;
  try {
    value = JSON.parse(trackId.slice(UNSEARCHED_PREFIX.length));
  } catch {
    return null;
  }
  if (!Array.isArray(value) || value.length !== 4) return null;
  const [title, artists, album, durationMs] = value as unknown[];
  return readListedSong({ title, artists, album, durationMs, artworkUrl: null });
};

/**
 * What a play of a playlist names of its [entries] (`QueueContextItem`), in
 * its order: each entry that can play, by its item id and the id its song
 * goes by in the queue, so the queue knows which entry each song plays
 * (`queuePlaylistPlace`). Unavailable entries never play and name nothing.
 */
export const playlistQueueItems = <S extends YtSong>(
  entries: readonly (PlaylistItem<S, { readonly id: number }> & { readonly itemId: number })[],
): QueueContextItem[] => playlistQueueStart(entries, undefined).contextItems;

/** Resolve a tap in the listed order while naming the playable entries for the queue.
 * Find returns the entry itself. As in a position map, the last identical reference wins. */
export const playlistQueueStart = <S extends YtSong>(
  entries: readonly (PlaylistItem<S, { readonly id: number }> & { readonly itemId: number })[],
  tapped: PlaylistItem<S, { readonly id: number }> | undefined,
): { startIndex: number | undefined; contextItems: QueueContextItem[] } => {
  const contextItems: QueueContextItem[] = [];
  let startIndex: number | undefined;
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index]!;
    if (entry === tapped) startIndex = index;
    if (entry.source !== "unavailable")
      contextItems.push({ trackId: queueSongTrackId(entry), itemId: entry.itemId });
  }
  return { startIndex, contextItems };
};

/** The id [song] goes by in the queue: its Library track's, its YT Music id, or its unsearched id. */
export const queueSongTrackId = <S extends YtSong>(
  song: QueueSong<S, { readonly id: number }>,
): string => {
  switch (song.source) {
    case "library":
      return String(song.track.id);
    case "stream":
      return ytTrackId(song.song.videoId);
    case "unsearched":
      return unsearchedTrackId(song.song);
  }
};

/**
 * What tells a playlist's songs apart: the id the song goes by in the queue
 * (a Library id, or `yt:` and its video id), so the two kinds never meet. An
 * unavailable song, which has no id, goes by what its source listed.
 */
export const playlistSongKey = (song: PlaylistSong): string => {
  switch (song.source) {
    case "library":
      return String(song.trackId);
    case "stream":
      return ytTrackId(song.song.videoId);
    case "unsearched":
      return unsearchedTrackId(song.song);
    case "unavailable": {
      const { title, artists, album, durationMs } = song.song;
      return `unavailable:${JSON.stringify([title, artists, album, durationMs])}`;
    }
  }
};

/**
 * What adding [incoming] to a playlist holding [existing] does: they go at the
 * end, in the order given, except those already in it (a YT Music song by its
 * video id) or given twice, which are skipped rather than doubled.
 */
export const planPlaylistSongs = <S extends YtSong>(
  existing: readonly PlaylistSong[],
  incoming: readonly PlaylistSong<S>[],
): PlaylistAdd<PlaylistSong<S>> => {
  const byKey = new Map<string, PlaylistSong<S>>();
  for (const song of incoming) {
    const key = playlistSongKey(song);
    if (!byKey.has(key)) byKey.set(key, song);
  }
  const plan = planPlaylistAdd(existing.map(playlistSongKey), incoming.map(playlistSongKey));
  return {
    add: plan.add.flatMap((key) => {
      const song = byKey.get(key);
      return song === undefined ? [] : [song];
    }),
    alreadyIn: plan.alreadyIn,
  };
};

/**
 * The fixed and newly added songs a playlist's Add Songs search has checked,
 * and those whose add or undo is still being written.
 */
export interface PlaylistAddVisit {
  readonly alreadyIn: ReadonlySet<string>;
  readonly added: ReadonlySet<string>;
  readonly pending: ReadonlySet<string>;
}

/** Starts an Add Songs search: only entries already here at opening are inert. */
export const playlistAddVisit = (existing: readonly PlaylistSong[]): PlaylistAddVisit => ({
  alreadyIn: new Set(existing.map(playlistSongKey)),
  added: new Set(),
  pending: new Set(),
});

const withKey = (set: ReadonlySet<string>, key: string): Set<string> => new Set(set).add(key);
const withoutKey = (set: ReadonlySet<string>, key: string): Set<string> => {
  const next = new Set(set);
  next.delete(key);
  return next;
};

/**
 * Whether a song tap adds, undoes this visit's add, or does nothing: an older
 * entry stays, and a song whose add or undo is still being written waits for
 * it. An add or undo marks the song pending until `settlePlaylistAddVisit`.
 */
export const stepPlaylistAddVisit = (
  visit: PlaylistAddVisit,
  song: PlaylistSong,
): {
  readonly visit: PlaylistAddVisit;
  readonly action: "add" | "remove" | "none";
  readonly checked: boolean;
} => {
  const key = playlistSongKey(song);
  if (visit.alreadyIn.has(key)) return { visit, action: "none", checked: true };
  if (visit.pending.has(key)) return { visit, action: "none", checked: visit.added.has(key) };
  const pending = withKey(visit.pending, key);
  if (visit.added.has(key)) {
    return {
      visit: { ...visit, added: withoutKey(visit.added, key), pending },
      action: "remove",
      checked: false,
    };
  }
  return {
    visit: { ...visit, added: withKey(visit.added, key), pending },
    action: "add",
    checked: true,
  };
};

/**
 * [visit] (as it is now, other songs' taps kept) once [song]'s write has
 * settled: "done" keeps the tap, "failed" takes it back, and "held" (an add
 * that found the song already there, from another member) locks it as an
 * older entry.
 */
export const settlePlaylistAddVisit = (
  visit: PlaylistAddVisit,
  song: PlaylistSong,
  outcome: "done" | "failed" | "held",
): PlaylistAddVisit => {
  const key = playlistSongKey(song);
  const pending = withoutKey(visit.pending, key);
  if (outcome === "held") {
    return {
      alreadyIn: withKey(visit.alreadyIn, key),
      added: withoutKey(visit.added, key),
      pending,
    };
  }
  if (outcome === "done" || !visit.pending.has(key)) return { ...visit, pending };
  const added = visit.added.has(key) ? withoutKey(visit.added, key) : withKey(visit.added, key);
  return { ...visit, added, pending };
};

/** What a playlist's Play, Shuffle or a tap plays, and where it starts (undefined: the top, or shuffled). */
export interface PlaylistPlay<S extends YtSong, L> {
  readonly playback: PagePlayback<S, L>;
  readonly startIndex: number | undefined;
}

/** Whether [entry] can play: anything but an unavailable song. */
const playable = <S extends YtSong, L>(entry: PlaylistItem<S, L>): entry is QueueSong<S, L> =>
  entry.source !== "unavailable";

/**
 * What a playlist holding [entries] plays, from the entry at [startIndex] when
 * one was tapped. Unavailable entries never play: Play, Shuffle and a tap
 * skip them, and a tapped one plays nothing (null). With YT Music on, a
 * playlist with YT Music or unsearched entries is an integrated view: the
 * whole list, the Library's files and the rest streamed, an unsearched song
 * searched as it's about to play (Core's `pagePlayback`). With it off, those
 * entries show but don't play: Play plays the Library's songs, a tapped
 * Library song plays them from itself, and a tapped YT Music or unsearched
 * entry plays nothing (null), as does a playlist with no Library songs.
 */
export const playlistPlayback = <S extends YtSong, L>(
  listed: readonly PlaylistItem<S, L>[],
  {
    ytMusic,
    startIndex: listedStart,
  }: { readonly ytMusic: boolean; readonly startIndex?: number | undefined },
): PlaylistPlay<S, L> | null => {
  const available = skipMissingSongs(listed, listedStart, playable);
  if (available === null) return null;
  const { songs: entries, startIndex } = available;
  if (ytMusic) return { playback: pagePlayback(entries), startIndex };
  const tapped = startIndex === undefined ? undefined : entries[startIndex];
  if (tapped !== undefined && tapped.source !== "library") return null;
  const tracks = entries.flatMap((entry) => (entry.source === "library" ? [entry.track] : []));
  if (tracks.length === 0) return null;
  return {
    playback: { kind: "library", tracks },
    startIndex:
      startIndex === undefined
        ? undefined
        : entries.slice(0, startIndex).filter((entry) => entry.source === "library").length,
  };
};

/** When an entry was added and the [id] it syncs under: every device orders a song's entries by them. */
export interface AddedEntry {
  readonly id: string;
  readonly addedAt: number;
}

/**
 * The entry added first, then the lower id among those added at once: the one a playlist keeps of
 * a song's (`duplicatePlaylistEntries`, `playlistEntryLinks`).
 */
export const firstAdded = (a: AddedEntry, b: AddedEntry): number =>
  a.addedAt !== b.addedAt ? a.addedAt - b.addedAt : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

/**
 * A playlist's entry that isn't a Library track yet: its place, its
 * playlist, and its song (a YT Music song it streams, or an unavailable one).
 */
export interface StreamedPlaylistEntry extends AddedEntry {
  readonly itemId: number;
  readonly playlistId: number;
  readonly song: Pick<YtSong, "title" | "artists" | "durationMs">;
}

/** A Library track a playlist holds, and the entry it is there. */
export interface HeldPlaylistTrack extends AddedEntry {
  readonly itemId: number;
  readonly playlistId: number;
  readonly trackId: number;
}

/** A YT Music entry that becomes Library track [trackId] in its place. */
export interface PlaylistEntryLink {
  readonly itemId: number;
  readonly trackId: number;
  /** The playlist's entries of that Library track, added later: removed once this one is it. */
  readonly replaces?: readonly number[];
}

/** What linking a playlist's YT Music entries does: entries that become Library songs, and entries removed. */
export interface PlaylistEntryLinks {
  readonly links: readonly PlaylistEntryLink[];
  /** Entries whose Library song an entry added before them is: removed rather than doubled. */
  readonly drops: readonly number[];
}

/**
 * The YT Music and unavailable [entries] (of any playlists, each in playlist order) that the
 * Library songs in [library] (just downloaded or scanned) positively are, as
 * Search and Discover decide (Core's `libraryFinder`): each becomes that
 * Library song in its place. A playlist never holds a song twice
 * (`planPlaylistSongs`), so of the entries that are one Library song, those it
 * holds already ([held]) among them, only the one added first stays, as a sync
 * decides on every device (`duplicatePlaylistEntries`). Entries without a match
 * stay as they are.
 */
export const playlistEntryLinks = (
  entries: readonly StreamedPlaylistEntry[],
  library: readonly (LibrarySongKey & { readonly id: number })[],
  held: readonly HeldPlaylistTrack[],
): PlaylistEntryLinks => finishSteps(playlistEntryLinkSteps(entries, library, held));

/**
 * `playlistEntryLinks` in steps: the Library's index, then a step per entry,
 * so a scan's whole-library link (thousands of entries and songs) runs in the
 * scheduler's slices (#1436).
 */
export function* playlistEntryLinkSteps(
  entries: readonly StreamedPlaylistEntry[],
  library: readonly (LibrarySongKey & { readonly id: number })[],
  held: readonly HeldPlaylistTrack[],
): Generator<void, PlaylistEntryLinks> {
  if (entries.length === 0 || library.length === 0) return { links: [], drops: [] };
  const find = yield* libraryFinderSteps(library);
  const key = (playlistId: number, trackId: number) => `${playlistId}:${trackId}`;
  const holds = new Map<string, HeldPlaylistTrack[]>();
  for (const entry of held) {
    const holding = key(entry.playlistId, entry.trackId);
    const same = holds.get(holding);
    if (same === undefined) holds.set(holding, [entry]);
    else same.push(entry);
    yield;
  }
  const matched: { entry: StreamedPlaylistEntry; trackId: number; holding: string }[] = [];
  const first = new Map<string, AddedEntry>();
  for (const entry of entries) {
    yield;
    const track = find(entry.song);
    if (track === null) continue;
    const holding = key(entry.playlistId, track.id);
    matched.push({ entry, trackId: track.id, holding });
    const before = first.get(holding);
    if (before === undefined || firstAdded(entry, before) < 0) first.set(holding, entry);
  }
  const links: PlaylistEntryLink[] = [];
  const drops: number[] = [];
  for (const { entry, trackId, holding } of matched) {
    const same = holds.get(holding) ?? [];
    const { itemId } = entry;
    if (first.get(holding) !== entry || same.some((other) => firstAdded(other, entry) < 0))
      drops.push(itemId);
    else if (same.length === 0) links.push({ itemId, trackId });
    else links.push({ itemId, trackId, replaces: same.map((other) => other.itemId) });
  }
  return { links, drops };
}

/**
 * A YT Music entry's song as the playlist stores it: its id, title, artists,
 * album (and the album's page, for a download's tags), length, cover and
 * explicit mark, nothing else.
 */
export const writePlaylistYtSong = (song: YtSong & { readonly albumId?: string | null }): string =>
  JSON.stringify({
    videoId: song.videoId,
    title: song.title,
    artists: song.artists,
    album: song.album,
    albumId: song.albumId ?? null,
    durationMs: song.durationMs,
    artworkUrl: song.artworkUrl,
    explicit: song.explicit,
    ...(song.videoType ? { videoType: song.videoType } : {}),
  } satisfies YtAlbumSong);

const stringOrNull = (value: unknown): value is string | null =>
  value === null || typeof value === "string";

/** [stored] parsed, when it's a JSON object; null otherwise. */
const parseStoredObject = (stored: string): Record<string, unknown> | null => {
  let value: unknown;
  try {
    value = JSON.parse(stored);
  } catch {
    return null;
  }
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
};

/** What every stored song lists of itself: title, artists, album, length and cover. */
type ListedSong = Pick<YtSong, "title" | "artists" | "album" | "durationMs" | "artworkUrl">;

/** The [ListedSong] fields of a stored song, or null when any of them isn't readable. */
const readListedSong = ({
  title,
  artists,
  album,
  durationMs,
  artworkUrl,
}: Record<string, unknown>): ListedSong | null => {
  if (typeof title !== "string") return null;
  if (!Array.isArray(artists) || !artists.every((artist) => typeof artist === "string"))
    return null;
  if (!stringOrNull(album) || !stringOrNull(artworkUrl)) return null;
  if (durationMs !== null && typeof durationMs !== "number") return null;
  return { title, artists: artists as string[], album, durationMs, artworkUrl };
};

/** The song stored as [stored] (`writePlaylistYtSong`), or null when nothing readable is. */
export const readPlaylistYtSong = (stored: string): YtAlbumSong | null =>
  readPlaylistYtSongValue(parseStoredObject(stored));

/** [readPlaylistYtSong] of a value already parsed, so a song inside a larger parsed value isn't stringified again. */
export const readPlaylistYtSongValue = (parsed: unknown): YtAlbumSong | null => {
  if (typeof parsed !== "object" || parsed === null) return null;
  const value = parsed as Record<string, unknown>;
  const { videoId, albumId, explicit } = value;
  if (typeof videoId !== "string" || videoId === "") return null;
  const listed = readListedSong(value);
  if (listed === null) return null;
  return {
    videoId,
    ...listed,
    albumId: typeof albumId === "string" ? albumId : null,
    explicit: explicit === true,
    ...(typeof value.videoType === "string" ? { videoType: value.videoType } : {}),
  };
};

const UNAVAILABLE_REASONS: readonly string[] = [
  "notFound",
  "localFile",
] satisfies UnavailableReason[];

/**
 * What a playlist stores of a song that isn't a Library track (`yt_song`):
 * a YT Music song (`writePlaylistYtSong`), an unsearched one (marked
 * unsearched) or an unavailable one (marked by why), the last two with what
 * their source listed and no video id. So a version of Wave that reads only
 * YT Music entries reads either as nothing, and one that reads unavailable
 * entries too reads an unsearched one as nothing.
 */
export const writePlaylistEntrySong = (
  song: Exclude<PlaylistSong<YtSong & { readonly albumId?: string | null }>, { source: "library" }>,
): string => {
  if (song.source === "stream") return writePlaylistYtSong(song.song);
  if (song.source === "unsearched") {
    const { title, artists, album, durationMs, artworkUrl } = song.song;
    return JSON.stringify({ unsearched: true, title, artists, album, durationMs, artworkUrl });
  }
  const { title, artists, album, durationMs, artworkUrl, reason } = song.song;
  return JSON.stringify({ unavailable: reason, title, artists, album, durationMs, artworkUrl });
};

/** A song a playlist stores in `yt_song`: a YT Music song, an unsearched one, or an unavailable one. */
export type StoredPlaylistSong =
  { readonly source: "stream"; readonly song: YtAlbumSong } | UnsearchedEntry | UnavailableEntry;

/** The song stored as [stored] (`writePlaylistEntrySong`), or null when nothing readable is. */
export const readPlaylistEntrySong = (stored: string): StoredPlaylistSong | null => {
  // Parsed once: an imported playlist's thousands of unsearched entries were parsed twice (#2399).
  const value = parseStoredObject(stored);
  if (value === null) return null;
  const song = readPlaylistYtSongValue(value);
  if (song !== null) return { source: "stream", song };
  if (value["unsearched"] === true) {
    const listed = readListedSong(value);
    return listed === null ? null : { source: "unsearched", song: listed };
  }
  const { unavailable } = value;
  if (typeof unavailable !== "string" || !UNAVAILABLE_REASONS.includes(unavailable)) return null;
  const listed = readListedSong(value);
  if (listed === null) return null;
  return { source: "unavailable", song: { ...listed, reason: unavailable as UnavailableReason } };
};

// ---------------------------------------------------------------------------
// How an unavailable entry shows

/** What an unavailable entry's row says under its title, and what a tap on it says. */
export interface UnavailableEntryView {
  readonly line: string;
  readonly notice: string;
}

/** Why [song] is unavailable: its row's second line, and what tapping it says instead of playing. */
export const unavailableEntryView = (
  song: UnavailableSong,
  language: AppLanguage = "en",
): UnavailableEntryView => {
  const text = catalogueOf(language).library.unavailable;
  return song.reason === "notFound"
    ? { line: text.notFound, notice: text.notFoundNotice }
    : { line: text.localFile, notice: text.localFileNotice };
};

/**
 * What Play or Shuffle on a playlist says when every entry it could play
 * ([entries]: the playlist's, its missing songs left out) is unavailable:
 * why, as tapping one says it. Null when something plays, or with no entries.
 */
export const playlistUnplayableNotice = <S extends YtSong, L>(
  entries: readonly PlaylistItem<S, L>[],
  language: AppLanguage = "en",
): string | null => {
  const songs = entries.flatMap((entry) => (entry.source === "unavailable" ? [entry.song] : []));
  const [first] = songs;
  if (first === undefined || songs.length !== entries.length) return null;
  if (songs.length === 1) return unavailableEntryView(first, language).notice;
  const text = catalogueOf(language).library.unavailable;
  if (!songs.every((song) => song.reason === first.reason)) return text.allMixed;
  return first.reason === "notFound" ? text.allNotFound : text.allLocalFiles;
};

/** What an unavailable entry's menu offers. */
export type UnavailableEntryAction = "removeFromPlaylist" | "search";

/** How [action] reads in [language]'s menu. */
export const unavailableEntryActionLabel = (
  action: UnavailableEntryAction,
  language: AppLanguage = "en",
): string => catalogueOf(language).library.unavailable[action];

export const UNAVAILABLE_ENTRY_ACTION_LABELS: {
  readonly [A in UnavailableEntryAction]: string;
} = {
  removeFromPlaylist: unavailableEntryActionLabel("removeFromPlaylist"),
  search: unavailableEntryActionLabel("search"),
};

/**
 * An unavailable entry's menu: Remove from Playlist, and Search, which opens
 * Search with the song's title and main artist (`unavailableSearchQuery`),
 * while [search] (the Search tab is on the tab bar).
 */
export const unavailableEntryActions = ({
  search,
}: {
  readonly search: boolean;
}): UnavailableEntryAction[] => ["removeFromPlaylist", ...(search ? (["search"] as const) : [])];

/** What Search looks for from an unavailable entry: its title and main artist (the first its credits name). */
export const unavailableSearchQuery = (song: UnavailableSong): string => {
  const main = song.artists.flatMap((credit) => splitCredit(credit))[0];
  return main === undefined ? song.title : `${song.title} ${main}`;
};

/**
 * A playlist's count: every entry, and how many of them can't play
 * ("2,451 songs · 3 unavailable"); with none unavailable, the count alone.
 */
export const playlistSongsLine = (
  count: number,
  unavailable: number,
  language: AppLanguage = "en",
): string => {
  const text = catalogueOf(language).playlists;
  return unavailable === 0
    ? text.songs(count)
    : `${text.songs(count)} · ${text.unavailable(unavailable)}`;
};
