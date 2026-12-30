/**
 * Play events: one per time a track starts playing, with how long it was
 * listened to and how it ended. A play is counted (towards play counts, Most
 * Played and the stats) once it was listened to for more than 15 seconds; a
 * song of 15 seconds or less counts when it's played to the end.
 */

import { RESTART_THRESHOLD_MS, type QueueCommand, type QueueState } from "./queue.ts";
import { RECAP_PLAY_CONTEXT } from "./recapMusic.ts";
import { streamedTrackId } from "./ytQueue.ts";

/**
 * Listening longer than this counts a play; a song this long or shorter
 * counts when it's played to the end.
 */
export const COUNTED_PLAY_MS = 15_000;

/** How a play ended. */
export type PlayEndReason = "completed" | "skipped" | "stopped" | "interrupted";

/** What decides whether a play counts. */
export interface PlayListening {
  /** Time actually spent playing. */
  readonly listenedMs: number;
  /** The track's length, or null while it isn't known. */
  readonly durationMs: number | null;
  readonly endReason: PlayEndReason;
}

/**
 * Whether a play counts: listened to for more than 15 seconds, or a song of
 * 15 seconds or less played to the end. Each play event counts at most once.
 * This is the one home of the rule; the migration that recounted past plays
 * (`0007_recount_plays` in the app) mirrors it.
 */
export const isCountedPlay = ({ listenedMs, durationMs, endReason }: PlayListening): boolean =>
  listenedMs > COUNTED_PLAY_MS ||
  (listenedMs > 0 &&
    endReason === "completed" &&
    durationMs !== null &&
    durationMs > 0 &&
    durationMs <= COUNTED_PLAY_MS);

/**
 * Every kind of play context Wave plays from: a queue's (`QueueContext`) and those only a play is
 * recorded under. A new one is added here, and Stats' Discovery then asks which source it is.
 */
export const PLAY_CONTEXT_KINDS = [
  "album",
  "albums",
  "artist",
  "artistSongs",
  "artist-stats",
  "artists",
  "discoverMix",
  "dj",
  "favorites",
  "files",
  "genre",
  "genres",
  "history",
  "home",
  "jam",
  "libraryHealth",
  "link",
  "listeningNow",
  "magic",
  "mix",
  "newReleases",
  "orbit",
  "party",
  "playlist",
  "playlists",
  "recap",
  "recentSong",
  "related",
  "replay",
  "search",
  "smart",
  "song",
  "songs",
  "stats",
  "ytAlbum",
  "ytArtist",
  "ytPlaylist",
] as const;

export type PlayContextKind = (typeof PLAY_CONTEXT_KINDS)[number];

/** What a playback was started from (Core's queue context); null for Play Next / Add to Queue. */
export interface PlayContext {
  readonly kind: string;
  readonly id: string | null;
}

/**
 * The play context kind of a Magic Queue guided by another account's taste
 * (Other orbits): its plays count and show in history like any other, and
 * stay out of the owner's taste profile.
 */
export const ORBIT_PLAY_CONTEXT = "orbit";

/** The context of a play in a Magic Queue guided by account [accountId]'s taste. */
export const orbitPlayContext = (accountId: string): PlayContext => ({
  kind: ORBIT_PLAY_CONTEXT,
  id: accountId,
});

/**
 * The play context kind of a DJ Jam (spec #2118): a Magic Queue blended from
 * several people's taste. Its plays count and show in history like any other,
 * and stay out of the owner's taste profile, even when the owner is in it.
 */
export const JAM_PLAY_CONTEXT = "jam";

/** The context of a play in a Jam of the accounts [accountIds] (the owner's not among them). */
export const jamPlayContext = (accountIds: readonly string[]): PlayContext => ({
  kind: JAM_PLAY_CONTEXT,
  id: accountIds.join(","),
});

/**
 * The play context kind of a mix played again from Recently played; its id
 * names the mix played, `<kind>:<id>` (`mixReplayContext`).
 */
export const REPLAY_PLAY_CONTEXT = "replay";

/** The play context kinds whose plays the owner's taste profile leaves out: other people's taste picked them. */
const TASTE_LEFT_OUT: ReadonlySet<string> = new Set([
  ORBIT_PLAY_CONTEXT,
  JAM_PLAY_CONTEXT,
  "party",
]);

/** A play's context as the taste profile reads it: its kind, and its id when read. */
export type TastePlayContext = Pick<PlayContext, "kind"> & { readonly id?: string | null };

/** The kind of a context, or of the mix a replay of one names. */
export const playedKind = (context: TastePlayContext): string => {
  if (context.kind !== REPLAY_PLAY_CONTEXT || context.id === null || context.id === undefined)
    return context.kind;
  const colon = context.id.indexOf(":");
  return colon < 0 ? context.id : context.id.slice(0, colon);
};

/**
 * Whether a play from [context] stays out of the owner's taste profile
 * (Other orbits, a Jam, or either played again from Recently played).
 */
export const tasteLeavesOut = (context: TastePlayContext | null | undefined): boolean =>
  context !== null && context !== undefined && TASTE_LEFT_OUT.has(playedKind(context));

/**
 * Where a play was started from: `auto` when Android Auto started the
 * playback, `phone` otherwise (the app, the notification, the lock screen,
 * Bluetooth), or `desktop` when started on a computer.
 */
export type PlaySource = "phone" | "auto" | "desktop";

/**
 * The source of the queue's plays after `command`, sent from `by`: starting
 * playback (a `play` command) credits whoever started it; anything else
 * (skips, jumps, mode changes, queue edits) keeps the source of the playback
 * going on, whoever sends it.
 */
export const queueSourceAfter = (
  current: PlaySource,
  command: QueueCommand,
  by: PlaySource,
): PlaySource => (command.type === "play" ? by : current);

/** One play of a track, as the library stores it. */
export interface PlayEvent {
  readonly trackId: string;
  readonly context: PlayContext | null;
  /** Wall-clock time (ms) the track started playing. */
  readonly startedAt: number;
  /** Time actually spent playing; seeking ahead doesn't add to it. */
  readonly listenedMs: number;
  /** The track's length, or null while the player doesn't know it. */
  readonly durationMs: number | null;
  readonly endReason: PlayEndReason;
  readonly counted: boolean;
  readonly source: PlaySource;
}

/** The track behind a player entry. */
export interface PlayTrack {
  readonly trackId: string;
  readonly context: PlayContext | null;
  /** Where the playback that reached this entry was started from. */
  readonly source: PlaySource;
}

/**
 * What the player reports, with the wall-clock time it happened at:
 * - `state`: what the player is doing (the entry key, whether it's playing).
 * - `transition`: the player moved to another entry, or repeated the current one.
 *   `crossfade`: the current song ended on its own and fades out under the next
 *   one (Settings › Playback › Crossfade); it goes on until `fadeEnded`.
 *   `toFollowing`: it moved on to the entry right after the one it left
 *   (`movedToFollowing`), as Next does.
 *   `error`: the player passed over a file it couldn't open or go on decoding.
 * - `fadeEnded`: entry `key`, fading out, went silent or was cut off. Android
 *   can tell it before the `crossfade` move it belongs to (songs Smart Crossfade
 *   joins with nothing left to fade), or after the entry plays again, so there
 *   both carry the fade's number (`fade`), which no other fade has. The desktop
 *   tells them in order and numbers none.
 * - `seek`: the player jumped within entry `key`, from `fromMs` to `toMs`. Back
 *   to the start it ends the play: "previous" after three seconds (from Wave, the
 *   notification or a headset), or next past the end of the queue.
 */
export type PlaybackSignal =
  | {
      readonly type: "state";
      readonly at: number;
      readonly key: string | null;
      readonly status: "idle" | "buffering" | "ready" | "ended";
      /** Offline is a pause in this listen, even after the automatic retry window ends. */
      readonly networkInterrupted?: boolean;
      readonly playing: boolean;
      /** During a crossfade, whether the song fading out sounds, though this one may not. */
      readonly fadePlaying?: boolean;
      readonly durationMs: number | null;
      /** The track behind `key`, or null when it's unknown. */
      readonly track: PlayTrack | null;
    }
  | {
      readonly type: "transition";
      readonly at: number;
      readonly key: string | null;
      readonly reason: "auto" | "repeat" | "seek" | "playlist" | "sync" | "crossfade" | "error";
      readonly toFollowing?: boolean;
      /** The number of the fade a `crossfade` move started. */
      readonly fade?: number | undefined;
    }
  | {
      readonly type: "seek";
      readonly at: number;
      readonly key: string | null;
      readonly fromMs: number;
      readonly toMs: number;
    }
  | {
      readonly type: "fadeEnded";
      readonly at: number;
      readonly key: string | null;
      readonly fade?: number | undefined;
    };

/** A seek landing this close to the start of the track replays it. */
const REPLAY_START_MS = 1000;

/**
 * Whether a seek sends the track back to its start, which ends the play: it
 * lands in the first second, from past the point where "previous" restarts.
 */
const isReplay = (fromMs: number, toMs: number): boolean =>
  toMs < REPLAY_START_MS && fromMs > RESTART_THRESHOLD_MS;

/** The play going on now. */
interface OpenPlay extends PlayTrack {
  readonly key: string;
  readonly startedAt: number;
  readonly durationMs: number | null;
  /** Listened before `playingSince`. */
  readonly listenedMs: number;
  /** When it last started or resumed playing; null while paused. */
  readonly playingSince: number | null;
  /**
   * The network cut it (a streamed song stopped offline) and it hasn't played
   * since: whatever ends it now, the owner didn't hear it to judge it.
   */
  readonly cutByNetwork: boolean;
  /** The number of the fade this play is going out in, once its `crossfade` move is told. */
  readonly fade: number | undefined;
  /** A fade of its entry that ended with its move not told: this play's end, if that move follows. */
  readonly endedFade: { readonly fade: number; readonly at: number } | null;
}

export interface PlayTrackerState {
  readonly play: OpenPlay | null;
  /** The play of the song fading out under `play` during a crossfade. */
  readonly fading: OpenPlay | null;
}

export const EMPTY_PLAY_TRACKER: PlayTrackerState = { play: null, fading: null };

/**
 * How a play ended, for whoever listens (the Magic Queue): the play, and
 * whether the owner ended it with Next, moving on to the following entry. A
 * skip by Previous, by picking another entry or by a replay isn't one.
 */
export interface PlayEnd {
  readonly play: PlayEvent;
  readonly byNext: boolean;
}

/** A play starting (recorded at once) or ending (recorded as final). */
export type PlayStep =
  { readonly type: "started"; readonly play: PlayEvent } | ({ readonly type: "ended" } & PlayEnd);

export interface PlayTrackerResult {
  readonly state: PlayTrackerState;
  readonly steps: readonly PlayStep[];
}

const listenedAt = (play: OpenPlay, at: number): number =>
  play.listenedMs + (play.playingSince === null ? 0 : Math.max(0, at - play.playingSince));

const toEvent = (play: OpenPlay, at: number, endReason: PlayEndReason): PlayEvent => {
  const listenedMs = listenedAt(play, at);
  return {
    trackId: play.trackId,
    context: play.context,
    startedAt: play.startedAt,
    listenedMs,
    durationMs: play.durationMs,
    endReason,
    counted: isCountedPlay({ listenedMs, durationMs: play.durationMs, endReason }),
    source: play.source,
  };
};

/** [play]'s end at [at], for storage and listeners. */
const endOf = (play: OpenPlay, at: number, reason: PlayEndReason, byNext: boolean): PlayStep => ({
  type: "ended",
  play: toEvent(play, at, reason),
  byNext,
});

const open = (key: string, track: PlayTrack, at: number, durationMs: number | null): OpenPlay => ({
  key,
  trackId: track.trackId,
  context: track.context,
  source: track.source,
  startedAt: at,
  durationMs,
  listenedMs: 0,
  playingSince: at,
  cutByNetwork: false,
  fade: undefined,
  endedFade: null,
});

/**
 * How a play ends when playback goes away under it: interrupted while it was
 * playing (an error, Wave's process dying) or waiting for the network that cut
 * it, stopped once it had been paused.
 */
const cutShort = (play: OpenPlay): PlayEndReason =>
  play.playingSince === null && !play.cutByNetwork ? "stopped" : "interrupted";

/**
 * How a play ends when the player leaves it (another entry, a replay): skipped,
 * unless the network had cut it. Then it's interrupted and never by Next, so
 * moving on from a song that couldn't play teaches a Magic Queue nothing.
 */
const leftBehind = (play: OpenPlay): PlayEndReason =>
  play.cutByNetwork ? "interrupted" : "skipped";

/**
 * Whether [signal] is the player stopped by the network on the entry it
 * reports: stopped offline, or waiting for the connection (reported as
 * buffering while the wait lasts).
 */
const networkCut = (signal: Extract<PlaybackSignal, { type: "state" }>): boolean =>
  signal.status !== "ended" && signal.networkInterrupted === true && !signal.playing;

/**
 * The play going on now as it should be on record at `at`, in case it never
 * gets to end (Wave's process dies): interrupted while playing, stopped while
 * paused. Null when nothing is playing.
 */
export const playSoFar = (state: PlayTrackerState, at: number): PlayEvent | null =>
  state.play === null ? null : toEvent(state.play, at, cutShort(state.play));

/** The play of the song fading out during a crossfade as it should be on record at `at` (see `playSoFar`). */
export const fadingPlaySoFar = (state: PlayTrackerState, at: number): PlayEvent | null =>
  state.fading === null ? null : toEvent(state.fading, at, cutShort(state.fading));

/**
 * Whether a play's end is still to come with the queue on [currentKey]: the
 * play open is another entry's (the player's move hasn't reached the
 * tracker yet), or a song is fading out under the current one.
 */
export const playEndPending = (state: PlayTrackerState, currentKey: string | null): boolean =>
  state.fading !== null || (state.play !== null && state.play.key !== currentKey);

/**
 * Whether going from entry [fromKey] to [toKey] of [queue] moved on to the
 * entry right after the one left, as Next does. Moving back, jumping
 * further on, or leaving an entry no longer queued isn't. With YT Music off
 * ([streamsOff]), Next passes over the streamed songs in between.
 */
export const movedToFollowing = (
  queue: QueueState,
  fromKey: string | null,
  toKey: string | null,
  streamsOff = false,
): boolean => {
  if (fromKey === null || toKey === null) return false;
  const from = queue.entries.findIndex((entry) => entry.key === fromKey);
  if (from < 0) return false;
  const following = queue.entries.find(
    ({ trackId }, at) => at > from && !(streamsOff && streamedTrackId(trackId)),
  );
  return following?.key === toKey;
};

const sameContext = (a: PlayContext | null, b: PlayContext | null): boolean =>
  a === null || b === null ? a === b : a.kind === b.kind && a.id === b.id;

/**
 * What the player itself knows of the play of the song it is on, JS running or not: when the song
 * first played since the player got to it, and how long it has played. Wall-clock ms.
 */
export interface PlayerListening {
  readonly startedAt: number;
  /** Played before `playingSince`. */
  readonly listenedMs: number;
  /** Since when it plays without a break; null while it doesn't. */
  readonly playingSince: number | null;
}

/** How long the player has played its song by [at]; none of it counts from before [from]. */
const playedSince = (heard: PlayerListening, from: number, at: number): number => {
  const { startedAt, listenedMs, playingSince } = heard;
  const before = Math.max(0, listenedMs - Math.max(0, from - startedAt));
  return before + (playingSince === null ? 0 : Math.max(0, at - Math.max(playingSince, from)));
};

/** JS can see a play start this long before the player does: Media3 shows a command's outcome at once. */
const HEARD_EARLY_MS = 1000;

/**
 * Whether [recorded], cut short as JS went away, is the play the player is on. A play the player
 * started after all that is on record is another one: a repeat, or the song queued again.
 */
const goesOn = (recorded: PlayEvent, track: PlayTrack, heard: PlayerListening | null): boolean => {
  if (recorded.endReason !== "interrupted" && recorded.endReason !== "stopped") return false;
  if (recorded.trackId !== track.trackId) return false;
  return heard === null
    ? sameContext(recorded.context, track.context)
    : heard.startedAt <= recorded.startedAt + Math.max(recorded.listenedMs, HEARD_EARLY_MS);
};

/**
 * The play of the song the player was already on when JS picked its queue back up, at the first
 * `signal` about it. [recorded] is the play on record as JS went away, and [heard] what the player
 * knows of this one (null: nothing). When they are the same play it goes on, with what played
 * while JS was away and no pause; otherwise a new play starts, dated from when the player started
 * the song. No step then means the play on record went on, or, with no play open, that the song
 * hasn't played yet.
 */
export const pickUpPlay = (
  recorded: PlayEvent | null,
  signal: Extract<PlaybackSignal, { type: "state" }>,
  heard: PlayerListening | null,
): PlayTrackerResult => {
  const none: PlayTrackerResult = { state: EMPTY_PLAY_TRACKER, steps: [] };
  const { at, key, track } = signal;
  if (key === null || track === null || track.context?.kind === RECAP_PLAY_CONTEXT.kind)
    return none;
  if (signal.status === "idle" && !signal.networkInterrupted) return none;
  // Over with no play left on record: it was recorded as it ended.
  if (signal.status === "ended" && (recorded === null || heard === null)) return none;
  const picked = (play: PlayEvent | null, listenedMs: number, startedAt: number): OpenPlay => ({
    ...open(key, track, startedAt, signal.durationMs ?? play?.durationMs ?? null),
    ...(play === null ? {} : { context: play.context, source: play.source }),
    listenedMs,
    playingSince: signal.playing ? at : null,
    cutByNetwork: networkCut(signal),
  });

  if (recorded !== null && goesOn(recorded, track, heard)) {
    const played = heard === null ? 0 : playedSince(heard, recorded.startedAt, at);
    const play = picked(recorded, Math.max(recorded.listenedMs, played), recorded.startedAt);
    return { state: { play, fading: null }, steps: [] };
  }
  if (heard === null) return none;
  const listenedMs = playedSince(heard, heard.startedAt, at);
  if (listenedMs === 0 && !signal.playing) return none;
  const play = picked(null, listenedMs, Math.min(at, heard.startedAt));
  return {
    state: { play, fading: null },
    steps: [{ type: "started", play: toEvent(play, at, cutShort(play)) }],
  };
};

/**
 * The entry whose play on record goes on when JS picks the queue back up with
 * the player on `currentKey` (see `pickUpPlay`): that entry when the player
 * kept playing while JS restarted; none when the player resumed the saved
 * queue itself after a cold start (`resumedByPlayer`), as its plays are new.
 */
export const keptPlayingEntry = (
  currentKey: string | null,
  { resumedByPlayer }: { readonly resumedByPlayer: boolean },
): string | null => (resumedByPlayer ? null : currentKey);

/** Starts or stops the listening clock. */
const setPlaying = (play: OpenPlay, playing: boolean, at: number): OpenPlay => {
  if (playing === (play.playingSince !== null)) return play;
  return playing
    ? { ...play, playingSince: at }
    : { ...play, listenedMs: listenedAt(play, at), playingSince: null };
};

/** The current play following `signal`; a crossfade's outgoing play is left to `trackPlays`. */
const trackCurrentPlay = (
  play: OpenPlay | null,
  signal: Exclude<PlaybackSignal, { type: "fadeEnded" }>,
): PlayTrackerResult => {
  const end = (ending: OpenPlay, reason: PlayEndReason, byNext = false): PlayTrackerResult => ({
    state: EMPTY_PLAY_TRACKER,
    steps: [endOf(ending, signal.at, reason, byNext)],
  });
  const unchanged: PlayTrackerResult = { state: { play, fading: null }, steps: [] };

  switch (signal.type) {
    case "transition": {
      if (play === null) return unchanged;
      // Nobody skipped it: the file broke.
      if (signal.reason === "error") return end(play, "interrupted");
      const playedThrough = signal.reason === "auto" || signal.reason === "repeat";
      return playedThrough
        ? end(play, "completed")
        : end(play, leftBehind(play), !play.cutByNetwork && signal.toFollowing === true);
    }
    case "seek":
      if (play === null || signal.key !== play.key) return unchanged;
      return isReplay(signal.fromMs, signal.toMs) ? end(play, leftBehind(play)) : unchanged;
    case "state": {
      if (play !== null) {
        // Playback went away (an error, the queue cleared, the player stopped).
        if (signal.status === "idle" && !signal.networkInterrupted)
          return end(play, cutShort(play));
        if (signal.key !== play.key) {
          // The transition went missing; the player is on another entry all the same.
          const ended = end(play, leftBehind(play));
          const next = trackCurrentPlay(null, signal);
          return { state: next.state, steps: [...ended.steps, ...next.steps] };
        }
        if (signal.status === "ended") return end(play, "completed");
        let next = setPlaying(play, signal.playing, signal.at);
        // Cut until it plays again: preparing after the wait is still not listening.
        const cutByNetwork = !signal.playing && (play.cutByNetwork || networkCut(signal));
        if (cutByNetwork !== next.cutByNetwork) next = { ...next, cutByNetwork };
        if (signal.durationMs !== null && signal.durationMs !== next.durationMs) {
          next = { ...next, durationMs: signal.durationMs };
        }
        return next === play ? unchanged : { state: { play: next, fading: null }, steps: [] };
      }
      if (!signal.playing || signal.key === null || signal.track === null) return unchanged;
      // A Recap's music is never followed: watching a Recap mustn't add to what it reports.
      if (signal.track.context?.kind === RECAP_PLAY_CONTEXT.kind) return unchanged;
      const started = open(signal.key, signal.track, signal.at, signal.durationMs);
      return {
        state: { play: started, fading: null },
        steps: [{ type: "started", play: toEvent(started, signal.at, cutShort(started)) }],
      };
    }
  }
};

/**
 * Follows the player and reports each play as it starts and ends. Pure: feed
 * it every signal in order and record the steps it returns.
 *
 * With crossfade, a song ending on its own keeps playing under the next one:
 * its play goes on, paused and resumed with the player, until its fade ends
 * (completed, as its end came on its own), the player moves on again or
 * playback goes away. A next song that won't play leaves it sounding, so it
 * goes on through that failure and the move past it (`error`). A fade already
 * over as the move is reported ended the play back then: nothing else would
 * end it before the next song change.
 */
export const trackPlays = (state: PlayTrackerState, signal: PlaybackSignal): PlayTrackerResult => {
  const { play, fading } = state;
  const fadeOut = (reason: PlayEndReason): PlayStep[] =>
    fading === null ? [] : [endOf(fading, signal.at, reason, false)];

  if (signal.type === "fadeEnded") {
    const { at, key, fade } = signal;
    if (fading !== null && fading.key === key && fading.fade === fade)
      return { state: { play, fading: null }, steps: fadeOut("completed") };
    return play !== null && play.key === key && fade !== undefined
      ? { state: { play: { ...play, endedFade: { fade, at } }, fading }, steps: [] }
      : { state, steps: [] };
  }
  // A queue edit can report the current entry again without moving playback.
  // A jump back to its start comes separately as a seek, and a new lap as a repeat.
  if (
    signal.type === "transition" &&
    (signal.reason === "sync" || signal.reason === "playlist") &&
    signal.key === play?.key
  )
    return { state, steps: [] };
  if (signal.type === "transition" && signal.reason === "crossfade") {
    const ended = play?.endedFade ?? null;
    if (play !== null && ended !== null && ended.fade === signal.fade) {
      return {
        state: EMPTY_PLAY_TRACKER,
        steps: [...fadeOut("completed"), endOf(play, ended.at, "completed", false)],
      };
    }
    return {
      state: { play: null, fading: play === null ? null : { ...play, fade: signal.fade } },
      steps: fadeOut("completed"),
    };
  }
  const current = trackCurrentPlay(play, signal);
  if (fading === null) return current;
  if (signal.type === "transition" && signal.reason !== "error") {
    return { state: current.state, steps: [...fadeOut("completed"), ...current.steps] };
  }
  const fadePlaying = signal.type === "state" && signal.fadePlaying === true;
  if (signal.type === "state" && signal.status === "idle" && !fadePlaying) {
    return { state: current.state, steps: [...fadeOut(cutShort(fading)), ...current.steps] };
  }
  const stillFading =
    signal.type === "state" ? setPlaying(fading, signal.playing || fadePlaying, signal.at) : fading;
  return { state: { ...current.state, fading: stillFading }, steps: current.steps };
};
