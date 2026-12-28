/**
 * Genre classification on the phone (#2105), as the app starts it once the first screen settles
 * and "Fix songs online" is on: the `PhoneGenres` service (`phoneGenres.ts`) on free turns, woken
 * by a counted play, a scan, a download, Fix Song, and Wave coming back to the front. No screen
 * or playback call waits for it.
 */
import type { GenresEdited } from "@wave/client/genreClassifier";
import { describeCause, type LookupService } from "@wave/core";
import * as Effect from "effect/Effect";
import { AppState } from "react-native";

import { freeTurnAlone } from "@/lib/backgroundWork";
import { playHistoryVersion } from "@/playback/PlayHistory";
import { lyricsAndGenreLookupsEnabled } from "@/settings/lyricsAndGenre";
import { libraryEdited, streamedGenresEdited } from "./LibraryScan";
import { onDownloadedRecording, onSavedRecordings, onScanFinished } from "./libraryChanges";
import { logLookupFailure } from "./lyricsAndGenre";
import { PhoneGenres } from "./phoneGenres";
import { appRuntime } from "./runtime";

/** Each step names itself after its `await` (#1449): the block log blames it for its own turn. */
const turn = () => freeTurnAlone("genre classification");

/** The service a failed lookup's source asks, as the log names it. */
const serviceOf = (source: string): LookupService => (source === "deezer" ? "Deezer" : "Apple");

/** A round of the pass that stopped on an error of its own, not a lookup's. */
const logPassStopped = (cause: unknown): void =>
  console.warn(`[wave] Genre classification stopped: ${describeCause(cause)}`);

/** Pass these same device policies to LibraryStore.classifyRadioGenres during a Magic Queue. */
export const radioGenreWork = {
  enabled: () => AppState.currentState === "active" && lyricsAndGenreLookupsEnabled(),
  turn,
  edited: ({ trackIds, videoIds }: GenresEdited) => {
    if (trackIds.length > 0) libraryEdited(trackIds);
    if (videoIds.length > 0) streamedGenresEdited();
  },
};

export const startGenreClassification = (): (() => void) => {
  let stopped = false;
  let stop = () => {};
  const enabled = () => !stopped && radioGenreWork.enabled();
  void appRuntime
    .runPromise(
      Effect.flatMap(PhoneGenres, (genres) =>
        genres.start({
          enabled,
          turn,
          edited: radioGenreWork.edited,
          failed: (source, cause) =>
            source === null
              ? logPassStopped(cause)
              : logLookupFailure(`Genre lookup (${source})`, serviceOf(source), cause),
          triggers: {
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
        }),
      ),
    )
    .then((stopGenres) => {
      if (stopped) stopGenres();
      else stop = stopGenres;
    })
    .catch(logPassStopped);
  return () => {
    stopped = true;
    stop();
  };
};
