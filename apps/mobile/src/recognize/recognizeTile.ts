import {
  recognizeMatchResult,
  recognizeTileHandover,
  writeRecognizeMatch,
  type RecognizeMatch,
  type RecognizeResult,
  type RecognizeCard,
  type RecognizeSource,
  type RecognizeTileFavorite,
  type RecognizeTileNotice,
  type RecognizeTrack,
  type YtSong,
} from "@wave/core";

import {
  startRecognizeSession,
  type RecognizeDeps,
  type RecognizeRun,
} from "@wave/client/recognizeSession";

/** The tile's half of native (`recognize/RecognizeTileRun.kt`, `RecognizeListeningService.kt`). */
export interface RecognizeTileNative {
  /** Takes the tap waiting for JS, if one is; [microphone] is a press of Use Microphone. */
  readonly take: () => { readonly tap: number; readonly microphone: boolean } | null;
  /** A tap is waiting; returns the unsubscribe. */
  readonly onRequested: (listener: () => void) => () => void;
  /** Tap [tap]'s session was cancelled from the tile or its notification. */
  readonly onCancelled: (listener: (tap: number) => void) => () => void;
  /** Tap [tap] stopped listening: its ongoing notification goes and the tile turns off. */
  readonly listeningEnded: (tap: number) => void;
  /** No session has work left, so native lets go of the service holding JS. */
  readonly finished: () => void;
  /**
   * The match resolved to [match], which a tap on its notification opens; [favorite] is its
   * star button and [play] its Play button's label, each null for a song Wave can't play. All
   * join the notification in one silent update.
   */
  readonly matchResolved: (
    match: string,
    favorite: RecognizeTileFavorite | null,
    play: string | null,
  ) => void;
  readonly notify: (notice: RecognizeTileNotice) => void;
}

export interface RecognizeTileDeps<
  L extends RecognizeTrack = RecognizeTrack,
  S extends YtSong = YtSong,
> extends RecognizeDeps<L, S> {
  /** The match notification's star button for [result], as the song's star reads now. */
  readonly favorite: (result: RecognizeResult<L, S>) => Promise<RecognizeTileFavorite | null>;
  /** The match notification's Play button for [result], or null for none. */
  readonly play: (result: RecognizeResult<L, S>) => string | null;
  readonly library: () => Promise<readonly L[]>;
  /** A line for the app log saying JS took a tile tap. */
  readonly logTap?: (line: string) => void;
}

/** The card following a tile session after a tap on its Listening notification. */
export interface RecognizeTileView<L extends RecognizeTrack, S extends YtSong> {
  readonly show: (card: RecognizeCard<L, S>) => void;
  /** The session ended as Cancel without the card asking: from the tile, or Wave hidden. */
  readonly close: () => void;
}

/** What the card does with the session it names (Core's `recognizeTileHandover`). */
export type RecognizeTileFollow<L extends RecognizeTrack, S extends YtSong> =
  | {
      readonly kind: "follow";
      /** The session's state now; [view] gets each one after. */
      readonly card: RecognizeCard<L, S>;
      readonly run: RecognizeRun;
    }
  | { readonly kind: "show"; readonly card: RecognizeCard<L, S> }
  | { readonly kind: "none" };

/** How many recent sessions a Listening notification's tap can still find. */
const KEPT_SESSIONS = 4;

/**
 * Follows the tile's taps, and the notification's Try Again and Use Microphone, which
 * reach it as taps. Each runs the card's session (Core decides everything in it)
 * with no card: its capture doesn't depend on Wave's screen, so Wave always counts as
 * foreground for Core's clock, and what it ends on goes to [notice]'s notification.
 * Returns the cancel of a session still listening, for a card session taking over the
 * capture, the unsubscribe, and [follow], which hands a session to the card the Listening
 * notification opens: from then on it runs as a card session, with Wave's real foreground
 * for Core's clock, its states on the card, and no notification. [opens] says, before
 * any card mounts, whether [follow] would give that card anything.
 */
export const followRecognizeTile = <L extends RecognizeTrack, S extends YtSong>(
  tile: RecognizeTileNative,
  deps: RecognizeTileDeps<L, S>,
  notice: (card: RecognizeCard<L, S>) => RecognizeTileNotice | null,
): {
  readonly cancel: () => void;
  readonly stop: () => void;
  readonly result: (match: RecognizeMatch<S>) => Promise<RecognizeResult<L, S>>;
  readonly follow: (tap: number, view: RecognizeTileView<L, S>) => RecognizeTileFollow<L, S>;
  readonly opens: (tap: number) => boolean;
  /** Why tap [tap]'s session opens no card, for the log. */
  readonly explain: (tap: number) => string;
} => {
  let listening: { readonly tap: number; readonly cancel: () => void } | null = null;
  let running = 0;
  let lastTaken = 0;
  let latest: { key: string; result: Promise<RecognizeResult<L, S>> } | null = null;
  const sessions = new Map<
    number,
    {
      card: RecognizeCard<L, S>;
      done: boolean;
      view: RecognizeTileView<L, S> | null;
      run: RecognizeRun | null;
    }
  >();

  const start = (tap: number, source: RecognizeSource | "auto"): void => {
    let ended = false;
    const end = (): void => {
      if (ended) return;
      ended = true;
      if (listening?.tap === tap) listening = null;
      tile.listeningEnded(tap);
    };
    let song: RecognizeMatch<S>["song"] | null = null;
    let starred: Promise<void> = Promise.resolve();
    let deliver!: (result: RecognizeResult<L, S>) => void;
    let match: typeof latest = null;
    running++;
    lastTaken = Math.max(lastTaken, tap);
    deps.logTap?.(`JS took tile tap ${tap}`);
    const session: {
      card: RecognizeCard<L, S>;
      done: boolean;
      view: RecognizeTileView<L, S> | null;
      run: RecognizeRun | null;
    } = { card: { kind: "listening" }, done: false, view: null, run: null };
    sessions.set(tap, session);
    for (const old of sessions.keys()) if (sessions.size > KEPT_SESSIONS) sessions.delete(old);
    const run = startRecognizeSession(
      { ...deps, foreground: () => session.view === null || deps.foreground() },
      source,
      (card) => {
        session.card = card;
        session.view?.show(card);
        if (card.kind === "listening") return;
        end();
        if (card.kind === "resolving") {
          song = card.song;
          match = {
            key: writeRecognizeMatch(song),
            result: new Promise((resolve) => {
              deliver = resolve;
            }),
          };
          latest = match;
        }
        if (card.kind === "resolved" && song !== null) {
          deliver(card.result);
          const kept = writeRecognizeMatch(song, card.result);
          // A star that can't be read leaves the button out.
          starred = Promise.resolve()
            .then(() => deps.favorite(card.result))
            .catch(() => null)
            .then((star) => {
              if (latest === match && session.view === null)
                tile.matchResolved(kept, star, deps.play(card.result));
            });
        }
        if (session.view !== null) return;
        const shown = notice(card);
        if (shown !== null) tile.notify(shown);
      },
      () => session.view?.close(),
    );
    session.run = run;
    listening = { tap, cancel: run.cancel };
    void run.done
      .then(() => {
        session.done = true;
      })
      .then(() => starred)
      .then(() => {
        end();
        if (--running === 0) tile.finished();
      });
  };

  const receive = (): void => {
    const request = tile.take();
    if (request !== null) start(request.tap, request.microphone ? "microphone" : "auto");
  };

  const stops = [
    tile.onRequested(receive),
    tile.onCancelled((tap) => {
      if (listening?.tap !== tap) return;
      listening.cancel();
      sessions.get(tap)?.view?.close();
    }),
  ];
  receive();
  return {
    result: async (match) => {
      if (match.result === null && latest?.key === writeRecognizeMatch(match.song))
        return latest.result;
      return recognizeMatchResult(match, await deps.library().catch(() => []));
    },
    opens: (tap) => {
      const session = sessions.get(tap);
      const handover = recognizeTileHandover(session ?? null);
      return handover.kind === "show" || (handover.kind === "follow" && session?.run != null);
    },
    explain: (tap) => {
      if (tap > lastTaken)
        return `JS never took tile tap ${tap} (the last it took: ${lastTaken === 0 ? "none" : lastTaken})`;
      if (!sessions.has(tap)) return `Tile tap ${tap}'s session is no longer kept`;
      return `Tile tap ${tap}'s session was cancelled or had ended`;
    },
    follow: (tap, view) => {
      const session = sessions.get(tap);
      const handover = recognizeTileHandover(session ?? null);
      if (handover.kind === "show") return handover;
      if (handover.kind === "none" || session?.run == null) return { kind: "none" };
      session.view = view;
      return { kind: "follow", card: session.card, run: session.run };
    },
    cancel: () => listening?.cancel(),
    stop: () => {
      for (const stop of stops) stop();
    },
  };
};

/**
 * Tells native while a card session runs, from its start until its lookup ends, so a
 * tile tap leaves it alone. A card can start a new session before the last one is done.
 */
export const trackCardSessions = (
  report: (running: boolean) => void,
): ((session: { readonly done: Promise<void> }) => void) => {
  let running = 0;
  return ({ done }) => {
    if (running++ === 0) report(true);
    void done.then(() => {
      if (--running === 0) report(false);
    });
  };
};
