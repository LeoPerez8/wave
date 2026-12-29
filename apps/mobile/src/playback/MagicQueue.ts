import { soundRequestCount } from "@wave/client/db/soundRequests";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import {
  GENRE_FAITHFULNESS_STEPS,
  MAGIC_QUEUE_CONTEXT,
  genreProfile,
  isMagicQueue,
  magicBatchEmpty,
  magicBatchFailed,
  magicBatchLine,
  magicBatchLoading,
  magicPickDue,
  magicPickEnded,
  magicStandInDue,
  magicStandInHeld,
  magicStandInPlaced,
  magicStandInSteps,
  mapSteps,
  magicQueueDislikedEntries,
  magicBatchRadios,
  magicDjFirstSong,
  djFirstLibrarySong,
  djLibraryCandidates,
  magicLibraryMapperSteps,
  magicLibrarySongs,
  magicListSeedSongs,
  completeMagicRadioBatch,
  completeMagicRadioBatchSteps,
  filterSteps,
  continueMagicQueue,
  queueContinuation,
  queueLengthsToRead,
  type QueueTimeAhead,
  magicYtSong,
  MAGIC_QUEUE_TRANSITIONS_EXPERIMENT,
  magicQueueLibraryOnlyLine,
  magicSessionAccounts,
  magicSessionOrbit,
  magicSessionDisliked,
  magicSessionMemberTastes,
  magicSessionTaste,
  magicOpenedBy,
  magicPlaySignal,
  magicPlaysRemoved,
  magicQueueEdits,
  magicQueueFootnote,
  magicQueueLabel,
  magicQueueKeepsPlayingSong,
  magicQueueShare,
  magicSessionSliders,
  magicRemovalUndone,
  magicSignal,
  magicSignalPlays,
  sliderStepLabel,
  startDjQueue as startDjSession,
  startMagicQueue as startSession,
  startStreamedMagicQueue as startStreamedSession,
  streamedTrackId,
  wantsMagicBatch,
  type DjSettings,
  type DjTile,
  type MagicBatchOutcome,
  type MagicSeed,
  type MagicSeedSong,
  type LogLevel,
  type MagicSession,
  type MagicSignalKind,
  type MagicSongLength,
  type MagicStartedFrom,
  type QueueState,
  type MagicTasteMember,
  type YtSong,
  ytTrackId,
} from "@wave/core";
import * as Effect from "effect/Effect";
import * as Cause from "effect/Cause";
import * as Layer from "effect/Layer";
import { openDatabaseAsync } from "expo-sqlite";
import {
  mobileTailSteps,
  mobileBatchTransitions,
  mobileTransitionFeature,
} from "./magicQueueTransitions";
import { captureQueueProgress, type QueueCapture } from "@wave/client";
import { useSyncExternalStore } from "react";

import { magicProfileOf, magicProfileOfSteps } from "@/home/artistGenres";
import { recommendationSnapshot } from "@/home/recommendationSnapshot";
import {
  discoverLevel,
  discoverSliders,
  magicQueueMoods,
  magicSessionMoodsNow,
} from "@/lib/discoverSettings";
import { makeExternalStore, subscribeAll } from "@wave/client/externalStore";
import { magicSession, saveMagicSession } from "./magicSessionStore";
import { oneAtATime } from "@/lib/oneAtATime";
import { captureCandidates, createCaptureWriter } from "./mobileQueueCapture";
import { freeTurn, freeTurnEffect } from "@/lib/backgroundWork";
import { asBackgroundReads } from "@/library/backgroundReads";
import { type BackgroundWorkName, namedWork, runSteps } from "@/lib/stepped";
import { dislikedSongsNow, onDislikesChanged } from "@/library/dislikes";
import { onLibraryChange, onStarred, onYtSongSignal } from "@/library/libraryChanges";
import { LibraryStore } from "@/library/LibraryStore";
import { songHasFile, type SongRow, type ArtistRow } from "@wave/client";
import { djBatchReadMayResume, djStartWhileOpen } from "@/dj/djDone";
import { whileBatchQueues } from "@/ytmusic/candidateCatalog";
import { YtMusic } from "@/ytmusic/YtMusic";
import { appLog } from "@/log/appLog";
import { currentStreamBufferMs, subscribeStreamBuffer } from "@/settings/streamBuffer";
import { continueQueueOn, onContinueQueue } from "@/settings/continueQueue";
import { ytMusicEnabled, subscribeYtMusicEnabled } from "@/settings/ytMusic";
import { online, subscribeConnectivity } from "@/native/waveNative";

import {
  magicQueueDjLibraryRanking,
  magicQueueFirstRadioSong,
  magicQueueYtCandidates,
  magicStreamedSong,
  releaseMagicRadioRead,
  startMagicRadioRead,
} from "./magicQueueRadio";
import { MAGIC_RADIO_DEADLINE_MS } from "./songRadioSession";
import { magicSignalsOf } from "./magicSongs";
import { Player, playbackState, positionState } from "./Player";
import { Storage } from "expo-sqlite/kv-store";

import { createMagicDiscoveries } from "./magicDiscoveries";
import { magicOpeningStatus, startOpening, updateOpening } from "./magicOpeningStatus";
import { openingNeedsRefill, opensWithGenres, runMagicOpening } from "./magicOpeningPass";
import { radioGenreWork } from "@/library/radioGenreWork";
import { logMagicGenres } from "./magicGenreLog";
import { createMagicPlayLog } from "./magicPlayLog";
import { onPlayEnded, onPlayStarted, playTracker } from "./PlayHistory";
import { Queue, queueState, toQueueTrack, type QueueTrack } from "./Queue";
import { queueTracks, toYtQueueTrack } from "./queueTracks";
import { fillingPlay } from "./fillingPlay";
import { readQueueContinuationSeed } from "./queueContinuationSeed";
import { savedDiscoverMixForContinuation } from "../home/discoverMixes";
import { makeQueueLengths } from "./queueLengths";
import { readSessionOrbitLibraries, sessionOrbitLibraryId } from "./orbitLibrary";
import {
  latestTasteProfile,
  tasteProfileForBatch,
  tasteProfileForRecommendation,
} from "./TasteProfile";
import { cacheYtCoversInBackground, ytQueueTrack } from "./ytQueueTracks";

/**
 * The Magic Queue (docs/spec.md, Magic Queue): Core's engine picks the songs
 * and learns; this module starts a session from a long-press menu, feeds it
 * what happens (plays ending, stars, downloads, dislikes, Up Next edits) and adds a
 * batch once the last recommendation plays, out of the Library and the
 * candidate catalog (`magicQueueRadio`), after every signal so far
 * was learned. The session is saved beside the queue, so it goes on after
 * Wave restarts, while the queue is still its own.
 */

let startingLibrary: {
  readonly songs: readonly SongRow[];
  readonly artists: readonly ArtistRow[];
} = { songs: [], artists: [] };

const captureEnabled = process.env.EXPO_PUBLIC_WAVE_QUEUE_CAPTURE === "1";
const captureQueue = createCaptureWriter(
  () => openDatabaseAsync("WaveQueueCaptures"),
  () => freeTurn("Magic Queue capture"),
);

/** The queue's actual playable tail, and its known features. */
const captureTrail = (
  state: QueueState,
  featureOf: (trackId: string) => QueueCapture["tailFeatures"] | undefined,
) => {
  const tail = state.entries.at(-1)?.trackId ?? null;
  return {
    version: 1 as const,
    kind: "ordinary" as const,
    platform: "mobile" as const,
    playableTail: tail,
    tailComplete: tail !== null,
    tailFeatures: (tail === null ? undefined : featureOf(tail)) ?? {},
  };
};

const isOrdinaryCaptureSession = (session: MagicSession): boolean =>
  session.seed.kind !== "dj" &&
  session.faithful !== true &&
  session.plainPlay !== true &&
  session.tasteMembers === undefined;

/** The taste [session] ranks with now: the owner's, or the account's whose orbit it follows. */
const sessionTasteNow = (session: MagicSession) =>
  magicSessionTaste(session, latestTasteProfile(), sessionOrbitLibraryId(session));

/** When the play started that a Magic Queue was last started from, its song going on playing. */
const startedFromPlaying = makeExternalStore<number | null>(null);

/** The songs [session] leaves out now: the owner's dislikes, and those of the account it follows. */
const sessionDislikedNow = (session: MagicSession) =>
  magicSessionDisliked(session, dislikedSongsNow(), sessionOrbitLibraryId(session));

/** The Magic Queue session [state] is, if it's one. */
const activeMagicSession = (state: QueueState = queueState.get()): MagicSession | null => {
  const session = magicSession.get();
  return session !== null && isMagicQueue(session, state) ? session : null;
};

const labelNow = (): string | null => {
  const session = activeMagicSession();
  return session === null ? null : magicQueueLabel(session, currentLocalisation().strings);
};

const subscribeLabel = subscribeAll(queueState, magicSession);

/**
 * "Magic Queue · from <seed>" while the queue is a Magic Queue ("Related ·
 * from <song>" over one a Search tap or a song link began), else null;
 * re-renders on change.
 */
export const useMagicQueueLabel = (): string | null => {
  useLocalisation();
  return useSyncExternalStore(subscribeLabel, labelNow);
};

/**
 * The id of the session a batch is being picked for, from the moment it's
 * wanted until it's added, fails, times out or turns out not to be wanted;
 * null while none is.
 */
const picking = makeExternalStore<MagicSession["id"] | null>(null);

const queueLengths = makeQueueLengths();

/**
 * A queue song's length, as far as it's known, for how early the Magic Queue
 * asks for its next batch (Core's `MAGIC_ASK_AHEAD`): from its queue track,
 * else as `queueLengths` read it. A streamed song can't play with YT Music off.
 */
const songLength: MagicSongLength = (trackId) => {
  if (!ytMusicEnabled() && streamedTrackId(trackId)) return "cantPlay";
  const tracks = queueTracks.get();
  const known = tracks.get(trackId)?.durationMs;
  return known != null && known > 0 ? known : queueLengths.of(trackId, tracks);
};
const failedBatch = makeExternalStore<MagicSession["id"] | null>(null);

// A continuation can switch to files while the first batch is being ranked or committed.
const continuationCanStream = (session: MagicSession) =>
  !session.continuation || (ytMusicEnabled() && online());

const openingAllowed = (session: MagicSession, state: QueueState) =>
  !state.upNextCleared && (session.continuation ? state.repeat === "off" : !state.shuffle);

const openingStopped = (session: MagicSession) =>
  Effect.callback<{ kind: "dropped" }>((resume) => {
    const check = () => {
      const state = queueState.get();
      if (activeMagicSession(state)?.id !== session.id || !openingAllowed(session, state))
        resume(Effect.succeed({ kind: "dropped" }));
    };
    const stop = subscribeLabel(check);
    check();
    return Effect.sync(stop);
  });

const openingUrgent = Effect.callback<void>((resume) => {
  const check = () => {
    const state = queueState.get();
    const pos = positionState.get();
    if (
      (activeMagicSession(state)?.batches === 1 && openingNeedsRefill(state)) ||
      (state.index === state.entries.length - 1 &&
        pos.item?.id === state.entries[state.index]?.key &&
        (playbackState.get().status === "ended" ||
          (pos.durationMs !== null && pos.durationMs - pos.positionMs <= 12_000)))
    )
      resume(Effect.void);
  };
  const stop = subscribeAll(positionState, playbackState, queueState)(check);
  check();
  return Effect.sync(stop);
});

/** The id of the session whose last pick found no songs (`magicBatchEmpty`, `magicPickDue`); null while none has. */
const emptyBatch = makeExternalStore<MagicSession["id"] | null>(null);
const retryBatch = makeExternalStore(0);

/** Try Again only asks the active Magic Queue for its missing batch, after a failed or an empty pick. */
export const retryMagicBatch = (): void => {
  emptyBatch.set(null);
  retryBatch.update((attempt) => attempt + 1);
};

const batchFailedNow = (): boolean =>
  magicBatchFailed(activeMagicSession(), failedBatch.get(), queueState.get(), songLength);
const subscribeBatchFailed = subscribeAll(queueState, magicSession, failedBatch);

export const useMagicBatchFailed = (): boolean =>
  useSyncExternalStore(subscribeBatchFailed, batchFailedNow);

const emptySeedNow = (): string | null => {
  const session = activeMagicSession();
  return magicBatchEmpty(session, emptyBatch.get(), queueState.get(), songLength)
    ? (session?.seed.title ?? null)
    : null;
};
const subscribeBatchEmpty = subscribeAll(queueState, magicSession, emptyBatch);

/**
 * The seed's title while Up Next says the Magic Queue under way found no
 * songs (`magicBatchEmpty`), else null. Re-renders on change.
 */
export const useMagicBatchEmptySeed = (): string | null =>
  useSyncExternalStore(subscribeBatchEmpty, emptySeedNow);

const batchLoadingNow = (): boolean =>
  magicBatchLoading(activeMagicSession(), picking.get(), queueState.get(), songLength);

const subscribeBatchLoading = subscribeAll(queueState, magicSession, picking);

/**
 * Whether the Magic Queue under way is picking its next batch, which Up Next
 * still waits for (`magicBatchLoading`): false once the batch lands, the
 * picking ends, or something else plays. Re-renders on change.
 */
export const useMagicBatchLoading = (): boolean =>
  useSyncExternalStore(subscribeBatchLoading, batchLoadingNow);

const footnoteNow = (): boolean =>
  magicQueueFootnote(
    activeMagicSession(),
    { picking: picking.get(), failed: failedBatch.get(), empty: emptyBatch.get() },
    queueState.get(),
    songLength,
  );
const subscribeFootnote = subscribeAll(queueState, magicSession, picking, failedBatch, emptyBatch);

/**
 * Whether the footnote sits under Up Next's last song: the Magic Queue under
 * way has its songs loaded and more can come (`magicQueueFootnote`). Hidden
 * while a batch loads, fails or finds nothing. Re-renders on change.
 */
export const useMagicQueueFootnote = (): boolean =>
  useSyncExternalStore(subscribeFootnote, footnoteNow);

const libraryOnlyNow = (): boolean =>
  magicQueueLibraryOnlyLine(activeMagicSession(), ytMusicEnabled());
const subscribeLibraryOnly = subscribeAll(queueState, magicSession, {
  subscribe: subscribeYtMusicEnabled,
});

/**
 * Whether Up Next says only Library songs play: a Magic Queue that follows
 * another account's orbit, with YT Music off (`magicQueueLibraryOnlyLine`).
 * Re-renders on change.
 */
export const useMagicQueueLibraryOnly = (): boolean =>
  useSyncExternalStore(subscribeLibraryOnly, libraryOnlyNow);

/** When the current batch first became wanted, including starting the seed's queue. */
let batchStart: { readonly id: string; readonly at: number; readonly first: boolean } | null = null;

/** How many of the seed songs' video ids a session keeps: its song radio reads the first. */
const SEED_VIDEO_IDS = 5;

/** Whether the player has started [state]'s current entry, including after restoration. */
const playingCurrentEntry = (state: QueueState): boolean => {
  const playback = playbackState.get();
  return playback.isPlaying && playback.item?.id === state.entries[state.index]?.key;
};

/**
 * What tells how much of [state] is left to play, against the Buffer: the
 * lengths of the songs after the one playing.
 */
const timeAhead = (): QueueTimeAhead => {
  const tracks = queueTracks.get();
  return {
    bufferMs: currentStreamBufferMs(),
    durationMs: (trackId) => queueLengths.of(trackId, tracks),
  };
};

/** The seed [state] continues from now, if it is due to (Core's `queueContinuation`). */
const continuationSeedNow = (state: QueueState) =>
  playingCurrentEntry(state)
    ? queueContinuation(state, {
        enabled: continueQueueOn(),
        ahead: timeAhead(),
        filling: fillingPlay.get(),
      })
    : null;

/** How a session starts, beyond its seed (Core's `MagicSession`). */
export interface MagicStart {
  /** Where it's started from, which the app log says of each of its plays (`magicPlayLog`). */
  readonly startedFrom: MagicStartedFrom;
  /** It keeps to its seed's genres, whatever Discover's sliders say. */
  readonly faithful?: boolean;
  /** A plain play of the song began it (a Search tap, a song link): Up Next says Related. */
  readonly plainPlay?: boolean;
  /** Whose taste it follows (an orbit's account, `startOrbitMagicQueue`); none for the owner's own. */
  readonly tasteMembers?: readonly MagicTasteMember[];
  /** The songs to start with, by queue track id: the first that's among the seed's plays (a Jam's). */
  readonly first?: readonly string[];
  /** The ranking choices it keeps (DJ's Adjust, for a Jam: `startJamMagicQueue`). */
  readonly dj?: DjSettings;
  /** A list seed's songs' taste members, by queue track id (a Jam's: `MagicSeedSong.members`). */
  readonly seedMembers?: ReadonlyMap<string, readonly string[]>;
  /** DJ closed while it was read: nothing starts, and the queue is left alone. */
  readonly closed?: AbortSignal;
  /**
   * Where the first song starts, in ms (a lyric line found in Search): the
   * player loads it there, so nothing of its start is heard (the play's
   * `startPositionMs`). Omitted, it starts at its start.
   */
  readonly startPositionMs?: number;
}

/**
 * Starts a Magic Queue from [seed], whose songs are [seedSongs] (the song
 * itself for a song seed) and, for a playlist, its [streamedSongs]: it
 * replaces the queue (with Undo, as any play does) with the seed's first
 * Library song; the first 9 recommendations follow as the session's first
 * batch, at once when the radios it reads were saved, else once they were
 * read. Recommendations follow the song's radio for a song, the artist's for
 * an artist, and for an album or a playlist the radios of a few of its songs,
 * streamed ones included, drawn again each batch by their counted plays
 * (`magicBatchRadios`), streamed plays included; known genres only rank them.
 * YouTube Music's share of a batch starts at Discover's New music level
 * (`discoverLevel`), from Home or any long-press menu. Whether the queue
 * started comes back.
 */
export const startMagicQueue = (
  seed: MagicSeed,
  seedSongs: readonly SongRow[],
  streamedSongs: readonly YtSong[],
  continuation: QueueState | undefined,
  {
    startedFrom,
    faithful = false,
    plainPlay = false,
    tasteMembers,
    first: firstWanted,
    dj,
    seedMembers,
    closed,
    startPositionMs,
  }: MagicStart,
) =>
  Effect.gen(function* () {
    // Another account's orbit plays from the Library alone with YT Music off.
    const followsAccounts = magicSessionAccounts({ tasteMembers }).length > 0;
    if (continuation === undefined && !ytMusicEnabled() && !followsAccounts) return false;
    const startedAt = Date.now();
    const store = yield* LibraryStore;
    const files = seedSongs.filter(songHasFile);
    const playable = yield* store
      .withBesideGenres(files)
      .pipe(Effect.orElseSucceed((): typeof files => files));
    // A list seed's songs are radio seeds, with or without a file.
    const list = seed.kind === "album" || seed.kind === "playlist" || seed.kind === "list";
    const radioSongs = list ? seedSongs : playable;
    const artists = yield* store.artistsByIds([
      ...new Set(radioSongs.flatMap((song) => song.artistIds)),
    ]);
    // A seed whose artists YouTube Music doesn't know grows from its own song radio (`seedVideoIds`).
    const videoIds = yield* store
      .videoIds(radioSongs.map((song) => song.id))
      .pipe(Effect.orElseSucceed((): ReadonlyMap<number, string> => new Map()));
    const streamed = streamedSongs;
    const plays = list
      ? yield* store
          .songCountedPlays([
            ...seedSongs.map((song) => String(song.id)),
            ...streamed.map((song) => ytTrackId(song.videoId)),
          ])
          .pipe(Effect.orElseSucceed((): ReadonlyMap<string, number> => new Map()))
      : new Map<string, number>();
    const names = new Map(artists.map((artist) => [artist.id, artist.name]));
    const listSeedSongs = (): MagicSeedSong[] =>
      withSeedMembers(
        magicListSeedSongs(
          [
            ...seedSongs.map((song) => ({
              source: "library" as const,
              track: {
                id: song.id,
                title: song.title,
                artists: song.artistIds.flatMap((id) => names.get(id) ?? []),
                durationMs: song.durationMs,
                ...(videoIds.get(song.id) === undefined ? {} : { videoId: videoIds.get(song.id)! }),
              },
            })),
            ...streamed.map((song) => ({ source: "stream" as const, song })),
          ],
          plays,
        ),
        seedMembers,
      );
    const current =
      continuation === undefined ? undefined : continuation.entries[continuation.index];
    const currentTrack = current === undefined ? undefined : queueTracks.get().get(current.trackId);
    // An orbit's streamed songs can play first: its owner may have none of them in the Library.
    const streamedFirst =
      !followsAccounts || !ytMusicEnabled()
        ? []
        : streamed.map((song) =>
            magicYtSong({ trackId: ytTrackId(song.videoId), artists: song.artists }, () => null),
          );
    const candidates =
      currentTrack === undefined
        ? [...playable.map(magicLibrarySongs(artists)), ...streamedFirst]
        : [
            magicYtSong(
              { trackId: currentTrack.id, artists: currentTrack.artists ?? [currentTrack.artist] },
              () => null,
            ),
          ];
    const started = startSession(seed, candidates, {
      id: String(Date.now()),
      random: Math.random,
      startedFrom,
      radio: {
        artists: [
          ...playable.flatMap((song) => song.artistIds.flatMap((id) => names.get(id) ?? [])),
          ...streamed.flatMap((song) => song.artists),
        ],
        ...(list
          ? { songs: listSeedSongs() }
          : playable[0] === undefined
            ? streamed[0] === undefined
              ? {}
              : {
                  song: {
                    id: `song:${seed.id}`,
                    title: seed.title,
                    artists: streamed[0].artists,
                    durationMs: streamed[0].durationMs,
                    videoId: streamed[0].videoId,
                  },
                }
            : {
                song: {
                  id: seed.kind === "artist" ? `artist:${seed.id}` : `song:${seed.id}`,
                  title: seed.kind === "track" ? seed.title : playable[0].title,
                  artists:
                    seed.kind === "artist"
                      ? [seed.title]
                      : playable[0].artistIds.flatMap((id) => names.get(id) ?? []),
                  durationMs: playable[0].durationMs,
                  ...(videoIds.get(playable[0].id) === undefined
                    ? {}
                    : { videoId: videoIds.get(playable[0].id)! }),
                  ...(seed.kind === "artist" ? { kind: "artist" as const } : {}),
                },
              }),
        profile: genreProfile(playable),
        videoIds: [
          ...playable.flatMap((song) => videoIds.get(song.id) ?? []),
          ...streamed.map((song) => song.videoId),
        ].slice(0, SEED_VIDEO_IDS),
      },
      ytShare: magicQueueShare(discoverLevel.get()),
      faithful: faithful || continuation !== undefined,
      plainPlay,
      // A Jam's artists are its members' top ones, the owner's from their live taste.
      ...(tasteMembers === undefined ? {} : { tasteMembers, ownTaste: latestTasteProfile() }),
      ...(firstWanted === undefined ? {} : { first: firstWanted }),
      ...(dj === undefined ? {} : { dj }),
    });
    // DJ closed while it was read (a Jam's Play): the queue is left alone.
    if (started === null || aborted(closed)) return false;
    if (continuation !== undefined) {
      // Reads can finish after a skip, Repeat, a timer or a new Play. None adopts a stale session.
      if (queueState.get() !== continuation || continuationSeedNow(continuation) === null)
        return false;
      const session = continueMagicQueue(started.session, continuation);
      const queue = yield* Queue;
      yield* queue.dispatch({
        type: "continueMagicQueue",
        sessionId: session.id,
        from: continuation,
      });
      if (queueState.get().context?.id !== session.id) return false;
      startingLibrary = { songs: playable, artists };
      batchStart = { id: session.id, at: startedAt, first: true };
      failedBatch.set(null);
      emptyBatch.set(null);
      saveMagicSession(session);
      return true;
    }
    const first = playable.find((song) => String(song.id) === started.first);
    const firstStreamed =
      first === undefined
        ? streamed.find((song) => ytTrackId(song.videoId) === started.first)
        : undefined;
    if (first === undefined && firstStreamed === undefined) return false;
    const track = first === undefined ? yield* ytQueueTrack(firstStreamed!) : toQueueTrack(first);
    if (aborted(closed)) return false;
    startingLibrary = { songs: playable, artists };
    yield* begin(started.session, startedAt, track, startPositionMs);
    if (firstStreamed !== undefined) yield* cacheYtCoversInBackground([firstStreamed]);
    return true;
  }).pipe(namedWork("Magic Queue start"));

/** Whether [signal] aborted by now: read again after each wait. */
const aborted = (signal: AbortSignal | undefined): boolean => signal?.aborted === true;

/** [songs], each with its taste members in [members] (by queue track id), when it has any. */
const withSeedMembers = (
  songs: readonly MagicSeedSong[],
  members: ReadonlyMap<string, readonly string[]> | undefined,
): MagicSeedSong[] =>
  songs.map((song) => {
    const of = members?.get(song.id.slice("song:".length));
    return of === undefined || of.length === 0 ? song : { ...song, members: of };
  });

/**
 * Starts a Magic Queue from a streamed YT Music [song] (its long-press menu
 * in Search, a YT Music list, a Discover mix or the queue): as a Library
 * song's does, it replaces the queue (with Undo) with the song, and the
 * first 9 recommendations follow from its radio, even when [libraryTrack]
 * supplies the audio (Core's
 * `startStreamedMagicQueue`).
 */
export const startStreamedMagicQueue = (
  song: YtSong,
  { startedFrom, faithful = false, plainPlay = false, tasteMembers, startPositionMs }: MagicStart,
  libraryTrack?: SongRow,
) =>
  Effect.gen(function* () {
    if (!ytMusicEnabled()) return;
    const startedAt = Date.now();
    const { session } = startStreamedSession(song, {
      id: String(Date.now()),
      startedFrom,
      ytShare: magicQueueShare(discoverLevel.get()),
      faithful,
      plainPlay,
      ...(tasteMembers === undefined ? {} : { tasteMembers }),
      ...(libraryTrack?.path === null || libraryTrack === undefined
        ? {}
        : { firstTrackId: String(libraryTrack.id) }),
    });
    // Nothing of the Library was read for it: the first pick waits for the snapshot's.
    startingLibrary = { songs: [], artists: [] };
    const track =
      libraryTrack !== undefined && songHasFile(libraryTrack)
        ? toQueueTrack(libraryTrack)
        : yield* ytQueueTrack(song);
    yield* begin(session, startedAt, track, startPositionMs);
    yield* cacheYtCoversInBackground(track.thumbPath === null ? [song] : []);
  }).pipe(namedWork("Magic Queue start"));

/**
 * Plays [session]'s first song, [track], as its queue, with the first batch
 * on its way from the first frame; the taste profile warms meanwhile.
 * [startPositionMs] is where the song starts (`MagicStart.startPositionMs`).
 */
const begin = (
  session: MagicSession,
  startedAt: number,
  track: QueueTrack,
  startPositionMs?: number,
) =>
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    // Warm future picks without joining their derivation to this first batch.
    yield* Effect.forkDetach(
      recommendationSnapshot.get.pipe(
        Effect.flatMap(({ library }) => tasteProfileForRecommendation(library)),
        Effect.provideService(LibraryStore, store),
        Effect.ignore,
      ),
    );
    batchStart = { id: session.id, at: startedAt, first: true };
    saveMagicSession(session);
    // The first batch is on its way as the seed starts: Up Next shows it loading from the first frame.
    picking.set(session.id);
    failedBatch.set(null);
    emptyBatch.set(null);
    const queue = yield* Queue;
    const state = queueState.get();
    const currentTrackId = state.entries[state.index]?.trackId ?? null;
    const currentTrack =
      currentTrackId === null ? undefined : queueTracks.get().get(currentTrackId);
    const seedRecording = session.radioSeed;
    const keepCurrent =
      session.seed.kind === "track" &&
      currentTrack !== undefined &&
      magicQueueKeepsPlayingSong(
        {
          trackId: session.seed.id,
          videoId: seedRecording?.videoId ?? track.ytSong?.videoId,
          // A session without a radio seed (no radio was read) is matched by its own track.
          recording:
            seedRecording === undefined
              ? {
                  title: track.title,
                  artists: track.ytSong?.artists ?? [track.artist],
                  durationMs: track.durationMs ?? 0,
                }
              : {
                  title: seedRecording.title,
                  artists: seedRecording.artists,
                  durationMs: seedRecording.durationMs ?? 0,
                },
        },
        {
          trackId: currentTrack.id,
          videoId: currentTrack.ytSong?.videoId,
          recording: {
            title: currentTrack.title,
            artists: currentTrack.ytSong?.artists ?? [currentTrack.artist],
            durationMs: currentTrack.durationMs ?? 0,
          },
        },
      );
    yield* queue.dispatch(
      {
        type: "play",
        trackIds: [track.id],
        startIndex: 0,
        context: { kind: MAGIC_QUEUE_CONTEXT, id: session.id },
        shuffle: false,
        ...(keepCurrent ? { keepCurrentAndReplaceUpNext: { trackId: currentTrack.id } } : {}),
        startPositionMs,
      },
      [track],
    );
    // The song playing goes on as the same play, under the queue it came from: no start tells it.
    if (keepCurrent) startedFromPlaying.set(playTracker.get().play?.startedAt ?? null);
    if (captureEnabled && isOrdinaryCaptureSession(session)) {
      void captureQueue({
        ...captureTrail(queueState.get(), () => undefined),
        phase: "firstPlay",
        sessionId: session.id,
        capturedAt: Date.now(),
        elapsedMs: Date.now() - startedAt,
        seed: { id: session.seed.id, title: session.seed.title, artists: session.radioArtists },
        session,
        settings: { ...magicSessionSliders(session, discoverSliders.get()) },
        candidates: [],
        accepted: [track.id],
      });
    }
    if (session.seed.kind === "dj")
      appLog("info", "WaveTiming", `DJ first song: ${Date.now() - startedAt}ms`);
  });

/** A picked batch's songs as queue tracks, in its order: [library]'s files and the batch's own streams. */
const batchQueueTracks = (
  batch: ReturnType<typeof completeMagicRadioBatch>,
  library: readonly SongRow[],
): QueueTrack[] => {
  // Only the batch's own songs become tracks: the Library may hold thousands (#1448).
  const wanted = new Set(batch.trackIds);
  const tracks = new Map<string, QueueTrack>();
  for (const song of library)
    if (wanted.has(String(song.id)) && songHasFile(song))
      tracks.set(String(song.id), toQueueTrack(song));
  // The batch's own songs, so a stream that only the Close fill ranked has its track too.
  for (const candidate of batch.songs)
    if (candidate.source === "stream" && candidate.song !== null)
      tracks.set(candidate.trackId, toYtQueueTrack(candidate.song, null));
  return batch.trackIds.flatMap((id) => tracks.get(id) ?? []);
};

/** A picked batch's streamed songs, whose covers are cached once it's queued. */
const batchStreams = (batch: ReturnType<typeof completeMagicRadioBatch>): YtSong[] =>
  batch.songs.flatMap((candidate) =>
    candidate.source === "stream" && candidate.song !== null ? [candidate.song] : [],
  );

/**
 * How Done in DJ ended: the queue is playing, the seed's radios gave no song
 * to play, or none of them could be read.
 */
export type DjStart = "started" | "empty" | "failed";

/**
 * Starts a Magic Queue from a DJ seed, the selected [tiles] (Core's
 * `startDjQueue`). A playable Library song by a selected artist starts at
 * once; otherwise the first answered radio starts it while the other
 * selected radios keep loading. The remaining nine songs join that
 * first song through the regular Magic Queue batch picker. It ranks with
 * [settings], DJ's own choices from Adjust, not Discover's sliders, and its
 * Artist variety limits each batch (`magicQueueYtCandidates`). Its radios
 * share one deadline from the tap (`MAGIC_RADIO_DEADLINE_MS`). The Library, catalog, graph and taste profile
 * are the last ones derived. Closing DJ before a first song starts cancels
 * the queue change.
 */
export const startDjMagicQueue = (
  tiles: readonly DjTile[],
  settings: DjSettings,
  closed?: AbortSignal,
) =>
  Effect.gen(function* () {
    if (!ytMusicEnabled()) return "failed" satisfies DjStart;
    const startedAt = Date.now();
    const deadlineAt = startedAt + MAGIC_RADIO_DEADLINE_MS;
    const latest = recommendationSnapshot.peek();
    const library = latest.library ?? { songs: [], artists: [] };
    // A playable Library match starts the DJ session before any radio read.
    const started = startDjSession(tiles, {
      id: String(startedAt),
      played: latest.library?.topArtists ?? [],
      settings,
    });
    if (started === null) return "empty" satisfies DjStart;
    const drawnLibrary = magicBatchRadios(started, Math.random);
    const artistNames = new Map(library.artists.map((artist) => [artist.id, artist.name]));
    const playableLibrary = library.songs
      .filter((song): song is SongRow & { readonly path: string } => song.path !== null)
      .map((song) => ({
        ...song,
        artistNames: song.artistIds.flatMap((id) => {
          const name = artistNames.get(id);
          return name === undefined ? [] : [name];
        }),
      }));
    const matchingLibrary = djLibraryCandidates(tiles, playableLibrary);
    const rankedLibrary = yield* magicQueueDjLibraryRanking(
      drawnLibrary.session,
      matchingLibrary,
      { songs: library.songs, artists: library.artists },
      {
        catalog: latest.catalog ?? [],
        graph: latest.graph,
        taste: latestTasteProfile(),
        profileOf: magicProfileOf(library),
        sliders: magicSessionSliders(drawnLibrary.session, discoverSliders.get()),
      },
    );
    // A mood's unknown songs only fill what its matched ones can't, so a known match leads.
    const initialLibraryBatch = completeMagicRadioBatch(
      drawnLibrary.session,
      rankedLibrary.matched,
      [],
      () => ({ seed: rankedLibrary.unknown, liked: [] }),
    );
    const initialLibraryOrder = new Map(
      initialLibraryBatch.trackIds.map((trackId, index) => [trackId, index] as const),
    );
    const firstLibrarySong = djFirstLibrarySong(
      tiles,
      matchingLibrary.filter((song) => initialLibraryOrder.has(String(song.id))),
      {
        excluded: dislikedSongsNow(),
        scoreOf: (song) => -(initialLibraryOrder.get(String(song.id)) ?? Number.POSITIVE_INFINITY),
      },
    );
    if (closed?.aborted) return "failed" satisfies DjStart;
    if (firstLibrarySong !== null) {
      const session = {
        ...magicDjFirstSong(drawnLibrary.session, firstLibrarySong.artistNames),
        used: [String(firstLibrarySong.id)],
      };
      startingLibrary = { songs: library.songs.filter(songHasFile), artists: library.artists };
      const start = djStartWhileOpen(closed, () =>
        begin(
          session,
          startedAt,
          toQueueTrack({ ...firstLibrarySong, path: firstLibrarySong.path! }),
        ),
      );
      if (start === null) return "failed" satisfies DjStart;
      yield* start;
      return "started" satisfies DjStart;
    }
    const drawn = drawnLibrary;
    pendingDjFirstBatch = drawn.session.id;
    const firstRadioSong = yield* magicQueueFirstRadioSong(drawn.session, drawn.seeds, deadlineAt, {
      graph: latest.graph,
      profileOf: magicProfileOf(library),
      onSettled: () => finishDjFirstBatch(drawn.session.id),
    });
    if (firstRadioSong !== null) {
      const firstId = ytTrackId(firstRadioSong.videoId);
      startingLibrary = { songs: library.songs.filter(songHasFile), artists: library.artists };
      const start = djStartWhileOpen(closed, () =>
        begin(
          { ...magicDjFirstSong(drawn.session, firstRadioSong.artists), used: [firstId] },
          startedAt,
          toYtQueueTrack(firstRadioSong, null),
        ),
      );
      if (start === null) {
        finishDjFirstBatch(drawn.session.id);
        return "failed" satisfies DjStart;
      }
      yield* start;
      yield* cacheYtCoversInBackground([firstRadioSong]);
      return "started" satisfies DjStart;
    }
    pendingDjFirstBatch = null;
    const yt = yield* magicQueueYtCandidates(drawn.session, drawn.seeds, library, {
      catalog: latest.catalog ?? [],
      graph: latest.graph,
      taste: latestTasteProfile(),
      sliders: magicSessionSliders(drawn.session, discoverSliders.get()),
      profileOf: magicProfileOf(library),
      deadlineAt,
    });
    yield* freeTurnEffect;
    const batch = completeMagicRadioBatch(
      drawn.session,
      yt.candidates,
      yt.likedCandidates,
      yt.fallback,
    );
    yield* freeTurnEffect;
    const songs = batchQueueTracks(batch, library.songs);
    appLog(
      "info",
      "WaveTiming",
      magicBatchLine({
        first: true,
        ms: Date.now() - startedAt,
        outcome:
          songs.length > 0
            ? { kind: "appended", songs: songs.length }
            : { kind: "failed", reason: yt.refilled === null ? "no radio read" : "no songs" },
      }),
    );
    if (songs.length === 0) return (yt.refilled === null ? "failed" : "empty") satisfies DjStart;
    if (closed?.aborted) return "failed" satisfies DjStart;
    startingLibrary = { songs: library.songs.filter(songHasFile), artists: library.artists };
    saveMagicSession(magicOpenedBy(batch.session, songs[0]!.id));
    failedBatch.set(null);
    emptyBatch.set(null);
    const queue = yield* Queue;
    yield* queue.dispatch(
      {
        type: "play",
        trackIds: songs.map((song) => song.id),
        startIndex: 0,
        context: { kind: MAGIC_QUEUE_CONTEXT, id: batch.session.id },
        shuffle: false,
      },
      songs,
    );
    appLog("info", "WaveTiming", `DJ first song: ${Date.now() - startedAt}ms`);
    fork(logMagicGenres(yt.rankings, batch.trackIds));
    yield* cacheYtCoversInBackground(batchStreams(batch));
    return "started" satisfies DjStart;
  }).pipe(namedWork("DJ batch"));

/**
 * Runs [effect] on its own; the Magic Queue is best effort and never disturbs
 * playback. Its turns are logged as [name] unless the work names itself (#1437).
 */
const fork = (
  effect: Effect.Effect<void, unknown, BackgroundWorkName>,
  name = "Magic Queue",
): void => {
  Effect.runFork(Effect.ignore(effect).pipe(namedWork(name)));
};

/**
 * The signals that ask an empty pick again (`magicPickDue`): a play's end or a
 * skip just moves through the queue, which the same inputs would answer alike.
 */
const ASKS_AGAIN: ReadonlySet<MagicSignalKind> = new Set(["favorite", "download", "added"]);

/**
 * Bumped by each ask for a batch again (a signal of `ASKS_AGAIN`, a slider
 * move): an empty pick under way meanwhile doesn't mark its session, it picks again.
 */
let asked = 0;
/** Holds the first DJ pick until its startup reads have settled. */
let pendingDjFirstBatch: string | null = null;

/** Releases [sessionId]'s queued batch after its startup reads finish. */
const finishDjFirstBatch = (sessionId: string): void => {
  if (pendingDjFirstBatch !== sessionId) return;
  pendingDjFirstBatch = null;
  const activeId = activeMagicSession()?.id ?? null;
  if (djBatchReadMayResume(sessionId, activeId)) retryMagicBatch();
};

/**
 * Follows the queue for the Magic Queue under way: plays ending (Next
 * within 30 s, a song played through), stars, songs lined up by hand and
 * recommendations removed teach it; once Up Next holds no recommendation,
 * the next batch joins the end of the queue.
 */
export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    const queue = yield* Queue;
    const ytMusic = yield* YtMusic;
    const player = yield* Player;
    let warmed = recommendationSnapshot.peek();
    const warmInputs = oneAtATime(
      Effect.gen(function* () {
        const library = yield* recommendationSnapshot.library;
        if (library !== warmed.library) {
          warmed = { ...warmed, library };
          if (activeMagicSession()?.continuation) askAgain();
        }
        yield* tasteProfileForRecommendation(library);
        const snapshot = yield* recommendationSnapshot.get;
        if (snapshot.graph !== warmed.graph) {
          warmed = { ...warmed, graph: snapshot.graph };
          if (activeMagicSession()?.continuation) askAgain();
        }
      }).pipe(Effect.provideService(LibraryStore, store)),
    );

    const pendingSignals = new Set<Promise<void>>();
    const waitForSignals = () => Effect.promise(() => Promise.all(pendingSignals));

    /** Teaches the session that was active when the owner acted. */
    const learn = (
      sessionId: string,
      kind: MagicSignalKind,
      trackIds: readonly string[],
      play: number | null,
    ) =>
      Effect.gen(function* () {
        if (activeMagicSession() === null) return;
        const signals = yield* magicSignalsOf(kind, trackIds).pipe(
          Effect.provideService(LibraryStore, store),
        );
        const session = activeMagicSession();
        if (session?.id !== sessionId || signals.length === 0) return;
        const of = play === null ? {} : { play };
        saveMagicSession(
          signals.reduce((learned, signal) => magicSignal(learned, { ...signal, ...of }), session),
        );
      });

    /** Learns [kind] about [trackIds] for the next available ranking; [play]: the play that taught it. */
    const teach = (
      kind: MagicSignalKind,
      trackIds: readonly string[],
      play: number | null = null,
    ): void => {
      const session = activeMagicSession();
      if (trackIds.length === 0 || session === null) return;
      const learned = Effect.runPromise(
        learn(session.id, kind, trackIds, play).pipe(
          Effect.catchCause(() => Effect.void),
          namedWork("Magic Queue signals"),
        ),
      );
      pendingSignals.add(learned);
      void learned.finally(() => {
        pendingSignals.delete(learned);
        // A star, a download or a song lined up by hand may find songs an empty pick didn't.
        if (activeMagicSession()?.id === session.id && ASKS_AGAIN.has(kind)) askAgain();
      });
    };

    /** Takes back what removing [trackIds] taught, now that Undo put them back in Up Next. */
    const unteachRemoved = (sessionId: string, trackIds: readonly string[]): void => {
      if (trackIds.length === 0) return;
      // The removal's own signal may still be on its way.
      const undone = Promise.all(pendingSignals).then(() => {
        const session = activeMagicSession();
        if (session?.id !== sessionId) return;
        const without = magicRemovalUndone(session, trackIds);
        if (without !== session) saveMagicSession(without);
      });
      pendingSignals.add(undone);
      void undone.finally(() => pendingSignals.delete(undone));
    };

    /** Sets aside what the plays removed now taught the session, and counts the others' again. */
    const applyRemovals = Effect.gen(function* () {
      const asked = activeMagicSession();
      const plays = asked === null ? [] : magicSignalPlays(asked);
      if (plays.length === 0) return;
      const removed = yield* store.removedPlaysAmong(plays);
      const session = activeMagicSession();
      if (session === null || session.id !== asked?.id) return;
      const without = magicPlaysRemoved(session, new Set(removed));
      if (without !== session) saveMagicSession(without);
    });

    /**
     * Plays were removed or brought back, here or by the Wave account: the session follows, once
     * the signals on their way are learned, and the next batch waits for it.
     */
    const followRemovals = (): void => {
      if (activeMagicSession() === null) return;
      const followed = Promise.all(pendingSignals).then(() =>
        Effect.runPromise(
          applyRemovals.pipe(
            Effect.catchCause((cause) =>
              Effect.sync(() =>
                appLog(
                  "warn",
                  "MagicQueue",
                  `Removed plays not followed: ${String(Cause.squash(cause))}`,
                ),
              ),
            ),
            namedWork("Magic Queue signals"),
          ),
        ),
      );
      pendingSignals.add(followed);
      void followed.finally(() => pendingSignals.delete(followed));
    };

    /** The session whose batch is being completed and queued, past its radios' wait. */
    let completing: MagicSession["id"] | null = null;

    /**
     * Picks [wanted]'s next batch, weighing every signal so far, and adds it
     * while still wanted; gives how it ended, for the app log (`magicBatchLine`).
     */
    const pick = (
      wanted: MagicSession,
      opening: boolean,
      startedAt: number,
      appended: (count: number) => void,
    ) => {
      const requestsBefore = captureEnabled ? soundRequestCount() : 0;
      const captureStartedAt = captureEnabled ? Date.now() : 0;
      return Effect.gen(function* () {
        yield* waitForSignals();
        if (activeMagicSession()?.id !== wanted.id)
          return { kind: "dropped" } satisfies MagicBatchOutcome;
        // A cold snapshot may have finished while the batch waited for its turn.
        yield* freeTurnEffect;
        const latest = recommendationSnapshot.peek();
        const library = latest.library ?? startingLibrary;
        const catalog = latest.catalog ?? [];
        const graph = latest.graph;
        // A session that follows another account ranks with their taste, on this Library.
        yield* readSessionOrbitLibraries(wanted).pipe(Effect.provideService(LibraryStore, store));
        // A DJ session ranks with its own choices, whatever Discover's sliders say.
        const sliders = magicSessionSliders(wanted, discoverSliders.get());
        // This batch's radios, drawn once for it and saved before they're read.
        const live = activeMagicSession();
        const drawn = magicBatchRadios(live?.id === wanted.id ? live : wanted, Math.random);
        if (live?.id === wanted.id && drawn.session !== live) saveMagicSession(drawn.session);
        const sessionNow = () => {
          const current = activeMagicSession();
          return current?.id === wanted.id ? current : drawn.session;
        };
        // Read from the tap, so the network answers while the Library is weighed (#1584).
        const radio = yield* startMagicRadioRead(drawn.session, drawn.seeds, {
          sessionNow,
          opening,
        }).pipe(
          Effect.provideService(LibraryStore, store),
          Effect.provideService(YtMusic, ytMusic),
        );
        const { yt, ownTaste } = yield* Effect.gen(function* () {
          // Beside the radios' read: only a profile the owner's edits put out of date is waited for.
          const ownTaste = yield* tasteProfileForBatch(latest.library);
          const taste = magicSessionTaste(wanted, ownTaste, sessionOrbitLibraryId(wanted));
          // Built over the whole Library, so in slices too (#1448).
          const profileOf = yield* runSteps(magicProfileOfSteps(library), freeTurnEffect);
          const yt = yield* magicQueueYtCandidates(drawn.session, drawn.seeds, library, {
            catalog,
            graph,
            taste,
            sliders,
            profileOf,
            sessionNow,
            opening,
            radio,
          });
          return { yt, ownTaste };
        }).pipe(
          // A batch stopped before its plan leaves no continuation read waiting for one.
          Effect.ensuring(releaseMagicRadioRead(radio)),
          Effect.provideService(LibraryStore, store),
          Effect.provideService(YtMusic, ytMusic),
        );
        yield* waitForSignals();
        // The radios' answer is handled on a free turn: their network wait isn't a slice.
        yield* freeTurnEffect;
        const session = activeMagicSession();
        if (
          session?.id !== wanted.id ||
          (!opening && !wantsMagicBatch(session, queueState.get(), songLength))
        )
          return { kind: "dropped" } satisfies MagicBatchOutcome;
        const candidates = yt.candidates;
        const likedCandidates = yt.likedCandidates;
        const evidence = (() => {
          if (!captureEnabled || !isOrdinaryCaptureSession(session)) return;
          const state = queueState.get();
          const profiles = yt.transitionData;
          const tail = state.entries.at(-1)?.trackId;
          const track = tail ? queueTracks.get().get(tail) : undefined;
          const featureOf = (id: string) =>
            profiles ? mobileTransitionFeature(profiles, id) : undefined;
          return {
            ...captureTrail(state, featureOf),
            tailSearch:
              profiles && tail
                ? mobileTailSteps(tail, profiles, (id) =>
                    track
                      ? magicStreamedSong({ id, artists: track.artists ?? [track.artist] })
                      : undefined,
                  )
                : undefined,
            tailArtists: [],
            phase: session.batches === 0 ? "start" : "append",
            sessionId: session.id,
            seed: { id: session.seed.id, title: session.seed.title, artists: session.radioArtists },
            seedFeatures: featureOf(session.seed.id) ?? {},
            session,
            settings: {
              shuffle: state.shuffle,
              faithfulness: sliders.faithfulness,
              popularity: sliders.popularity,
            },
            candidates: captureCandidates(
              { seed: candidates, liked: likedCandidates },
              yt.fallback?.(),
              profiles,
            ),
          } as const;
        })();
        const record = (trackIds: readonly string[]) => {
          if (evidence && trackIds.length)
            void captureQueue({
              ...evidence,
              capturedAt: Date.now(),
              elapsedMs: Date.now() - captureStartedAt,
              soundRequests: soundRequestCount() - requestsBefore,
              accepted: trackIds,
            });
        };
        const empty = Effect.gen(function* () {
          return {
            kind: "empty",
            seedGenre: session.seedProfile !== null,
            step: sliderStepLabel(GENRE_FAITHFULNESS_STEPS, sliders.faithfulness),
            library: {
              weighed: (yield* runSteps(filterSteps(library.songs, songHasFile), freeTurnEffect))
                .length,
              admitted: candidates.filter((song) => song.source === "library").length,
            },
            yt: { ranked: yt.ranked, eligible: yt.eligible },
            refill: yt.refilled,
          } satisfies MagicBatchOutcome;
        });
        if (yt.opening) {
          const work = yt.opening;
          const showOpening = (phase: "search" | "refining") => {
            const status = magicOpeningStatus.get();
            if (status?.sessionId === session.id)
              magicOpeningStatus.set(updateOpening(status, phase, work.profile()));
          };
          showOpening("search");
          const seed = session.radioSeed;
          const knownStream = queueTracks.get().get(session.seed.id)?.ytSong;
          const stream =
            !session.continuation && seed?.videoId && streamedTrackId(session.seed.id)
              ? {
                  title: seed.title,
                  artists: seed.artists,
                  durationMs: seed.durationMs,
                  videoId: seed.videoId,
                  album: knownStream?.album ?? null,
                  albumId: knownStream?.albumId ?? null,
                  artworkUrl: knownStream?.artworkUrl ?? null,
                  explicit: knownStream?.explicit ?? false,
                }
              : null;
          const protectedKeys = new Set<string>();
          const protect = () => {
            const state = queueState.get();
            const now = state.entries[state.index];
            if (now) protectedKeys.add(now.key);
            const next = state.entries[state.index + 1];
            if (next) protectedKeys.add(next.key);
            const playing = playbackState.get().item;
            if (playing) protectedKeys.add(playing.id);
          };
          const stop = subscribeAll(queueState, playbackState)(protect);
          protect();
          let visible: string[] = [];
          const covers = new Set<string>();
          const result = yield* runMagicOpening({
            initial: { seed: candidates, liked: likedCandidates, fallback: yt.fallback },
            sessionId: session.id,
            stream,
            pool: work.pool,
            urgent: openingUrgent,
            classify: (options) =>
              store.classifyRadioGenres({
                ...radioGenreWork,
                ...options,
                enabled: () => radioGenreWork.enabled() && online() && ytMusicEnabled(),
              }),
            snapshot: () => {
              const state = queueState.get();
              const live = activeMagicSession(state);
              return live && openingAllowed(live, state)
                ? {
                    session: live,
                    state,
                    protectedKeys,
                    dislikes: dislikedSongsNow(),
                    canStream: continuationCanStream(live),
                  }
                : null;
            },
            rank: (live) =>
              Effect.andThen(
                waitForSignals(),
                work
                  .refresh(live, recommendationSnapshot.peek().library ?? undefined)
                  .pipe(Effect.provideService(LibraryStore, store)),
              ),
            select: (steps) => runSteps(steps, freeTurnEffect),
            publish: (update, current) =>
              Effect.gen(function* () {
                const tracks = batchQueueTracks(update.batch, work.songs());
                let applied = false;
                if (tracks.length !== update.batch.trackIds.length)
                  return yield* Effect.die("Missing opening track");
                yield* queue.dispatch(update.command, tracks, {
                  commitOpening: () => {
                    if (
                      activeMagicSession() !== current.session ||
                      dislikedSongsNow() !== current.dislikes ||
                      continuationCanStream(current.session) !== current.canStream ||
                      pendingSignals.size > 0
                    )
                      return false;
                    applied = true;
                    saveMagicSession(update.batch.session);
                    return true;
                  },
                });
                if (!applied) return false;
                visible = [...update.opening.visible.values()].map((s) => s.trackId);
                if (!session.continuation && !magicSessionOrbit(session)) showOpening("refining");
                const streams = batchStreams(update.batch).filter(
                  (song) => !covers.has(song.videoId),
                );
                for (const song of streams) covers.add(song.videoId);
                if (streams.length)
                  fork(
                    cacheYtCoversInBackground(streams).pipe(
                      Effect.provideService(YtMusic, ytMusic),
                      Effect.provideService(Player, player),
                    ),
                  );
                return true;
              }),
          }).pipe(Effect.ensuring(Effect.sync(stop)));
          if (result) {
            const { checked, total, requests, failed } = result.progress;
            appLog(
              "info",
              "MagicQueue",
              `Opening genres: firstMs=${result.firstAt - startedAt} first=${result.firstSongs} early=${Number(result.escaped)} completeMs=${Date.now() - startedAt} songs=${result.songs} checked=${checked} total=${total} requests=${requests} failed=${failed}`,
            );
            record(visible);
            fork(logMagicGenres(yt.rankings, visible));
            return { kind: "appended", songs: result.songs } satisfies MagicBatchOutcome;
          }
          if (activeMagicSession()?.id !== session.id || !openingAllowed(session, queueState.get()))
            return { kind: "dropped" } satisfies MagicBatchOutcome;
          return yield* empty;
        }
        // Completed in slices (#1448): the Close fill re-ranks every candidate. No stand-in
        // joins meanwhile, so the batch saves a session that holds every song queued.
        completing = session.id;
        const transitions = (state: QueueState) =>
          yt.transitionData
            ? mobileBatchTransitions(
                state.entries.at(-1)?.trackId,
                state.shuffle,
                sliders.faithfulness,
                yt.transitionData,
                (id) => {
                  const track = queueTracks.get().get(id);
                  return track
                    ? magicStreamedSong({ id, artists: track.artists ?? [track.artist] })
                    : undefined;
                },
                session.seed.kind === "track" ? session.seed.id : null,
              )
            : null;
        const batch = yield* runSteps(
          completeMagicRadioBatchSteps(
            session,
            candidates,
            likedCandidates,
            yt.fallback,
            // A Jam shares the batch's places among its members (`jamSharedBatchSteps`).
            magicSessionMemberTastes(
              session,
              latestTasteProfile() ?? ownTaste,
              sessionOrbitLibraryId(session),
            ),
            MAGIC_QUEUE_TRANSITIONS_EXPERIMENT ? () => transitions(queueState.get()) : undefined,
          ),
          freeTurnEffect,
        );
        if (
          activeMagicSession()?.id !== session.id ||
          (MAGIC_QUEUE_TRANSITIONS_EXPERIMENT && activeMagicSession() !== session)
        )
          return { kind: "dropped" } satisfies MagicBatchOutcome;
        if (batch.trackIds.length === 0) return yield* empty;
        saveMagicSession(batch.session);
        const songs = batchQueueTracks(batch, library.songs);
        const trackIds = songs.map((song) => song.id);
        yield* queue.dispatch({ type: "append", trackIds }, songs);
        record(trackIds);
        completing = null;
        appended(songs.length);
        // On its own: the next batch never waits for the count.
        fork(logMagicGenres(yt.rankings, trackIds));
        yield* cacheYtCoversInBackground(batchStreams(batch)).pipe(
          Effect.provideService(YtMusic, ytMusic),
          Effect.provideService(Player, player),
        );
        return { kind: "appended", songs: songs.length } satisfies MagicBatchOutcome;
      }).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            if (completing === wanted.id) completing = null;
          }),
        ),
        // Its radios' songs go into the catalog after it's queued, not before (#1581).
        whileBatchQueues,
        namedWork("Magic Queue batch"),
      );
    };

    /**
     * Picks a batch for the session under way if it wants one
     * (`wantsMagicBatch`); then whether to pick again (`magicPickEnded`):
     * another session took over while it was picked and wants its own.
     */
    const pickOnce = Effect.suspend(() => {
      const wanted = activeMagicSession();
      if (wanted?.id === pendingDjFirstBatch) return Effect.succeed(false);
      if (
        wanted === null ||
        !magicPickDue(wanted, emptyBatch.get(), queueState.get(), songLength)
      ) {
        // Marked as picked when the session started, and not wanted since.
        if (wanted !== null && picking.get() === wanted.id) picking.set(null);
        return Effect.succeed(false);
      }
      picking.set(wanted.id);
      failedBatch.set(null);
      let again = false;
      // Asked again while this pick ran: an empty outcome doesn't stand, it picks again.
      const askedBefore = asked;
      let askedMeanwhile = false;
      const timing =
        batchStart?.id === wanted.id
          ? batchStart
          : { id: wanted.id, at: Date.now(), first: wanted.used.length <= 1 };
      let logged = false;
      const log = (outcome: MagicBatchOutcome) => {
        if (logged) return;
        logged = true;
        if (batchStart === timing) batchStart = null;
        appLog(
          "info",
          "WaveTiming",
          magicBatchLine({ first: timing.first, ms: Date.now() - timing.at, outcome }),
        );
      };
      // Cold starts still warm immediately. With a usable snapshot, keep refresh
      // reads off the Library lanes until the batch has finished using them.
      const warmAfter = recommendationSnapshot.peek().library !== null;
      if (!warmAfter) fork(warmInputs, "Magic Queue inputs");
      const opening = opensWithGenres(
        wanted,
        queueState.get().shuffle,
        continuationCanStream(wanted),
      );
      if (opening) magicOpeningStatus.set(startOpening(wanted.id, wanted.seedProfile));
      const pickingBatch = pick(wanted, opening, timing.at, (songs) =>
        log({ kind: "appended", songs }),
      );
      return (opening ? Effect.raceFirst(pickingBatch, openingStopped(wanted)) : pickingBatch).pipe(
        Effect.tap((outcome) =>
          Effect.sync(() => {
            log(outcome);
            if (outcome.kind === "empty") {
              if (asked === askedBefore) emptyBatch.set(wanted.id);
              else askedMeanwhile = true;
            } else if (outcome.kind === "appended") emptyBatch.set(null);
          }),
        ),
        Effect.asVoid,
        Effect.catchCause((cause) =>
          Effect.sync(() => {
            log(
              Cause.hasInterruptsOnly(cause)
                ? { kind: "stopped" }
                : { kind: "failed", reason: String(Cause.squash(cause)) },
            );
            if (!Cause.hasInterruptsOnly(cause) && activeMagicSession()?.id === wanted.id)
              failedBatch.set(wanted.id);
          }),
        ),
        // However the picking ends: added, failed, timed out or no longer wanted.
        Effect.ensuring(
          Effect.sync(() => {
            // Interrupted from outside, past the catch above: its line still goes in.
            log({ kind: "stopped" });
            const ended = magicPickEnded(
              wanted.id,
              picking.get(),
              activeMagicSession(),
              queueState.get(),
              songLength,
            );
            if (magicOpeningStatus.get()?.sessionId === wanted.id) magicOpeningStatus.set(null);
            picking.set(ended.picking);
            if (warmAfter && activeMagicSession()?.id === wanted.id)
              fork(warmInputs, "Magic Queue inputs");
            const live = activeMagicSession();
            again =
              ended.again ||
              askedMeanwhile ||
              (opening &&
                live?.id === wanted.id &&
                (live.batches > 0 || (!live.continuation && queueState.get().shuffle)) &&
                magicPickDue(live, emptyBatch.get(), queueState.get(), songLength));
          }),
        ),
        Effect.map(() => again),
      );
    });

    /**
     * Adds the next batch once the session wants one. Asked for again while
     * it runs, it does nothing (`oneAtATime`), so no two batches are picked
     * at once; a session started meanwhile gets its batch once it's done.
     */
    const fill = oneAtATime(
      Effect.gen(function* () {
        let again = yield* pickOnce;
        while (again) again = yield* pickOnce;
      }),
    );

    /** Whether the session under way wants Library songs to stand in for its late batch now. */
    const standInDue = (session: MagicSession | null): session is MagicSession =>
      session !== null &&
      completing !== session.id &&
      magicStandInDue(session, queueState.get(), {
        picking: picking.get() === session.id,
        length: songLength,
      });

    /**
     * Queues a few Library songs while the batch is late and the queue's last
     * song plays (Core's `magicStandIn`), so the music doesn't stop without
     * network: songs that fit the mood and Artist variety, read from the phone
     * alone. The batch, once it lands, joins after them. Asked at every queue
     * change and whenever a pick ends; it does nothing while it runs.
     */
    const standIn = oneAtATime(
      Effect.gen(function* () {
        // A save or a queue change while the Library was read starts the pick over.
        for (let attempt = 0; attempt < 3; attempt++) {
          const session = activeMagicSession();
          if (!standInDue(session)) return;
          const state = queueState.get();
          yield* freeTurnEffect;
          const latest = recommendationSnapshot.peek();
          const library = latest.library ?? startingLibrary;
          const moods = magicSessionMoodsNow(session);
          const moodFeatures =
            moods.length === 0
              ? new Map()
              : yield* store.djLibraryMoodFeatures().pipe(Effect.orElseSucceed(() => new Map()));
          // The whole Library, so in slices (#1448).
          const playable = yield* runSteps(filterSteps(library.songs, songHasFile), freeTurnEffect);
          const mapLibrary = yield* runSteps(
            magicLibraryMapperSteps(library.artists),
            freeTurnEffect,
          );
          const songs = yield* runSteps(mapSteps(playable, mapLibrary), freeTurnEffect);
          yield* readSessionOrbitLibraries(session).pipe(
            Effect.provideService(LibraryStore, store),
          );
          const picked = yield* runSteps(
            magicStandInSteps(session, state, songs, {
              picking: picking.get() === session.id,
              length: songLength,
              moodFeatures,
              moods,
              disliked: sessionDislikedNow(session),
              graph: latest.graph,
              taste: sessionTasteNow(session),
            }),
            freeTurnEffect,
          );
          if (picked === null) return;
          if (activeMagicSession() !== session || queueState.get() !== state) continue;
          if (!standInDue(session)) return;
          const wanted = new Set(picked.trackIds);
          const rows = new Map<string, SongRow>();
          for (const song of playable)
            if (wanted.has(String(song.id))) rows.set(String(song.id), song);
          const tracks = picked.trackIds.flatMap((id) => {
            const row = rows.get(id);
            return row !== undefined && songHasFile(row) ? [toQueueTrack(row)] : [];
          });
          // One that starts as it's queued already needs its place, for the app log.
          saveMagicSession(magicStandInPlaced(session, picked.trackIds));
          yield* queue.dispatch({ type: "append", trackIds: picked.trackIds }, tracks);
          // Held once they're queued, onto the latest session: one saved meanwhile (a signal
          // learned) keeps what it learned.
          const held = magicSession.get();
          if (held?.id === session.id) saveMagicSession(magicStandInHeld(held, picked.trackIds));
          appLog(
            "info",
            "MagicQueue",
            `Library stand-in: ${tracks.length} songs while the batch is late (picking: ${picking.get() === session.id})`,
          );
          return;
        }
      }).pipe(
        Effect.catchCause((cause) =>
          Effect.sync(() => {
            appLog("warn", "MagicQueue", `Library stand-in failed: ${String(Cause.squash(cause))}`);
          }),
        ),
      ),
    );

    const continueOrdinaryQueue = oneAtATime(
      Effect.gen(function* () {
        for (;;) {
          const state = queueState.get();
          const seed = continuationSeedNow(state);
          if (seed === null) return;
          const input = yield* readQueueContinuationSeed(
            seed,
            store,
            queueTracks.get(),
            savedDiscoverMixForContinuation,
          );
          if (queueState.get() !== state) continue;
          if (input === null) return;
          yield* startMagicQueue(input.seed, input.songs, input.streamed, state, {
            startedFrom: "continue",
          }).pipe(
            Effect.provideService(LibraryStore, store),
            Effect.provideService(Queue, queue),
            Effect.provideService(YtMusic, ytMusic),
            Effect.provideService(Player, player),
          );
          if (queueState.get() === state || activeMagicSession() !== null) return;
        }
      }).pipe(
        Effect.catchCause((cause) =>
          Effect.sync(() => {
            appLog(
              "warn",
              "MagicQueue",
              `Queue continuation failed: ${String(Cause.squash(cause))}`,
            );
          }),
        ),
      ),
    );

    /**
     * Reads the lengths the decision still needs (Core's `queueLengthsToRead`):
     * a few Library songs at a time, only as far as the Buffer reaches, then
     * asks whether the queue continues now.
     */
    const readLengths = oneAtATime(
      Effect.gen(function* () {
        for (;;) {
          const state = queueState.get();
          if (activeMagicSession(state) !== null) return;
          const ids = queueLengths.missing(queueLengthsToRead(state, timeAhead()));
          if (ids.length === 0) return;
          queueLengths.learn(ids, yield* store.songsByIds(ids));
          fork(continueOrdinaryQueue);
        }
      }),
    );
    /**
     * Continues the ordinary queue playing if it is due (Core's
     * `queueContinuation`). Asked at whatever can change the answer: the queue
     * and the song playing, play and pause, the Buffer, the switch, the sleep
     * timer, a length just read. No timer waits for a moment within a song:
     * one set in JS doesn't fire with Wave in the background.
     */
    const followQueueEnd = (): void => {
      const state = queueState.get();
      if (activeMagicSession(state) !== null || !playingCurrentEntry(state)) return;
      fork(continueOrdinaryQueue);
      fork(readLengths);
    };

    /** Clears an empty pick's mark and asks for the batch again: a new signal or a slider move. */
    const askAgain = (): void => {
      asked += 1;
      if (emptyBatch.get() === null) return;
      emptyBatch.set(null);
      fork(fill);
    };

    /**
     * Takes the disliked songs out of the recommendations not yet played
     * (Core's `magicQueueDislikedEntries`): one just disliked, or one the
     * dislikes read at launch hold. The session learns each as a
     * recommendation removed, and picks a batch if none is left. A session
     * that follows another account reads their songs first, so their
     * dislikes count too (a session picked back up at launch hasn't yet).
     */
    const toldDisliked = new Set<string>();
    const dropDisliked = (): void => {
      const session = activeMagicSession();
      if (session === null) return;
      fork(
        Effect.gen(function* () {
          yield* readSessionOrbitLibraries(session).pipe(
            Effect.provideService(LibraryStore, store),
          );
          if (activeMagicSession()?.id !== session.id) return;
          const keys = magicQueueDislikedEntries(
            session,
            queueState.get(),
            sessionDislikedNow(session),
          );
          // The songs an account it follows dislikes leave too, with no line: not the listener's word.
          const own = dislikedSongsNow();
          const leaving = new Set(keys);
          const told = queueState.get().entries.flatMap(({ key, trackId }) => {
            // Another dislike can find a song whose removal still waits its turn.
            const entry = `${session.id}:${key}`;
            if (!leaving.has(key) || !own.has(trackId) || toldDisliked.has(entry)) return [];
            toldDisliked.add(entry);
            return [trackId];
          });
          playLog.turnedDown(session, told, "disliked");
          for (const key of keys) yield* queue.dispatch({ type: "remove", key });
        }),
      );
    };

    const readForLog = <A, E>(read: Effect.Effect<A, E>): Promise<A> =>
      Effect.runPromise(
        Effect.andThen(freeTurnEffect, read).pipe(
          namedWork("Magic Queue play log"),
          asBackgroundReads,
        ),
      );
    const logLine = (level: LogLevel, message: string) => appLog(level, "MagicQueue", message);
    const discoveries = createMagicDiscoveries({
      storage: Storage,
      after: (found, chosen) => readForLog(store.discoveryAfter(found, chosen)),
      turn: () => readForLog(Effect.void),
      now: Date.now,
      log: logLine,
    });
    const playLog = createMagicPlayLog({
      session: activeMagicSession,
      playedBefore: (play) => readForLog(store.songPlayedBefore(play)),
      artistPlayedBefore: (play) => readForLog(store.artistPlayedBefore(play)),
      disliked: dislikedSongsNow,
      discovered: (found) => void discoveries.add(found),
      chosen: (at) => void discoveries.chose(at),
      storage: Storage,
      random: Math.random,
      log: logLine,
    });

    let previous = queueState.get();
    const onQueue = (): void => {
      const state = queueState.get();
      const before = previous;
      previous = state;
      const session = activeMagicSession(state);
      if (session === null) {
        followQueueEnd();
        return;
      }
      if (captureEnabled && isOrdinaryCaptureSession(session))
        captureQueueProgress(
          (row) => void captureQueue(row),
          { platform: "mobile", kind: "ordinary" },
          session,
          before,
          state,
          Date.now(),
        );
      if (wantsMagicBatch(session, state, songLength) && batchStart?.id !== session.id)
        batchStart = { id: session.id, at: Date.now(), first: session.used.length <= 1 };
      const { added, removed, restored } = magicQueueEdits(session, before, state);
      teach("added", added);
      teach("removed", removed);
      // Only what the listener took out: a deleted file or Don't play explicit isn't their word on the song.
      if (state.removed !== before.removed) {
        const gone = new Set(before.removed?.map(({ key }) => key));
        const byHand = state.removed?.filter(({ key }) => !gone.has(key)) ?? [];
        playLog.turnedDown(
          session,
          byHand.flatMap(({ trackId }) => (removed.includes(trackId) ? [trackId] : [])),
          "removed",
        );
      }
      unteachRemoved(session.id, restored);
      fork(fill);
      if (standInDue(session)) fork(standIn, "Magic Queue stand-in");
    };

    /** A pick ended without its batch, or the session's state moved: a stand-in may be due. */
    const onPickEnded = (): void => {
      if (standInDue(activeMagicSession())) fork(standIn, "Magic Queue stand-in");
    };

    yield* Effect.acquireRelease(
      Effect.sync(() => {
        const stops = [
          queueState.subscribe(onQueue),
          magicSession.subscribe(onQueue),
          playbackState.subscribe(followQueueEnd),
          subscribeStreamBuffer(followQueueEnd),
          onContinueQueue(followQueueEnd),
          // A play done adding its songs lets its queue continue.
          fillingPlay.subscribe(followQueueEnd),
          subscribeConnectivity(askAgain),
          subscribeYtMusicEnabled(askAgain),
          retryBatch.subscribe(() => fork(fill)),
          picking.subscribe(onPickEnded),
          discoverSliders.subscribe(askAgain),
          magicQueueMoods.subscribe(askAgain),
          onPlayStarted(playLog.started),
          startedFromPlaying.subscribe(() => {
            const at = startedFromPlaying.get();
            if (at !== null) void discoveries.chose(at);
          }),
          onPlayEnded(playLog.ended),
          onPlayEnded(() => void discoveries.settle()),
          onPlayEnded((end) => {
            // Removed from Listening History while it went on: it teaches nothing.
            const kind = end.removed ? null : magicPlaySignal(end);
            if (kind !== null) teach(kind, [end.play.trackId], end.playId);
          }),
          onYtSongSignal((kind, videoIds) => teach(kind, videoIds.map(ytTrackId))),
          onStarred((trackIds) => teach("favorite", trackIds.map(String))),
          onDislikesChanged(dropDisliked),
          onLibraryChange(({ edited }) => {
            if (edited !== undefined) followRemovals();
          }),
        ];
        // Plays removed while this session wasn't followed.
        followRemovals();
        // Dislikes read before this ran: a queue picked back up may hold one.
        dropDisliked();
        // A Magic Queue picked back up at launch may want its batch already.
        onQueue();
        return stops;
      }),
      (stops) =>
        Effect.sync(() => {
          for (const stop of stops) stop();
        }),
    );
  }),
);
