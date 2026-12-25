import {
  addedByYou,
  currentEntry,
  queueSongTrackId,
  type MixedSong,
  nextRepeatMode,
  pagePlayback,
  type PagePlayback,
  type PlayableSongs,
  type PlaylistItem,
  playlistPlayback,
  playlistUnplayableNotice,
  skipMissingSongs,
  tappedMissingSong,
  type UpNextMove,
  type QueueCommand,
  type QueueContext,
  type QueueContextItem,
  type QueueSong,
  type RepeatMode,
  type SeekSource,
  type ShuffleKind,
  type YtSong,
  ytTrackId,
} from "@wave/core";
import * as Effect from "effect/Effect";

import { countInteraction } from "@/lib/interactionCounts";
import { LibraryStore } from "@/library/LibraryStore";
import { songHasFile, type PlayableSongRow, type SongRow } from "@wave/client";
import { appRuntime } from "@/library/runtime";
import { currentLocalisation } from "@/localisation/localisation";
import { setShuffleKind } from "@/settings/shuffleKind";
import { showUndoToast } from "@/overlay/undoToast";
import { ytMusicEnabled } from "@/settings/ytMusic";
import { downloadMissingSongs } from "@/ytmusic/YtDownloads";
import type { YtMusic } from "@/ytmusic/YtMusic";

import { Player, playbackState, positionState } from "./Player";
import { Queue, currentPositionMs, queueState, toQueueTrack } from "./Queue";
import { toUnsearchedQueueTrack, toYtQueueTrack, type QueueTrack } from "./queueTracks";
import { cacheYtCoversInBackground, ytQueueTrack } from "./ytQueueTracks";

/** Shows a playback action's failure. */
const reportError = (error: unknown): void =>
  playbackState.update((state) => ({
    ...state,
    error: error instanceof Error ? error.message : String(error),
  }));

/**
 * Runs [effect] and reports a failure. The promise settles once it has run
 * either way and never rejects, so callers that don't wait can drop it.
 */
const run = (effect: Effect.Effect<void, unknown, Player | Queue | YtMusic>): Promise<void> =>
  appRuntime.runPromise(effect).catch(reportError);

/** Applies [command] to the queue (see `run`), adding [songs] to the tracks it knows. */
const dispatch = (command: QueueCommand, songs: readonly PlayableSongRow[] = []): Promise<void> =>
  run(
    Effect.gen(function* () {
      const queue = yield* Queue;
      yield* queue.dispatch(command, songs.map(toQueueTrack));
    }),
  );

/** Starts the player's event sync and picks up a queue that is already playing. */
export const connectPlayer = (): Promise<void> => run(Effect.asVoid(Queue));

/** A song of a list that mixes the Library's songs and YT Music's. */
type ListedSong = MixedSong<YtSong, SongRow>;

/** A song that queues: a Library song, a YT Music song, or a playlist's unsearched song. */
type QueuedSong = QueueSong<YtSong, SongRow>;

/** A song that can play: a YT Music or unsearched song, or a Library song with a file. */
type PlayableListedSong = QueueSong<YtSong, PlayableSongRow>;

const playable = (song: QueuedSong): song is PlayableListedSong =>
  song.source !== "library" || songHasFile(song.track);

/** The Library song a listed song is, if it is one. */
const libraryTrack = (song: QueuedSong): SongRow | null =>
  song.source === "library" ? song.track : null;

/**
 * What a tap, Play or Shuffle on [songs] plays: the songs [hasFile] says can play, from the
 * tapped one at [startIndex] (Core's `skipMissingSongs`); null when nothing plays. A tapped
 * missing song ([track]: the Library song it is) downloads instead (Core's `tappedMissingSong`).
 */
const leaveOutMissing = <T, P extends T>(
  songs: readonly T[],
  startIndex: number | undefined,
  hasFile: (song: T) => song is P,
  track: (song: T) => SongRow | null,
): PlayableSongs<P> | null => {
  const tapped = tappedMissingSong(songs, startIndex, hasFile);
  const missing = tapped === null ? null : track(tapped);
  if (missing !== null) downloadMissingSongs([missing.id]);
  return skipMissingSongs(songs, startIndex, hasFile);
};

/**
 * The songs of a mixed list that aren't YT Music songs as the queue takes
 * them: the Library's, and the unsearched ones (searched as they're about to
 * play).
 */
const libraryQueueTracks = (songs: readonly PlayableListedSong[]): QueueTrack[] =>
  songs.flatMap((song) =>
    song.source === "library"
      ? [toQueueTrack(song.track)]
      : song.source === "unsearched"
        ? [toUnsearchedQueueTrack(song.song)]
        : [],
  );

/** The YT Music songs of a mixed list. */
const streamedSongs = (songs: readonly PlayableListedSong[]): YtSong[] =>
  songs.flatMap((song) => (song.source === "stream" ? [song.song] : []));

/** [songs] with the one playing now (a shuffled play's pick) first, so its cover is cached first. */
const nowPlayingFirst = (songs: readonly YtSong[]): YtSong[] => {
  const { entries, index } = queueState.get();
  const current = entries[index]?.trackId;
  const playing = songs.filter((song) => ytTrackId(song.videoId) === current);
  return [...playing, ...songs.filter((song) => !playing.includes(song))];
};

/**
 * Applies [command] to the queue, adding [tracks] and YT Music [songs]. Only
 * [first]'s cover (the song that starts playing) is waited for, briefly (see
 * `ytQueueTrack`); the others' are cached afterwards, in the background.
 */
const dispatchWithYt = (
  command: QueueCommand,
  songs: readonly YtSong[],
  first: YtSong | undefined,
  tracks: readonly QueueTrack[] = [],
): Promise<void> =>
  run(
    Effect.gen(function* () {
      const firstTrack = first === undefined ? [] : [yield* ytQueueTrack(first)];
      const rest = songs.filter((song) => song !== first);
      const queue = yield* Queue;
      yield* queue.dispatch(command, [
        ...tracks,
        ...firstTrack,
        ...rest.map((song) => toYtQueueTrack(song, null)),
      ]);
      // The first song's cover, if it didn't cache in time, is cached with the others.
      const firstUncached = first !== undefined && firstTrack[0]?.thumbPath === null ? [first] : [];
      yield* cacheYtCoversInBackground([...firstUncached, ...nowPlayingFirst(rest)]);
    }),
  );

const ytTrackIds = (songs: readonly YtSong[]): string[] =>
  songs.map((song) => ytTrackId(song.videoId));

export type PlayOptions = {
  readonly shuffle?: boolean;
  /**
   * The playlist's own entries, when its page or menu plays it (Core's
   * `playlistQueueItems`): the queue then knows which entry each song plays,
   * for Remove from Playlist on the playing song.
   */
  readonly contextItems?: readonly QueueContextItem[] | undefined;
  /**
   * Where the song that starts plays from, in ms (a lyric line found in
   * Search): the player loads it there, so nothing of its start is heard
   * (the play's `startPositionMs`). Omitted, it starts at its start.
   */
  readonly startPositionMs?: number | undefined;
};

/** Plays Library songs that all have a file, from [startIndex] (or shuffled). */
const startSongs = (
  { songs, startIndex }: PlayableSongs<PlayableSongRow>,
  context: QueueContext,
  options: PlayOptions,
): Promise<void> =>
  dispatch(
    {
      type: "play",
      trackIds: songs.map((song) => String(song.id)),
      startIndex,
      context,
      shuffle: options.shuffle,
      contextItems: options.contextItems,
      startPositionMs: options.startPositionMs,
    },
    songs,
  );

/** Plays a mixed list that can all play: the Library's files, the others streamed. */
const startMixed = (
  { songs, startIndex }: PlayableSongs<PlayableListedSong>,
  context: QueueContext,
  options: PlayOptions,
): Promise<void> => {
  const start = startIndex === undefined ? undefined : songs[startIndex];
  return dispatchWithYt(
    {
      type: "play",
      trackIds: songs.map(queueSongTrackId),
      startIndex,
      context,
      shuffle: options.shuffle,
      contextItems: options.contextItems,
      startPositionMs: options.startPositionMs,
    },
    streamedSongs(songs),
    start?.source === "stream" ? start.song : undefined,
    libraryQueueTracks(songs),
  );
};

/** Plays what Core's `pagePlayback` or `playlistPlayback` decided, from [startIndex]. */
const startPlayback = (
  playback: PagePlayback<YtSong, PlayableSongRow>,
  startIndex: number | undefined,
  context: QueueContext,
  options: PlayOptions,
): Promise<void> =>
  playback.kind === "mixed"
    ? startMixed({ songs: playback.songs, startIndex }, context, options)
    : startSongs({ songs: playback.tracks, startIndex }, context, options);

/**
 * Plays a list (an album, the Songs list…) from `startIndex`, queueing the rest
 * of it. Omit `startIndex` to start at the top, or anywhere with `shuffle`.
 * Missing songs (no file on this phone) are left out (Core's
 * `skipMissingSongs`): a tapped one downloads instead.
 */
export const playSongs = async (
  songs: readonly SongRow[],
  startIndex: number | undefined,
  context: QueueContext,
  options: PlayOptions = {},
): Promise<void> => {
  const play = leaveOutMissing(songs, startIndex, songHasFile, (song) => song);
  if (play !== null) await startSongs(play, context, options);
};

/**
 * Plays a list known by its Track ids (the paged Songs list), as `playSongs`
 * plays rows: from `startIndex` (or the top, or shuffled), leaving out the
 * [missing] songs, a tapped one downloading instead. Only now are the rows the
 * queue needs read, for every song that plays, loaded on screen or not. Songs
 * gone since the ids were read are left out; a tapped one that's gone plays nothing.
 */
export const playTrackIds = async (
  ids: readonly number[],
  missing: ReadonlySet<number>,
  startIndex: number | undefined,
  context: QueueContext,
  options: PlayOptions = {},
): Promise<void> => {
  const hasFile = (id: number): boolean => !missing.has(id);
  const tapped = tappedMissingSong(ids, startIndex, hasFile);
  if (tapped !== null) downloadMissingSongs([tapped]);
  if (skipMissingSongs(ids, startIndex, hasFile) === null) return;
  const songs = await appRuntime
    // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
    .runPromise(LibraryStore.use((store) => store.songsByIds(ids.filter(hasFile))))
    .catch((error: unknown) => {
      reportError(error);
      return null;
    });
  if (songs === null) return;
  const byId = new Map(songs.map((song) => [song.id, song]));
  const play = skipMissingSongs(ids, startIndex, (id) => byId.has(id));
  if (play === null) return;
  await startSongs(
    { songs: play.songs.map((id) => byId.get(id)!), startIndex: play.startIndex },
    context,
    options,
  );
};

/**
 * Plays YT Music songs (the ones Search found) from `startIndex`, queueing the
 * rest after it, streamed as each one's turn comes.
 */
export const playYtSongs = (
  songs: readonly YtSong[],
  startIndex: number,
  context: QueueContext,
): Promise<void> =>
  dispatchWithYt(
    { type: "play", trackIds: ytTrackIds(songs), startIndex, context },
    songs,
    songs[startIndex],
  );

/**
 * Leaves the missing songs out of [listed] (a tapped one downloads instead),
 * then hands what can play to [start]; nothing when nothing can. Left out
 * first, so a tapped song's place is its place among what plays.
 */
const playListed = async (
  listed: readonly ListedSong[],
  listedStart: number | undefined,
  start: (play: PlayableSongs<PlayableListedSong>) => Promise<void>,
): Promise<void> => {
  const play = leaveOutMissing(listed, listedStart, playable, libraryTrack);
  if (play !== null) await start(play);
};

/**
 * Plays a list that mixes the Library's songs and YT Music's (a Discover
 * mix, Search, an artist's or album's page) from `startIndex` (or shuffled),
 * queueing the rest: the Library's files, the others streamed. Missing songs
 * are left out, and a tapped one downloads instead.
 */
export const playDiscoverSongs = (
  listed: readonly ListedSong[],
  listedStart: number | undefined,
  context: QueueContext,
  options: PlayOptions = {},
): Promise<void> => playListed(listed, listedStart, (play) => startMixed(play, context, options));

/**
 * Plays a page's songs (Search's song results, an artist's or album's page)
 * from `startIndex` (or shuffled), by Core's `pagePlayback`: in an integrated
 * view, with YouTube Music's songs among them, the mixed list (the Library's
 * files, the rest streamed); otherwise the Library's songs alone, so nothing
 * streams outside one. Missing songs are left out, and a tapped one downloads instead.
 */
export const playPage = (
  listed: readonly ListedSong[],
  listedStart: number | undefined,
  context: QueueContext,
  options: PlayOptions = {},
): Promise<void> =>
  playListed(listed, listedStart, (play) =>
    startPlayback(pagePlayback(play.songs), play.startIndex, context, options),
  );

/** A playlist's entry: a listed song, or an unavailable song (Core's `PlaylistItem`). */
type PlaylistListed = PlaylistItem<YtSong, SongRow>;

/** A playlist's entry that isn't a missing song: Core's `playlistPlayback` skips the unavailable ones. */
const notMissing = (
  entry: PlaylistListed,
): entry is PlayableListedSong | Extract<PlaylistListed, { source: "unavailable" }> =>
  entry.source === "unavailable" || playable(entry);

/**
 * Plays a playlist's [entries] (or a ranking: Stats' songs, Home's Most played)
 * from `startIndex` (or shuffled), by Core's
 * `playlistPlayback`: with YT Music on and YT Music entries among them, the
 * whole list (the Library's files, the rest streamed); with it off, the
 * Library's songs alone. Unavailable entries never play (a tapped one is the
 * caller's to explain). Missing songs never play: a tapped one downloads
 * instead. Resolves to what to say when nothing plays: why, when every entry
 * but the missing songs is unavailable (Core's `playlistUnplayableNotice`),
 * or that YT Music is off (a YT Music entry tapped, or nothing else to play);
 * null otherwise.
 */
export const playPlaylist = async (
  entries: readonly PlaylistListed[],
  listedStart: number | undefined,
  context: QueueContext,
  options: PlayOptions = {},
): Promise<string | null> => {
  const files = leaveOutMissing(entries, listedStart, notMissing, (entry) =>
    entry.source === "library" ? entry.track : null,
  );
  // A missing song tapped (it downloads), or nothing but missing songs.
  if (files === null) return null;
  const { language, strings } = currentLocalisation();
  const unplayable = playlistUnplayableNotice(files.songs, language);
  if (unplayable !== null) return unplayable;
  const play = playlistPlayback(files.songs, {
    ytMusic: ytMusicEnabled(),
    startIndex: files.startIndex,
  });
  if (play === null) return strings.library.ytMusicOffInSettings;
  await startPlayback(play.playback, play.startIndex, context, options);
  return null;
};

export const playYtNext = (songs: readonly YtSong[]): Promise<void> =>
  dispatchWithYt({ type: "playNext", trackIds: ytTrackIds(songs) }, songs, undefined);

export const addYtToQueue = (songs: readonly YtSong[]): Promise<void> =>
  dispatchWithYt({ type: "addToQueue", trackIds: ytTrackIds(songs) }, songs, undefined);

/**
 * Plays a mixed list's [songs] next, or adds them to the end of the queue: the
 * Library's file for the songs it has, the others streamed. Missing songs
 * are left out.
 */
export const queueDiscoverSongs = (
  listed: readonly QueuedSong[],
  where: "playNext" | "addToQueue",
): Promise<void> => {
  const songs = listed.filter(playable);
  return dispatchWithYt(
    { type: where, trackIds: songs.map(queueSongTrackId) },
    streamedSongs(songs),
    undefined,
    libraryQueueTracks(songs),
  );
};

/**
 * More of the playing context: a mixed list's [songs] join the end of the
 * queue as context entries (Core's `append`), the Library's files and the
 * others streamed. Missing songs are left out; nothing joins an empty queue.
 */
export const appendDiscoverSongs = (listed: readonly QueuedSong[]): Promise<void> => {
  const songs = listed.filter(playable);
  return dispatchWithYt(
    { type: "append", trackIds: songs.map(queueSongTrackId) },
    streamedSongs(songs),
    undefined,
    libraryQueueTracks(songs),
  );
};

/**
 * Plays a listed [song] now as the current song (a related song tapped),
 * keeping Up Next and the songs lined up as they were (Core's `playNow`):
 * the Library's file when it has the song, else streamed. A missing song
 * downloads instead.
 */
export const playListedNow = (song: ListedSong): Promise<void> => {
  if (!playable(song)) {
    const missing = libraryTrack(song);
    if (missing !== null) downloadMissingSongs([missing.id]);
    return Promise.resolve();
  }
  return dispatchWithYt(
    { type: "playNow", trackIds: [queueSongTrackId(song)] },
    streamedSongs([song]),
    song.source === "stream" ? song.song : undefined,
    libraryQueueTracks([song]),
  );
};

export const togglePlayPause = (): Promise<void> => {
  countInteraction("playPause");
  return run(
    Effect.gen(function* () {
      const player = yield* Player;
      yield* playbackState.get().playWhenReady ? player.pause : player.play;
    }),
  );
};

/** Plays the current song where it is, when paused (a lyric line's time tapped). */
export const resumePlayback = (): Promise<void> =>
  run(
    Effect.gen(function* () {
      const player = yield* Player;
      yield* player.play;
    }),
  );

/** The next song, by Wave's own doing (a disliked song leaves): no person's skip, so not counted. */
export const moveToNextSong = (): Promise<void> => dispatch({ type: "next" });

export const skipToNext = (): Promise<void> => {
  countInteraction("skip");
  return moveToNextSong();
};

/** Restarts the track after 3 seconds, otherwise goes to the previous one. */
export const skipToPrevious = (): Promise<void> => {
  countInteraction("skip");
  return dispatch({ type: "previous", positionMs: currentPositionMs() });
};

/** Queues [songs] as [type] says; missing songs (no file) are left out. */
const queueSongs = (type: "playNext" | "addToQueue", songs: readonly SongRow[]): Promise<void> => {
  const tracks = songs.filter(songHasFile);
  return tracks.length === 0
    ? Promise.resolve()
    : dispatch({ type, trackIds: tracks.map((song) => String(song.id)) }, tracks);
};

export const playNext = (songs: readonly SongRow[]): Promise<void> => queueSongs("playNext", songs);

/** Insert once at the guests' turn, with party provenance attached before the player sees it. */
export const queuePartyStream = (
  song: YtSong,
  at: import("@wave/core").UpNextPlace,
): Promise<void> =>
  dispatchWithYt(
    { type: "addToQueue", trackIds: ytTrackIds([song]), at, party: true },
    [song],
    undefined,
  );

export const queuePartySong = (
  trackId: string,
  at: import("@wave/core").UpNextPlace,
): Promise<void> => dispatch({ type: "addToQueue", trackIds: [trackId], at, party: true });

export const addToQueue = (songs: readonly SongRow[]): Promise<void> =>
  queueSongs("addToQueue", songs);

export const setShuffle = (on: boolean): Promise<void> => dispatch({ type: "setShuffle", on });

export const toggleShuffle = (): Promise<void> => setShuffle(!queueState.get().shuffle);

/**
 * A kind of shuffle picked on the shuffle card: saved for every shuffle from
 * now on, and shuffle turns on with Up Next shuffled that way.
 */
export const chooseShuffleKind = (kind: ShuffleKind): Promise<void> => {
  setShuffleKind(kind);
  return dispatch({ type: "reshuffle" });
};

export const setRepeat = (mode: RepeatMode): Promise<void> => dispatch({ type: "setRepeat", mode });

/** Off → all → one → off, like Apple Music's repeat button. */
export const cycleRepeat = (): Promise<void> => setRepeat(nextRepeatMode(queueState.get().repeat));

/** Plays an Up Next entry. */
export const playQueueEntry = (key: string): Promise<void> => dispatch({ type: "jumpTo", key });

/**
 * Moves an Up Next entry (Core's `upNextMove`). The promise settles once the
 * queue has the move (or it failed), which may wait on earlier commands and
 * the native player.
 */
export const moveQueueEntry = (move: UpNextMove): Promise<void> =>
  dispatch({ type: "move", ...move });

/**
 * Removes these entries (Up Next's ×, songs checked in the Queue) in one step; the playing one
 * stays. A toast says so, and its Undo puts them back in their places (Core's
 * `undoRemoveEntries`).
 */
export const removeQueueEntries = async (keys: readonly string[]): Promise<void> => {
  const before = queueState.get();
  await dispatch({ type: "removeEntries", keys });
  const asked = new Set(keys);
  const removed = new Set(queueState.get().removed?.map((entry) => entry.key));
  const gone = before.entries.flatMap(({ key }) => (asked.has(key) && removed.has(key) ? key : []));
  if (gone.length === 0) return;
  void showUndoToast(
    currentLocalisation().strings.playbackText.removedFromQueue(gone.length),
    () => void dispatch({ type: "undoRemoveEntries", keys: gone, before }),
  );
};

/**
 * Tells the queue that playlist [playlistId]'s [itemIds] were removed from it,
 * or put back by Undo ([removed] false), so a queued song playing one no
 * longer offers Remove from Playlist (Core's `playlistItemsRemoved`). Nothing
 * runs unless that playlist is what plays.
 */
export const markQueuedPlaylistItems = (
  playlistId: number,
  itemIds: readonly number[],
  removed: boolean,
): void => {
  const { context } = queueState.get();
  if (itemIds.length === 0 || context?.kind !== "playlist" || context.id !== String(playlistId)) {
    return;
  }
  void dispatch({
    type: removed ? "playlistItemsRemoved" : "playlistItemsRestored",
    playlistId,
    itemIds,
  });
};

/** Removes the songs under "Added by you" (that heading's Clear), as `removeQueueEntries` does. */
export const clearAddedByYou = (): Promise<void> =>
  removeQueueEntries(addedByYou(queueState.get()).map((entry) => entry.key));

/**
 * Empties Up Next but for "Added by you" (its header's Clear) and says so on a toast whose Undo
 * puts it back as it was, with whatever was filling it (Core's `clearUpNext` and
 * `undoClearUpNext`). Does nothing when there was nothing to clear.
 */
export const clearUpNext = async (): Promise<void> => {
  const before = queueState.get();
  await dispatch({ type: "clearUpNext" });
  const after = queueState.get();
  if (after === before || after.upNextCleared !== true) return;
  void showUndoToast(
    currentLocalisation().strings.playbackText.queueCleared,
    () => void dispatch({ type: "undoClearUpNext", before }),
  );
};

/**
 * Seeks the current track. The position shows at once, before the player
 * confirms it, so the scrubber doesn't jump back and "previous" sees it.
 * [source] names the seek in the app log's crossfade lines.
 */
export const seekTo = (positionMs: number, source: SeekSource): void => {
  countInteraction("seek");
  positionState.update((state) => ({ ...state, positionMs, at: Date.now() }));
  void run(
    Effect.gen(function* () {
      const player = yield* Player;
      yield* player.seekTo(positionMs, source);
    }),
  );
};

/** A queued song whose file was deleted, and the YT Music song it goes on as. */
export interface StreamedInstead {
  readonly trackId: string;
  readonly song: YtSong;
}

/**
 * Runs [command], which swaps [songs]' entries for their streams once their files were deleted.
 * When the playing one is among them, it goes on from where it was.
 */
const goOnStreamed = (command: QueueCommand, songs: readonly StreamedInstead[]): Promise<void> => {
  const positionMs = currentPositionMs();
  const playing = currentEntry(queueState.get())?.trackId;
  const streams = songs.map(({ song }) => song);
  return run(
    Effect.gen(function* () {
      const queue = yield* Queue;
      const player = yield* Player;
      yield* queue.dispatch(
        command,
        streams.map((song) => toYtQueueTrack(song, null)),
      );
      const becomes = songs.find(({ trackId }) => trackId === playing)?.song.videoId;
      if (becomes !== undefined && currentEntry(queueState.get())?.trackId === ytTrackId(becomes)) {
        positionState.update((state) => ({ ...state, positionMs, at: Date.now() }));
        yield* player.seekTo(positionMs, "streamed");
      }
      yield* cacheYtCoversInBackground(streams);
    }),
  );
};

/**
 * The playing song [trackId] goes on as YT Music song [song] once its file
 * was deleted (Core's `streamPlaying`), from where it was. Nothing changes
 * once another song plays.
 */
export const streamPlayingInstead = (trackId: string, song: YtSong): Promise<void> =>
  goOnStreamed({ type: "streamPlaying", trackId, becomes: ytTrackId(song.videoId) }, [
    { trackId, song },
  ]);

/**
 * Every queue entry of [songs], whose files were deleted, goes on as its YT Music song in its
 * place (Core's `filesStreamed`), the playing one from where it was.
 */
export const streamQueuedInstead = (songs: readonly StreamedInstead[]): Promise<void> =>
  goOnStreamed(
    {
      type: "filesStreamed",
      becomes: new Map(songs.map(({ trackId, song }) => [trackId, ytTrackId(song.videoId)])),
    },
    songs,
  );
