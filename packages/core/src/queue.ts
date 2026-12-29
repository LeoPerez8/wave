/**
 * The queue engine: what plays now and what plays next.
 *
 * A pure state + command reducer. Playback starts from a context (an album,
 * the Songs list, a playlist…) at a given track, and the rest of that context
 * is queued around it. Play Next / Add to Queue entries sit between context
 * entries. The app pushes the resulting ordered list to the native player.
 */

import type { PlayContextKind } from "./playEvents.ts";
import { streamedTrackId } from "./ytQueue.ts";
import { isRecord } from "./storedJson.ts";

export type RepeatMode = "off" | "all" | "one";

/** Where the context entries came from, e.g. `{ kind: "album", id: "12" }`. */
export interface QueueContext {
  readonly kind: PlayContextKind;
  readonly id: string | null;
}

export interface QueueEntry {
  /** Requested by a guest. No guest identity is saved with the queue. */
  readonly party?: true;
  /** Unique across every entry this queue has ever held; the native player's media id. */
  readonly key: string;
  readonly trackId: string;
  /** Position in the original context order, or null for Play Next / Add to Queue entries. */
  readonly contextIndex: number | null;
  /**
   * A lined-up song's place among the lined-up ones with shuffle off, lower first: what
   * `contextIndex` is to the context's. Absent until shuffle turns on (`placed`).
   */
  readonly linedUpPlace?: number | undefined;
  /**
   * Where a drag left it against what it is (`inSection`): a context song or a guest's request put
   * in "Added by you", or a song lined up by hand taken out. A song keeps the rest of what it is,
   * and shuffle and the next lap forget the drag (`undragged`).
   */
  readonly dragged?: "in" | "out" | undefined;
  /** A Magic Queue recommendation positioned by hand must survive opening refinement. */
  readonly magicMoved?: true;
  /**
   * The context's own entry this one plays (a playlist's item id), when the
   * play named them (`QueueContextItem`). Lined-up songs and Magic Queue's
   * batches have none; `queuePlaylistPlace` reads it.
   */
  readonly itemId?: number | undefined;
  /**
   * The playlist item it plays was removed from the playlist
   * (`playlistItemsRemoved`), until that removal's Undo
   * (`playlistItemsRestored`): meanwhile it plays none.
   */
  readonly itemRemoved?: true | undefined;
}

/** A context's own entry (a playlist's item) and the track it plays, as a play names it. */
export interface QueueContextItem {
  readonly trackId: string;
  readonly itemId: number;
}

export interface QueueState {
  readonly context: QueueContext | null;
  /** Every entry in play order: history, the current entry, then Up Next. */
  readonly entries: readonly QueueEntry[];
  /** The current entry, or -1 when the queue is empty. */
  readonly index: number;
  readonly shuffle: boolean;
  readonly repeat: RepeatMode;
  /** The counter the next entry key is made from. */
  readonly nextKey: number;
  /** Automatic removals in the most recent opening refinement, ignored by Magic Queue learning. */
  readonly refinedOut?: readonly string[];
  /**
   * Up Next was cleared (`clearUpNext`): nothing fills it again (a Magic
   * Queue's batches, a play adding its songs, a queue continuing at its end)
   * until Undo or a new play. Absent on any other queue.
   */
  readonly upNextCleared?: true | undefined;
  /**
   * Tracks that left the library while Up Next was cleared (`removeTracks`):
   * Undo (`undoClearUpNext`) leaves their entries out. Absent on any other queue.
   */
  readonly goneSinceClear?: readonly string[] | undefined;
  /**
   * The entries taken out by hand (`removeEntries`) that Undo
   * (`undoRemoveEntries`) can put back: a song that leaves the library leaves
   * them too, and a new play drops them all. Not read back from a saved
   * queue. Absent on any other queue.
   */
  readonly removed?: readonly QueueEntry[] | undefined;
  /**
   * Where the player starts the playing entry when it loads it: a play's
   * start position (`startPositionMs`). Kept until the player loaded that
   * entry (`startApplied`), across a wait for its search; a change of song
   * drops it. Absent on any other queue.
   */
  readonly pendingStart?: PendingStart | undefined;
}

/** A start position the player hasn't applied yet, for the entry with [key]. */
export interface PendingStart {
  readonly key: string;
  readonly positionMs: number;
}

/**
 * YT Music is off: the command passes over streamed songs (and those still to be searched), which
 * stay in the queue. Absent, they play in their turn.
 */
interface StreamsOff {
  readonly streamsOff?: boolean | undefined;
}

export type QueueCommand =
  | {
      readonly type: "play";
      readonly trackIds: readonly string[];
      /** The tapped track; omitted to start at the top (or anywhere, when shuffling). */
      readonly startIndex?: number | undefined;
      readonly context: QueueContext;
      /** Overrides the current shuffle setting (an album's Shuffle button). */
      readonly shuffle?: boolean | undefined;
      /** Keep this current entry and use the remaining trackIds as replacement Up Next. */
      readonly keepCurrentAndReplaceUpNext?: { readonly trackId: string } | undefined;
      /**
       * The context's own entries in its order (a playlist's items, those that
       * don't play included or not): each played song takes the first item after
       * the previous one's that plays its track, so a song the playlist holds
       * twice keeps each its own entry. Omitted, the entries have none.
       */
      readonly contextItems?: readonly QueueContextItem[] | undefined;
      /**
       * Where the song that starts plays from, in ms (a lyric line found in
       * Search): the player loads it there, so nothing of its start is heard.
       * Omitted (or 0), it starts at its start.
       */
      readonly startPositionMs?: number | undefined;
    }
  | ({ readonly type: "next" } & StreamsOff)
  | ({ readonly type: "previous"; readonly positionMs: number } & StreamsOff)
  | { readonly type: "trackEnded" }
  | {
      readonly type: "jumpTo";
      readonly key: string;
      /**
       * Plays the entry as this song instead, under a new key so the player
       * loads it again: a streamed song's Library copy (Play Downloaded Songs).
       */
      readonly becomes?: string | undefined;
    }
  /** The native player moved to this entry on its own: auto-advance, notification or Bluetooth. */
  | ({ readonly type: "playerMoved"; readonly key: string } & StreamsOff)
  | { readonly type: "setShuffle"; readonly on: boolean }
  /**
   * Shuffles again by the kind of shuffle given (a kind chosen on the shuffle
   * card), turning shuffle on if it's off: Up Next reorders as turning
   * shuffle on would.
   */
  | { readonly type: "reshuffle" }
  | { readonly type: "setRepeat"; readonly mode: RepeatMode }
  | { readonly type: "playNext"; readonly trackIds: readonly string[] }
  /**
   * Lines tracks up after the ones already lined up (`queueEnd`); [at], a drop in Up Next, puts
   * them between those neighbours instead, found as a move finds them (`UpNextMove`).
   */
  | {
      readonly type: "addToQueue";
      readonly party?: true;
      readonly trackIds: readonly string[];
      readonly at?: UpNextPlace | undefined;
    }
  /**
   * Plays [trackIds]' first song now, as the current one (a related song
   * tapped): the song that was playing goes to History, and Up Next and the
   * songs lined up stay as they were. Any others go right after it.
   */
  | {
      readonly type: "playNow";
      readonly trackIds: readonly string[];
      /**
       * A new queue to the owner (Play Downloaded Songs' Library songs): it
       * offers Undo as a play does (`queueUndo`).
       */
      readonly newQueue?: boolean | undefined;
    }
  /**
   * More of the playing context: a Magic Queue's batch. The songs join the
   * end of the queue as context entries, after everything lined up, so they
   * aren't taken for songs lined up by hand. Nothing joins an empty queue.
   */
  | { readonly type: "append"; readonly trackIds: readonly string[] }
  /** Replace only the opening slots prepared against this exact queue, retaining native ids. */
  | {
      readonly type: "refineMagic";
      readonly from: QueueState;
      readonly replaceKeys: ReadonlySet<string>;
      readonly trackIds: readonly string[];
    }
  /** Adopt a Magic Queue session without replacing playback; a changed queue refuses it. */
  | { readonly type: "continueMagicQueue"; readonly sessionId: string; readonly from: QueueState }
  /**
   * More from this artist: the next `MORE_FROM_ARTIST` songs of the artist's
   * [ranking] (Core's `artistRanking`) go right after the current track.
   */
  | { readonly type: "moreFromArtist"; readonly ranking: readonly string[] }
  /** Moves an Up Next entry beside its new neighbours (see `UpNextMove`, made by `upNextMove`). */
  | ({ readonly type: "move" } & UpNextMove)
  | { readonly type: "remove"; readonly key: string }
  /** Removes these entries (songs checked in Up Next) in one step, but the current one. */
  | { readonly type: "removeEntries"; readonly keys: readonly string[] }
  /**
   * Undo of a `removeEntries`: the entries with [keys] it took out of [before]
   * go back as they were, each after its nearest earlier neighbour in [before]
   * that is still there, with "Added by you" still whole at the top (`sectionFirst`).
   * Nothing changes once a new play replaced the queue.
   */
  | {
      readonly type: "undoRemoveEntries";
      readonly keys: readonly string[];
      readonly before: QueueState;
    }
  /**
   * Empties Up Next but for "Added by you" (`addedByYou`; its header's Clear): History and the
   * playing song stay, Repeat All turns off, and nothing fills Up Next again until Undo
   * (`undoClearUpNext`) or a new play, so playback stops once the songs left
   * end.
   */
  | { readonly type: "clearUpNext" }
  /**
   * Undo on "Queue cleared": [before], the queue the clear emptied, gets its
   * Up Next back in order, after "Added by you" and the songs lined up in it since, and whatever
   * was filling it goes on. Nothing changes once a new play replaced the queue.
   */
  | { readonly type: "undoClearUpNext"; readonly before: QueueState }
  /** These tracks left the library (their files were deleted): every entry of theirs goes. */
  | { readonly type: "removeTracks"; readonly trackIds: readonly string[] }
  /**
   * These items were removed from playlist [playlistId] (Remove from
   * Playlist): while that playlist plays, the entries playing them play no
   * playlist item, so they no longer offer Remove from Playlist.
   */
  | {
      readonly type: "playlistItemsRemoved";
      readonly playlistId: number;
      readonly itemIds: readonly number[];
    }
  /** The Undo of `playlistItemsRemoved`: the entries play these items again. */
  | {
      readonly type: "playlistItemsRestored";
      readonly playlistId: number;
      readonly itemIds: readonly number[];
    }
  /**
   * The playing song's file was deleted and it goes on streamed: the current
   * entry, when it's [trackId]'s, becomes [becomes] (the YT Music song's id)
   * under a new key, so the player loads it again. The file's other entries
   * stay for `removeTracks` to take.
   */
  | { readonly type: "streamPlaying"; readonly trackId: string; readonly becomes: string }
  /**
   * These files were deleted and their songs go on streamed (Remove Downloads): every entry of
   * theirs, History's too, becomes the YT Music song [becomes] names for its track, in its place.
   * Each keeps its key but the current one, which gets a new one as `streamPlaying` gives it.
   * Streamed songs become their downloads the same way, the other way round (YT Music went off).
   */
  | { readonly type: "filesStreamed"; readonly becomes: ReadonlyMap<string, string> }
  /**
   * An unsearched song (by its id) was searched: found, every entry of it
   * becomes [becomes] (the YT Music song's id) in its place, keeping its key;
   * not found (null), every entry of it goes, as `removeTracks` takes them.
   */
  | { readonly type: "settled"; readonly trackId: string; readonly becomes: string | null };

/**
 * What the app should do to playback besides syncing the list:
 * - `keep`: nothing; the player keeps playing or paused as it was.
 * - `play`: start playing the current entry.
 * - `restart`: seek the current entry back to its start.
 * - `stop`: the queue ran out (repeat off); pause at the start of the current entry.
 */
export type QueuePlayback = "keep" | "play" | "restart" | "stop";

export interface QueueResult {
  readonly state: QueueState;
  readonly playback: QueuePlayback;
}

export const EMPTY_QUEUE: QueueState = {
  context: null,
  entries: [],
  index: -1,
  shuffle: false,
  repeat: "off",
  nextKey: 1,
};

/** Builds entries with fresh keys, returning them with the advanced key counter. */
const makeEntries = (
  trackIds: readonly string[],
  nextKey: number,
  contextIndex: (i: number) => number | null,
): { entries: QueueEntry[]; nextKey: number } => ({
  entries: trackIds.map((trackId, i) => ({
    key: String(nextKey + i),
    trackId,
    contextIndex: contextIndex(i),
  })),
  nextKey: nextKey + trackIds.length,
});

const result = (state: QueueState, playback: QueuePlayback = "keep"): QueueResult => ({
  state,
  playback,
});

/**
 * The songs of [command]'s list that play, those [passOver] leaves out
 * gone, and where the tapped one is among them: a tapped song passed over
 * gives way to the next one that plays, else the last before it.
 */
const playedTracks = (
  command: Extract<QueueCommand, { type: "play" }>,
  passOver: PassOver,
): { trackIds: string[]; startIndex: number | undefined } => {
  const tapped = command.startIndex;
  const trackIds: string[] = [];
  let startIndex: number | undefined;
  for (const [at, trackId] of command.trackIds.entries()) {
    if (passOver(trackId)) continue;
    if (tapped !== undefined && startIndex === undefined && at >= tapped) {
      startIndex = trackIds.length;
    }
    trackIds.push(trackId);
  }
  if (tapped !== undefined && startIndex === undefined) {
    startIndex = Math.max(0, trackIds.length - 1);
  }
  return { trackIds, startIndex };
};

const play = (
  state: QueueState,
  command: Extract<QueueCommand, { type: "play" }>,
  random: () => number,
  kind: Shuffle,
  passOver: PassOver,
): QueueResult => {
  if (command.keepCurrentAndReplaceUpNext !== undefined) {
    const current = currentEntry(state);
    if (
      current !== null &&
      current.trackId === command.keepCurrentAndReplaceUpNext.trackId &&
      !passOver(current.trackId)
    ) {
      const { entries: made, nextKey } = makeEntries(
        command.trackIds.slice(1),
        state.nextKey,
        () => null,
      );
      const recommendations = withPlaces({ ...state, shuffle: false }, made, "last");
      // The kept song no longer plays from the context it came from.
      const kept: QueueEntry =
        current.itemId === undefined
          ? current
          : { key: current.key, trackId: current.trackId, contextIndex: current.contextIndex };
      return result(
        {
          ...state,
          context: command.context,
          entries: [...state.entries.slice(0, state.index), kept, ...recommendations],
          shuffle: false,
          repeat: "off",
          nextKey,
        },
        "keep",
      );
    }
    return play(
      state,
      {
        ...command,
        keepCurrentAndReplaceUpNext: undefined,
      },
      random,
      kind,
      passOver,
    );
  }
  if (!playReplacesQueue(command, passOver)) return result(state);
  const { trackIds, startIndex: tapped } = playedTracks(command, passOver);
  const made = makeEntries(trackIds, state.nextKey, (i) => i);
  const entries = withContextItems(made.entries, command.contextItems);
  const { nextKey } = made;
  if (entries.length === 0) return result({ ...EMPTY_QUEUE, repeat: state.repeat, nextKey });
  const shuffle = command.shuffle ?? state.shuffle;
  // Smart and Even Shuffle with no song tapped (a Shuffle button) order the whole list, first song included.
  if (shuffle && tapped === undefined && kind.kind !== "real") {
    const order = shuffleEntries(entries, random, kind);
    return result(
      { ...state, context: command.context, entries: order, index: 0, shuffle: true, nextKey },
      "play",
    );
  }
  const startIndex = tapped ?? (shuffle ? Math.floor(random() * entries.length) : 0);
  const index = Math.max(0, Math.min(Math.trunc(startIndex), entries.length - 1));
  const started: QueueState = {
    ...state,
    context: command.context,
    entries,
    index,
    shuffle: false,
    repeat: state.repeat,
    nextKey,
  };
  if (!shuffle) return result(started, "play");
  // A fresh start has no History: the first song plays first, the rest shuffled after it.
  const first = entries[index]!;
  const firstUp = { ...started, entries: [first, ...entries.filter((e) => e !== first)], index: 0 };
  return result(shuffleOn(firstUp, random, kind), "play");
};

/**
 * [entries] (a play's, in the context's order) each with the item of
 * [items] that plays its track, matched in order (`contextItems`); an entry
 * no item after the previous match plays gets none.
 */
const withContextItems = (
  entries: QueueEntry[],
  items: readonly QueueContextItem[] | undefined,
): QueueEntry[] => {
  if (items === undefined) return entries;
  let from = 0;
  return entries.map((entry) => {
    for (let at = from; at < items.length; at += 1) {
      const item = items[at]!;
      if (item.trackId !== entry.trackId) continue;
      from = at + 1;
      return { ...entry, itemId: item.itemId };
    }
    return entry;
  });
};

/** A shuffled copy (Fisher–Yates): every order equally likely. */
const shuffled = <A>(items: readonly A[], random: () => number): A[] => {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
};

/**
 * Smart Shuffle's order: the entries ranked by their track's counted plays,
 * the top half of the played ones (most played) spread evenly among the rest
 * (less played, never-played songs included), each side in random order. The
 * most played land at evenly spaced places from a random offset, so in every
 * stretch from the start each side holds its share, give or take one song.
 */
const smartShuffled = (
  entries: readonly QueueEntry[],
  random: () => number,
  plays: ReadonlyMap<string, number>,
): QueueEntry[] => {
  const playsOf = (entry: QueueEntry): number => plays.get(entry.trackId) ?? 0;
  // Shuffled first, so songs with as many plays as each other split at random.
  const ranked = shuffled(entries, random)
    .map((entry, order) => ({ entry, order }))
    .sort((a, b) => playsOf(b.entry) - playsOf(a.entry) || a.order - b.order)
    .map(({ entry }) => entry);
  const played = ranked.filter((entry) => playsOf(entry) > 0).length;
  const mostCount = Math.min(played, Math.floor(ranked.length / 2));
  const most = shuffled(ranked.slice(0, mostCount), random);
  const less = shuffled(ranked.slice(mostCount), random);
  if (most.length === 0) return less;
  const offset = random();
  const places = new Set(
    most.map((_, i) => Math.floor(((i + offset) * ranked.length) / most.length)),
  );
  let nextMost = 0;
  let nextLess = 0;
  return ranked.map((_, at) => (places.has(at) ? most[nextMost++]! : less[nextLess++]!));
};

/**
 * What Even Shuffle knows of a song: its primary artist, its genre and its
 * album, each null when unknown (a YT Music song has no genre).
 */
export interface ShuffleSong {
  readonly artist: string | null;
  readonly genre: string | null;
  readonly album: string | null;
}

/** The key Even Shuffle compares [name] by (trimmed, lower case); null when there's no name. */
const nameKey = (name: string | null | undefined): string | null => {
  const key = name?.trim().toLowerCase() ?? "";
  return key === "" ? null : key;
};

/**
 * The key Even Shuffle groups [entry] by for [name] (an artist or an album):
 * the name's key, or, when the name is unknown, a key of the entry's own, so
 * it makes a group by itself. The NUL keeps it apart from every name's key.
 */
const groupKey = (name: string | null | undefined, entry: QueueEntry): string =>
  nameKey(name) ?? `\u0000${entry.key}`;

/** A song as `takeTurns` keeps it: its group and genre, and where it sits in the lists it's in. */
interface TurnSong {
  readonly entry: QueueEntry;
  readonly group: string;
  readonly genre: string | null;
  /** Where it is among every song left, and among its group's. */
  at: number;
  groupAt: number;
}

/** A group's songs left, with how many of them each genre has. */
interface TurnGroup {
  readonly songs: TurnSong[];
  readonly genres: Map<string, number>;
}

/** Takes [song] out of [list] (where it sits at [song]'s [field]), moving the last song into its place. */
const takeOut = (list: TurnSong[], song: TurnSong, field: "at" | "groupAt"): void => {
  const moved = list.pop()!;
  if (moved === song) return;
  list[song[field]] = moved;
  moved[field] = song[field];
};

/**
 * A random song of [list] that [fits]; one must. Drawn from the whole list
 * until one fits, so it costs about as many draws as the list is to the
 * fitting songs; past `FITTING_DRAWS` it picks among the fitting ones.
 */
const randomFitting = (
  list: readonly TurnSong[],
  random: () => number,
  fits: (song: TurnSong) => boolean,
): TurnSong => {
  for (let draw = 0; draw < FITTING_DRAWS; draw += 1) {
    const song = list[Math.floor(random() * list.length)]!;
    if (fits(song)) return song;
  }
  const fitting = list.filter(fits);
  return fitting[Math.floor(random() * fitting.length)]!;
};

/** How many draws `randomFitting` makes before it lists the fitting songs. */
const FITTING_DRAWS = 64;

/** Adds [by] to [key]'s count in [counts]. */
const addCount = (counts: Map<string, number>, key: string | null, by: number): void => {
  if (key !== null) counts.set(key, (counts.get(key) ?? 0) + by);
};

/** What `takeTurns` orders, and how it tells the songs' groups and genres apart. */
interface Turns {
  readonly entries: readonly QueueEntry[];
  readonly groupOf: (entry: QueueEntry) => string;
  readonly genreOf: (entry: QueueEntry) => string | null;
  /** The song before them, if any: the first song taken avoids its group and genre. */
  readonly previous: QueueEntry | null;
  readonly random: () => number;
}

/**
 * Takes [turns]' songs one at a time so their groups take turns after the
 * previous song: two songs of one group only follow each other when nothing
 * else is left. Each turn, a group that holds more than half the songs left
 * goes whenever it may (so when one group outnumbers all the others, its
 * leftover songs close the order); otherwise any group but the previous
 * song's may. Among the songs of the groups that may go next, the next one is
 * a random song of another genre than the previous song's when there's one (a
 * song with no genre never repeats one).
 */
const turnTaker = ({ entries, groupOf, genreOf, previous, random }: Turns) => {
  const left: TurnSong[] = [];
  const groups = new Map<string, TurnGroup>();
  const genres = new Map<string, number>();
  for (const entry of entries) {
    const song: TurnSong = {
      entry,
      group: groupOf(entry),
      genre: genreOf(entry),
      at: left.length,
      groupAt: 0,
    };
    let group = groups.get(song.group);
    if (group === undefined) {
      group = { songs: [], genres: new Map() };
      groups.set(song.group, group);
    }
    song.groupAt = group.songs.length;
    group.songs.push(song);
    left.push(song);
    addCount(group.genres, song.genre, 1);
    addCount(genres, song.genre, 1);
  }
  // The groups by how many songs they have left, so the biggest is found at once.
  const bySize = new Map<number, Set<string>>();
  const fileBySize = (name: string, size: number): void => {
    bySize.set(size, (bySize.get(size) ?? new Set()).add(name));
  };
  let biggestSize = 0;
  for (const [name, group] of groups) {
    fileBySize(name, group.songs.length);
    biggestSize = Math.max(biggestSize, group.songs.length);
  }
  let previousGroupName = previous === null ? null : groupOf(previous);
  let previousGenre = previous === null ? null : genreOf(previous);

  /** Whether [song] doesn't repeat the previous song's genre. */
  const changesGenre = (song: TurnSong): boolean =>
    previousGenre === null || song.genre !== previousGenre;
  /** How many songs of a list whose genres are counted in [counts] repeat the previous song's genre. */
  const repeatingGenre = (counts: Map<string, number>): number =>
    previousGenre === null ? 0 : (counts.get(previousGenre) ?? 0);
  /** A random song of [list] (genres counted in [counts]) that changes genre, or any when none does. */
  const changingGenreIfAny = (list: readonly TurnSong[], counts: Map<string, number>): TurnSong => {
    const anyChanges = list.length > repeatingGenre(counts);
    return randomFitting(list, random, (song) => !anyChanges || changesGenre(song));
  };

  /** The next song, taken out of those left: each group as likely as the songs it has that may go. */
  const next = (): TurnSong => {
    // Only the biggest group can hold more than half the songs left.
    const [biggestGroupName] = bySize.get(biggestSize) ?? [];
    const previousGroup = previousGroupName === null ? undefined : groups.get(previousGroupName);
    const previousGroupSize = previousGroup?.songs.length ?? 0;
    const previousGroupChanging =
      previousGroupSize - (previousGroup === undefined ? 0 : repeatingGenre(previousGroup.genres));
    const otherGroupsChanging = left.length - repeatingGenre(genres) - previousGroupChanging;
    if (
      biggestGroupName !== undefined &&
      biggestGroupName !== previousGroupName &&
      2 * biggestSize > left.length
    ) {
      const group = groups.get(biggestGroupName)!;
      return changingGenreIfAny(group.songs, group.genres);
    }
    if (otherGroupsChanging > 0) {
      return randomFitting(
        left,
        random,
        (song) => song.group !== previousGroupName && changesGenre(song),
      );
    }
    if (left.length > previousGroupSize) {
      return randomFitting(left, random, (song) => song.group !== previousGroupName);
    }
    return changingGenreIfAny(left, genres);
  };

  return {
    /** How many groups still have songs. */
    groupsLeft: (): number => groups.size,
    /** Makes [entry] (or nothing) the previous song, so the next song taken follows it. */
    follow: (entry: QueueEntry | null): void => {
      previousGroupName = entry === null ? null : groupOf(entry);
      previousGenre = entry === null ? null : genreOf(entry);
    },
    /** Takes the next song (one must be left). */
    take: (): QueueEntry => {
      const song = next();
      const group = groups.get(song.group)!;
      const size = group.songs.length;
      takeOut(left, song, "at");
      takeOut(group.songs, song, "groupAt");
      addCount(group.genres, song.genre, -1);
      addCount(genres, song.genre, -1);
      bySize.get(size)!.delete(song.group);
      if (size > 1) fileBySize(song.group, size - 1);
      else groups.delete(song.group);
      while (biggestSize > 0 && (bySize.get(biggestSize)?.size ?? 0) === 0) biggestSize -= 1;
      previousGroupName = song.group;
      previousGenre = song.genre;
      return song.entry;
    },
    /** The songs not taken yet. */
    rest: (): QueueEntry[] => left.map((song) => song.entry),
  };
};

/** How Even Shuffle tells songs' artists, albums and genres apart. */
interface EvenKeys {
  readonly artistOf: (entry: QueueEntry) => string;
  readonly albumOf: (entry: QueueEntry) => string;
  readonly genreOf: (entry: QueueEntry) => string | null;
}

/**
 * Takes [entries] one at a time, each after the song given: artists take
 * turns, then genres among the artists that may go next (`turnTaker`); once
 * a single artist is left, its albums take turns the same way.
 */
const evenTaker = (
  entries: readonly QueueEntry[],
  { artistOf, albumOf, genreOf }: EvenKeys,
  random: () => number,
) => {
  let taker = turnTaker({ entries, groupOf: artistOf, genreOf, previous: null, random });
  let byAlbum = false;
  return {
    /** Takes the next song (one must be left) to follow [previous]. */
    take: (previous: QueueEntry | null): QueueEntry => {
      if (!byAlbum && taker.groupsLeft() === 1) {
        taker = turnTaker({ entries: taker.rest(), groupOf: albumOf, genreOf, previous, random });
        byAlbum = true;
      }
      taker.follow(previous);
      return taker.take();
    },
  };
};

/** The group of the songs whose adder is unknown; the NUL keeps it apart from every account id. */
const UNKNOWN_ADDER = "\u0000";

/**
 * Even Shuffle's order after [previous] (the song before it, if any): artists
 * take turns, then genres, then a lone artist's albums (`evenTaker`). In a
 * collaborative playlist, where [adders] names who added two or more of the
 * entries' items, the members take strict turns first: their order is drawn
 * once, the playing song's adder going last, and every round follows it, a
 * member who runs out dropping out (the songs whose adder is unknown are one
 * member). The rest decides among the songs of the member whose turn it is.
 */
const evenShuffled = (
  entries: readonly QueueEntry[],
  random: () => number,
  songs: ReadonlyMap<string, ShuffleSong>,
  adders: ReadonlyMap<number, string>,
  previous: QueueEntry | null,
): QueueEntry[] => {
  // A song with no known artist is an artist of its own, and one with no known album an album.
  const artistOf = (entry: QueueEntry): string => groupKey(songs.get(entry.trackId)?.artist, entry);
  const keys: EvenKeys = {
    artistOf,
    albumOf: (entry) =>
      `${artistOf(entry)}\u0000${groupKey(songs.get(entry.trackId)?.album, entry)}`,
    genreOf: (entry) => nameKey(songs.get(entry.trackId)?.genre),
  };
  const adderOf = (entry: QueueEntry): string =>
    (entry.itemId === undefined ? undefined : adders.get(entry.itemId)) ?? UNKNOWN_ADDER;
  const byAdder = new Map<string, QueueEntry[]>();
  for (const entry of entries) {
    const adder = adderOf(entry);
    const own = byAdder.get(adder);
    if (own === undefined) byAdder.set(adder, [entry]);
    else own.push(entry);
  }
  const known = [...byAdder.keys()].filter((adder) => adder !== UNKNOWN_ADDER).length;
  const order: QueueEntry[] = [];
  let last = previous;
  if (known < 2) {
    const taker = evenTaker(entries, keys, random);
    for (let left = entries.length; left > 0; left -= 1) order.push((last = taker.take(last)));
    return order;
  }
  // The members' order, drawn once; the playing song's adder, if they'd open it, goes last.
  const turns = shuffled([...byAdder.keys()], random);
  if (previous !== null && turns[0] === adderOf(previous)) turns.push(turns.shift()!);
  const members = turns.map((adder) => {
    const own = byAdder.get(adder)!;
    return { taker: evenTaker(own, keys, random), left: own.length };
  });
  // Every round follows that order; a member who runs out drops out.
  for (let playing = members; playing.length > 0;) {
    for (const member of playing) {
      order.push((last = member.taker.take(last)));
      member.left -= 1;
    }
    playing = playing.filter((member) => member.left > 0);
  }
  return order;
};

/**
 * Which kind of shuffle reorders the queue when shuffle turns on:
 * - `real`: every order is as likely (Fisher–Yates).
 * - `smart`: the most played songs (by all-time counted [plays], per track id;
 *   a track missing from it has never been played) interleaved with the less
 *   played ones, so neither side bunches up.
 * - `even`: artists take turns (by each song's primary artist in [songs], per
 *   track id), then genres, then a lone artist's albums; in a collaborative
 *   playlist the members who added the songs ([adders]) take turns first.
 */
export type Shuffle =
  | { readonly kind: "real" }
  | { readonly kind: "smart"; readonly plays: ReadonlyMap<string, number> }
  | {
      readonly kind: "even";
      readonly songs: ReadonlyMap<string, ShuffleSong>;
      /** Who added each collaborative playlist item, by item id (an entry's `itemId`). */
      readonly adders?: ReadonlyMap<number, string> | undefined;
    };

export const REAL_SHUFFLE: Shuffle = { kind: "real" };

/**
 * Which songs the queue passes over, by track id: songs that don't play now
 * (explicit ones while Don't play explicit is on, Core's `explicitPassOver`).
 * A play, Play Next, Add to Queue or More from this artist leaves them out,
 * and an unsearched song found as one goes as one not found does.
 */
export type PassOver = (trackId: string) => boolean;

/** Passes over nothing: every song plays. */
const playsAll: PassOver = () => false;

/**
 * Whether [command] replaces the queue: a play does, unless [passOver]
 * passes every one of its songs over, when nothing plays instead and the
 * queue stays (a play of no songs at all empties it). So the app knows
 * whether to forget the old queue's tracks.
 */
export const playReplacesQueue = (command: QueueCommand, passOver: PassOver = playsAll): boolean =>
  command.type === "play" &&
  (command.trackIds.length === 0 || command.trackIds.some((trackId) => !passOver(trackId)));

/** The songs of [trackIds] that play, in order. */
const playing = (trackIds: readonly string[], passOver: PassOver): readonly string[] =>
  trackIds.filter((trackId) => !passOver(trackId));

/** The kind of shuffle the owner chose on the shuffle card. */
export type ShuffleKind = Shuffle["kind"];

/** The saved shuffle kind (what `ShuffleKind` stores as); Real Shuffle unless another was chosen. */
export const readShuffleKind = (stored: string | null): ShuffleKind =>
  stored === "smart" || stored === "even" ? stored : "real";

/** The kinds of shuffle, in the order every menu and setting lists them. */
export const SHUFFLE_KINDS: readonly ShuffleKind[] = ["real", "smart", "even"];

/** What [kind] is saved as, for `readShuffleKind` to read: nothing for Real Shuffle. */
export const writeShuffleKind = (kind: ShuffleKind): string | null =>
  kind === "real" ? null : kind;

/**
 * Whether [command] shuffles [state]'s queue, and so uses the kind of shuffle
 * `reduceQueue` is given: the app reads play counts for Smart Shuffle, and
 * artists, genres and albums for Even Shuffle, only then. Besides a shuffle
 * toggle, a kind picked and a play with shuffle, Repeat All's next lap with
 * shuffle on is a new shuffle (`wrapToStart`), whichever command starts it.
 */
export const shufflesQueue = (state: QueueState, command: QueueCommand): boolean => {
  switch (command.type) {
    case "play":
      return command.shuffle ?? state.shuffle;
    case "setShuffle":
      return command.on && !state.shuffle;
    case "reshuffle":
      return true;
    case "next":
    case "trackEnded":
      return shuffledLapNext(state, command.type === "next" && command.streamsOff);
    case "playerMoved":
      return (
        shuffledLapNext(state, command.streamsOff) &&
        lapOpening(state, command.streamsOff)?.key === command.key
      );
    case "removeTracks":
      return state.shuffle && state.repeat === "all" && removalWraps(state, command.trackIds);
    case "settled":
      return (
        command.becomes === null &&
        state.shuffle &&
        state.repeat === "all" &&
        removalWraps(state, [command.trackId])
      );
    default:
      return false;
  }
};

/**
 * Whether [command] took [before] to [after] by reordering Up Next with
 * History as it was: a shuffle toggle either way, or a kind picked on the
 * shuffle card, even the one already chosen. The Queue view goes back to the
 * start of Up Next after one (story 25), however the list was scrolled.
 */
export const reshuffledUpNext = (
  before: QueueState,
  command: QueueCommand,
  after: QueueState,
): boolean => (command.type === "setShuffle" || command.type === "reshuffle") && after !== before;

/** Whether [state] plays its last entry with shuffle and Repeat All on: a shuffled lap comes next. */
const shuffledLapNext = (state: QueueState, streamsOff?: boolean): boolean =>
  state.shuffle && state.repeat === "all" && lapOver(state, streamsOff);

/** Whether an entry can play: with YT Music off ([streamsOff]), a streamed song can't. */
const canPlay =
  (streamsOff: boolean | undefined) =>
  (entry: QueueEntry): boolean =>
    streamsOff !== true || !streamedTrackId(entry.trackId);

/** Whether [state] plays the last entry of its lap that can play, while the lap after has one. */
const lapOver = (state: QueueState, streamsOff: boolean | undefined): boolean => {
  if (state.index < 0) return false;
  if (state.index === state.entries.length - 1) return true;
  if (streamsOff !== true) return false;
  const plays = canPlay(streamsOff);
  return !upNext(state).some(plays) && lapEntries(state).some(plays);
};

/** Whether removing [trackIds] takes the current entry and all after it, so Repeat All wraps. */
const removalWraps = (state: QueueState, trackIds: readonly string[]): boolean => {
  const gone = new Set(trackIds);
  const current = currentEntry(state);
  if (current === null || !gone.has(current.trackId)) return false;
  const kept = (entry: QueueEntry): boolean => !gone.has(entry.trackId);
  return !upNext(state).some(kept) && queueHistory(state).some(kept);
};

/**
 * The songs [command] orders when it shuffles [state]'s queue, by track id,
 * each once: a play's songs, the current song's and Up Next's for a toggle or
 * a kind picked (History stays as it is), or every song of the queue for
 * Repeat All's next lap, streamed ones included. Smart Shuffle needs their
 * plays and Even Shuffle their `ShuffleSong`s (the current song's, to follow
 * it), and no others; a command that doesn't shuffle needs none.
 */
export const shuffledTrackIds = (state: QueueState, command: QueueCommand): string[] => {
  if (!shufflesQueue(state, command)) return [];
  if (command.type === "play") return [...new Set(command.trackIds)];
  const from = command.type === "setShuffle" || command.type === "reshuffle" ? state.index : 0;
  return [...new Set(state.entries.slice(Math.max(0, from)).map((entry) => entry.trackId))];
};

/**
 * The playlist items whose songs [command] orders when it shuffles [state]'s queue, by item id,
 * as `shuffledTrackIds` picks the songs: the ones a play names (`contextItems`), else those
 * the entries it orders play. Even Shuffle needs who added them.
 */
const shuffledItemIds = (state: QueueState, command: QueueCommand): number[] => {
  if (command.type === "play") return (command.contextItems ?? []).map((item) => item.itemId);
  const from = command.type === "setShuffle" || command.type === "reshuffle" ? state.index : 0;
  return state.entries.slice(Math.max(0, from)).flatMap((entry) => entry.itemId ?? []);
};

/**
 * What the app reads before [command] runs on [state] with [kind] chosen: nothing for Real
 * Shuffle or a command that doesn't shuffle, else the songs (`shuffledTrackIds`) whose counted
 * plays Smart Shuffle orders by, or whose artists, genres and albums Even Shuffle does, with the
 * playlist items (`itemIds`) whose adders it has members take turns by.
 */
export const shuffleReads = (
  kind: ShuffleKind,
  state: QueueState,
  command: QueueCommand,
):
  | { readonly kind: "real" }
  | { readonly kind: "smart"; readonly trackIds: readonly string[] }
  | {
      readonly kind: "even";
      readonly trackIds: readonly string[];
      readonly itemIds: readonly number[];
    } => {
  if (kind === "real" || !shufflesQueue(state, command)) return { kind: "real" };
  const trackIds = shuffledTrackIds(state, command);
  return kind === "smart"
    ? { kind, trackIds }
    : { kind, trackIds, itemIds: shuffledItemIds(state, command) };
};

/** [entries] in the order [shuffle] gives them, after [previous] (the song before them, if any). */
const shuffleEntries = (
  entries: readonly QueueEntry[],
  random: () => number,
  shuffle: Shuffle,
  previous: QueueEntry | null = null,
): QueueEntry[] => {
  switch (shuffle.kind) {
    case "smart":
      return smartShuffled(entries, random, shuffle.plays);
    case "even":
      return evenShuffled(entries, random, shuffle.songs, shuffle.adders ?? new Map(), previous);
    case "real":
      return shuffled(entries, random);
  }
};

/** Queued entries after the current one; they stay next whenever the order changes. */
const upcomingQueued = (state: QueueState): QueueEntry[] =>
  state.entries.slice(state.index + 1).filter(isQueued);

const placeOf = (entry: QueueEntry): number => entry.linedUpPlace ?? 0;

/** Lined-up [entries] in the order they have with shuffle off; those without a place as they stand. */
const byPlace = (entries: readonly QueueEntry[]): QueueEntry[] =>
  [...entries].sort((a, b) => placeOf(a) - placeOf(b));

/** Whether shuffle has been on, so the lined-up songs of [state] carry their places. */
const hasPlaces = (state: QueueState): boolean =>
  state.entries.some((entry) => entry.linedUpPlace !== undefined);

/** [state] with its lined-up songs' places following [order], which holds them all. */
const inOrder = (state: QueueState, order: readonly QueueEntry[]): QueueState => {
  const places = new Map(order.map((entry, place) => [entry.key, place]));
  return {
    ...state,
    entries: state.entries.map((entry) => {
      const linedUpPlace = places.get(entry.key);
      return linedUpPlace === entry.linedUpPlace ? entry : { ...entry, linedUpPlace };
    }),
  };
};

/**
 * With shuffle off, saves every lined-up song's place. Those still to play take theirs in the
 * order they stand; the others keep the ones they had, as History may have played shuffled.
 */
const placed = (state: QueueState): QueueState => {
  const upcoming = upcomingQueued(state);
  const ahead = new Set(upcoming);
  let next = 0;
  const order = byPlace(state.entries.filter(isQueued)).map((entry) =>
    ahead.has(entry) ? upcoming[next++]! : entry,
  );
  return inOrder(state, order);
};

/** [state], edited with shuffle off, its places following the edit; one with none needs none. */
const keepingPlaces = (state: QueueState): QueueState =>
  !state.shuffle && hasPlaces(state) ? placed(state) : state;

/**
 * [added], lined up in [state] under keys from its counter, with their places. While shuffled,
 * they go before every other place ("first") or after it ("last"): the counter is past all of
 * them. With shuffle off, `keepingPlaces` then settles them where they stand.
 */
const withPlaces = (
  state: QueueState,
  added: readonly QueueEntry[],
  where: "first" | "last",
): readonly QueueEntry[] => {
  if (!state.shuffle && !hasPlaces(state)) return added;
  const from = state.shuffle && where === "first" ? -(state.nextKey + added.length) : state.nextKey;
  return added.map((entry, i) => ({ ...entry, linedUpPlace: from + i }));
};

/**
 * Shuffles Up Next only: History and the current entry stay where they are,
 * and the entries after the current one are shuffled, the lined-up ones mixed
 * in (they stay lined up, their places saved, so turning shuffle off puts them
 * back in order right after the current entry).
 */
const shuffleOn = (from: QueueState, random: () => number, shuffle: Shuffle): QueueState => {
  const state = from.shuffle ? from : forgettingDrags(placed(from));
  const current = currentEntry(state);
  if (current === null) return { ...state, shuffle: true };
  return {
    ...state,
    entries: [
      ...state.entries.slice(0, state.index + 1),
      ...shuffleEntries(upNext(state), random, shuffle, current),
    ],
    shuffle: true,
  };
};

/**
 * History stays as it played and the current entry where it is. Up Next goes
 * back to the context's order, holding the context entries not played yet
 * (entries removed meanwhile stay removed), with the lined-up entries right
 * after the current one, in the order they had (`linedUpPlace`).
 */
const shuffleOff = (state: QueueState): QueueState => {
  const current = currentEntry(state);
  if (current === null) return { ...state, shuffle: false };
  const context = upNext(state)
    .filter((entry) => !isQueued(entry))
    .sort((a, b) => a.contextIndex! - b.contextIndex!);
  return {
    ...state,
    entries: [
      ...state.entries.slice(0, state.index + 1),
      ...byPlace(upcomingQueued(state)),
      ...context,
    ],
    shuffle: false,
  };
};

const setShuffle = (
  state: QueueState,
  on: boolean,
  random: () => number,
  shuffle: Shuffle,
): QueueResult => {
  if (on === state.shuffle) return result(state);
  return result(on ? shuffleOn(state, random, shuffle) : shuffleOff(state));
};

/**
 * Moves to the next entry; past the end it stops, or Repeat All starts the next lap. With YT
 * Music off ([streamsOff]) it goes to the nearest entry that can play, a lap on included; with
 * none, to the next entry all the same, where the player says why it doesn't play.
 */
const advance = (
  state: QueueState,
  random: () => number,
  shuffle: Shuffle,
  streamsOff?: boolean,
): QueueResult => {
  if (state.index < 0) return result(state);
  if (streamsOff === true) {
    const plays = canPlay(streamsOff);
    const ahead = state.entries.findIndex((entry, at) => at > state.index && plays(entry));
    if (ahead >= 0) return result({ ...state, index: ahead });
    if (state.repeat === "all" && lapEntries(state).some(plays)) {
      const lap = wrapToStart(state, random, shuffle);
      const to = { ...lap, index: lap.entries.findIndex(plays) };
      // The only one that can play goes round to itself.
      return result(to, currentEntry(to)?.key === currentEntry(state)?.key ? "restart" : "keep");
    }
  }
  if (state.index + 1 < state.entries.length) return result({ ...state, index: state.index + 1 });
  if (state.repeat === "all") return result(wrapToStart(state, random, shuffle));
  return result(state, "stop");
};

/** The entries Repeat All's next lap holds: the context's, as lined-up ones have all played by then. */
export const lapEntries = (state: QueueState): readonly QueueEntry[] => {
  const context = state.entries.filter((entry) => !isQueued(entry));
  return context.length > 0 ? context : state.entries;
};

/**
 * The entry the player goes on to when it wraps by itself with Repeat All:
 * the first it holds of the lap, which is History's first context entry (that
 * can play, with YT Music off).
 */
const lapOpening = (state: QueueState, streamsOff?: boolean): QueueEntry | null =>
  lapEntries(state).find(canPlay(streamsOff)) ?? null;

/**
 * Repeat All's next lap: the queue starts over, its lined-up entries dropped,
 * in the order shuffle gives it now: the context's order with shuffle off (the
 * lined-up songs' own, in a queue of nothing else), a
 * new shuffle of the kind given with shuffle on (after the song that just
 * played). A toggle mid-lap leaves History in the order it played, so the lap
 * doesn't take History's order. [opening] is the entry the player already
 * went on to when it wrapped by itself (`lapOpening`): it opens the lap, the
 * rest after it.
 */
const wrapToStart = (
  state: QueueState,
  random: () => number,
  shuffle: Shuffle,
  opening: QueueEntry | null = null,
): QueueState => {
  const lap = forgettingDrags({ ...state, entries: lapEntries(state) }).entries;
  const first = lap.find((entry) => entry.key === opening?.key);
  const rest = lap.filter((entry) => entry !== first);
  const ordered = state.shuffle
    ? shuffleEntries(rest, random, shuffle, opening ?? currentEntry(state))
    : rest.sort((a, b) => (a.contextIndex ?? placeOf(a)) - (b.contextIndex ?? placeOf(b)));
  return { ...state, entries: first === undefined ? ordered : [first, ...ordered], index: 0 };
};

const NEXT_REPEAT: Record<RepeatMode, RepeatMode> = { off: "all", all: "one", one: "off" };

/** What the repeat button switches to: off → all → one → off, like Apple Music's. */
export const nextRepeatMode = (mode: RepeatMode): RepeatMode => NEXT_REPEAT[mode];

/** Past this much of a track, previous restarts it instead (as Apple Music and Media3 do). */
export const RESTART_THRESHOLD_MS = 3000;

/**
 * Restarts the current entry after 3 s, otherwise goes to the previous one: with YT Music off
 * ([streamsOff]), the nearest before it that can play, or the current one's start with none.
 */
const back = (state: QueueState, positionMs: number, streamsOff?: boolean): QueueResult => {
  if (state.index < 0) return result(state);
  if (positionMs > RESTART_THRESHOLD_MS) return result(state, "restart");
  if (streamsOff === true) {
    const plays = canPlay(streamsOff);
    const before = state.entries.findLastIndex((entry, at) => at < state.index && plays(entry));
    const index =
      before < 0 && state.repeat === "all" ? state.entries.findLastIndex(plays) : before;
    return index < 0 || index === state.index
      ? result(state, "restart")
      : result({ ...state, index });
  }
  if (state.index > 0) return result({ ...state, index: state.index - 1 });
  if (state.repeat === "all") return result({ ...state, index: state.entries.length - 1 });
  return result(state, "restart");
};

const isQueued = (entry: QueueEntry): boolean => entry.contextIndex === null;

/** Whether the owner lined [entry] up by hand: not the context's, nor a guest's request. */
export const linedUpByHand = (entry: QueueEntry): boolean =>
  isQueued(entry) && entry.party !== true;

/** Whether [entry] belongs in "Added by you": lined up by hand, unless a drag said otherwise. */
const inSection = (entry: QueueEntry): boolean =>
  entry.dragged === undefined ? linedUpByHand(entry) : entry.dragged === "in";

/** [entry] dropped in "Added by you" ([inside]) or out of it, marked only against what it is. */
const dropped = (entry: QueueEntry, inside: boolean): QueueEntry => {
  if (inside === inSection(entry)) return entry;
  const { dragged: _, ...plain } = entry;
  return inside === inSection(plain) ? plain : { ...plain, dragged: inside ? "in" : "out" };
};

/** [entry] with its drag forgotten; a guest's request the owner took in stays in. */
const undragged = (entry: QueueEntry): QueueEntry =>
  entry.dragged === undefined || entry.party === true ? entry : dropped(entry, isQueued(entry));

/** [state] as shuffle and a new lap leave it: they order the songs whatever was dragged. */
const forgettingDrags = (state: QueueState): QueueState => ({
  ...state,
  entries: state.entries.map(undragged),
});

/**
 * Where Add to Queue puts its songs: after the last one lined up, whoever lined it up, but for
 * those dragged out of "Added by you"; never inside that section.
 */
const queueEnd = (state: QueueState): number => {
  const last = state.entries.findLastIndex((entry) => isQueued(entry) && entry.dragged !== "out");
  return Math.max(state.index + addedByYou(state).length, last) + 1;
};

/**
 * Inserts tracks as queued entries: right after the current entry (Play Next)
 * or where Add to Queue puts them (`queueEnd`).
 */
const enqueue = (
  state: QueueState,
  trackIds: readonly string[],
  where: "next" | "last" | UpNextPlace,
  party = false,
): QueueResult => {
  if (trackIds.length === 0) return result(state);
  const { entries: made, nextKey } = makeEntries(trackIds, state.nextKey, () => null);
  const added = withPlaces(
    state,
    party ? made.map((entry) => ({ ...entry, party: true as const })) : made,
    where === "next" ? "first" : "last",
  );
  if (state.index < 0) return result({ ...state, entries: added, index: 0, nextKey }, "play");
  const at =
    where === "next"
      ? state.index + 1
      : where === "last"
        ? queueEnd(state)
        : placeIn(state.entries, state.index, where);
  const entries = [...state.entries.slice(0, at), ...added, ...state.entries.slice(at)];
  return result(keepingPlaces({ ...state, entries, nextKey }));
};

/** Plays [trackIds] right after the current entry, the first of them now (`playNow`). */
const playNow = (state: QueueState, trackIds: readonly string[]): QueueResult => {
  if (trackIds.length === 0) return result(state);
  const lined = enqueue(state, trackIds, "next").state;
  return result(state.index < 0 ? lined : { ...lined, index: state.index + 1 }, "play");
};

/** Adds [trackIds] at the end of the queue as context entries, after the context's last. */
const append = (state: QueueState, trackIds: readonly string[]): QueueResult => {
  if (state.index < 0 || trackIds.length === 0) return result(state);
  const last = state.entries.reduce((most, entry) => Math.max(most, entry.contextIndex ?? -1), -1);
  const { entries: added, nextKey } = makeEntries(trackIds, state.nextKey, (i) => last + 1 + i);
  return result({ ...state, entries: [...state.entries, ...added], nextKey });
};

/** Reuse each returning song's key, but let it take the slot's position in context order. */
const refineMagic = (
  state: QueueState,
  keys: ReadonlySet<string>,
  trackIds: readonly string[],
): QueueResult => {
  const replace = state.entries.filter((entry) => keys.has(entry.key));
  if (replace.length === trackIds.length && replace.every((e, i) => e.trackId === trackIds[i]))
    return result(state);
  const existing = new Map(replace.map((entry) => [entry.trackId, entry]));
  const refinedOut = replace
    .filter((entry) => !trackIds.includes(entry.trackId))
    .map((entry) => entry.key);
  let nextKey = state.nextKey;
  let last = state.entries.reduce((most, entry) => Math.max(most, entry.contextIndex ?? -1), -1);
  const entries: QueueEntry[] = [];
  let index = 0;
  const take = (trackId: string, contextIndex: number | null) => {
    const key = existing.get(trackId)?.key ?? String(nextKey++);
    entries.push({ key, trackId, contextIndex });
  };
  for (const entry of state.entries) {
    if (!keys.has(entry.key)) entries.push(entry);
    else if (index < trackIds.length) take(trackIds[index++]!, entry.contextIndex);
  }
  while (index < trackIds.length) take(trackIds[index++]!, ++last);
  return result({ ...state, entries, nextKey, refinedOut });
};

/** How many songs a tap on More from this artist adds. */
export const MORE_FROM_ARTIST = 3;

/**
 * Adds the first `MORE_FROM_ARTIST` songs of the artist's [ranking] that
 * aren't queued: not playing, not in Up Next, and not lined up earlier and
 * played since (a context entry behind the current one can come back). They go
 * right after the current track, after the artist's songs in "Added by you" there
 * already, which is where the earlier taps put theirs.
 */
const moreFromArtist = (state: QueueState, ranking: readonly string[]): QueueResult => {
  if (state.index < 0) return result(state);
  const queued = new Set(
    state.entries
      .filter((entry, i) => i >= state.index || isQueued(entry))
      .map((entry) => entry.trackId),
  );
  const trackIds = ranking.filter((trackId) => !queued.has(trackId)).slice(0, MORE_FROM_ARTIST);
  if (trackIds.length === 0) return result(state);
  const artist = new Set(ranking);
  const own = (entry: QueueEntry): boolean => inSection(entry) && artist.has(entry.trackId);
  const { entries: made, nextKey } = makeEntries(trackIds, state.nextKey, () => null);
  let at = state.index + 1;
  while (at < state.entries.length && own(state.entries[at]!)) at += 1;
  const added = withPlaces(state, made, "first");
  const joined = keepingPlaces({
    ...state,
    entries: [...state.entries.slice(0, at), ...added, ...state.entries.slice(at)],
    nextKey,
  });
  if (!state.shuffle) return result(joined);
  // While shuffled, their places follow the artist's songs that come first once shuffle is off.
  const upcoming = byPlace(upcomingQueued(state));
  const others = upcoming.findIndex((entry) => !own(entry));
  const last = others < 0 ? upcoming.at(-1) : upcoming[others - 1];
  if (last === undefined) return result(joined);
  const order = byPlace(state.entries.filter(isQueued));
  order.splice(order.indexOf(last) + 1, 0, ...added);
  return result(inOrder(joined, order));
};

const indexOfKey = (state: QueueState, key: string): number =>
  state.entries.findIndex((entry) => entry.key === key);

/** The state with the entry for `key` current; unchanged when the key is unknown or current. */
const select = (state: QueueState, key: string): QueueState => {
  const index = indexOfKey(state, key);
  return index < 0 || index === state.index ? state : { ...state, index };
};

/** Plays the entry for `key`, e.g. tapped in Up Next; as [becomes] under a new key when given. */
const jumpTo = (state: QueueState, key: string, becomes?: string): QueueResult => {
  const at = indexOfKey(state, key);
  if (at < 0) return result(state);
  if (becomes === undefined || becomes === state.entries[at]!.trackId)
    return result(select(state, key), "play");
  const entries = state.entries.map((entry, i) =>
    i === at ? { ...entry, key: String(state.nextKey), trackId: becomes } : entry,
  );
  return result({ ...state, entries, index: at, nextKey: state.nextKey + 1 }, "play");
};

/**
 * Follows the native player; moving forward is an ordinary advance. Past the
 * last entry with Repeat All, the player wraps by itself to the first one it
 * holds: that one opens the next lap (`wrapToStart`).
 */
const playerMoved = (
  state: QueueState,
  key: string,
  random: () => number,
  shuffle: Shuffle,
  streamsOff?: boolean,
): QueueResult => {
  if (currentEntry(state)?.key === key) return result(state);
  const at = indexOfKey(state, key);
  if (at >= 0 && at === state.index + 1) return result({ ...state, index: at });
  const opening = lapOpening(state, streamsOff);
  if (state.repeat === "all" && lapOver(state, streamsOff) && opening?.key === key) {
    // Streamed songs it passed over at the lap's start keep their places before it.
    if (!state.shuffle && opening !== lapOpening(state))
      return result(select(wrapToStart(state, random, shuffle), key));
    return result(wrapToStart(state, random, shuffle, opening));
  }
  return result(select(state, key));
};

/** Where [place] falls among [entries] (the current one at [index]), as `UpNextMove` says. */
const placeIn = (
  entries: readonly QueueEntry[],
  index: number,
  { after, before }: UpNextPlace,
): number => {
  const upcoming = (anchor: string | null): number => {
    if (anchor === null) return -1;
    const at = entries.findIndex((other) => other.key === anchor);
    return at > index ? at : -1;
  };
  const afterAt = upcoming(after);
  const beforeAt = upcoming(before);
  return afterAt >= 0 ? afterAt + 1 : beforeAt >= 0 ? beforeAt : index + 1;
};

/**
 * Moves an Up Next entry to another Up Next position (clamped), in or out of "Added by you" as
 * [inside] says. While shuffled, it moves in the shuffled order only: shuffle off puts it back in
 * its own place, as it does a context entry.
 */
const move = (state: QueueState, { key, after, before, inside }: UpNextMove): QueueResult => {
  const from = indexOfKey(state, key);
  if (from <= state.index) return result(state);
  const entries = [...state.entries];
  const [entry] = entries.splice(from, 1);
  const to = placeIn(entries, state.index, { after, before });
  const moved = inside === undefined || state.shuffle ? entry! : dropped(entry!, inside);
  if (to === from && moved === entry) return result(state);
  entries.splice(to, 0, state.context?.kind === "magic" ? { ...moved, magicMoved: true } : moved);
  return result(keepingPlaces({ ...state, entries }));
};

/** Removes the entries with these keys, but the current one. */
const removeEntries = (state: QueueState, keys: readonly string[]): QueueResult => {
  if (state.index < 0) return result(state);
  const current = state.entries[state.index];
  const gone = new Set(keys);
  if (current !== undefined) gone.delete(current.key);
  if (!state.entries.some((entry) => gone.has(entry.key))) return result(state);
  const before = state.entries.slice(0, state.index).filter((entry) => gone.has(entry.key)).length;
  const entries = state.entries.filter((entry) => !gone.has(entry.key));
  const removed = state.entries.filter((entry) => gone.has(entry.key));
  return result({
    ...state,
    entries,
    index: state.index - before,
    removed: [...(state.removed ?? []), ...removed],
  });
};

/** [now] with the entries of [back] where [before] held them: each after the nearest one still there. */
const putBack = (
  now: readonly QueueEntry[],
  before: readonly QueueEntry[],
  back: ReadonlyMap<string, QueueEntry>,
): QueueEntry[] => {
  const held = new Set(now.map((entry) => entry.key));
  // Each neighbour still there with the entries that go after it; null: those with none before them.
  const following = new Map<string | null, QueueEntry[]>([[null, []]]);
  let neighbour: string | null = null;
  let first: string | null = null;
  for (const { key } of before) {
    const entry = back.get(key);
    if (held.has(key)) {
      first ??= key;
      neighbour = key;
      following.set(key, []);
    } else if (entry !== undefined) following.get(neighbour)!.push(entry);
  }
  const leading = following.get(null)!;
  const entries = now.flatMap((entry) => [
    ...(entry.key === first ? leading : []),
    entry,
    ...(following.get(entry.key) ?? []),
  ]);
  if (first === null) entries.push(...leading);
  return entries;
};

/**
 * [before] as its Undo in [state] reads it: in order when shuffle was turned off since, from the
 * song playing now, with its drags forgotten when shuffle was turned on, and with its places saved
 * when [state]'s songs have theirs.
 */
const asShuffledNow = (before: QueueState, state: QueueState): QueueState => {
  if (!before.shuffle) {
    if (state.shuffle) return forgettingDrags(placed(before));
    return hasPlaces(state) ? placed(before) : before;
  }
  if (state.shuffle) return before;
  const playing = indexOfKey(before, currentEntry(state)?.key ?? "");
  return shuffleOff({ ...before, index: Math.max(before.index, playing) });
};

/**
 * [restored], what an Undo made of [now], with "Added by you" whole at the top: the songs [now]
 * has in it, and those that came back to it as [was] held them. One that [was] had further down,
 * past a song that came another way, stays where it was put back.
 */
const sectionFirst = (restored: QueueState, now: QueueState, was: QueueState): QueueState => {
  const held = new Set(now.entries.map((entry) => entry.key));
  const section = addedByYou(was);
  const first = new Set([
    ...addedByYou(now).map((entry) => entry.key),
    ...section.flatMap(({ key }) => (held.has(key) ? [] : [key])),
  ]);
  for (const entry of upNext(was).slice(section.length))
    if (inSection(entry)) first.delete(entry.key);
  const upcoming = upNext(restored);
  return {
    ...restored,
    entries: [
      ...restored.entries.slice(0, restored.index + 1),
      ...upcoming.filter((entry) => first.has(entry.key)),
      ...upcoming.filter((entry) => !first.has(entry.key)),
    ],
  };
};

/**
 * Puts back the entries with [keys] where [before] held them (`undoRemoveEntries`), the lined-up
 * ones in their place among the others too.
 */
const undoRemoveEntries = (
  state: QueueState,
  keys: readonly string[],
  before: QueueState,
): QueueResult => {
  const asked = new Set(keys);
  const gone = new Set(state.removed?.map((entry) => entry.key));
  const was = asShuffledNow(before, state);
  const back = new Map(
    was.entries
      .filter(({ key }) => asked.has(key) && gone.has(key))
      .map((entry) => [entry.key, entry]),
  );
  if (back.size === 0) return result(state);
  const entries = putBack(state.entries, was.entries, back);
  const { removed = [], ...rest } = state;
  const left = removed.filter((entry) => !back.has(entry.key));
  const current = currentEntry(state);
  const restored = sectionFirst(
    {
      ...rest,
      entries,
      index: current === null ? state.index : entries.indexOf(current),
      ...(left.length === 0 ? {} : { removed: left }),
    },
    state,
    was,
  );
  if (!state.shuffle && !hasPlaces(restored)) return result(restored);
  const order = putBack(
    byPlace(state.entries.filter(isQueued)),
    byPlace(was.entries.filter(isQueued)),
    new Map([...back].filter(([, entry]) => isQueued(entry))),
  );
  return result(keepingPlaces(inOrder(restored, order)));
};

/**
 * A new play's state: Up Next fills again (`upNextCleared` gone), and what was
 * removed by hand from the queue it replaced is forgotten.
 */
const fillingAgain = (state: QueueState): QueueState => {
  if (state.upNextCleared !== true && state.removed === undefined) return state;
  const { upNextCleared: _cleared, goneSinceClear: _gone, removed: _removed, ...rest } = state;
  return rest;
};

/** Empties Up Next but for "Added by you", and stops whatever fills it (`clearUpNext`). */
const clearUpNext = (state: QueueState): QueueResult => {
  const kept = state.index + 1 + addedByYou(state).length;
  if (state.index < 0 || kept === state.entries.length) return result(state);
  return result({
    ...state,
    entries: state.entries.slice(0, kept),
    repeat: state.repeat === "all" ? "off" : state.repeat,
    upNextCleared: true,
  });
};

/**
 * [state] with the lined-up songs [before] held in the places they had there, and those lined up
 * since after them all.
 */
const placedAfterUndo = (state: QueueState, before: QueueState): QueueState => {
  if (!state.shuffle && !hasPlaces(state)) return state;
  const places = new Map(before.entries.map((entry) => [entry.key, placeOf(entry)]));
  const queued = state.entries.filter(isQueued);
  const held = queued.filter((entry) => places.has(entry.key));
  return inOrder(state, [
    ...held.sort((a, b) => places.get(a.key)! - places.get(b.key)!),
    ...byPlace(queued.filter((entry) => !places.has(entry.key))),
  ]);
};

/**
 * Puts back what the clear took out of [before]'s Up Next (`undoClearUpNext`), after "Added by you"
 * (`sectionFirst`): in order when shuffle was turned off since, and with its places saved when it
 * was turned on.
 */
const undoClearUpNext = (state: QueueState, before: QueueState): QueueResult => {
  if (state.upNextCleared !== true || state.index < 0) return result(state);
  const held = new Set(state.entries.map((entry) => entry.key));
  const gone = new Set(state.goneSinceClear);
  // A song it kept that left since (removed, or gone with a lap) isn't its to put back.
  const kept = new Set(addedByYou(before).map((entry) => entry.key));
  const was = asShuffledNow(before, state);
  const back = new Map(
    upNext(was)
      .filter(({ key, trackId }) => !held.has(key) && !kept.has(key) && !gone.has(trackId))
      .map((entry) => [entry.key, entry]),
  );
  // From the playing song on: History stays as it played.
  const restored = sectionFirst(
    {
      ...state,
      entries: [
        ...state.entries.slice(0, state.index),
        ...putBack(state.entries.slice(state.index), was.entries, back),
      ],
      repeat: state.repeat === "off" && before.repeat === "all" ? "all" : state.repeat,
      nextKey: Math.max(state.nextKey, before.nextKey),
    },
    state,
    was,
  );
  const filling = fillingAgain(keepingPlaces(placedAfterUndo(restored, was)));
  if (before.upNextCleared !== true) return result(filling);
  return result(
    state.goneSinceClear === undefined
      ? { ...filling, upNextCleared: true }
      : { ...filling, upNextCleared: true, goneSinceClear: state.goneSinceClear },
  );
};

/**
 * [done], the queue [command] played, with its start position pending for the
 * entry it made current, unless the tapped song was passed over (another song
 * starts instead) or the play changed nothing.
 */
const startingAt = (
  state: QueueState,
  command: Extract<QueueCommand, { type: "play" }>,
  passOver: PassOver,
  done: QueueResult,
): QueueResult => {
  if (done.state === state) return done;
  // Another play's start never carries over, even onto the entry it keeps playing.
  const { pendingStart: _earlier, ...played } = done.state;
  const without = { ...done, state: played };
  const positionMs = command.startPositionMs;
  if (positionMs === undefined || !(positionMs > 0)) return without;
  const tapped = command.trackIds[command.startIndex ?? 0];
  if (tapped !== undefined && passOver(tapped)) return without;
  const current = currentEntry(played);
  if (current === null) return without;
  return { ...done, state: { ...played, pendingStart: { key: current.key, positionMs } } };
};

/** A play's result, filling Up Next again when it changed the queue (`upNextCleared`). */
const played = (state: QueueState, done: QueueResult): QueueResult =>
  done.state === state ? done : { ...done, state: fillingAgain(done.state) };

/** Removes any entry but the current one. */
const remove = (state: QueueState, key: string): QueueResult => {
  const at = indexOfKey(state, key);
  if (at < 0 || at === state.index) return result(state);
  const entries = state.entries.filter((_, i) => i !== at);
  return result({ ...state, entries, index: at < state.index ? state.index - 1 : state.index });
};

/** [state] noting [trackIds] as gone, so no Undo brings them back (`goneSinceClear`, `removed`). */
const notingGone = (from: QueueState, trackIds: readonly string[]): QueueState => {
  const state =
    from.removed?.some((entry) => trackIds.includes(entry.trackId)) === true
      ? { ...from, removed: from.removed.filter((entry) => !trackIds.includes(entry.trackId)) }
      : from;
  if (state.upNextCleared !== true) return state;
  const noted = state.goneSinceClear ?? [];
  const added = trackIds.filter(
    (trackId, i) => !noted.includes(trackId) && trackIds.indexOf(trackId) === i,
  );
  return added.length === 0 ? state : { ...state, goneSinceClear: [...noted, ...added] };
};

/**
 * Drops every entry of the tracks. If the current one goes, playback moves on
 * to the next entry left (wrapping with repeat all); with nothing after it, it
 * stops on the entry before. A cleared Up Next's Undo leaves them out too.
 */
const removeTracks = (
  from: QueueState,
  trackIds: readonly string[],
  random: () => number,
  shuffle: Shuffle,
): QueueResult => {
  const state = notingGone(from, trackIds);
  const gone = new Set(trackIds);
  if (!state.entries.some((entry) => gone.has(entry.trackId))) return result(state);
  const entries = state.entries.filter((entry) => !gone.has(entry.trackId));
  if (entries.length === 0) return result({ ...state, entries, index: -1 });
  const current = currentEntry(state);
  if (current !== null && !gone.has(current.trackId)) {
    return result({ ...state, entries, index: entries.indexOf(current) });
  }
  // The entries before the current one that stay: the next one left takes its place.
  const before = state.entries.slice(0, state.index).filter((entry) => !gone.has(entry.trackId));
  if (before.length < entries.length) return result({ ...state, entries, index: before.length });
  if (state.repeat === "all") {
    return result(wrapToStart({ ...state, entries, index: 0 }, random, shuffle));
  }
  return result({ ...state, entries, index: entries.length - 1 }, "stop");
};

/**
 * Marks the entries playing playlist [playlistId]'s [itemIds] as removed from
 * it, or as back in it (`playlistItemsRemoved`, `playlistItemsRestored`).
 */
const markPlaylistItems = (
  state: QueueState,
  playlistId: number,
  itemIds: readonly number[],
  removed: boolean,
): QueueResult => {
  const { context } = state;
  if (context?.kind !== "playlist" || context.id !== String(playlistId)) return result(state);
  const items = new Set(itemIds);
  const marks = (entry: QueueEntry): boolean =>
    entry.itemId !== undefined &&
    items.has(entry.itemId) &&
    (entry.itemRemoved === true) !== removed;
  if (!state.entries.some(marks)) return result(state);
  const entries = state.entries.map((entry): QueueEntry => {
    if (!marks(entry)) return entry;
    if (removed) return { ...entry, itemRemoved: true };
    const { itemRemoved: _, ...back } = entry;
    return back;
  });
  return result({ ...state, entries });
};

/** The current entry, when it's [trackId]'s, as [becomes] under a new key (`streamPlaying`). */
const streamPlaying = (state: QueueState, trackId: string, becomes: string): QueueResult => {
  const current = currentEntry(state);
  if (current === null || current.trackId !== trackId) return result(state);
  const entries = state.entries.map((entry) =>
    entry === current ? { ...entry, key: String(state.nextKey), trackId: becomes } : entry,
  );
  return result({ ...state, entries, nextKey: state.nextKey + 1 });
};

/** [entries], each of a track [becomes] names as the track it becomes, otherwise as it was. */
const swapTracks = (
  entries: readonly QueueEntry[],
  becomes: ReadonlyMap<string, string>,
): readonly QueueEntry[] =>
  entries.map((entry) => {
    const trackId = becomes.get(entry.trackId);
    return trackId === undefined ? entry : { ...entry, trackId };
  });

/** Every entry whose file went as its stream; the current one under a new key (`filesStreamed`). */
const filesStreamed = (state: QueueState, becomes: ReadonlyMap<string, string>): QueueResult => {
  if (!state.entries.some((entry) => becomes.has(entry.trackId))) return result(state);
  const current = currentEntry(state);
  const playing = current === null ? undefined : becomes.get(current.trackId);
  const { state: on } =
    current === null || playing === undefined
      ? { state }
      : streamPlaying(state, current.trackId, playing);
  return result({ ...on, entries: swapTracks(on.entries, becomes) });
};

/**
 * An unsearched song's entries once searched: each becomes [becomes], or
 * they go when it wasn't found (null) or was found as a song passed over.
 */
const settled = (
  state: QueueState,
  trackId: string,
  becomes: string | null,
  passOver: PassOver,
  random: () => number,
  shuffle: Shuffle,
): QueueResult => {
  if (becomes === null || passOver(becomes)) {
    return removeTracks(state, [trackId], random, shuffle);
  }
  if (!state.entries.some((entry) => entry.trackId === trackId)) return result(state);
  return result({ ...state, entries: swapTracks(state.entries, new Map([[trackId, becomes]])) });
};

/**
 * Applies one command. `random` returns numbers in [0, 1); pass a seeded one
 * in tests. [shuffle] is the kind of shuffle a command that shuffles uses,
 * and [passOver] says which songs don't play (`PassOver`).
 */
export const reduceQueue = (
  state: QueueState,
  command: QueueCommand,
  random: () => number = Math.random,
  shuffle: Shuffle = REAL_SHUFFLE,
  passOver: PassOver = playsAll,
): QueueResult => keepingStart(reduceCommand(state, command, random, shuffle, passOver));

/**
 * [done] without a pending start whose entry no longer plays: a change of
 * song (a skip, another play, the entry gone) drops it.
 */
const keepingStart = (done: QueueResult): QueueResult => {
  const { pendingStart } = done.state;
  if (pendingStart === undefined || currentEntry(done.state)?.key === pendingStart.key) return done;
  const { pendingStart: _dropped, ...state } = done.state;
  return { ...done, state };
};

const reduceCommand = (
  state: QueueState,
  command: QueueCommand,
  random: () => number,
  shuffle: Shuffle,
  passOver: PassOver,
): QueueResult => {
  switch (command.type) {
    case "play":
      return played(
        state,
        startingAt(state, command, passOver, play(state, command, random, shuffle, passOver)),
      );
    case "setShuffle":
      return setShuffle(state, command.on, random, shuffle);
    case "reshuffle":
      return result(shuffleOn(state, random, shuffle));
    case "next":
      return advance(state, random, shuffle, command.streamsOff);
    case "trackEnded":
      return state.repeat === "one" ? result(state) : advance(state, random, shuffle);
    case "previous":
      return back(state, command.positionMs, command.streamsOff);
    case "setRepeat":
      return result({ ...state, repeat: command.mode });
    case "playNext":
      return enqueue(state, playing(command.trackIds, passOver), "next");
    case "addToQueue":
      return enqueue(
        state,
        playing(command.trackIds, passOver),
        command.at ?? "last",
        command.party,
      );
    case "playNow": {
      const done = playNow(state, playing(command.trackIds, passOver));
      return command.newQueue === true ? played(state, done) : done;
    }
    case "append":
      return state.upNextCleared === true
        ? result(state)
        : append(state, playing(command.trackIds, passOver));
    case "refineMagic":
      if (state !== command.from || state.upNextCleared) return result(state);
      // Appending the first continuation preserves even a shuffled queue's order.
      if (state.shuffle)
        return command.replaceKeys.size === 0
          ? append(state, playing(command.trackIds, passOver))
          : result(state);
      return refineMagic(state, command.replaceKeys, playing(command.trackIds, passOver));
    case "continueMagicQueue":
      return state !== command.from
        ? result(state)
        : result({ ...state, context: { kind: "magic", id: command.sessionId } });
    case "moreFromArtist":
      return moreFromArtist(state, playing(command.ranking, passOver));
    case "jumpTo":
      return jumpTo(state, command.key, command.becomes);
    case "playerMoved":
      return playerMoved(state, command.key, random, shuffle, command.streamsOff);
    case "move":
      return move(state, command);
    case "remove":
      return remove(state, command.key);
    case "removeEntries":
      return removeEntries(state, command.keys);
    case "undoRemoveEntries":
      return undoRemoveEntries(state, command.keys, command.before);
    case "clearUpNext":
      return clearUpNext(state);
    case "undoClearUpNext":
      return undoClearUpNext(state, command.before);
    case "removeTracks":
      return removeTracks(state, command.trackIds, random, shuffle);
    case "playlistItemsRemoved":
      return markPlaylistItems(state, command.playlistId, command.itemIds, true);
    case "playlistItemsRestored":
      return markPlaylistItems(state, command.playlistId, command.itemIds, false);
    case "streamPlaying":
      return streamPlaying(state, command.trackId, command.becomes);
    case "filesStreamed":
      return filesStreamed(state, command.becomes);
    case "settled":
      return settled(state, command.trackId, command.becomes, passOver, random, shuffle);
  }
};

/**
 * An Up Next entry ([key]) moved between two neighbours, named by key rather
 * than by position, so the move means the same once a track change or a
 * removal has shifted the positions. It goes right after [after] while that
 * one is still upcoming, else right before [before], else to the top of Up
 * Next. Null neighbours: dropped at the top ([after]) or the bottom ([before]).
 */
export interface UpNextMove extends UpNextPlace {
  readonly key: string;
  /**
   * With shuffle off, whether it was dropped in "Added by you" (true: it counts as added while it
   * waits) or below it (false: it leaves it). Absent when the drop says neither.
   */
  readonly inside?: boolean | undefined;
}

/** A place in Up Next, between two neighbours named by key (see `UpNextMove`). */
export interface UpNextPlace {
  readonly after: string | null;
  readonly before: string | null;
}

/** A move dropped in Up Next that the queue may not have taken yet. */
export type PendingMove = UpNextMove;

/**
 * The move a drop of [key] at [toUpNextIndex] in [state]'s Up Next makes (clamped to the list).
 * Right after the last song of "Added by you" the place alone doesn't say which side of the
 * second heading it was dropped on: [below] does. Without it, one of the section's songs stays in.
 */
export const upNextMove = (
  state: QueueState,
  key: string,
  toUpNextIndex: number,
  below?: boolean,
): UpNextMove => {
  const upcoming = upNext(state);
  const others = upcoming.filter((entry) => entry.key !== key);
  const to = Math.max(0, Math.min(Math.trunc(toUpNextIndex), others.length));
  const move = { key, after: others[to - 1]?.key ?? null, before: others[to]?.key ?? null };
  if (state.shuffle) return move;
  const section = addedByYou(state);
  if (section.length === 0) {
    // With no heading to cross, the owner's own song at the top is a section again.
    const moved = upcoming.find((entry) => entry.key === key);
    const own = moved !== undefined && linedUpByHand(moved);
    return own && to === 0 ? { ...move, inside: true } : move;
  }
  const from = section.some((entry) => entry.key === key);
  const last = from ? section.length - 1 : section.length;
  return { ...move, inside: to < last || (to === last && from && below !== true) };
};

/**
 * The queue as Up Next shows it while moves are on their way to the player:
 * the queue with each pending move applied on top. A move the queue already
 * has changes nothing, so the list never shows the old order in between.
 */
export const withPendingMoves = (state: QueueState, moves: readonly PendingMove[]): QueueState =>
  moves.reduce((current, pending) => move(current, pending).state, state);

const parseContext = (value: unknown): QueueContext | null | undefined => {
  if (value === null) return null;
  if (!isRecord(value) || typeof value["kind"] !== "string") return undefined;
  const id = value["id"];
  if (id !== null && typeof id !== "string") return undefined;
  // A kind another version of Wave saved is kept as it is.
  return { kind: value["kind"] as PlayContextKind, id };
};

const parseEntry = (value: unknown, nextKey: number): QueueEntry | null => {
  if (!isRecord(value)) return null;
  const { key, trackId, contextIndex, itemId } = value;
  if (typeof key !== "string" || typeof trackId !== "string") return null;
  if (contextIndex !== null && !Number.isInteger(contextIndex)) return null;
  // Keys come from the counter, so a restored queue keeps handing out fresh ones.
  if (!/^\d+$/.test(key) || Number(key) >= nextKey) return null;
  const place = value["linedUpPlace"];
  const entry: QueueEntry = {
    key,
    trackId,
    contextIndex: contextIndex as number | null,
    // A queue saved before lined-up songs kept their place has none.
    ...(contextIndex === null && Number.isInteger(place) ? { linedUpPlace: place as number } : {}),
    ...(value["dragged"] === "in" || value["dragged"] === "out"
      ? { dragged: value["dragged"] }
      : {}),
  };
  if (value["party"] === true && contextIndex === null) return { ...entry, party: true };
  // A queue saved before entries named their playlist item has none.
  if (!Number.isInteger(itemId)) return entry;
  const placed = { ...entry, itemId: itemId as number };
  return value["itemRemoved"] === true ? { ...placed, itemRemoved: true } : placed;
};

/** Reads a saved queue (e.g. `JSON.parse` of a snapshot), or null when it isn't a valid one. */
export const parseQueueState = (value: unknown): QueueState | null => {
  if (!isRecord(value)) return null;
  const { entries, index, shuffle, repeat, nextKey } = value;
  const context = parseContext(value["context"]);
  if (context === undefined || typeof shuffle !== "boolean") return null;
  if (repeat !== "off" && repeat !== "all" && repeat !== "one") return null;
  if (typeof nextKey !== "number" || !Number.isInteger(nextKey) || nextKey < 1) return null;
  if (!Array.isArray(entries) || typeof index !== "number" || !Number.isInteger(index)) return null;
  const parsed: QueueEntry[] = [];
  const keys = new Set<string>();
  for (const raw of entries) {
    const entry = parseEntry(raw, nextKey);
    if (entry === null || keys.has(entry.key)) return null;
    keys.add(entry.key);
    parsed.push(entry);
  }
  const validIndex = parsed.length === 0 ? index === -1 : index >= 0 && index < parsed.length;
  if (!validIndex) return null;
  const state: QueueState = { context, entries: parsed, index, shuffle, repeat, nextKey };
  if (value["upNextCleared"] !== true) return state;
  const gone = value["goneSinceClear"];
  return Array.isArray(gone) && gone.every((trackId) => typeof trackId === "string")
    ? { ...state, upNextCleared: true, goneSinceClear: gone as string[] }
    : { ...state, upNextCleared: true };
};

/** The entry playing now, if any. */
export const currentEntry = (state: QueueState): QueueEntry | null =>
  state.entries[state.index] ?? null;

/** The entries after the current one, in play order. */
export const upNext = (state: QueueState): readonly QueueEntry[] =>
  state.entries.slice(state.index + 1);

/**
 * "Added by you": the songs the owner lined up by hand or dragged among them that come next, up to
 * the first song that came another way. A guest's request ends it, as does a song dragged out.
 */
export const addedByYou = (state: QueueState): readonly QueueEntry[] => {
  const upcoming = upNext(state);
  const end = upcoming.findIndex((entry) => !inSection(entry));
  return end < 0 ? upcoming : upcoming.slice(0, end);
};

/**
 * The entries behind the current one, oldest first: the queue's History,
 * which Previous steps back through. Not the play log: a jump ahead adds the
 * entries it skipped, and a Repeat All wrap empties it. Turning shuffle on or
 * off leaves it as it is.
 */
export const queueHistory = (state: QueueState): readonly QueueEntry[] =>
  state.entries.slice(0, Math.max(0, state.index));
