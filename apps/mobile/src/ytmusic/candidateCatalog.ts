/**
 * Feeding the candidate catalog (docs/spec.md, "Candidate catalog"): every
 * radio (Home's mixes, the Magic Queue) and artist page Wave reads hands
 * what it brought here, and it's written on a free turn, so a read never
 * waits on it or fails because of it. What comes in and what leaves are
 * Core's (`catalogSeen`, `catalogLeaving`, through `LibraryStore`); no
 * request is made for it.
 */
import type { CatalogPage, CatalogPageSong } from "@wave/core";
import * as Effect from "effect/Effect";

import { whenFree } from "@/lib/backgroundWork";
import { LibraryStore } from "@/library/LibraryStore";

import type { NativeYtArtistPage } from "@/native/waveYtMusic";

import { YtMusic } from "./YtMusic";

/**
 * What adds [page], seen at [at], to the catalog on the next free turn, once
 * called. Never fails: a write that can't be made is left out (the catalog
 * is a cache).
 */
const noteCandidates = (
  page: CatalogPage,
  at: number,
): Effect.Effect<() => void, never, LibraryStore> =>
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    return () => {
      whenFree(
        () =>
          Effect.runFork(
            store
              .addCandidates(page, at)
              .pipe(
                Effect.andThen(
                  Effect.promise(() =>
                    import("@/dj/djMoodLookup").then((module) => module.requestDjMoodFill()),
                  ),
                ),
                Effect.ignore,
              ),
          ),
        "candidate catalog",
      );
    };
  });

/**
 * Adds the songs a page of [seeds]' radio played to the catalog now, done
 * when it's written: for a read the catalog is read again right after (the
 * mix build). Never fails: a write that can't be made is left out.
 */
export const noteRadioNow = (
  seeds: readonly string[],
  songs: readonly CatalogPageSong[],
): Effect.Effect<void, never, LibraryStore> =>
  Effect.gen(function* () {
    if (songs.length === 0) return;
    const store = yield* LibraryStore;
    yield* store.addCandidates({ songs, seeds }, Date.now()).pipe(Effect.ignore);
    yield* Effect.promise(() => import("@/dj/djMoodLookup").then((m) => m.requestDjMoodFill()));
  });

/** Batches being picked now (`whileBatchQueues`): catalog writes wait for them. */
let batchesQueueing = 0;
/** Writes that came while a batch was picked, made once none is. */
const heldWrites: (() => void)[] = [];

/**
 * Runs [effect], a Magic Queue batch up to its songs being queued, with the
 * catalog writes of its radios' answers held until it ends (#1581): no
 * reader of the batch needs them (the offline fallback reads the catalog
 * only when no radio answered), so they leave its path.
 */
export const whileBatchQueues = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.suspend(() => {
    batchesQueueing += 1;
    return effect.pipe(
      Effect.ensuring(
        Effect.sync(() => {
          batchesQueueing -= 1;
          if (batchesQueueing > 0) return;
          for (const write of heldWrites.splice(0)) write();
        }),
      ),
    );
  });

/**
 * Adds the songs a page of a radio of [seeds] (a song radio's: every artist
 * its seed credits) played to the catalog, seen now, in one write, on a free
 * turn after any Magic Queue batch being picked is queued (`whileBatchQueues`).
 * Never fails: a write that can't be made is left out.
 */
export const noteRadio = (
  seeds: readonly string[],
  songs: readonly CatalogPageSong[],
): Effect.Effect<void, never, LibraryStore> =>
  Effect.gen(function* () {
    if (songs.length === 0) return;
    const note = yield* noteCandidates({ songs, seeds }, Date.now());
    if (batchesQueueing > 0) heldWrites.push(note);
    else note();
  });

/**
 * Adds an artist page's top songs to the catalog, with no radio. Only the
 * top songs: every song of a prolific artist (`allSongs`, up to the
 * playlist cap) would push the radios' songs out.
 */
const noteArtistPage = (page: NativeYtArtistPage) =>
  page.songs.length === 0
    ? Effect.void
    : noteCandidates({ songs: page.songs, seeds: [] }, Date.now()).pipe(
        Effect.map((note) => note()),
      );

/**
 * The artist page [browseId] alone, its top songs fed to the catalog
 * (`noteArtistPage`): how artist sections read a page.
 */
export const readArtistPage = (browseId: string) =>
  Effect.gen(function* () {
    const page = yield* (yield* YtMusic).artist(browseId);
    yield* noteArtistPage(page);
    return page;
  });
