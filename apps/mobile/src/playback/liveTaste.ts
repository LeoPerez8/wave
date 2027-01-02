import {
  parseTrackId,
  tasteLearnedBatch,
  tasteLearnedSteps,
  tasteLeavesOut,
  tastePlaySignal,
  type MagicSong,
  type PlayContext,
  type PlayEvent,
  type TasteHistory,
  type TasteProfile,
  type TasteSignal,
  type TasteSignalKind,
} from "@wave/core";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import { runSteps, type Turn } from "../lib/stepped.ts";

/** How a live taste profile reads what it's derived from and the songs its signals are. */
export interface LiveTasteDeps<R> {
  readonly between?: Turn;
  /** Derives the profile from the history, favorites and downloads (Core's `tasteProfile`). */
  readonly derive: Effect.Effect<TasteProfile, unknown, R>;
  /**
   * Derives as [derive] does, from a history read later than its start (after
   * free turns): tells [snapshotTaken] the history it read, so signals that
   * came meanwhile and are in it count once.
   */
  readonly deriveWithSnapshot?: (
    snapshotTaken: (history: TasteHistory) => void,
  ) => Effect.Effect<TasteProfile, unknown, R>;
  /** The songs [trackIds] are, as the profile weighs them; those it can't tell left out. */
  readonly songsOf: (
    trackIds: readonly string[],
  ) => Effect.Effect<readonly MagicSong[], unknown, R>;
}

/** The signals a play teaches (`tastePlaySignal`), all of them on record in the history. */
const PLAY_SIGNALS: ReadonlySet<TasteSignalKind> = new Set(["playedThrough", "skip"]);

/** Derivations a forgotten profile restarts before the last answers anyway (`invalidate`). */
const DERIVATION_ATTEMPTS = 3;

/** [profile] having learned each of [signals] (`tasteLearned`). */
const learned = (profile: TasteProfile, signals: readonly TasteSignal[]): TasteProfile =>
  tasteLearnedBatch(profile, signals);

/**
 * Whether [signal] is a streamed song's star or download that the live profile
 * keeps to replay. A streamed star also enters the history favorites once its
 * write lands; a streamed download has no record.
 */
const offRecord = ({
  kind,
  song,
}: {
  readonly kind: TasteSignalKind;
  readonly song: Pick<MagicSong, "trackId">;
}): boolean =>
  (kind === "favorite" || kind === "download") && parseTrackId(song.trackId)?.kind === "yt";

/**
 * The signals of [held] that [history] doesn't have yet. A play is on record
 * by its song and start, a streamed song's too; a star once its write landed
 * (it's announced before), a streamed song's included, as a dislike, a
 * streamed song's too; a streamed download has no record.
 */
function* historyMembership(
  history: TasteHistory | null,
): Generator<void, (signal: TasteSignal) => boolean> {
  if (history === null) return () => false;
  const plays = new Set<string>(),
    favorites = new Set<string>(),
    downloads = new Set<string>(),
    dislikes = new Set<string>();
  for (const play of history.plays) {
    plays.add(`${play.trackId}@${play.startedAt}`);
    yield;
  }
  for (const star of history.favorites) {
    favorites.add(star.trackId);
    yield;
  }
  for (const download of history.downloads) {
    downloads.add(download.trackId);
    yield;
  }
  for (const dislike of history.dislikes ?? []) {
    dislikes.add(dislike.trackId);
    yield;
  }
  return ({ kind, song, at }) =>
    kind === "favorite"
      ? favorites.has(song.trackId)
      : kind === "download"
        ? !offRecord({ kind, song }) && downloads.has(song.trackId)
        : kind === "dislike"
          ? dislikes.has(song.trackId)
          : plays.has(`${song.trackId}@${at}`);
}

/**
 * The taste profile as the app keeps it (docs/spec.md, Taste profile):
 * derived from the history once, the first time it's asked for, then kept up
 * to date as signals come, as if each were in the history. Kept free of Expo
 * so it runs under plain Node tests; the app's is `TasteProfile.ts`.
 */
export const makeLiveTaste = <R>({
  derive,
  deriveWithSnapshot,
  songsOf,
  between = Effect.void,
}: LiveTasteDeps<R>) => {
  type OrderedSignal = { readonly order: number; readonly signal: TasteSignal };
  let signalOrder = 0;
  let known: TasteProfile | null = null;
  /**
   * While a derivation runs, the signals that came since it started: not in
   * the history it read (that read starts it), so learned once it's done.
   */
  let held: OrderedSignal[] | null = null;
  // A streamed song's stars and downloads have no SQLite source; replay them after invalidation too.
  let streamed: OrderedSignal[] = [];
  /** Only one derivation at a time: a second ask waits for the first's profile. */
  const deriving = Semaphore.makeUnsafe(1);

  /** Bumped when the profile is forgotten: a derivation started before it isn't kept. */
  let generation = 0;
  /** Bumped when signals were taken back or plays edited (`forgetSignals`). */
  let edits = 0;
  /** Signals were taken back or plays edited since the last profile kept. */
  let outdated = false;

  /** Teaches the profile [kind] about each of [trackIds], at [at]. */
  const learn = (kind: TasteSignalKind, trackIds: readonly string[], at: number) =>
    Effect.gen(function* () {
      // Before the first ask, the history the profile will be derived from has it.
      if (
        trackIds.length === 0 ||
        (known === null &&
          held === null &&
          trackIds.every((id) => !offRecord({ kind, song: { trackId: id } })))
      )
        return;
      yield* learnSongs(kind, yield* songsOf(trackIds), at);
    }).pipe(Effect.ignore);

  /** Teaches the profile [kind] about each of [songs], already told apart, at [at]. */
  const learnSongs = (kind: TasteSignalKind, songs: readonly MagicSong[], at: number) =>
    Effect.sync(() => {
      const signals = songs.map((song) => ({ kind, song, at }));
      for (const signal of signals) {
        const entry = { order: signalOrder++, signal };
        if (offRecord(signal)) streamed.push(entry);
        else held?.push(entry);
      }
      if (known !== null) known = learned(known, signals);
    });

  /**
   * Forgets the profile, so the next ask derives it again without the [kind]
   * signals of [trackIds] (every one of that kind when not given): what one
   * added can't be taken back alone, when it was given not being known here.
   * A derivation going on isn't kept.
   */
  const forget = (kind: TasteSignalKind, trackIds?: readonly string[]): void =>
    forgetSignals(
      (signal) =>
        signal.kind === kind && (trackIds === undefined || trackIds.includes(signal.song.trackId)),
    );

  /** Forgets the profile and the signals [gone] picks (`forget`). */
  const forgetSignals = (gone: (signal: TasteSignal) => boolean): void => {
    generation += 1;
    edits += 1;
    outdated = true;
    known = null;
    const stays = ({ signal }: OrderedSignal): boolean => !gone(signal);
    streamed = streamed.filter(stays);
    if (held !== null) held = held.filter(stays);
  };

  const derived = (read = deriveWithSnapshot ?? (() => derive)) =>
    Effect.gen(function* () {
      // Keep signals on failure/interruption: streamed signals cannot be recovered
      // from SQLite on the next ask. Only a successful publication consumes them.
      held ??= [];
      for (let attempt = 1, edited = edits; ; attempt++) {
        // An edit starts the count again: no answer may hold what the owner took back.
        if (edits !== edited) {
          edited = edits;
          attempt = 1;
        }
        // The last answers its caller even when forgotten meanwhile, unkept: a scan's
        // batches mustn't keep a Magic Queue or a mix waiting for as long as they land.
        const last = () => attempt === DERIVATION_ATTEMPTS && edits === edited;
        let snapshot: TasteHistory | null = null;
        const started = generation;
        const profile = yield* read((history) => {
          snapshot = history;
        });
        if (started !== generation && !last()) continue;
        let kept = profile;
        if (held.length > 0 || streamed.length > 0) {
          const includes = yield* runSteps(historyMembership(snapshot), between);
          const pending = held;
          kept = yield* runSteps(
            tasteLearnedSteps(
              profile,
              (function* () {
                // Drain both live arrays, including signals arriving while map copies yield.
                let libraryAt = 0,
                  streamedAt = 0;
                while (libraryAt < pending.length || streamedAt < streamed.length) {
                  const local = pending[libraryAt];
                  const remote = streamed[streamedAt];
                  const { signal } =
                    local !== undefined && (remote === undefined || local.order < remote.order)
                      ? pending[libraryAt++]!
                      : streamed[streamedAt++]!;
                  yield includes(signal) ? undefined : signal;
                }
              })(),
            ),
            between,
          );
        }
        if (started !== generation) {
          if (last()) return kept;
          continue;
        }
        known = kept;
        outdated = false;
        held = null;
        return kept;
      }
    });

  const profileUsing = (read = deriveWithSnapshot ?? (() => derive)) =>
    Semaphore.withPermit(
      deriving,
      Effect.suspend(() => (known === null ? derived(read) : Effect.succeed(known))),
    ).pipe(Effect.orElseSucceed((): TasteProfile | null => null));

  return {
    /** Same cache and derivation lock, with a caller-supplied shared Library input. */
    profileUsing,
    /** Last derived profile; no derivation or waiting. */
    peek: () => known,
    /**
     * Whether the profile was forgotten because plays were edited or marks taken back, and none
     * was derived since: `peek` has none, and a pick that ranks by it waits for the next one.
     */
    outdated: () => outdated,
    /**
     * The profile, derived the first time it's asked for, then as signals
     * have kept it; null when the history can't be read.
     */
    profile: profileUsing(),

    /**
     * A play ended: one played to the end, or skipped within its first 30 s
     * (`tastePlaySignal`), moves the profile, a streamed song's as a Library
     * song's: both are in the history it's derived from again. A play of
     * someone else's orbit (`orbitPlayContext`) or a Jam (`jamPlayContext`) is left out, as the history
     * leaves it out.
     */
    played: (
      play: Pick<PlayEvent, "trackId" | "startedAt" | "listenedMs" | "endReason"> & {
        readonly context?: PlayContext | null;
      },
    ) => {
      const kind = tasteLeavesOut(play.context) ? null : tastePlaySignal(play);
      return kind === null ? Effect.void : learn(kind, [play.trackId], play.startedAt);
    },

    /** The owner starred or downloaded [trackIds] (a YT Music song's too) at [at]. */
    marked: (kind: "favorite" | "download", trackIds: readonly string[], at: number) =>
      learn(kind, trackIds, at),

    /**
     * The owner unstarred songs: the profile is forgotten, so the next ask
     * derives it again without their favorites.
     */
    unstarred: (trackIds?: readonly string[]): void => forget("favorite", trackIds),

    /**
     * The owner disliked [songs] at [at], each as the profile weighs it (the
     * caller tells them, a dislike keeping its song's artists): it counts
     * against their artists at once. It's in the history the profile is
     * derived from again, a streamed song's too, so before the first ask
     * it's left to that.
     */
    disliked: (songs: readonly MagicSong[], at: number) =>
      songs.length === 0 || (known === null && held === null)
        ? Effect.void
        : learnSongs("dislike", songs, at),

    /**
     * The dislikes of [trackIds] were removed: the profile is forgotten, so
     * the next ask derives it again without them.
     */
    undisliked: (trackIds: readonly string[]): void => forget("dislike", trackIds),

    /**
     * Plays left the history or came back to it: the profile is forgotten, so the next ask
     * derives it again from the plays there are. Every play is in that history, so those held
     * for a derivation going on are dropped with it.
     */
    playsEdited: (): void => forgetSignals(({ kind }) => PLAY_SIGNALS.has(kind)),

    /** Metadata changed: an in-flight snapshot must not become the shared answer. */
    invalidate: (): void => {
      generation += 1;
      known = null;
    },
  };
};
