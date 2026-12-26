import {
  EMPTY_PLAY_TRACKER,
  fadingPlaySoFar,
  keptPlayingEntry,
  movedToFollowing,
  parseTrackId,
  playSoFar,
  recordedPlayContext,
  pickUpPlay,
  trackPlays,
  type PlaybackSignal,
  type PlayEnd,
  type PlayTrack,
  type PlayEvent,
  type PlayTrackerResult,
  type PlayTrackerState,
  type PlaysEdit,
  type PlayerListening,
  type PositionReport,
} from "@wave/core";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import { AppState } from "react-native";

import { makeExternalStore } from "@wave/client/externalStore";
import { videoGone, videoStreamed } from "@/library/goneVideos";
import { publishLibraryChange } from "@/library/libraryChanges";
import { LibraryStore } from "@/library/LibraryStore";
import { withSyncLibraryReads } from "@/library/syncLibraryReads";
import { ytMusicEnabled } from "@/settings/ytMusic";

import { Player, autoState, playbackState, positionState, type PlaybackState } from "./Player";
import { observePlayCheckpoints } from "@wave/client/playCheckpoints";
import { magicSession } from "./magicSessionStore";
import { queuePickup, queueSource, queueState } from "./Queue";
import { queuedYtSong, queueTracks } from "./queueTracks";

/** Bumped whenever a play starts or ends; Stats re-read on it while focused (`useFocusedVersion`). */
export const playHistoryVersion = makeExternalStore(0);

/**
 * The entry (its key) Play Downloaded Songs is leaving while the network
 * holds it up, Offline or Slow: its play ends as interrupted, not skipped.
 */
export const leavingStalledEntry = makeExternalStore<string | null>(null);

/**
 * The play history changed (a play started or ended, plays were imported or
 * synced): bumps `playHistoryVersion` and tells shared queries over plays
 * (Home). Plays only add to the history, so they're a burst: screens in
 * sight re-read at most every 1.5 s, hidden ones (Home under Now Playing)
 * when they come back. [trackIds]: the tracks played, when known.
 */
export const playHistoryChanged = (
  trackIds?: readonly number[],
  { streamedOnly = false }: { readonly streamedOnly?: boolean } = {},
): void => {
  playHistoryVersion.update((version) => version + 1);
  publishLibraryChange({
    kind: "plays",
    ...(trackIds === undefined ? {} : { ids: trackIds }),
    ...(streamedOnly ? { streamedOnly } : {}),
    burst: true,
  });
};

/**
 * Plays on record left the history or came back to it (removed, undone): every screen over plays
 * reads again at once, unlike `playHistoryChanged`'s burst, and the taste profile learned from
 * the plays is derived again (`TasteProfile.ts`). [edited]: which plays, or `any` when the Wave
 * account brought the change.
 */
export const playHistoryEdited = (edited: PlaysEdit | "any"): void => {
  playHistoryVersion.update((version) => version + 1);
  publishLibraryChange({ kind: "plays", edited });
};

/**
 * What changed the play history here: a play started or ended, plays were imported, or plays
 * were removed or brought back (`edited`).
 */
export type PlaysRecorded = "started" | "ended" | "imported" | "edited";

const recordedListeners = new Set<(what: PlaysRecorded) => void>();

/**
 * Calls [listener] each time the history changes here (not by plays
 * pulled from the Wave account): `WaveSync` sends them up. Returns how to stop.
 */
export const onPlaysRecorded = (listener: (what: PlaysRecorded) => void): (() => void) => {
  recordedListeners.add(listener);
  return () => {
    recordedListeners.delete(listener);
  };
};

/** Plays were imported (BlackPlayer's stats): the history changed, and they go up. */
export const playsImported = (): void => {
  playHistoryChanged();
  for (const listener of recordedListeners) listener("imported");
};

/** The plays [edited] were removed or brought back here: the history changed, and the change goes up. */
export const playsEdited = (edited: PlaysEdit): void => {
  playHistoryEdited(edited);
  for (const listener of recordedListeners) listener("edited");
};

const playStartListeners = new Set<(play: PlayEvent) => void>();

/**
 * Calls [listener] with every play as it starts here, from any source, in the foreground or
 * from the playback service, whether or not the history could record it: Listening now sends
 * it. Returns how to stop.
 */
export const onPlayStarted = (listener: (play: PlayEvent) => void): (() => void) => {
  playStartListeners.add(listener);
  return () => {
    playStartListeners.delete(listener);
  };
};

/** A play that ended. */
export interface EndedPlay extends PlayEnd {
  /** Its id in the history; null when it couldn't be recorded. */
  readonly playId: number | null;
  /** Whether the owner removed it from Listening History while it went on. */
  readonly removed: boolean;
}

const playEndListeners = new Set<(end: EndedPlay) => void>();

/**
 * Calls [listener] with every play as it ends (how long it was listened
 * to, how it ended, whether by Next), including streamed songs:
 * the Magic Queue learns skips and songs played through
 * from them, unless the play was removed. Returns how to stop.
 */
export const onPlayEnded = (listener: (end: EndedPlay) => void): (() => void) => {
  playEndListeners.add(listener);
  return () => {
    playEndListeners.delete(listener);
  };
};

/**
 * The plays the tracker follows now, set once the listeners heard each end
 * so far: with Core's `playEndPending`, whether a play's end is yet to come.
 */
export const playTracker = makeExternalStore<PlayTrackerState>(EMPTY_PLAY_TRACKER);

/** Videos YouTube refused in this session; an offline or temporary failure never marks one. */
export const unavailableStreamedVideos = makeExternalStore<ReadonlySet<string>>(new Set());

type PositionItem = ReturnType<typeof positionState.get>["item"];
type StateSignal = Extract<PlaybackSignal, { type: "state" }>;

/**
 * The track behind a queue entry, with the context it came from (none for Play Next / Add to
 * Queue), as Recently played tells it (Core's `recordedPlayContext`): a Search tap's session is
 * its song's, a DJ's the DJ's.
 */
const trackFor = (key: string): PlayTrack | null => {
  const queue = queueState.get();
  const entry = queue.entries.find((candidate) => candidate.key === key);
  if (entry === undefined) return null;
  const auto = autoState.get();
  return {
    trackId: entry.trackId,
    context: entry.party
      ? { kind: "party", id: null }
      : entry.contextIndex === null
        ? null
        : recordedPlayContext(queue.context, magicSession.get()),
    source: auto === null ? queueSource.get() : auto.carConnected ? "auto" : "phone",
  };
};

/**
 * Runs a store call. Calls are synchronous (expo-sqlite), which keeps them in
 * signal order; the one read here (the latest play) stays on the JS thread for
 * that (#1348). Recording is best effort: a failed call must never disturb playback.
 */
const write = <A>(effect: Effect.Effect<A, unknown>): A | null => {
  const exit = Effect.runSyncExit(withSyncLibraryReads(effect));
  return Exit.isSuccess(exit) ? exit.value : null;
};

/** A play's row, by its song and start: during a crossfade two plays are on record at once. */
const identity = (play: PlayEvent): string => `${play.trackId}:${play.startedAt}`;

/**
 * Records a play event for every time a track starts playing. Core's
 * `trackPlays` follows the player (state, item transitions, seeks) and says
 * when a play starts and ends; a play is written as it starts and kept up to
 * date (on pause, every 15 s, on leaving the app), so one cut short by Wave's
 * process dying is still on record, as interrupted (or stopped, if paused).
 * When JS restarts while the player kept going, the play on record goes on, or
 * the song played meanwhile has its own (Core's `pickUpPlay`).
 * What the player reports before its queue is picked back up waits for it.
 * During a crossfade the outgoing song's play goes on, alongside the next
 * one's, until its fade ends.
 */
export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    const player = yield* Player;

    let tracker = EMPTY_PLAY_TRACKER;
    const rowIds = new Map<string, number>();
    let wasPlaying = false;
    // Whether the queue was picked back up, and the play of the song it is on is still to be.
    let pickingUp = false;
    // The entry whose play on record goes on: the one the player kept playing as JS restarted.
    let keptPlayingKey: string | null = null;
    // What the player reported before its queue was picked back up, in order, and the entry it was on.
    let waiting: { readonly key: string; readonly signals: (() => void)[] } | null = null;
    // The player's report standing as it moved on, by the item each report brings anew.
    let movedFrom: PositionItem = null;
    // The service can report the car just after sound starts. Correct the open row only
    // while it is playing and has yet to count. Never move a finished play or the outgoing fade.
    const creditCar = (): void => {
      const play = tracker.play;
      if (!play || play.source !== "phone" || play.playingSince === null) return;
      if (!autoState.get()?.carConnected || playSoFar(tracker, Date.now())?.counted) return;
      tracker = { ...tracker, play: { ...play, source: "auto" } };
      playTracker.set(tracker);
    };

    const saveProgress = (): void => {
      const at = Date.now();
      for (const play of [playSoFar(tracker, at), fadingPlaySoFar(tracker, at)]) {
        if (play === null) continue;
        const rowId = rowIds.get(identity(play));
        if (rowId !== undefined) write(store.updatePlay(rowId, play));
      }
    };

    const follow = (result: PlayTrackerResult): void => {
      tracker = result.state;
      for (const step of result.steps) {
        // The play's row, if it has one: a play the store couldn't record changed no history.
        let rowId: number | null | undefined;
        if (step.type === "started") {
          const queued = queueTracks.get().get(step.play.trackId);
          const song = queued === undefined ? undefined : (queuedYtSong(queued) ?? undefined);
          rowId = write(store.recordPlay(step.play, tracker.fading !== null, song));
          if (rowId !== null) rowIds.set(identity(step.play), rowId);
          for (const listener of playStartListeners) listener(step.play);
        } else {
          rowId = rowIds.get(identity(step.play));
          const removed = rowId !== undefined && write(store.endPlay(rowId, step.play)) === true;
          rowIds.delete(identity(step.play));
          for (const listener of playEndListeners)
            listener({ ...step, playId: rowId ?? null, removed });
        }
        if (rowId === null || rowId === undefined) continue;
        // Only a Library song has an id to name; a streamed play (`yt:<videoId>`) has none.
        const played = parseTrackId(step.play.trackId);
        // A streamed play adds to no Library song's plays (#1588).
        playHistoryChanged(played?.kind === "library" ? [played.id] : undefined, {
          streamedOnly: played?.kind === "yt",
        });
        for (const listener of recordedListeners) listener(step.type);
      }
      playTracker.set(tracker);
    };
    const feed = (signal: PlaybackSignal): void => follow(trackPlays(tracker, signal));

    /** Picks up the play of the song the player was on before the queue was back. */
    const pickUp = (signal: StateSignal, listening: PlayerListening | null): void => {
      if (!pickingUp || tracker.play !== null || signal.track === null) return;
      pickingUp = false;
      const latest = signal.key === keptPlayingKey ? write(store.latestPlay) : null;
      // The row of the play on record, should it go on.
      if (latest !== null) rowIds.set(identity(latest.play), latest.id);
      follow(pickUpPlay(latest?.play ?? null, signal, listening));
    };

    /**
     * Follows what the player reported, once the queue can say which song it was. With no queue
     * and no play open, a report of entry [key] waits for the queue to be picked back up from the
     * player, and so does everything after it.
     */
    const whenQueued = (key: string | null, followReport: () => void): void => {
      if (queueState.get().entries.length > 0) {
        // Another queue came instead: its keys aren't the ones reported.
        waiting = null;
      } else if (waiting !== null) {
        waiting.signals.push(followReport);
        return;
      } else if (
        queuePickup.get() === null &&
        key !== null &&
        tracker.play === null &&
        tracker.fading === null
      ) {
        waiting = { key, signals: [followReport] };
        return;
      }
      followReport();
    };

    const onPickedUp = (): void => {
      const pickup = queuePickup.get();
      if (pickup === null) return;
      const reported = waiting;
      waiting = null;
      // No queue came back: nothing says what the songs reported were.
      if (pickup.queue === null) return;
      const { currentKey, resumedByPlayer } = pickup.queue;
      keptPlayingKey = keptPlayingEntry(reported?.key ?? currentKey, { resumedByPlayer });
      pickingUp = true;
      if (reported === null) onPlaybackState();
      else for (const followReport of reported.signals) followReport();
    };

    const followState = (state: PlaybackState, position: PositionReport, at: number): void => {
      const key = state.item?.id ?? null;
      if (state.isPlaying && key !== null) {
        const ref = parseTrackId(trackFor(key)?.trackId ?? "");
        if (ref?.kind === "yt" && unavailableStreamedVideos.get().has(ref.videoId))
          unavailableStreamedVideos.update((videos) => {
            const next = new Set(videos);
            next.delete(ref.videoId);
            return next;
          });
        // A video marked gone that plays after all loses the mark (a Set lookup otherwise).
        if (ref?.kind === "yt") videoStreamed(ref.videoId);
      }
      // The track only matters when a play may open: none is, or the entry changed.
      const noTrackNeeded = key === null || tracker.play?.key === key;
      const signal: StateSignal = {
        type: "state",
        at,
        key,
        status: state.status,
        // Keep the listen across preparation too, when waiting has ended but the controller
        // hasn't reported buffering yet. A manual retry of this song also continues it.
        networkInterrupted:
          state.waitingForConnection ||
          state.errorCode === "ytOffline" ||
          (key !== null && leavingStalledEntry.get() === key),
        playing: state.isPlaying,
        fadePlaying: state.fadePlaying === true,
        durationMs: position.durationMs,
        track: noTrackNeeded ? null : trackFor(key),
      };
      pickUp(signal, state.listening ?? null);
      feed(signal);
      const pausedOrResumed = wasPlaying !== state.isPlaying;
      wasPlaying = state.isPlaying;
      if (pausedOrResumed) {
        if (state.isPlaying) creditCar();
        saveProgress();
      }
    };

    const onPlaybackState = (): void => {
      const state = playbackState.get();
      const position = positionState.get();
      // An error told with the move changes the state before the player reports the next song: it
      // still shows the one that ended as playing, which would be a second play of it (#2748).
      if (position.item !== null && position.item === movedFrom) return;
      const at = position.at > 0 ? position.at : Date.now();
      whenQueued(state.item?.id ?? null, () => followState(state, position, at));
    };

    yield* player.onPlayerError((event) => {
      if (event.code !== "ytUnavailable" || event.itemId === null) return;
      const ref = parseTrackId(trackFor(event.itemId)?.trackId ?? "");
      if (ref?.kind === "yt" && !unavailableStreamedVideos.get().has(ref.videoId))
        unavailableStreamedVideos.update((videos) => new Set([...videos, ref.videoId]));
      // YouTube said the video is unavailable: Library Health lists its entries (#2482).
      if (ref?.kind === "yt") videoGone(ref.videoId);
    });

    yield* player.onItemTransition((event) => {
      const at = Date.now();
      movedFrom = positionState.get().item;
      whenQueued(null, () =>
        feed({
          type: "transition",
          at,
          key: event.itemId,
          reason: event.reason,
          fade: event.fade ?? undefined,
          // Next, from Wave, the notification or a headset: on to the entry after the one left.
          toFollowing: movedToFollowing(
            queueState.get(),
            tracker.play?.key ?? null,
            event.itemId,
            !ytMusicEnabled(),
          ),
        }),
      );
    });
    yield* player.onSeek((event) =>
      whenQueued(null, () =>
        feed({
          type: "seek",
          at: event.at,
          key: event.itemId,
          fromMs: event.fromMs,
          toMs: event.toMs,
        }),
      ),
    );
    yield* player.onCrossfade((event) =>
      whenQueued(null, () =>
        feed({ type: "fadeEnded", at: event.at, key: event.itemId, fade: event.fade }),
      ),
    );

    yield* Effect.acquireRelease(
      Effect.sync(() => {
        const unsubscribeAuto = autoState.subscribe(creditCar);
        const unsubscribe = playbackState.subscribe(onPlaybackState);
        const unsubscribeStalled = leavingStalledEntry.subscribe(onPlaybackState);
        const appState = AppState.addEventListener("change", (next) => {
          if (next !== "active") saveProgress();
        });
        const unsubscribePickedUp = queuePickup.subscribe(onPickedUp);
        onPickedUp();
        // The player may already be playing (JS restarted while it kept going).
        onPlaybackState();
        const stopCheckpoints = observePlayCheckpoints(playbackState, saveProgress);
        return () => {
          stopCheckpoints();
          appState.remove();
          unsubscribe();
          unsubscribeAuto();
          unsubscribeStalled();
          unsubscribePickedUp();
        };
      }),
      (unsubscribe) =>
        Effect.sync(() => {
          saveProgress();
          unsubscribe();
        }),
    );
  }),
);
