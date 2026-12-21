import { en, type Catalogue } from "./catalogueEn.ts";
import {
  recognizeResultActions,
  recognizeSearchQuery,
  recognizeResultActionLabels,
  type RecognizeResult,
  type RecognizeTrack,
  type RecognizeResultAction,
  type RecognizeResultOptions,
} from "./recognition.ts";
import { joinArtists, type YtSong } from "./ytMusic.ts";

/**
 * Recognize: naming a song Wave hears. The native side captures the audio and asks
 * Shazam; Core decides when to ask and what the session's answer is.
 */

/** Where the audio comes from. Playback capture excludes Wave's own audio. */
export type RecognizeSource = "microphone" | "playback";

/** Android hides player identities; discount Wave's active players from the media count. */
export const recognizeSource = (activity: {
  readonly activeMediaPlayers: number;
  readonly waveMediaPlayers: number;
}): RecognizeSource =>
  activity.activeMediaPlayers > activity.waveMediaPlayers ? "playback" : "microphone";

/**
 * How much audio an ask covers: the latest 12 seconds, or everything heard before that.
 * It stays under 15 seconds because ShazamIO warns Shazam returns no matches for that long.
 */
export const RECOGNIZE_WINDOW_MS = 12_000;

const BLOCKED_CAPTURE_MS = 4_000;
const RECOGNIZE_STEPS_MS: readonly number[] = [2_000, 4_000, 7_000, 11_000, 16_000, 22_000, 28_000];
const LAST_STEP_MS = RECOGNIZE_STEPS_MS.at(-1)!;

/**
 * The session's clock, counted only while Wave is in the foreground (Android's
 * consent dialog hides it). Audio that doesn't advance for this long, before every
 * step's audio is heard, ends the session as a capture failure: a read that blocks,
 * a start that never settles, a capture failure that never reached JS.
 */
const RECOGNIZE_STALL_MS = 3_000;
/** Active time for all requests and retries together, excluding consent. */
const SESSION_DEADLINE_MS = 32_000;
/**
 * How long a stopped capture waits before it's a failure. Hiding Wave stops the
 * capture too, and that report may reach JS before the app state does: a capture
 * that stopped and is followed by a hidden Wave within this time is Cancel.
 */
const RECOGNIZE_CAPTURE_END_GRACE_MS = 1_000;
/** The last step has no next step to wait for: a retryable failure asks again after this, doubling each time. */
const RECOGNIZE_RETRY_DELAY_MS = 1_000;
/** No retry goes later than this after the last step's first ask, so the card doesn't wait for long. */
const RECOGNIZE_RETRY_LIMIT_MS = 10_000;

/** A recognition session as the schedule sees it. */
export interface RecognizeSession {
  readonly source: RecognizeSource;
  /** Audio captured so far. */
  readonly heardMs: number;
  /** How many of the schedule's steps are done: a step an answer outlasted counts. */
  readonly asked: number;
  /** An ask is out and hasn't been answered. */
  readonly asking: boolean;
  /** How many asks failed and the session went on; the failure that ends it isn't one. */
  readonly failedAsks: number;
  /** A skipped silent window cannot answer an earlier failed request. */
  readonly lastFailure: RecognizeFailedAnswer | null;
  /** The last tick's clock reading; null before the first. */
  readonly clockMs: number | null;
  /** Foreground time since the first tick. */
  readonly listenedMs: number;
  /** [listenedMs] when the audio last advanced. */
  readonly progressMs: number;
  /** [listenedMs] when the step's first ask went out; a retry doesn't move it. */
  readonly stepAskedMs: number;
  /** The wait before the latest retry; 0 before the first. */
  readonly retryDelayMs: number;
  /** [listenedMs] when the retry being waited for goes out; null with none. */
  readonly retryAtMs: number | null;
  /** [listenedMs] when the capture stopped on its own; null while it goes on. */
  readonly captureEndedMs: number | null;
  /** How it ended; null while it goes on. */
  readonly ended: RecognizeEnd | null;
}

/** The song Shazam named, in the plain fields the native side reads from its answer. */
export interface RecognizedSong {
  readonly title: string;
  /** The artist credit as Shazam shows it ("Artist feat. Other"). */
  readonly artist: string;
  readonly album: string | null;
  readonly coverUrl: string | null;
  readonly isrc: string | null;
  readonly releaseYear: number | null;
}

/**
 * Why a session failed. An ask: `network` (no answer came), `refused` (an HTTP error,
 * with its status), `unreadable` (an answer that isn't a match or a no match). Or the
 * capture: `capture` (the audio stopped coming). None of them is "no match".
 */
export type RecognizeFailure = "network" | "refused" | "unreadable" | "capture";

/** What an ask was answered with, as the native side reads Shazam's answer. */
export type RecognizeAnswer =
  | { readonly kind: "match"; readonly song: RecognizedSong }
  | { readonly kind: "noMatch"; readonly silent?: boolean }
  | {
      readonly kind: "failed";
      readonly failure: RecognizeFailure;
      /** The HTTP status of a refused ask. */
      readonly status: number | null;
    };

type RecognizeFailedAnswer = Extract<RecognizeAnswer, { readonly kind: "failed" }>;

/** How a session ended: an answer that ends it, or Cancel. */
export type RecognizeEnd =
  | RecognizeAnswer
  | { readonly kind: "cancelled" }
  | { readonly kind: "blocked" }
  | { readonly kind: "consentDeclined" };

/** What happened in a session. */
export type RecognizeEvent =
  /** The capture has [ms] of audio in all. */
  | { readonly kind: "heard"; readonly ms: number; readonly audible?: boolean }
  /** The ask out was answered. */
  | { readonly kind: "answer"; readonly answer: RecognizeAnswer }
  /** The capture stopped before the audio for every ask was heard. */
  | { readonly kind: "captureFailed" }
  /**
   * The controller's clock (any monotonic milliseconds) at [atMs], about twice a
   * second, and whether Wave is in the foreground now.
   */
  | { readonly kind: "tick"; readonly atMs: number; readonly foreground: boolean }
  | { readonly kind: "consentDeclined" }
  | { readonly kind: "cancel" };

/** The session after an event, and whether to ask now (`last`: no more audio is needed after it). */
export interface RecognizeStep {
  readonly session: RecognizeSession;
  readonly ask: { readonly last: boolean } | null;
}

/** A session that has heard nothing yet. */
export const startRecognize = (source: RecognizeSource): RecognizeSession => ({
  source,
  heardMs: 0,
  asked: 0,
  asking: false,
  failedAsks: 0,
  lastFailure: null,
  clockMs: null,
  listenedMs: 0,
  progressMs: 0,
  stepAskedMs: 0,
  retryDelayMs: 0,
  retryAtMs: null,
  captureEndedMs: null,
  ended: null,
});

const CAPTURE_FAILURE: RecognizeAnswer = { kind: "failed", failure: "capture", status: null };

/**
 * Asks now when nothing is out and a new step's audio is heard (and can still be signed).
 * It goes for the latest step heard, so slow answers can't stretch the session.
 */
const askIfDue = (session: RecognizeSession): RecognizeStep => {
  const asked = RECOGNIZE_STEPS_MS.filter((ms) => ms <= session.heardMs).length;
  if (session.asking || session.captureEndedMs !== null || asked <= session.asked)
    return { session, ask: null };
  return {
    session: {
      ...session,
      asked,
      asking: true,
      stepAskedMs: session.listenedMs,
    },
    ask: { last: asked === RECOGNIZE_STEPS_MS.length },
  };
};

/** Ends a session whose capture stopped once nothing is out and the grace has passed. */
const endStoppedCapture = (session: RecognizeSession): RecognizeStep =>
  session.captureEndedMs !== null &&
  !session.asking &&
  session.listenedMs - session.captureEndedMs >= RECOGNIZE_CAPTURE_END_GRACE_MS
    ? end(session, CAPTURE_FAILURE)
    : { session, ask: null };

/** Moves the clock to [atMs]; the deadlines it passes end the session. */
const tickRecognize = (
  session: RecognizeSession,
  atMs: number,
  foreground: boolean,
): RecognizeStep => {
  const elapsed = session.clockMs === null ? 0 : Math.max(0, atMs - session.clockMs);
  const ticked: RecognizeSession = {
    ...session,
    clockMs: atMs,
    listenedMs: session.listenedMs + (foreground ? elapsed : 0),
  };
  if (ticked.captureEndedMs !== null) {
    // Hiding Wave stopped the capture: that's Cancel, whichever report came first.
    if (!foreground) return end(ticked, { kind: "cancelled" });
    if (!ticked.asking) return endStoppedCapture(ticked);
  } else if (
    ticked.heardMs < LAST_STEP_MS &&
    ticked.listenedMs - ticked.progressMs >= RECOGNIZE_STALL_MS
  )
    return end(ticked, CAPTURE_FAILURE);
  if (ticked.listenedMs >= SESSION_DEADLINE_MS)
    return end(ticked, { kind: "failed", failure: "network", status: null });
  if (ticked.retryAtMs !== null && ticked.listenedMs >= ticked.retryAtMs)
    return {
      session: { ...ticked, asking: true, retryAtMs: null },
      ask: { last: true },
    };
  return { session: ticked, ask: null };
};

const end = (session: RecognizeSession, ended: RecognizeEnd): RecognizeStep => ({
  session: { ...session, asking: false, ended },
  ask: null,
});

/** A failure another request may get past: a server error, or no answer. */
const isRetryable = ({ failure, status }: RecognizeFailedAnswer): boolean =>
  failure === "network" ||
  (failure === "refused" && status !== null && status >= 500 && status < 600);

/**
 * A failed ask ends the session unless another request can still answer: the next
 * step's, or on the last step a retry within the limit. A stopped capture has no next step.
 */
const failedAsk = (session: RecognizeSession, answer: RecognizeFailedAnswer): RecognizeStep => {
  if (!isRetryable(answer) || session.captureEndedMs !== null) return end(session, answer);
  const failedAsks = session.failedAsks + 1;
  if (session.asked < RECOGNIZE_STEPS_MS.length)
    return askIfDue({ ...session, asking: false, failedAsks });
  const retryDelayMs = Math.max(RECOGNIZE_RETRY_DELAY_MS, session.retryDelayMs * 2);
  const retryAtMs = session.listenedMs + retryDelayMs;
  if (
    retryAtMs >= SESSION_DEADLINE_MS ||
    retryAtMs - session.stepAskedMs > RECOGNIZE_RETRY_LIMIT_MS
  )
    return end(session, answer);
  return { session: { ...session, asking: false, failedAsks, retryDelayMs, retryAtMs }, ask: null };
};

/** Moves [session] on by [event]. Once it has ended, nothing changes it. */
export const stepRecognize = (session: RecognizeSession, event: RecognizeEvent): RecognizeStep => {
  if (session.ended !== null) return { session, ask: null };
  switch (event.kind) {
    case "heard":
      if (event.ms <= session.heardMs) return { session, ask: null };
      // Native reports whether any nonzero sample has arrived since capture began.
      if (event.audible === false && session.asked === 0) {
        const silent = { ...session, heardMs: event.ms, progressMs: session.listenedMs };
        if (session.source === "playback" && event.ms >= BLOCKED_CAPTURE_MS)
          return end(silent, { kind: "blocked" });
        if (event.ms >= LAST_STEP_MS) return end(silent, { kind: "noMatch" });
        return { session: silent, ask: null };
      }
      return askIfDue({ ...session, heardMs: event.ms, progressMs: session.listenedMs });
    case "answer": {
      if (!session.asking) return { session, ask: null };
      const { answer } = event;
      if (answer.kind === "failed") return failedAsk({ ...session, lastFailure: answer }, answer);
      if (answer.kind === "match") return end(session, answer);
      if (session.asked === RECOGNIZE_STEPS_MS.length)
        return end(session, answer.silent ? (session.lastFailure ?? { kind: "noMatch" }) : answer);
      // A capture that stopped can't hear the next step: it ends once its grace is over.
      if (session.captureEndedMs !== null) return endStoppedCapture({ ...session, asking: false });
      return askIfDue({
        ...session,
        asking: false,
        lastFailure: answer.silent ? session.lastFailure : null,
      });
    }
    case "captureFailed":
      // After the last ask nothing more is needed; with an ask out, its answer still counts.
      if (session.asked === RECOGNIZE_STEPS_MS.length || session.captureEndedMs !== null)
        return { session, ask: null };
      return { session: { ...session, captureEndedMs: session.listenedMs }, ask: null };
    case "tick":
      return tickRecognize(session, event.atMs, event.foreground);
    case "cancel":
      return end(session, { kind: "cancelled" });
    case "consentDeclined":
      return end(session, { kind: "consentDeclined" });
  }
};

/** Whether a session from [source] pauses Wave's own playback until it ends, so the microphone doesn't hear Wave. */
export const recognizeHoldsPlayback = (source: RecognizeSource): boolean => source === "microphone";

// ---------------------------------------------------------------------------
// The card

/**
 * What the Recognize card shows: listening, the session's end, or why it couldn't
 * listen (no connection before it started, the microphone permission denied).
 */
export type RecognizeCard<L extends RecognizeTrack = RecognizeTrack, S extends YtSong = YtSong> =
  | { readonly kind: "listening"; readonly source?: RecognizeSource; readonly waiting?: boolean }
  | { readonly kind: "offline" }
  | { readonly kind: "denied" }
  | {
      readonly kind: "ended";
      readonly end: RecognizeAnswer | { readonly kind: "blocked" | "consentDeclined" };
    }
  | { readonly kind: "resolving"; readonly song: RecognizedSong }
  | { readonly kind: "resolved"; readonly result: RecognizeResult<L, S> };

/** The card's buttons, in order. */
export type RecognizeCardAction =
  | "cancel"
  | "done"
  | "close"
  | "tryAgain"
  | "openSettings"
  | "useMicrophone"
  | RecognizeResultAction;

/** The card's button labels in [catalogue]'s language. */
export const recognizeCardActionLabels = (
  catalogue: Catalogue = en,
): Readonly<Record<RecognizeCardAction, string>> => {
  const text = catalogue.playbackText;
  return {
    ...recognizeResultActionLabels(catalogue),
    cancel: text.cancel,
    done: text.done,
    close: text.close,
    tryAgain: text.tryAgain,
    openSettings: text.openSettings,
    useMicrophone: text.useMicrophone,
  };
};

/** The card's button labels in English. */
export const RECOGNIZE_CARD_ACTION_LABELS = recognizeCardActionLabels(en);

export interface RecognizeCardView {
  /** The song's title, or what's happening. */
  readonly title: string;
  /** Under the title: the artist and album, or a line saying why. */
  readonly lines: readonly string[];
  /** Shows the song's cover (a placeholder when it has none). */
  readonly cover: boolean;
  readonly coverUrl: string | null;
  /** Shows the moving wave. */
  readonly listening: boolean;
  readonly searchQuery?: string;
  readonly actions: readonly RecognizeCardAction[];
}

const notice = (
  title: string,
  line: string,
  action: RecognizeCardAction = "tryAgain",
): RecognizeCardView => ({
  title,
  lines: [line],
  cover: false,
  coverUrl: null,
  listening: false,
  actions: ["close", action],
});

const failureLines = (catalogue: Catalogue): Readonly<Record<RecognizeFailure, string>> => ({
  network: catalogue.playbackText.theConnectionDroppedBeforeAnAnswerCame,
  refused: catalogue.playbackText.theRecognitionServiceTurnedTheRequestDownTryAgainInAMinute,
  unreadable: catalogue.playbackText.theRecognitionServiceSentAnAnswerWaveCantRead,
  capture: catalogue.playbackText.theAudioCaptureStoppedSendingSound,
});

export interface RecognizeCardOptions extends RecognizeResultOptions {
  /**
   * The microphone-off card's buttons after Close: the phone's Open Settings (it listens again
   * on coming back), or the desktop's Try Again, after Open Settings where the system has a page.
   */
  readonly denied?: readonly ("openSettings" | "tryAgain")[];
}

/** What the card shows for [card]. */
export const recognizeCardView = (
  card: RecognizeCard,
  options: RecognizeCardOptions = {
    ytMusic: true,
  },
  catalogue: Catalogue = en,
): RecognizeCardView => {
  switch (card.kind) {
    case "resolving":
      return {
        title: card.song.title,
        lines: [
          card.song.artist,
          ...(card.song.album === null ? [] : [card.song.album]),
          catalogue.library.searching,
        ],
        searchQuery: recognizeSearchQuery(card.song),
        cover: true,
        coverUrl: card.song.coverUrl,
        listening: false,
        actions: ["searchInWave", "close", "listenAgain"],
      };
    case "resolved": {
      const { song } = card.result;
      return {
        title: song.title,
        lines: [
          card.result.kind === "library" ? card.result.track.artist : joinArtists(song.artists),
          ...(song.album === null ? [] : [song.album]),
        ],
        cover: true,
        coverUrl: song.artworkUrl,
        listening: false,
        searchQuery: recognizeSearchQuery(card.result),
        actions: recognizeResultActions(card.result, options),
      };
    }
    case "listening":
      if (card.waiting)
        return {
          title: catalogue.library.searching,
          lines: [],
          cover: false,
          coverUrl: null,
          listening: false,
          actions: ["cancel"],
        };
      return {
        title: catalogue.playbackText.listening,
        lines: [
          card.source === "playback"
            ? catalogue.playbackText.listeningToAudioFromThisPhone
            : catalogue.playbackText.holdYourPhoneNearTheMusic,
        ],
        cover: false,
        coverUrl: null,
        listening: true,
        actions: ["cancel"],
      };
    case "offline":
      return notice(
        catalogue.playbackText.noConnection,
        catalogue.playbackText.connectToTheInternetToRecognizeASong,
      );
    case "denied":
      return {
        ...notice(
          catalogue.playbackText.microphoneAccessIsOff,
          catalogue.playbackText.allowWaveToCaptureAudioInItsAndroidSettingsToRecognizeSongs,
        ),
        actions: ["close", ...(options.denied ?? ["openSettings"])],
      };
    case "ended": {
      const ending = card.end;
      switch (ending.kind) {
        case "blocked":
          return notice(
            catalogue.playbackText.thisAppBlocksAudioCapture,
            catalogue.playbackText.tryTheMicrophoneToRecognizeMusicAroundYou,
            "useMicrophone",
          );
        case "consentDeclined":
          return notice(
            catalogue.playbackText.phoneAudioAccessDeclined,
            catalogue.playbackText.allowAndroidsCaptureRequestToRecognizeAudioFromThisPhone,
          );
        case "match":
          return {
            title: ending.song.title,
            lines:
              ending.song.album === null
                ? [ending.song.artist]
                : [ending.song.artist, ending.song.album],
            cover: true,
            coverUrl: ending.song.coverUrl,
            listening: false,
            actions: ["done"],
          };
        case "noMatch":
          return notice(
            catalogue.playbackText.noMatch,
            catalogue.playbackText.waveCouldntNameThisSongTryListeningAgain,
          );
        case "failed":
          return notice(
            catalogue.playbackText.couldntRecognizeTheSong,
            failureLines(catalogue)[ending.failure],
          );
      }
    }
  }
};
