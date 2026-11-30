import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import { mapSteps, type CatalogSong } from "@wave/core";
import type { CandidatesAdded } from "@wave/client/db/candidateCatalog";
import { runSteps, type BackgroundWorkName, type Turn } from "../lib/stepped.ts";
import type { LibraryStore } from "../library/LibraryStore.ts";

import { readCatalogInputs } from "./catalogInputs.ts";

const readMixCatalogWithIds = (
  store: Pick<LibraryStore["Service"], "mixCatalog" | "graphRadios">,
  between: Turn,
) =>
  // The catalog and its radios, each as one page: two reads, whatever their size (#1351).
  readCatalogInputs(
    () => store.mixCatalog,
    () => store.graphRadios,
    between,
    (entry) => entry.videoId,
  );

export const readMixCatalog = (
  store: Pick<LibraryStore["Service"], "mixCatalog" | "graphRadios">,
  between: Turn,
) =>
  Effect.gen(function* () {
    const catalog = yield* readMixCatalogWithIds(store, between);
    return yield* runSteps(
      mapSteps(catalog, ({ videoId: _lookupId, ...entry }) => entry),
      between,
    );
  });

/** The reads a kept catalog takes: whole, or the songs a write wrote. */
export type KeptMixCatalogReads = Pick<
  LibraryStore["Service"],
  "mixCatalog" | "graphRadios" | "mixCatalogOf"
>;

/** The oldest radio of [entries] (Infinity with none). */
const oldestRadio = (entries: Iterable<CatalogSong>): number => {
  let oldest = Infinity;
  for (const entry of entries)
    for (const radio of entry.radios) oldest = Math.min(oldest, radio.lastSeenAt);
  return oldest;
};

/**
 * The candidate catalog as Home's mixes read it (`readMixCatalog`), kept
 * between reads (#1587): after a catalog add ([added]) a read takes out what
 * left, as the add's prune took it out, and reads again only the songs it
 * wrote. A song it didn't touch is the same object as before, so the artist
 * graph takes in only what changed. An add that doesn't say what it did
 * makes the next read whole.
 */
export const createKeptMixCatalog = () => {
  let kept: Map<string, CatalogSong> | null = null;
  let list: readonly CatalogSong[] = [];
  let oldest = Infinity;
  type Pending = { written: Set<string>; leaving: Set<string>; radiosSeenBefore: number };
  const nothing = (): Pending => ({
    written: new Set(),
    leaving: new Set(),
    radiosSeenBefore: -Infinity,
  });
  let pending = nothing();
  let whole = true;
  const reading = Semaphore.makeUnsafe(1);
  return {
    /** A catalog add happened; [added] says what it wrote and what left (absent: unknown). */
    added: (added?: CandidatesAdded): void => {
      if (added === undefined) {
        whole = true;
        return;
      }
      for (const id of added.written) pending.written.add(id);
      for (const id of added.leaving.songs) pending.leaving.add(id);
      pending.radiosSeenBefore = Math.max(pending.radiosSeenBefore, added.leaving.radiosSeenBefore);
    },
    read: (
      store: KeptMixCatalogReads,
      between: Turn,
    ): Effect.Effect<readonly CatalogSong[], unknown, BackgroundWorkName> =>
      Semaphore.withPermit(
        reading,
        Effect.suspend(() => {
          const from = kept;
          const taken = pending;
          pending = nothing();
          const untouched =
            taken.written.size === 0 && taken.leaving.size === 0 && taken.radiosSeenBefore < oldest;
          if (from !== null && !whole && untouched) return Effect.succeed(list);
          const readWhole = from === null || whole;
          whole = false;
          kept = null;
          return Effect.gen(function* () {
            const songs = new Map<string, CatalogSong>();
            // The oldest radio kept: a prune whose cutoff is older takes out none.
            let least = oldest;
            if (readWhole) {
              const catalog = yield* readMixCatalogWithIds(store, between);
              yield* runSteps(
                (function* () {
                  for (const { videoId, ...entry } of catalog) {
                    songs.set(videoId, entry);
                    yield;
                  }
                })(),
                between,
              );
            } else {
              // A Map keeps each key where it was first set: the catalog's (rowid) order.
              for (const [id, entry] of from) if (!taken.leaving.has(id)) songs.set(id, entry);
              const cutoff = taken.radiosSeenBefore;
              if (cutoff >= least) {
                yield* runSteps(
                  (function* () {
                    let step = 0;
                    for (const [id, entry] of songs) {
                      if (entry.radios.some((radio) => radio.lastSeenAt <= cutoff))
                        songs.set(id, {
                          ...entry,
                          radios: entry.radios.filter((radio) => radio.lastSeenAt > cutoff),
                        });
                      if (++step % 64 === 0) yield;
                    }
                  })(),
                  between,
                );
                least = oldestRadio(songs.values());
              }
              const written = [...taken.written];
              yield* between;
              const fresh = yield* store.mixCatalogOf(written);
              const found = new Set<string>();
              for (const { videoId, ...entry } of fresh) {
                found.add(videoId);
                songs.set(videoId, entry);
                least = Math.min(least, oldestRadio([entry]));
              }
              for (const id of written) if (!found.has(id)) songs.delete(id);
            }
            const values = [...songs.values()];
            kept = songs;
            list = values;
            oldest = readWhole ? oldestRadio(values) : least;
            return list;
          }).pipe(
            Effect.onExit((exit) =>
              Effect.sync(() => {
                if (exit._tag !== "Success") whole = true;
              }),
            ),
          );
        }),
      ),
  };
};
