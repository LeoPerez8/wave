/** The Library's upkeep after the first screen, off its opening, which Home's first frame waits for. */
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";

import { freeTurn, freeTurnEffect, namedAsyncWork, settledTurnEffect } from "@/lib/backgroundWork";
import { namedWork, runSteps } from "@/lib/stepped";
import { appLog } from "@/log/appLog";
import { rereadPlays } from "@/playback/rereadPlays";

import { reloadFavorites } from "./favorites";
import { LibraryStore } from "./LibraryStore";
import { playlistsChanged } from "./playlists";
import { appRuntime } from "./runtime";

/** Songs merged: an entry can have left a playlist, and their plays and stars are one song's now. */
const songsMerged = (): void => {
  playlistsChanged();
  reloadFavorites();
  void rereadPlays(false);
};

/**
 * Links the playlist entries no song has yet, in slices on free turns once the screen settled.
 * What it merged is told even when a later step fails: each step has its own transaction.
 */
const linkPlaylistItems = (store: LibraryStore["Service"]) =>
  Effect.suspend(() => {
    let merged = false;
    return settledTurnEffect.pipe(
      Effect.andThen(
        store.playlistItemSongsSteps(() => {
          merged = true;
        }),
      ),
      Effect.flatMap((steps) => runSteps(steps, freeTurnEffect)),
      namedWork("link playlist songs"),
      Effect.ensuring(
        Effect.sync(() => {
          if (merged) songsMerged();
        }),
      ),
    );
  });

/**
 * The Library's startup upkeep (`LibraryStore.startupUpkeep`): a startup job once the first
 * screen settles, named in the JS block log. A failure is logged; the next start tries again.
 */
export const runLibraryUpkeep = (): void =>
  void namedAsyncWork("Library upkeep", () =>
    appRuntime.runPromiseExit(
      Effect.flatMap(LibraryStore, (store) =>
        Effect.andThen(
          store.startupUpkeep,
          Effect.andThen(
            store.keyFollowArtists(() => freeTurn("follow keys")),
            Effect.andThen(
              store.keyPlaylistMatchTitles(() => freeTurn("match titles")),
              linkPlaylistItems(store),
            ),
          ),
        ),
      ),
    ),
  ).then((exit) => {
    if (Exit.isFailure(exit))
      appLog("warn", "library", `Library upkeep failed: ${Cause.pretty(exit.cause)}`);
  });
