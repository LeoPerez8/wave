import {
  EMPTY_QUEUE,
  REAL_SHUFFLE,
  RECAP_PLAY_CONTEXT,
  answerPlayingWalk,
  applyPlayerSync,
  currentEntry,
  explicitPassOver,
  explicitPlayNotice,
  extrapolatePosition,
  keptQueue,
  keysToLoad,
  libraryTrackIds,
  newQueueToast,
  noticeLine,
  parseTrackId,
  passedOverNotice,
  planPlayerSync,
  playerListEntries,
  playerQueueWindow,
  playerRepeatMode,
  queueSourceAfter,
  queuedPassedOver,
  queuedToast,
  queueUndo,
  queueWrite,
  reduceQueue,
  reshuffledUpNext,
  savedQueueState,
  shuffleReads,
  songChangeCause,
  startApplied,
  startPlayingWalk,
  streamedTrackId,
  swappedKeys,
  typicalGain,
  undoneQueue,
  withHeldCurrent,
  withOutdated,
  magicPicksFollowing,
  ytTrackId,
  type LibraryChange,
  type PassOver,
  type PlayerList,
  type PlayingStep,
  type PlayingWalk,
  type PlaySource,
  type QueueCommand,
  type QueueEntry,
  type QueuePersistenceState,
  type QueuePlayback,
  type QueueState,
  type QueueWrite,
  type QueueUndo,
  type RepeatMode,
  type Shuffle,
  type ShuffleSong,
  type SongChangeCause,
  type SongLoudness,
  type SyncStep,
  type UnsearchedSettlement,
  type YtAlbumSong,
} from "@wave/core";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Semaphore from "effect/Semaphore";

import { afterFirstSettled } from "@/lib/backgroundWork";
import { songHasFile, type SongRow } from "@wave/client";
import { makeExternalStore, subscribeAll } from "@wave/client/externalStore";
import { onLibraryChange, onScanFinished } from "@/library/libraryChanges";
import { LibraryStore } from "@/library/LibraryStore";

import { currentLocalisation } from "@/localisation/localisation";
import { WaveNative } from "@/native/waveNative";
import { WavePlayer, type NativeSyncStep, type PlayerItem } from "@/native/wavePlayer";
import { showQueuedToast } from "@/overlay/queuedToast";
import { currentToast, dismissToast, showToast } from "@/overlay/toast";
import { perfMark } from "@/perf/perf";
import { dontPlayExplicit, onDontPlayExplicit } from "@/settings/dontPlayExplicit";
import { normalizeVolumeOn, onNormalizeVolume } from "@/settings/normalizeVolume";
import { shuffleKind } from "@/settings/shuffleKind";
import { subscribeYtMusicEnabled, ytMusicEnabled } from "@/settings/ytMusic";

import { createLibraryMeasurements } from "./libraryMeasurements";
import { magicSession, saveMagicSession } from "./magicSessionStore";
import { notificationStarred } from "./notificationStarState";
import { Player, PlayerError, playbackState, positionState } from "./Player";
import { searchPlaying } from "./playingSearch";
import {
  evenShuffleSongs,
  learnQueueTracks,
  learnQueueTracksForPlay,
  learnQueueTracksForUndo,
  learnTracksToLoad,
  queueTracks,
  toQueueTrack,
  type QueueTrack,
} from "./queueTracks";
import { savedYtQueueTracks } from "./savedYtTracks";
import { createEntryGains, type PlayerGain } from "./songGains";
import { isFailedEdge } from "@wave/client/db/beatEdges";
import { createSongMeasurements } from "@wave/client/songMeasurements";
import { onPlaylistQueueChange } from "./playlistQueueEvents";
import { recordSeek } from "./seekSignal";

export { toQueueTrack, type QueueTrack } from "./queueTracks";

/** The queue as the app shows it (Up Next, shuffle and repeat toggles, the playing row). */
export const queueState = makeExternalStore<QueueState>(EMPTY_QUEUE);

/** A queue picked back up from a player that was already on it. */
export interface PickedUpQueue {
  /** The entry the player was on as its list was read. */
  readonly currentKey: string | null;
  /** The player resumed the saved queue itself (a cold start), rather than playing on while JS restarted. */
  readonly resumedByPlayer: boolean;
}

/**
 * How picking the queue back up from the player ended: with the queue, set right after
 * `queueState` has it, or without one (nothing saved, or a failure). Null while it hasn't ended.
 * `PlayHistory` waits for it to know the songs the player already reported.
 */
export const queuePickup = makeExternalStore<{ readonly queue: PickedUpQueue | null } | null>(null);

/**
 * Where the queue's playback was started from: `auto` once Android Auto
 * started it (`Queue.handOver`), `phone` once the app did. Play history uses it only until
 * the service reports whether Android Auto is connected.
 */
export const queueSource = makeExternalStore<PlaySource>("phone");

/**
 * How many times a shuffle toggle (the app's or Android Auto's) or a kind
 * picked on the shuffle card reordered Up Next (Core's `reshuffledUpNext`),
 * counted as each lands: the Queue view goes back to the start of Up Next on
 * each, a kind picked again included, and on nothing else.
 */
export const upNextReshuffles = makeExternalStore(0);

/** Queue changes come in bursts (skips, reorders); the queue is saved once they settle. */
const QUEUE_SETTLE_MS = 500;

/** Library changes come in bursts (a scan's batches): the songs' gains are read once they settle. */
const GAINS_SETTLE_MS = 1_000;

const NO_LOUDNESS: ReadonlyMap<number, SongLoudness> = new Map();

/**
 * The parts of the queue each settled change touched (Core's `queueWrite`),
 * worked out once and shared: the player keeps them for when JS restarts, and
 * `PlaybackPersistence` writes them to the library. A skip serialises nothing.
 */
export const settledQueue = makeExternalStore<QueueWrite | null>(null);

interface DispatchOptions {
  readonly quiet?: boolean;
  /** A refinement is conditional on the ranking still being current inside the command lane. */
  readonly commitOpening?: () => boolean;
}

export class Queue extends Context.Service<
  Queue,
  {
    /**
     * Runs a queue command and brings the native player in line. `tracks` must
     * describe every track id the command adds (play, Play Next, Add to Queue).
     * An Add to Queue or a Play Next confirms itself with a toast unless
     * [quiet] (one from Android Auto, whose driver isn't looking at the phone).
     */
    readonly dispatch: (
      command: QueueCommand,
      tracks?: readonly QueueTrack[],
      options?: DispatchOptions,
    ) => Effect.Effect<void, PlayerError>;
    /**
     * Loads a queue saved before Wave's process ended, paused at [positionMs]
     * in its current entry. Does nothing (and returns false) when a queue is
     * already loaded, e.g. the player kept playing while JS restarted.
     * `tracks` must describe every track id in [state].
     */
    readonly restore: (
      state: QueueState,
      tracks: readonly QueueTrack[],
      positionMs: number,
    ) => Effect.Effect<boolean, PlayerError>;
    /**
     * Starts playback whose items the media session sets on the player itself
     * (a play request from Android Auto): instead of syncing the player,
     * returns every entry of the new queue as a player item and the one to
     * start at. `tracks` must describe every track id the command plays.
     */
    readonly handOver: (
      command: PlayCommand,
      tracks: readonly QueueTrack[],
    ) => Effect.Effect<QueueHandOver, PlayerError>;
    /**
     * Serialises right away a queue change still settling, or one whose save failed (Wave is
     * leaving the foreground).
     */
    readonly flush: Effect.Effect<void>;
    /** A settled change didn't get written: the next one, or `flush`, writes the queue whole. */
    readonly saveFailed: Effect.Effect<void>;
    /**
     * Borrows the player for a Recap's music: notes the queue as it is now,
     * where the player is in its current song, for the loan to give back.
     */
    readonly borrow: Effect.Effect<QueueLoan>;
  }
>()("@wave/mobile/playback/Queue") {}

/** The player borrowed from the queue (`Queue.borrow`). */
export interface QueueLoan {
  /** Plays [track] on its own, in place of the queue, offering no Undo and kept off the play history. */
  readonly play: (track: QueueTrack) => Effect.Effect<void, PlayerError>;
  /**
   * Puts the queue back as it was borrowed, paused where it was in its current song; not over
   * something else played meanwhile.
   */
  readonly giveBack: Effect.Effect<void, PlayerError>;
}

/** Starting playback of a list: the only command a session request hands over. */
type PlayCommand = Extract<QueueCommand, { readonly type: "play" }>;

/** The player list a session request gets (see `Queue.handOver`). */
interface QueueHandOver {
  readonly items: readonly PlayerItem[];
  readonly startIndex: number;
}

/** A step's start position (Core's pending start), when it has one. */
const startAt = (step: { readonly positionMs?: number }) =>
  step.positionMs === undefined ? {} : { positionMs: step.positionMs };

const toNative = (step: SyncStep): NativeSyncStep => {
  switch (step.type) {
    case "clear":
      return { type: "clear" };
    case "replace":
      return { type: "replace", keys: step.keys, index: step.index, ...startAt(step) };
    case "seek":
      return { type: "seek", key: step.key, index: step.index, ...startAt(step) };
    case "edit":
      return { type: "edit", at: step.at, removeCount: step.removeCount, keys: step.insertKeys };
  }
};

type PlayingSettlement = UnsearchedSettlement<YtAlbumSong>;

/** The playing song's search (`searchPlaying`); one given up counts as failed. */
const askPlaying = (trackId: string): Promise<PlayingSettlement> =>
  searchPlaying(trackId).then(
    (settled): PlayingSettlement => settled ?? { kind: "failed", reason: "failed" },
  );

/**
 * A play's way back to the queue it replaced (Core's `QueueUndo`), with the
 * tracks that queue knew and where its playback was started from.
 */
interface TakeBack {
  readonly undo: QueueUndo;
  readonly tracks: ReadonlyMap<string, QueueTrack>;
  readonly source: PlaySource;
  /** The play's own notice (a tapped explicit song skipped), said once the walk ends. */
  readonly notice: string | null;
}

/** The toast a new queue shows (Core's `newQueueToast`), with its Undo. */
interface NewQueue {
  readonly text: string;
  readonly takeBack: TakeBack;
}

/** A command waiting, outside the queue's lane, for its playing song's search (Core's `PlayingWalk`). */
interface Waiting {
  readonly walk: PlayingWalk;
  readonly trackId: string;
  readonly answer: Promise<PlayingSettlement>;
  /** The tracks the queue knew before the command: going back, the queue knows them again. */
  readonly knownBefore: ReadonlyMap<string, QueueTrack>;
  /** The Undo the new queue offers once it plays, if the command was a play. */
  readonly takeBack: TakeBack | null;
}

/** Where a command got to in the lane: done (go, stay, or another command took its place) or waiting. */
type Outcome =
  | {
      readonly kind: "go";
      readonly state: QueueState;
      readonly playback: QueuePlayback;
      /** Going there shows "New queue playing" with Undo. */
      readonly newQueue: NewQueue | null;
    }
  | { readonly kind: "stay" }
  | { readonly kind: "superseded" }
  | { readonly kind: "wait"; readonly waiting: Waiting };

type Done = Exclude<Outcome, { readonly kind: "wait" }>;

/** The player item for [entry], from the tracks the queue learned, with its song's [gain]. */
const itemFor = (entry: QueueEntry, gain: PlayerGain): Effect.Effect<PlayerItem, PlayerError> => {
  const track = queueTracks.get().get(entry.trackId);
  if (track === undefined) {
    return Effect.fail(
      new PlayerError({
        operation: "update the queue",
        cause: `unknown track ${entry.trackId}`,
      }),
    );
  }
  const { path, title, artist, album, artworkPath } = track;
  return Effect.succeed({
    id: entry.key,
    path,
    title,
    artist,
    album,
    artworkPath,
    ...track.discTrack,
    ...gain,
  });
};

/**
 * The songs the queue passes over now (Core's `explicitPassOver`): explicit
 * ones while Don't play explicit is on, by what the queue knows of them and
 * of the tracks a command adds ([added]).
 */
export const passOverNow = (added: readonly QueueTrack[] = []): PassOver => {
  if (!dontPlayExplicit()) return () => false;
  const adding = new Map(added.map((track) => [track.id, track]));
  return explicitPassOver({
    on: true,
    flagOf: (trackId) => (adding.get(trackId) ?? queueTracks.get().get(trackId))?.explicit,
  });
};

/**
 * Learns the tracks a command adds, before the queue changes, so Up Next
 * shows them on its first frame; a play that replaces the queue (Core's
 * `playReplacesQueue`: not one whose every song [passOver] passes over)
 * forgets the old queue's.
 */
const learnTracks = (
  command: QueueCommand,
  added: readonly QueueTrack[],
  passOver: PassOver,
): void => learnQueueTracksForPlay(command, added, passOver);

/** YT Music is off in Settings: the queue and the player pass over streamed songs (Core's `streamsOff`). */
const streamsOff = (): boolean => !ytMusicEnabled();

/** A song's title for a notice, from what the queue knows of it. */
const titleOf = (trackId: string): string =>
  queueTracks.get().get(trackId)?.title ?? currentLocalisation().strings.playbackText.thisSong;

const reportError = (error: unknown): void =>
  playbackState.update((previous) => ({
    ...previous,
    error: error instanceof Error ? error.message : String(error),
  }));

/** [effect], its failure shown as the playback error rather than failing. */
const reported = <A, E>(effect: Effect.Effect<A, E>): Effect.Effect<A | void> =>
  effect.pipe(Effect.catch((error) => Effect.sync(() => reportError(error))));

/** Where the current track is now, extrapolated from the last position report. */
export const currentPositionMs = (): number => extrapolatePosition(positionState.get(), Date.now());

export const layer = Layer.effect(
  Queue,
  Effect.gen(function* () {
    const player = yield* Player;
    const store = yield* LibraryStore;
    // Every queue change, from the UI or the player, runs one at a time in this lane.
    const lane = yield* Semaphore.make(1);
    // What the native player holds, as far as JS knows. Only the lane edits the
    // list; the player moves `currentKey` on its own (auto-advance, notification).
    let native: PlayerList = { keys: [], currentKey: null };
    // False once the media session was handed a list to set (`handOver`): JS
    // can't tell whether it did (Auto may have given up waiting, or couldn't
    // read the answer), so the next sync reads what the player holds first.
    let nativeKnown = true;
    // The number of the last command given to the player that can change its song or its list.
    // Native puts it on each move it reports, which tells the moves made before a command from
    // those made after it (`followPlayer`).
    let lastCommand = 0;
    // The keys whose entries play another track than the item the player may hold for them (a
    // removed download's stream), or load otherwise since YT Music went off or on: the next sync
    // that goes through loads them again.
    let outdated: ReadonlySet<string> = new Set();
    let appliedRepeat: RepeatMode | null = null;
    let settleTimer: ReturnType<typeof setTimeout> | null = null;
    // Normalize Volume: the gains the player was given for the entries it holds.
    const gains = createEntryGains();

    /** What's known of the loudness of [entries]' Library songs; nothing when it can't be read. */
    const loudnessOf = (entries: readonly QueueEntry[]) => {
      const ids = libraryTrackIds(entries.map((entry) => entry.trackId));
      return ids.length === 0
        ? Effect.succeed(NO_LOUDNESS)
        : store.songLoudness(ids).pipe(Effect.orElseSucceed(() => NO_LOUDNESS));
    };

    /** Resolves only local album ids; a YouTube album context never opts in. */
    const albumOf = (state: QueueState) => {
      const id = state.context?.kind === "album" ? Number(state.context.id) : NaN;
      return Number.isSafeInteger(id) && id > 0
        ? store.albumLoudness(id).pipe(Effect.orElseSucceed(() => null))
        : Effect.succeed(null);
    };

    /** The items for [entries], each with the track or album gain for its next start. */
    const itemsFor = (entries: readonly QueueEntry[], state: QueueState) =>
      Effect.gen(function* () {
        const loudness = yield* loudnessOf(entries);
        const album = yield* albumOf(state);
        return yield* Effect.forEach(entries, (entry) =>
          itemFor(entry, gains.withItem(entry, loudness, { state, album })),
        );
      });

    /** Refreshes held entries before a skip or mode change can start their next song. */
    const refreshGains = (state: QueueState, trackIds: ReadonlySet<string> | null = null) =>
      Effect.gen(function* () {
        const held = new Set(native.keys);
        // A value for any album song can complete the whole album, including a song outside
        // the native window. Refresh every held entry in an album context.
        const entries = state.entries.filter(
          (entry) =>
            held.has(entry.key) &&
            (state.context?.kind === "album" || trackIds === null || trackIds.has(entry.trackId)),
        );
        if (entries.length === 0) return;
        const loudness = yield* loudnessOf(entries);
        const album = yield* albumOf(state);
        yield* player.setSongGains(gains.changes(entries, loudness, { state, album }));
      }).pipe(Effect.ignore);

    // The queue as last sent to the library and the player, which the next save writes only the
    // changed parts of; null before the first and after a write that failed.
    let lastSaved: QueuePersistenceState | null = null;
    /** A write failed and the queue hasn't been sent whole since: `flush` sends it. */
    let unsaved = false;
    let savedSource: PlaySource | null = null;

    const saveFailed = Effect.sync(() => {
      lastSaved = null;
      unsaved = true;
    });

    /** Saves the parts of the queue that changed, for the player and the library (`settledQueue`). */
    const settle = (): void => {
      if (settleTimer !== null) clearTimeout(settleTimer);
      settleTimer = null;
      const next = { state: queueState.get(), positionMs: currentPositionMs() };
      const write = queueWrite(lastSaved, next);
      // Before the writes: the library can say at once that its own failed (`saveFailed`), and a
      // change made while the player still saves is compared with what it was sent.
      lastSaved = next;
      unsaved = false;
      // The library first: its songs' details are saved before the player can keep a queue of them.
      settledQueue.set(write);
      const source = queueSource.get();
      const forPlayer =
        write.queue !== undefined || write.metadata !== undefined || write.index !== undefined;
      if (forPlayer || source !== savedSource) {
        savedSource = source;
        Effect.runFork(player.saveQueue(write, source).pipe(Effect.catch(() => saveFailed)));
      }
    };

    const queueChanged = (): void => {
      settleTimer ??= setTimeout(settle, QUEUE_SETTLE_MS);
    };

    const flush = Effect.sync(() => {
      if (settleTimer !== null || unsaved) settle();
    });

    /** Brings the player in line with [state]; [cause] names a song change it makes in the app log. */
    const applyPlan = (state: QueueState, cause: SongChangeCause) =>
      Effect.gen(function* () {
        // The player holds no unsearched entry, and waits while the playing one is searched.
        const list = playerQueueWindow(state, streamsOff());
        if (list === null) return;
        // A play's start position goes with the step that loads its song (Core's pending start).
        const reloading = outdated;
        const held = withOutdated(native, reloading);
        const steps = planPlayerSync(held, list, state.pendingStart ?? null);
        if (state.context?.kind === "album") yield* refreshGains(state);
        if (steps.length === 0) return;
        // A skip sends no items, so it doesn't look through the whole queue.
        const toLoad = new Set(keysToLoad(held, steps));
        const entries = toLoad.size === 0 ? [] : state.entries.filter((e) => toLoad.has(e.key));
        // A queue picked back up from the player comes without its tracks.
        yield* learnTracksToLoad(
          entries.map((entry) => entry.trackId),
          store.songsByIds,
          (ids) => savedYtQueueTracks(ids, store),
        );
        const items = yield* itemsFor(entries, state);
        const commandNumber = ++lastCommand;
        const landed = yield* player.applySync(steps.map(toNative), items, cause, commandNumber);
        native = applyPlayerSync(held, steps);
        // One swapped while this sync loaded its items waits for the next.
        outdated = new Set([...outdated].filter((key) => !reloading.has(key)));
        // The player had moved on before the sync reached it: the queue follows it from here.
        if (landed !== null && landed !== native.currentKey) {
          Effect.runFork(reported(followPlayer(landed, commandNumber)));
        }
        // The player loaded the song at its start position: the queue no longer holds it pending.
        // Cleared on the queue as it is now, so a later sync never seeks back to it.
        const now = queueState.get();
        if (state.pendingStart !== undefined && now.pendingStart === state.pendingStart) {
          const applied = startApplied(now, native);
          if (applied !== now) queueState.set(applied);
        }
        if (items.length > 0) gains.retain(native.keys);
        // The `skip` perf scenario's response: what the plan did, on how long a queue.
        perfMark(
          "queue.synced",
          `${steps.map((step) => step.type).join("+")} ${state.entries.length}`,
        );
      });

    const readNative = Effect.gen(function* () {
      native = yield* player.getItemIds;
      nativeKnown = true;
    });

    /** Syncs the player; if JS's picture of it was off, re-reads it and tries once more. */
    const sync = (state: QueueState, cause: SongChangeCause) =>
      (nativeKnown
        ? applyPlan(state, cause)
        : Effect.andThen(readNative, applyPlan(state, cause))
      ).pipe(
        Effect.catch(() =>
          Effect.gen(function* () {
            yield* readNative;
            yield* applyPlan(state, cause);
          }),
        ),
      );

    /**
     * The player's own repeat, which stays off for a queue longer than its window. [afresh] turns it off first, for the player to let go of what it loaded for the playing
     * song's next lap: both at once, so the song can't end in between.
     */
    const applyRepeat = (state: QueueState, afresh = false) =>
      Effect.gen(function* () {
        const mode = playerRepeatMode(state, streamsOff());
        if (mode === appliedRepeat && !afresh) return;
        yield* Effect.all(
          (afresh ? (["off", mode] as const) : [mode]).map((next) => player.setRepeatMode(next)),
          { concurrency: "unbounded" },
        );
        appliedRepeat = mode;
      });

    /**
     * The kind of shuffle [command] uses on [state] (Core's `shuffleReads`):
     * the chosen one, with what it orders the songs by (`shuffledTrackIds`,
     * streamed ones included), read only when the command shuffles: their
     * all-time counted plays for Smart Shuffle (plays that can't be read
     * count as none), their artists, genres and albums for Even Shuffle (the
     * Library's songs from the Library, streamed ones, and Library songs that
     * can't be read, from what the queue knows of them: `evenShuffleSongs`),
     * with who added each collaborative playlist item (none when that can't
     * be read, so the songs shuffle as in any playlist).
     */
    const shuffleFor = (state: QueueState, command: QueueCommand) =>
      Effect.gen(function* () {
        const reads = shuffleReads(shuffleKind(), state, command);
        if (reads.kind === "real") return REAL_SHUFFLE;
        const { trackIds } = reads;
        if (reads.kind === "smart") {
          const plays = yield* store
            .songCountedPlays(trackIds)
            .pipe(Effect.orElseSucceed((): ReadonlyMap<string, number> => new Map()));
          return { kind: "smart", plays } satisfies Shuffle;
        }
        const library = yield* store
          .shuffleSongs(trackIds)
          .pipe(Effect.orElseSucceed((): ReadonlyMap<string, ShuffleSong> => new Map()));
        const songs = evenShuffleSongs(trackIds, library, queueTracks.get());
        const adders =
          reads.itemIds.length === 0
            ? new Map<number, string>()
            : yield* store
                .shuffleAdders(reads.itemIds)
                .pipe(Effect.orElseSucceed((): ReadonlyMap<number, string> => new Map()));
        return { kind: "even", songs, adders } satisfies Shuffle;
      });

    /**
     * [command] applied to [state], shuffling the way the owner chose and
     * passing over the songs [passOver] does, and streamed ones with YT Music off.
     */
    const reduce = (state: QueueState, given: QueueCommand, passOver: PassOver) => {
      const moves =
        given.type === "next" || given.type === "previous" || given.type === "playerMoved";
      const command = moves ? { ...given, streamsOff: streamsOff() } : given;
      return Effect.map(shuffleFor(state, command), (shuffle) =>
        reduceQueue(state, command, Math.random, shuffle, passOver),
      );
    };

    // The command waiting for its playing song's search, if any: the next
    // command takes its place (Core's `startPlayingWalk`).
    let waiting: Waiting | null = null;
    // Whether a command paused the player while its playing song was searched:
    // once the queue goes on, playback goes on too.
    let pausedForSearch = false;

    /**
     * Takes [step] (Core's `PlayingStep`) in the lane: shows its notice, then
     * waits for the playing song's search (the song shows as playing, and the
     * song before it pauses), goes back to the queue as it was, or goes on.
     * [rejoin] is the command waiting before, whose search for the same song
     * is joined rather than asked again. [takeBack] is the Undo a new queue
     * offers once it goes (its toast says the notice too); staying, there's none.
     */
    const take = (
      step: PlayingStep,
      knownBefore: ReadonlyMap<string, QueueTrack>,
      rejoin: Waiting | null,
      takeBack: TakeBack | null,
    ) =>
      Effect.gen(function* () {
        // The play's own notice waits, while a search goes on, for how the walk ends.
        const notices = [takeBack?.notice ?? null, step.notice];
        const text =
          step.kind === "go" && takeBack !== null
            ? newQueueToast(step.playback, notices, currentLocalisation().strings)
            : null;
        const said = noticeLine(step.kind === "search" ? [step.notice] : notices);
        if (said !== null && text === null) void showToast(said);
        switch (step.kind) {
          case "search": {
            queueState.set(step.state);
            let walk = step.walk;
            if (!pausedForSearch && playbackState.get().playWhenReady) {
              const landed = yield* player.pauseForSearch(++lastCommand);
              pausedForSearch = true;
              // The player had moved on before it paused: that's the song to go back to.
              if (landed !== null && landed !== native.currentKey) {
                native = { ...native, currentKey: landed };
                const moved = { type: "playerMoved", key: landed } as const;
                const { state: before } = yield* reduce(walk.before, moved, passOverNow());
                walk = { ...walk, before };
              }
            }
            const answer =
              rejoin?.trackId === step.trackId ? rejoin.answer : askPlaying(step.trackId);
            waiting = { walk, trackId: step.trackId, answer, knownBefore, takeBack };
            return { kind: "wait", waiting } satisfies Outcome;
          }
          case "stay":
            queueState.set(step.state);
            // The old queue's tracks too, which a new play forgot, and keeps
            // those learned meanwhile (songs coming up found while it waited).
            queueTracks.set(new Map([...knownBefore, ...queueTracks.get()]));
            if (pausedForSearch) {
              pausedForSearch = false;
              yield* player.play;
            }
            return { kind: "stay" } satisfies Outcome;
          case "go": {
            const playback = pausedForSearch && step.playback === "keep" ? "play" : step.playback;
            pausedForSearch = false;
            const newQueue = text === null || takeBack === null ? null : { text, takeBack };
            return { kind: "go", state: step.state, playback, newQueue } satisfies Outcome;
          }
        }
      });

    /**
     * Runs [command] in the lane, up to its end or its wait for a search.
     * [source] is where the queue's playback was started from before the
     * command, which Undo puts back; null when a play offers no Undo (one
     * from Android Auto). [confirm] says an Add to Queue or a Play Next
     * started on the phone, which confirms itself with a toast.
     */
    const start = (
      command: QueueCommand,
      added: readonly QueueTrack[],
      source: PlaySource | null = null,
      confirm = false,
    ) =>
      Effect.gen(function* () {
        const pending = waiting;
        waiting = null;
        const knownBefore = pending?.knownBefore ?? queueTracks.get();
        const passOver = passOverNow(added);
        learnTracks(command, added, passOver);
        // A tapped explicit song skipped, or nothing played or queued: say why.
        const passed = explicitPlayNotice(
          command,
          passOver,
          titleOf,
          currentLocalisation().strings,
        );
        if (command.type === "playerMoved") native = { ...native, currentKey: command.key };
        const before = queueState.get();
        const reduced = yield* reduce(before, command, passOver);
        const session = magicSession.get();
        const followed = session && magicPicksFollowing(session, before, command);
        if (followed !== null && followed !== session) saveMagicSession(followed);
        if (command.type === "filesStreamed")
          outdated = new Set([...outdated, ...swappedKeys(before, reduced.state)]);
        // A play offers going back to the queue the player holds (a walk's
        // goes back there too) and withdraws an earlier Undo; a command
        // taking a walk's place keeps its Undo.
        let takeBack = pending?.takeBack ?? null;
        // Play Downloaded Songs' Library songs are a new queue too (`playNow`'s `newQueue`).
        if (command.type === "play" || (command.type === "playNow" && command.newQueue === true)) {
          withdrawUndo();
          const player = { key: native.currentKey, positionMs: currentPositionMs() };
          const undo = queueUndo(
            pending?.walk.before ?? before,
            command,
            player,
            reduced,
            passOver,
          );
          const from = takeBack?.source ?? source;
          takeBack =
            undo === null || from === null
              ? null
              : { undo, tracks: knownBefore, source: from, notice: passed };
        }
        // A play offering Undo says its notice on the new queue's toast.
        if (passed !== null && takeBack?.notice !== passed) void showToast(passed);
        // Songs queued: say so, with how many went in (none, and `passed` said why).
        if (confirm && (command.type === "addToQueue" || command.type === "playNext")) {
          const queued = queuedToast(command, passOver, currentLocalisation().strings);
          if (queued !== null) showQueuedToast(queued, command.type);
        }
        const step = startPlayingWalk(before, command, reduced, pending?.walk ?? null);
        // The player went on past songs still unsearched: they're skipped, as a failed search skips them.
        // With YT Music off none is searched, and they're passed over unnamed, as streamed ones are.
        if (command.type === "playerMoved" && step.kind === "go" && !streamsOff()) {
          const notice = passedOverNotice(before, step.state, currentLocalisation().strings);
          if (notice !== null) void showToast(notice);
        }
        return yield* take(step, knownBefore, pending, takeBack);
      });

    /** Takes [answer], [w]'s search's, in the lane, unless a newer command took its place. */
    const answered = (w: Waiting, answer: PlayingSettlement) =>
      Effect.gen(function* () {
        if (waiting !== w) return { kind: "superseded" } satisfies Outcome;
        waiting = null;
        const step = answerPlayingWalk(
          w.walk,
          answer,
          passOverNow(),
          currentLocalisation().strings,
        );
        return yield* take(step, w.knownBefore, null, w.takeBack);
      });

    /**
     * Runs [next] in the lane and, once it's done, [finish] with it there.
     * A wait for a search happens outside the lane, so other commands and the
     * player's events go on meanwhile; the answer is taken in the lane again.
     */
    const walkOut = <A>(
      next: Effect.Effect<Outcome, PlayerError>,
      finish: (done: Done) => Effect.Effect<A, PlayerError>,
    ): Effect.Effect<A, PlayerError> =>
      Effect.gen(function* () {
        const outcome = yield* lane.withPermit(
          Effect.flatMap(
            next,
            (got): Effect.Effect<{ readonly value: A } | Waiting, PlayerError> =>
              got.kind === "wait"
                ? Effect.succeed(got.waiting)
                : Effect.map(finish(got), (value) => ({ value })),
          ),
        );
        return "value" in outcome ? outcome.value : yield* waitOut(outcome, finish);
      });

    /** Waits for [w]'s search outside the lane, then goes on as `walkOut`. */
    const waitOut = <A>(
      w: Waiting,
      finish: (done: Done) => Effect.Effect<A, PlayerError>,
    ): Effect.Effect<A, PlayerError> =>
      Effect.flatMap(
        Effect.promise(() => w.answer),
        (answer) => walkOut(answered(w, answer), finish),
      );

    /**
     * What a dispatched command's end does: the queue becomes its state, and
     * the player follows. [cause] is the command, as the app log names the
     * song change it makes (Core's `songChangeCause`); [command], when there's
     * one, says whether it reshuffled Up Next (`upNextReshuffles`).
     */
    const apply = (cause: SongChangeCause, command?: QueueCommand) => (done: Done) =>
      Effect.gen(function* () {
        if (done.kind !== "go") return;
        const { state, playback, newQueue } = done;
        const shown = queueState.get();
        if (state === shown && playback === "keep") return;
        queueState.set(state);
        if (command !== undefined && reshuffledUpNext(shown, command, state)) {
          upNextReshuffles.update((count) => count + 1);
        }
        if (state !== shown) queueChanged();
        yield* sync(state, cause);
        yield* applyRepeat(state);
        switch (playback) {
          case "play":
            yield* player.play;
            break;
          // The player reports the seek back to the start, which ends the play (`PlayHistory`).
          case "restart":
            recordSeek(0, "previousRestart");
            yield* player.seekTo(0, "previousRestart");
            break;
          case "stop":
            yield* player.pause;
            yield* player.seekTo(0, "queueEnd");
            break;
          case "keep":
            break;
        }
        if (newQueue !== null) offerUndo(newQueue);
      });

    // The Undo on show, and its toast: a newer play withdraws it.
    let offered: { readonly takeBack: TakeBack; readonly toastId: number | null } | null = null;

    const offerUndo = ({ text, takeBack }: NewQueue): void => {
      void showToast(text, {
        label: currentLocalisation().strings.playbackText.undo,
        run: () => Effect.runFork(reported(undoPlay(takeBack))),
      });
      offered = { takeBack, toastId: currentToast.get()?.id ?? null };
    };

    const withdrawUndo = (): void => {
      if (offered !== null && offered.toastId !== null) dismissToast(offered.toastId);
      offered = null;
    };

    /**
     * Undo on "New queue playing": the queue the play replaced comes back as
     * it was (Core's `undoneQueue`), on its song where it was, playing. A
     * command still waiting for a search gives way. Does nothing once a newer
     * play withdrew it.
     */
    const undoPlay = (takeBack: TakeBack) =>
      lane.withPermit(
        Effect.gen(function* () {
          if (offered?.takeBack !== takeBack) return;
          offered = null;
          yield* putBack(takeBack);
          if (!takeBack.undo.keepPlayback) yield* player.play;
        }),
      );

    /**
     * Brings back a queue a play replaced (Core's `undoneQueue`), paused on
     * its song where it was. A command still waiting for a search gives way.
     * Runs in the lane.
     */
    const putBack = ({ undo, tracks, source }: Omit<TakeBack, "notice">) =>
      Effect.gen(function* () {
        waiting = null;
        pausedForSearch = false;
        learnQueueTracksForUndo([...tracks.values()], undo.keepPlayback === true);
        queueSource.set(source);
        const state = undoneQueue(undo, queueState.get());
        queueState.set(state);
        queueChanged();
        if (undo.keepPlayback) {
          yield* sync(state, "undo");
          yield* applyRepeat(state);
          return;
        }
        // Paused while the player changes songs, so the old one doesn't play from its start first.
        yield* player.pause;
        yield* sync(state, "undo");
        yield* applyRepeat(state);
        if (state.index >= 0) yield* player.seekTo(undo.positionMs, "undo");
      });

    // A Recap's music plays without Undo (no source to put back) and gives the queue back itself.
    const borrow = lane.withPermit(
      Effect.sync((): QueueLoan => {
        const lent = {
          undo: { state: queueState.get(), positionMs: currentPositionMs() },
          tracks: queueTracks.get(),
          source: queueSource.get(),
        };
        return {
          play: (track) => {
            const command: QueueCommand = {
              type: "play",
              trackIds: [track.id],
              context: RECAP_PLAY_CONTEXT,
              shuffle: false,
            };
            return walkOut(start(command, [track]), apply(songChangeCause(command)));
          },
          // Something else played since (a shortcut of Wave's icon, Android Auto) keeps playing.
          giveBack: lane.withPermit(
            Effect.suspend(() => {
              const now = queueState.get();
              const ours = now.context?.kind === RECAP_PLAY_CONTEXT.kind || now === lent.undo.state;
              return ours ? putBack(lent) : Effect.void;
            }),
          ),
        };
      }),
    );

    const dispatch = (
      command: QueueCommand,
      added: readonly QueueTrack[] = [],
      options: DispatchOptions = {},
    ) =>
      walkOut(
        Effect.suspend((): Effect.Effect<Outcome, PlayerError> => {
          if (command.type === "refineMagic") {
            const state = queueState.get();
            const passOver = passOverNow(added);
            if (
              state !== command.from ||
              command.trackIds.some(passOver) ||
              !options.commitOpening?.()
            )
              return Effect.succeed({ kind: "superseded" } as const);
            // A recommendation edit never takes over a manual song search or changes playback.
            learnTracks(
              command,
              added.filter((track) => !queueTracks.get().has(track.id)),
              passOver,
            );
            const reduced = reduceQueue(state, command);
            return Effect.succeed({
              kind: "go",
              state: reduced.state,
              playback: "keep",
              newQueue: null,
            } as const);
          }
          const source = queueSource.get();
          queueSource.set(queueSourceAfter(source, command, "phone"));
          return start(command, added, source, options.quiet !== true);
        }),
        apply(songChangeCause(command), command),
      );

    yield* Effect.acquireRelease(
      Effect.sync(() =>
        onPlaylistQueueChange(({ playlistId, itemIds, removed }) => {
          const { context } = queueState.get();
          if (
            itemIds.length === 0 ||
            context?.kind !== "playlist" ||
            context.id !== String(playlistId)
          )
            return;
          Effect.runFork(
            reported(
              dispatch({
                type: removed ? "playlistItemsRemoved" : "playlistItemsRestored",
                playlistId,
                itemIds,
              }),
            ),
          );
        }),
      ),
      (stop) => Effect.sync(stop),
    );

    /**
     * The queue goes to [key], where the player moved after the command numbered [commandNumber]. A newer
     * command took the player elsewhere, or told where it found it, so the move is old news then.
     */
    const followPlayer = (key: string, commandNumber: number) => {
      const command = { type: "playerMoved", key } as const;
      return walkOut(
        Effect.suspend((): Effect.Effect<Outcome, PlayerError> =>
          commandNumber < lastCommand ? Effect.succeed({ kind: "superseded" }) : start(command, []),
        ),
        apply(songChangeCause(command), command),
      );
    };

    // An unsearched song played from Auto is searched first, as on the phone.
    const handOver = (command: PlayCommand, added: readonly QueueTrack[]) =>
      walkOut(start(command, added), (done) =>
        Effect.gen(function* () {
          if (done.kind !== "go") {
            const cause = done.kind === "stay" ? "not searched" : "played something else meanwhile";
            return yield* Effect.fail(
              new PlayerError({ operation: "play from Android Auto", cause }),
            );
          }
          const { state } = done;
          const list = playerQueueWindow(state, streamsOff()) ?? { keys: [], index: -1 };
          // The session builds these items itself, their gains included (`AutoLibrary`).
          const items = yield* itemsFor(playerListEntries(state, list), state);
          gains.retain(list.keys);
          queueSource.update((source) => queueSourceAfter(source, command, "auto"));
          queueState.set(state);
          queueChanged();
          // What the player holds once the session has set the items; the next
          // sync checks it did (`nativeKnown`) before planning from it.
          native = { keys: list.keys, currentKey: list.keys[list.index] ?? null };
          nativeKnown = false;
          outdated = new Set();
          yield* applyRepeat(state);
          return { items, startIndex: Math.max(0, list.index) };
        }),
      );

    /**
     * Picks the queue back up when JS restarts while the player kept going
     * (Wave was backgrounded and its activity or JS runtime went away).
     */
    const restore = Effect.gen(function* () {
      yield* readNative;
      const parts = yield* player.savedQueue;
      const parsed = parts === null ? null : savedQueueState(parts);
      // Saved while its playing song was searched, it goes on from a song the player holds.
      const saved = parsed === null ? null : keptQueue(parsed, native.keys, streamsOff());
      if (saved === null) return;
      const resumedByPlayer = yield* player.takeResumed;
      const source = yield* player.savedQueueSource;
      if (source !== null) queueSource.set(source);
      queueState.set(saved);
      queuePickup.set({ queue: { currentKey: native.currentKey, resumedByPlayer } });
      // The player kept the repeat it had, which may not be what this queue asks of it.
      appliedRepeat = null;
      if (native.currentKey !== null) {
        const outcome = yield* start({ type: "playerMoved", key: native.currentKey }, []);
        // The lane is this one's already: a wait (none follows the player) goes on outside it.
        if (outcome.kind === "wait")
          Effect.runFork(Effect.ignore(waitOut(outcome.waiting, apply("restore"))));
        else yield* apply("restore")(outcome);
      }
      yield* applyRepeat(queueState.get());
    }).pipe(
      Effect.catch(() => Effect.void),
      Effect.ensuring(
        Effect.sync(() => {
          if (queuePickup.get() === null) queuePickup.set({ queue: null });
        }),
      ),
    );

    // The notification's (and Auto's) shuffle follows the queue, whether the app or the car
    // changed it, and its Favorite button the playing song's star. Repeat goes too: the
    // playback service saves it for a resume.
    let shownModes: string | null = null;
    const showModes = (): void => {
      const { shuffle, repeat } = queueState.get();
      const starred = notificationStarred.get();
      const modes = `${shuffle}/${repeat}/${starred}`;
      if (modes === shownModes) return;
      shownModes = modes;
      Effect.runFork(
        player.setModes(shuffle, repeat, starred).pipe(
          Effect.catch(() =>
            Effect.sync(() => {
              shownModes = null;
            }),
          ),
        ),
      );
    };
    showModes();
    yield* Effect.acquireRelease(
      Effect.sync(() => subscribeAll(queueState, notificationStarred)(showModes)),
      (stop) => Effect.sync(stop),
    );

    // Don't play explicit turning on takes the queue's explicit songs out, the playing one too.
    const dropExplicit = (on: boolean): void => {
      if (!on) return;
      const trackIds = queuedPassedOver(queueState.get(), passOverNow());
      if (trackIds.length === 0) return;
      Effect.runFork(reported(dispatch({ type: "removeTracks", trackIds })));
    };
    yield* Effect.acquireRelease(
      Effect.sync(() => onDontPlayExplicit(dropExplicit)),
      (stop) => Effect.sync(stop),
    );

    /**
     * The queue's streamed songs downloaded since they were queued become their Library files,
     * which play with YT Music off; the current one only when [current].
     */
    const playDownloads = (current: boolean) =>
      Effect.gen(function* () {
        const videoIds = queueState.get().entries.flatMap(({ trackId }) => {
          const ref = parseTrackId(trackId);
          return ref?.kind === "yt" ? [ref.videoId] : [];
        });
        if (videoIds.length === 0) return;
        const copies = yield* store
          .songsWithVideos([...new Set(videoIds)])
          .pipe(Effect.orElseSucceed((): ReadonlyMap<string, SongRow> => new Map()));
        const playing = currentEntry(queueState.get())?.trackId;
        const files = [...copies].flatMap(([videoId, song]) => {
          const trackId = ytTrackId(videoId);
          return songHasFile(song) && (current || trackId !== playing)
            ? [{ trackId, track: toQueueTrack(song) }]
            : [];
        });
        if (files.length === 0) return;
        yield* dispatch(
          {
            type: "filesStreamed",
            becomes: new Map(files.map(({ trackId, track }) => [trackId, track.id])),
          },
          files.map(({ track }) => track),
        );
      });

    // YT Music going off or on: the player lets the queue's streamed songs go, or takes them back.
    // One it holds either way loads again: its audio loaded ahead would play with YT Music off,
    // and its failure to load would stand with it on. The playing one plays on; only its next lap,
    // with Repeat, loads again.
    const followYtMusic = Effect.gen(function* () {
      yield* lane.withPermit(
        Effect.suspend(() => {
          const state = queueState.get();
          const held = new Set(native.keys);
          const reload = new Set(
            state.entries
              .filter(({ key, trackId }) => held.has(key) && streamedTrackId(trackId))
              .map(({ key }) => key),
          );
          const playing = native.currentKey !== null && reload.delete(native.currentKey);
          outdated = new Set([...outdated, ...reload]);
          return Effect.andThen(sync(state, "queue"), applyRepeat(state, playing));
        }),
      );
      if (streamsOff()) yield* playDownloads(false);
    });
    yield* Effect.acquireRelease(
      Effect.sync(() =>
        subscribeYtMusicEnabled(() => void Effect.runFork(reported(followYtMusic))),
      ),
      (stop) => Effect.sync(stop),
    );
    // The current song stopped as YT Music is off: its download, if any, goes on from there,
    // paused if it was.
    yield* player.onPlayerError(({ code, itemId }) => {
      if (code !== "ytDisabled" || itemId === null) return;
      if (itemId !== currentEntry(queueState.get())?.key) return;
      const positionMs = currentPositionMs();
      Effect.runFork(
        reported(
          Effect.gen(function* () {
            yield* playDownloads(true);
            const state = queueState.get();
            const now = currentEntry(state);
            // A download takes the song's place under a new key. One no longer current kept its own.
            if (now === null || state.entries.some(({ key }) => key === itemId)) return;
            if (streamedTrackId(now.trackId)) return;
            yield* player.seekTo(positionMs, "streamed");
            yield* player.resumeReplaced(itemId);
          }),
        ),
      );
    });

    /**
     * Normalize Volume: gives the entries the player holds the gains learned
     * since their items were pushed, those of [trackIds]' songs (every song's
     * with null); each applies when its song next starts. Run it in the lane.
     */
    const sendLearnedGains = (trackIds: ReadonlySet<string> | null) =>
      refreshGains(queueState.get(), trackIds);

    // The Library's typical gain (Core's `typicalGain`) as the player last got it.
    let sentTypical: number | null = null;
    const sendTypicalGain = Effect.gen(function* () {
      const typical = typicalGain(yield* store.libraryGains);
      if (typical === sentTypical) return;
      yield* player.setTypicalGain(typical);
      sentTypical = typical;
    }).pipe(Effect.ignore);

    // The songs a Library change since the last gains read reached; null: any.
    let changedTracks: Set<string> | null = new Set();
    let gainsTimer: ReturnType<typeof setTimeout> | null = null;
    const followGains = (change: LibraryChange): void => {
      if (change.kind !== "tracks") return;
      if (change.ids === undefined) changedTracks = null;
      else for (const id of change.ids) changedTracks?.add(String(id));
      gainsTimer ??= setTimeout(() => {
        gainsTimer = null;
        const trackIds = changedTracks;
        changedTracks = new Set();
        Effect.runFork(
          Effect.andThen(lane.withPermit(sendLearnedGains(trackIds)), sendTypicalGain),
        );
      }, GAINS_SETTLE_MS);
    };
    yield* Effect.acquireRelease(
      Effect.sync(() => onLibraryChange(followGains)),
      (stop) =>
        Effect.sync(() => {
          stop();
          if (gainsTimer !== null) clearTimeout(gainsTimer);
        }),
    );
    yield* Effect.forkScoped(sendTypicalGain);

    // Normalize Volume measures the songs about to play that have no value (`songMeasurements`):
    // a value reaches the entries the player holds at once, so a song measured before it starts
    // plays at it, and the typical gain follows with the Library's other changes. No Library
    // change is published: a measurement changes nothing a screen shows.
    const measurements = createSongMeasurements({
      on: normalizeVolumeOn,
      queue: () => {
        const state = queueState.get();
        return Effect.map(albumOf(state), (album) => ({ state, album }));
      },
      songsToMeasure: store.songsToMeasure,
      measure: (path) => WaveNative.measureAudioLoudness(path),
      cancel: () => WaveNative.cancelAudioMeasurement(),
      save: store.saveMeasurement,
      learned: (id) => {
        Effect.runFork(lane.withPermit(sendLearnedGains(new Set([String(id)]))));
        followGains({ kind: "tracks", ids: [id] });
      },
    });
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        const stopQueue = queueState.subscribe(() => void measurements.wake());
        const stopSwitch = onNormalizeVolume(measurements.switched);
        const stopScans = onScanFinished(measurements.scanned);
        void measurements.wake();
        return () => {
          stopQueue();
          stopSwitch();
          stopScans();
        };
      }),
      (stop) => Effect.sync(stop),
    );

    // The rest of the Library is measured by a native job while the phone charges, with Wave
    // closed too (`libraryMeasurements`): what it measured is taken in here, and it's handed the
    // files left to measure as the Library changes.
    const library = createLibraryMeasurements({
      toMeasure: Effect.suspend(() =>
        store.libraryToMeasure(
          WaveNative.beatMethod(),
          WaveNative.failedBeatEdge?.(),
          normalizeVolumeOn(),
          WaveNative.m4aBeatMethod?.(),
        ),
      ),
      hand: (songs) =>
        WaveNative.setLibraryToMeasure(
          songs.map((song) => song.id),
          songs.map((song) => song.path),
          songs.map((song) => song.sizeBytes),
          songs.map((song) => song.modifiedAt),
          songs.map((song) => song.tasks ?? 1),
        ),
      results: (limit) => WaveNative.libraryMeasurements(limit),
      save: store.saveMeasurements,
      forget: (seq) => WaveNative.forgetLibraryMeasurements(seq),
      learned: (ids) => followGains({ kind: "tracks", ids }),
    });
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        const windows = WavePlayer.addListener(
          "onBeatWindow",
          ({ path, tail, method, generation }) => {
            // The service asks about two local paths only. Never hand a stream or a
            // file outside the Library to the decoder, even after a queue edit.
            Effect.runFork(
              Effect.ignore(
                Effect.gen(function* () {
                  const source = yield* store.beatSource(path, tail, method);
                  if (!source) return;
                  const result = yield* Effect.tryPromise(() =>
                    WavePlayer.measureBeatWindow({ ...source, generation }),
                  );
                  if (result !== null) {
                    yield* store.keepBeatEdge(source, result);
                    // The charging job may still read this end with the song's loudness.
                    if (isFailedEdge(result)) return;
                    yield* Effect.tryPromise(() =>
                      WaveNative.beatEdgeKept(
                        source.trackId,
                        path,
                        source.sizeBytes,
                        source.modifiedAt,
                        tail,
                      ),
                    );
                  }
                }),
              ),
            );
          },
        );
        const measured = WaveNative.addListener("onLibraryMeasured", library.measured);
        const stopChanges = onLibraryChange(library.changed);
        // A failed end is asked for again only while loudness is measured.
        const stopSwitch = onNormalizeVolume(() => void library.refresh());
        const stopScans = onScanFinished(() => void library.scanned());
        // It reads the whole Library's files to measure: after the first screen.
        const stopStart = afterFirstSettled("libraryMeasurements", () => {
          void library.take();
          void library.refresh();
        });
        return () => {
          windows.remove();
          measured.remove();
          stopChanges();
          stopSwitch();
          stopScans();
          stopStart();
          library.stop();
        };
      }),
      (stop) => Effect.sync(stop),
    );

    yield* lane.take(1);
    yield* Effect.forkScoped(
      // The player may hold items this run of JS never gave gains (it kept playing while JS restarted).
      Effect.andThen(restore, sendLearnedGains(null)).pipe(Effect.ensuring(lane.release(1))),
    );

    // Notification, lock screen and Bluetooth skips, and gapless auto-advance.
    yield* player.onItemTransition((event) => {
      if (event.itemId === null) return;
      // The player was handed a list JS didn't sync: it resumed the saved queue
      // (playback resumption) while JS was up with nothing loaded. Adopt it.
      if (
        event.reason === "playlist" &&
        queueState.get().entries.length === 0 &&
        !native.keys.includes(event.itemId)
      ) {
        queuePickup.set(null);
        Effect.runFork(lane.withPermit(restore));
        return;
      }
      // A repeat stays on its song, and a sync says itself where it left the player. "playlist" is
      // the player going on by itself from a song a sync removed just as it started.
      if (event.reason === "repeat" || event.reason === "sync") return;
      Effect.runFork(reported(followPlayer(event.itemId, event.commandNumber)));
    });

    const restoreSaved = (saved: QueueState, added: readonly QueueTrack[], positionMs: number) =>
      lane.withPermit(
        Effect.gen(function* () {
          if (queueState.get().entries.length > 0) return false;
          yield* readNative;
          if (native.keys.length > 0) return false;
          // Paused, it can't wait for a search: an unsearched playing song gives way to the next.
          const held = withHeldCurrent(saved);
          const current = held === saved && positionMs > 0 ? currentEntry(held) : null;
          // The place goes with the load, not in a seek after it: a Play in between started the
          // song at 0:00, and the player could drop a seek made while the song loaded (#2756).
          const state: QueueState = {
            ...held,
            pendingStart: current === null ? undefined : { key: current.key, positionMs },
          };
          learnQueueTracks(added);
          queueState.set(state);
          // A fresh player stays paused: nothing here asks it to play.
          yield* sync(state, "restore");
          appliedRepeat = null;
          yield* applyRepeat(state);
          settle();
          return true;
        }).pipe(Effect.tapError(() => Effect.sync(() => queueState.set(EMPTY_QUEUE)))),
      );

    yield* Effect.addFinalizer(() => flush);

    return Queue.of({ dispatch, handOver, restore: restoreSaved, flush, saveFailed, borrow });
  }),
);
