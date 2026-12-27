/**
 * What Home's mixes know of the owner's songs (docs/spec.md, "Artist mixes"):
 * a build's indexes (Core's `mixKnownSongs`), read once and shared by every
 * section's build, and the videos re-blends leave out of a mix's new songs
 * (`discoverMixKeep`'s `knownVideos`), asked again only when they or a
 * relevant source change.
 */
import type {
  LibraryDataKind,
  MixKnownSongs,
  MixPoolKeep,
  PlayedSeedArtist,
  PlayTotals,
} from "@wave/core";
import * as Effect from "effect/Effect";
import { useSyncExternalStore } from "react";

import { settledTurnEffect } from "@/lib/backgroundWork";
import { namedWork } from "@/lib/stepped";
import { asBackgroundReads } from "@/library/backgroundReads";
import { makeExternalStore } from "@wave/client/externalStore";
import { LibraryStore } from "@/library/LibraryStore";
import { type ArtistRow, type SongRow } from "@wave/client";
import { onLibraryChange } from "@/library/libraryChanges";
import { appRuntime } from "@/library/runtime";
import { homeWork } from "./homeWork";

/** A Library song as a mix build reads it: with every value of its genre tag when it has several. */
export type MixSong = SongRow & { readonly genres?: readonly string[] };

/** What a mix build reads of the Library and of what the owner knows. */
export interface MixIndexes {
  readonly topArtists: readonly PlayedSeedArtist[];
  /** The Library's songs, each with every value of a multi-value genre tag (Genre mixes count each). */
  readonly songs: readonly MixSong[];
  readonly artists: readonly ArtistRow[];
  /** Every Library song's all-time counted plays. */
  readonly plays: readonly PlayTotals[];
  readonly known: MixKnownSongs<SongRow>;
  /** Where builds keep the familiar shares' index of these rows and [known]'s non-D songs. */
  readonly pool?: MixPoolKeep;
}

/**
 * The videos the owner knows now among those a re-blend asks about (the saved
 * mixes' new songs: Core's `discoverMixesNewVideos`), as of the last
 * re-blend; null until first read.
 */
const knownVideos = makeExternalStore<ReadonlySet<string> | null>(null);

/** The videos a re-blend asks about; Home's mix sections set it (`askKnownVideosOf`). */
let wantedVideos: () => readonly string[] = () => [];
export const askKnownVideosOf = (wanted: () => readonly string[]): void => {
  wantedVideos = wanted;
};

/** The sources of what the owner knows: another change keeps the last answer. */
const SOURCES: readonly LibraryDataKind[] = ["plays", "tracks", "playlists", "streamed"];
/** The videos last asked about, and whether a source changed since. */
let asked: string | null = null;
let stale = true;
onLibraryChange((change) => {
  if (SOURCES.includes(change.kind)) stale = true;
});

/**
 * Asks, on a settled turn, which of the saved mixes' new songs the owner
 * knows now: one indexed read whose rows are the hits (`knownAmong`, #1583),
 * and none when neither the songs nor a source changed since the last. A
 * re-blend (a level change, opening a mix's page or menu, Home coming into
 * focus) leaves those played or added to a playlist since the build out.
 * Offline; a failed read keeps the last ones.
 */
const readKnownAmong = Effect.gen(function* () {
  // On a weak phone, the read waits until the owner stops navigating (#1593).
  yield* homeWork.quietTurn;
  yield* settledTurnEffect;
  const wanted = [...new Set(wantedVideos())].sort();
  const key = wanted.join(" ");
  if (!stale && asked === key) return null;
  stale = false;
  const known = yield* (yield* LibraryStore).knownAmong(wanted);
  asked = key;
  return known;
});

export const refreshKnownVideos = (): void => {
  void appRuntime
    .runPromise(readKnownAmong.pipe(namedWork("Home known videos"), asBackgroundReads))
    .then((videos) => {
      if (videos === null) return;
      const previous = knownVideos.get();
      if (
        previous !== null &&
        previous.size === videos.length &&
        videos.every((video) => previous.has(video))
      )
        return;
      knownVideos.set(new Set(videos));
    })
    .catch(() => {
      stale = true;
    });
};

/** The videos the owner knew at the last re-blend (`refreshKnownVideos`), or null before it. */
export const knownVideosNow = knownVideos.get;

export const useKnownVideos = (): ReadonlySet<string> | null =>
  useSyncExternalStore(knownVideos.subscribe, knownVideos.get);
