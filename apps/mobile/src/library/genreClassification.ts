/**
 * Genre classification on the phone (#2105), as the app starts it once the first screen settles
 * and "Fix songs online" is on: the background pass (`phoneGenres.ts`) on free turns, woken by a
 * counted play, a scan, a download, Fix Song, and Wave coming back to the front. No screen or
 * playback call waits for it.
 */
import * as Effect from "effect/Effect";
import { AppState } from "react-native";

import { freeTurn } from "@/lib/backgroundWork";
import { playHistoryVersion } from "@/playback/PlayHistory";
import { lyricsAndGenreLookupsEnabled } from "@/settings/lyricsAndGenre";
import { LibraryStore } from "./LibraryStore";
import { libraryEdited } from "./LibraryScan";
import { onDownloadedRecording, onSavedRecordings, onScanFinished } from "./libraryChanges";
import { logLookupFailure } from "./lyricsAndGenre";
import { wakePhoneGenres } from "./phoneGenres";
import { appRuntime } from "./runtime";

const turn = () => freeTurn("genre classification");

export const startGenreClassification = (): (() => void) => {
  let stopped = false;
  let stop = () => {};
  const enabled = () =>
    !stopped && AppState.currentState === "active" && lyricsAndGenreLookupsEnabled();
  void appRuntime
    .runPromise(
      Effect.flatMap(LibraryStore, (store) =>
        store.startGenres({
          enabled,
          turn,
          edited: (trackIds) => libraryEdited(trackIds),
          failed: (source, cause) =>
            logLookupFailure(
              source === null ? "Genre classification" : "Genre lookup",
              "Deezer",
              cause,
            ),
        }),
      ),
    )
    .then((pass) => {
      if (stopped) {
        void pass.stop();
        return;
      }
      const stopWakes = wakePhoneGenres(
        pass,
        {
          plays: (listener) => playHistoryVersion.subscribe(listener),
          library: (listener) => {
            const stops = [
              onScanFinished(listener),
              onDownloadedRecording(listener),
              onSavedRecordings(listener),
            ];
            const activity = AppState.addEventListener("change", (state) => {
              if (state === "active") listener();
            });
            return () => {
              for (const stopListening of stops) stopListening();
              activity.remove();
            };
          },
        },
        turn,
      );
      stop = () => {
        stopWakes();
        void pass.stop();
      };
    })
    .catch((cause: unknown) => logLookupFailure("Genre classification", "Deezer", cause));
  return () => {
    stopped = true;
    stop();
  };
};
