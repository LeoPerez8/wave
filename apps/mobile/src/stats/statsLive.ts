import { loadRecapStories } from "@wave/client/db/recapStories";
import { statsGenrePage } from "@wave/client/db/statsGenreQuery";
import { artistListeningStats, statsQueries } from "@wave/client/db/statsQueries";
import {
  availableRecaps,
  createKeptRecapAvailability,
  recapId,
  recapWindow,
  type CountedListening,
  type RecapPeriod,
} from "@wave/core";
import * as Effect from "effect/Effect";

import { type BackgroundWorkName, namedWork, runSteps, type Turn } from "@/lib/stepped";
import { LibraryStore, type LibraryStoreError } from "@/library/LibraryStore";

import { monthZone } from "./recapAvailability";
import type { LoadedRecap, Stats } from "./Stats";

/** `period`'s Recap from the store, or null when it has none at `now`. */
const loadRecap = (
  store: LibraryStore["Service"],
  period: RecapPeriod,
  now: number,
): Effect.Effect<LoadedRecap | null, LibraryStoreError, BackgroundWorkName> =>
  Effect.gen(function* () {
    const listening = yield* readRecapListening(store, period, Effect.yieldNow);
    const id = recapId(period);
    if (!availableRecaps(listening, now).some((available) => recapId(available) === id)) {
      return null;
    }
    const { lyricsAndGenreLookupsEnabled } = yield* Effect.promise(
      () => import("@/settings/lyricsAndGenre"),
    );
    const plays = yield* store.recapPlays(recapWindow(period), lyricsAndGenreLookupsEnabled());
    return yield* loadRecapStories(store, { period, listening, plays });
  });

/** Stories retain only the requested period, quarter sums unchanged; source reads still yield. */
const readRecapListening = (
  store: LibraryStore["Service"],
  period: RecapPeriod,
  between: Turn,
): Effect.Effect<readonly CountedListening[], LibraryStoreError, BackgroundWorkName> =>
  Effect.gen(function* () {
    const window = recapWindow(period);
    const quarters = new Map<number, number>();
    yield* readListeningPages(store, between, window, (entry) => {
      if (entry.startedAt >= window.from! && entry.startedAt <= window.to)
        quarters.set(entry.startedAt, (quarters.get(entry.startedAt) ?? 0) + entry.listenedMs);
    });
    function* collect(): Generator<void, CountedListening[]> {
      const rows: CountedListening[] = [];
      for (const [startedAt, listenedMs] of quarters) {
        rows.push({ startedAt, listenedMs });
        yield;
      }
      return rows;
    }
    return yield* runSteps(collect(), between);
  });

/** Sole bounded listening source seam; no calendar policy is passed to SQLite. */
const readListeningPages = (
  store: LibraryStore["Service"],
  between: Turn,
  window: ReturnType<typeof recapWindow>,
  add: (entry: CountedListening) => void,
): Effect.Effect<void, LibraryStoreError, BackgroundWorkName> =>
  Effect.gen(function* () {
    let after = 0;
    for (;;) {
      yield* between;
      const page = yield* store.countedListeningPage(after, window);
      for (const entry of page.rows) add(entry);
      if (page.next === null) break;
      after = page.next;
    }
  });

/** The history's pages Recap availability read, kept between reads (#1622). */
interface KeptRecapPages {
  readonly pages: ReturnType<typeof createKeptRecapAvailability>;
  /** The `listeningHistoryVersion` the pages kept are at least as new as; null: none read. */
  version: number | null;
}

/**
 * Bounded source pages and stepped Core decisions; every source/CPU stage starts on a free turn.
 * Only the pages from the lowest play written since the last read are read again (#1622): a play
 * kept up to date every 15 s re-reads the history's last page, not all of it.
 */
const readRecapAvailability = (
  store: LibraryStore["Service"],
  kept: KeptRecapPages,
  now: number,
  between: Turn,
  scope: "released" | "includePending",
): Effect.Effect<readonly RecapPeriod[], LibraryStoreError, BackgroundWorkName> =>
  Effect.gen(function* () {
    // Taken before any page is read: a write after it is one the next read re-reads.
    const version = store.listeningHistoryVersion.get();
    kept.pages.inZone(monthZone(now));
    kept.pages.changed(kept.version === null ? 0 : store.listeningHistoryChangedFrom(kept.version));
    kept.version = version;
    for (let after = kept.pages.readFrom(); after !== null; after = kept.pages.readFrom()) {
      yield* between;
      const page = yield* store.countedListeningPage(after);
      kept.pages.add({ after, rows: page.rows, next: page.next });
    }
    return yield* runSteps(kept.pages.finish(now, scope), between);
  });

/** Stats over the Library's play history (`Stats`'s layer builds it on first use). */
export const make = Effect.gen(function* () {
  const store = yield* LibraryStore;
  const keptRecapPages: KeptRecapPages = { pages: createKeptRecapAvailability(), version: null };
  const includeStreamedGenres = Effect.promise(async () => {
    const { lyricsAndGenreLookupsEnabled } = await import("@/settings/lyricsAndGenre");
    return lyricsAndGenreLookupsEnabled();
  });
  const stats: Stats["Service"] = {
    ...statsQueries(store, includeStreamedGenres),
    genre: (key, period) => statsGenrePage(store, includeStreamedGenres, key, period),
    listening: (period) => Effect.suspend(() => store.statsListening(period, Date.now())),
    artist: (artistId, strings) => artistListeningStats(store, artistId, strings),
    recaps: (now, between, scope = "released") =>
      readRecapAvailability(store, keptRecapPages, now, between, scope).pipe(
        namedWork("Recap availability"),
      ),
    recapHistoryVersion: store.listeningHistoryVersion,
    recap: (period) =>
      Effect.suspend(() => loadRecap(store, period, Date.now())).pipe(namedWork("Recap load")),
  };
  return stats;
});
