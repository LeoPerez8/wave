import type { RecognizeAnswer, RecognizeSource } from "@wave/core";
import { NativeModule, requireOptionalNativeModule } from "expo";

import type { RecognizeNative } from "@wave/client/recognizeSession";
import type { RecognizeTileNative } from "@/recognize/recognizeTile";
import type { RecognizeTileFavoriteNative } from "@/recognize/recognizeTileFavorite";

/** Recognize's native half (`modules/wave-native`, `recognize/RecognizeModule.kt`). */
type WaveRecognizeEvents = {
  /** Session [session] has heard [heardMs] of audio in all; every quarter second. */
  onRecognizeHeard: (event: { session: number; heardMs: number; audible: boolean }) => void;
  /** Session [session]'s audio stopped on its own. */
  onRecognizeCaptureFailed: (event: { session: number }) => void;
  /** A tile or launcher shortcut asks the foreground UI to open Recognize. */
  onRecognizeMatchRequested: () => void;
  onRecognizeRequested: () => void;
  /** A tap on the tile's Listening notification is waiting for `takeSessionRequest`. */
  onRecognizeSessionRequested: () => void;
  /** A tile tap is waiting for `takeTileRequest`. */
  onRecognizeTileRequested: () => void;
  /** The tile or its notification cancelled tap [tap]'s session. */
  onRecognizeTileCancelled: (event: { tap: number }) => void;
  /** A tap on the match notification's star or Play is waiting for `takeTileFavorite`. */
  onRecognizeTileFavorite: () => void;
};

declare class WaveRecognizeModule extends NativeModule<WaveRecognizeEvents> {
  playbackActivity(): Promise<{ activeMediaPlayers: number; waveMediaPlayers: number }>;
  /** Starts capturing; phone audio waits for fresh Android consent. */
  start(source: RecognizeSource, request: number): Promise<number>;
  cancelStart(request: number): void;
  /** Sends the signature of the latest [windowMs] the session heard; [last] stops its capture first. */
  ask(session: number, last: boolean, windowMs: number): Promise<RecognizeAnswer>;
  stop(session: number): void;
  takeRequest(): boolean;
  takeMatchRequest(): string | null;
  /** The tile tap whose session the Listening notification's tap names; null for none. */
  takeSessionRequest(): number | null;
  /** The tile's capture, not ending with Wave's screen. */
  startDetached(source: RecognizeSource, request: number): Promise<number>;
  takeTileRequest(): { tap: number; microphone: boolean } | null;
  setCardSession(running: boolean): void;
  tileListeningEnded(tap: number): void;
  tileFinished(): void;
  notifyTileMatch(title: string, text: string, coverUrl: string | null, match: string | null): void;
  /** [favoriteLabel]: the star button, null for none; [favoriteOn]: the star its tap asks for. */
  tileMatchResolved(match: string, favoriteLabel: string | null, favoriteOn: boolean): void;
  /** `tileMatchResolved` with the Play button ([playLabel], null for none); null in an APK from before it. */
  tileMatchButtons?(
    match: string,
    favoriteLabel: string | null,
    favoriteOn: boolean,
    playLabel: string | null,
  ): void;
  /** [play]: a tap on Play rather than the star; absent in an APK from before it. */
  takeTileFavorite(): { tap: number; match: string; on: boolean; play?: boolean } | null;
  /** Tap [tap] is answered; [label] null leaves the button as it is. */
  tileFavoriteDone(tap: number, match: string, label: string | null, on: boolean): void;
  /** [microphone]: the action is Use Microphone rather than Try Again. */
  notifyTileFailure(title: string, text: string, actionLabel: string, microphone: boolean): void;
}

/** Null in a build without it (a JS repack over an older APK): Search then has no Recognize button. */
const WaveRecognize = requireOptionalNativeModule<WaveRecognizeModule>("WaveRecognize");

/** Null in an older APK that has capture but predates the tile and shortcut. */
export const recognizeRequests =
  WaveRecognize === null || typeof WaveRecognize.takeRequest !== "function"
    ? null
    : {
        take: () => WaveRecognize.takeRequest(),
        subscribe: (listener: () => void) => {
          const subscription = WaveRecognize.addListener("onRecognizeRequested", listener);
          return () => subscription.remove();
        },
      };

/** The module as `startRecognizeSession` takes it; null without it. */
export const recognizeNative: RecognizeNative | null =
  WaveRecognize === null || typeof WaveRecognize.playbackActivity !== "function"
    ? null
    : {
        playbackActivity: () => WaveRecognize.playbackActivity(),
        start: (source, request) => WaveRecognize.start(source, request),
        cancelStart: (request) => WaveRecognize.cancelStart(request),
        ask: (session, last, windowMs) => WaveRecognize.ask(session, last, windowMs),
        stop: (session) => WaveRecognize.stop(session),
        onHeard: (listener) => {
          const subscription = WaveRecognize.addListener("onRecognizeHeard", (event) =>
            listener(event.session, event.heardMs, event.audible),
          );
          return () => subscription.remove();
        },
        onCaptureFailed: (listener) => {
          const subscription = WaveRecognize.addListener("onRecognizeCaptureFailed", (event) =>
            listener(event.session),
          );
          return () => subscription.remove();
        },
      };

/** The match notification's star and Play buttons; null in an APK from before the star. */
export const recognizeTileFavorites: RecognizeTileFavoriteNative | null =
  WaveRecognize === null || typeof WaveRecognize.takeTileFavorite !== "function"
    ? null
    : {
        take: () => WaveRecognize.takeTileFavorite(),
        onRequested: (listener) => {
          const subscription = WaveRecognize.addListener("onRecognizeTileFavorite", listener);
          return () => subscription.remove();
        },
        favoriteDone: (tap, match, favorite) =>
          WaveRecognize.tileFavoriteDone(tap, match, favorite?.label ?? null, favorite?.on ?? true),
      };

/** Null in an older APK, whose tile opens the card. */
export const recognizeTile: (RecognizeTileNative & { readonly capture: RecognizeNative }) | null =
  WaveRecognize === null ||
  recognizeNative === null ||
  typeof WaveRecognize.takeTileRequest !== "function"
    ? null
    : {
        capture: {
          ...recognizeNative,
          start: (source, request) => WaveRecognize.startDetached(source, request),
        },
        take: () => WaveRecognize.takeTileRequest(),
        onRequested: (listener) => {
          const subscription = WaveRecognize.addListener("onRecognizeTileRequested", listener);
          return () => subscription.remove();
        },
        onCancelled: (listener) => {
          const subscription = WaveRecognize.addListener("onRecognizeTileCancelled", (event) =>
            listener(event.tap),
          );
          return () => subscription.remove();
        },
        listeningEnded: (tap) => WaveRecognize.tileListeningEnded(tap),
        finished: () => WaveRecognize.tileFinished(),
        matchResolved: (match, favorite, play) => {
          if (typeof WaveRecognize.tileMatchButtons === "function") {
            WaveRecognize.tileMatchButtons(
              match,
              favorite?.label ?? null,
              favorite?.on ?? true,
              play,
            );
            return;
          }
          // An older APK has no Play button, and one older still only knows the save update:
          // its notification keeps the match as heard.
          if (typeof WaveRecognize.tileMatchResolved !== "function") return;
          WaveRecognize.tileMatchResolved(match, favorite?.label ?? null, favorite?.on ?? true);
        },
        notify: (notice) => {
          if (notice.kind === "match") {
            WaveRecognize.notifyTileMatch(notice.title, notice.text, notice.coverUrl, notice.match);
          } else {
            WaveRecognize.notifyTileFailure(
              notice.title,
              notice.text,
              notice.actionLabel,
              notice.action === "useMicrophone",
            );
          }
        },
      };

/** Tells the tile whether a card session runs; a tap then leaves it alone. */
export const reportCardSession = (running: boolean): void => {
  if (recognizeTile !== null) WaveRecognize?.setCardSession(running);
};

export const recognizeMatches =
  WaveRecognize === null || typeof WaveRecognize.takeMatchRequest !== "function"
    ? null
    : {
        take: () => WaveRecognize.takeMatchRequest(),
        subscribe: (listener: () => void) => {
          const subscription = WaveRecognize.addListener("onRecognizeMatchRequested", listener);
          return () => subscription.remove();
        },
      };

/** Null in an APK whose Listening notification opens nothing. */
export const recognizeSessions =
  WaveRecognize === null || typeof WaveRecognize.takeSessionRequest !== "function"
    ? null
    : {
        take: () => WaveRecognize.takeSessionRequest(),
        subscribe: (listener: () => void) => {
          const subscription = WaveRecognize.addListener("onRecognizeSessionRequested", listener);
          return () => subscription.remove();
        },
      };
