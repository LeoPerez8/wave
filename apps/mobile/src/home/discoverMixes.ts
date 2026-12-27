import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
/** Discover's saved mix rows, built and reranked from ordered artist radios. */
import {
  artistMixNeedsChartSteps,
  artistMixSeedsSteps,
  blendDiscoverMix,
  discoverMixKeep,
  discoverMixesNewVideos,
  discoverMixCaption,
  discoverMixName,
  discoverMixRowsToBuild,
  discoverMixesBuilt,
  homeMixBuildsDue,
  rankedDiscoverMixesSteps,
  discoverMixesRerun,
  discoverMixesSection,
  genreMixSeedsSteps,
  faithfulGenreMixesSteps,
  mapSteps,
  type DiscoverMix,
  type RadioRankingPage,
  discoverRowTitle,
  mixesShown,
  mixRefreshAvoid,
  libraryCanSeedArtistMixes,
  libraryMixProfilesSteps,
  mixSectionOfId,
  parseDiscoverMixes,
  parseMixesShown,
  readMixSliders,
  rerankedDiscoverMixes,
  savedDiscoverMix,
  storedDiscoverMixes,
  storedMixesShown,
  undoneMixRefresh,
  type BlendedDiscoverMix,
  type DiscoverMixBlend,
  type DiscoverMixSeed,
  type DiscoverMixes,
  type DiscoverMixesSection,
  type MixRefreshAvoid,
  type MixSliders,
  type ShownMixes,
  type YtAlbumSong,
} from "@wave/core";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { Storage } from "expo-sqlite/kv-store";

import { type BackgroundWorkName, namedWork, runSteps } from "@/lib/stepped";
import { asBackgroundReads } from "@/library/backgroundReads";
import { settledTurnEffect as settledTurn } from "@/lib/backgroundWork";
import { recommendationTurnEffect as recommendationTurn } from "@/lib/recommendationWork";
import { makeExternalStore, type ExternalStore } from "@wave/client/externalStore";
import { withNetworkLog } from "@/lib/networkMeter";
import { persistedSetting, type PersistedSetting } from "@/lib/persistedSetting";
import { currentDislikedSongs, dislikedSongsNow, useDislikedSongs } from "@/library/dislikes";
import { libraryListQueries } from "@/library/hooks";
import { LibraryStore } from "@/library/LibraryStore";
import { type SongRow } from "@wave/client";
import { appRuntime } from "@/library/runtime";
import { useLibraryQuery } from "@/library/sharedQueries";
import { showToast } from "@/overlay/toast";
import { latestTasteProfile, tasteProfileForRecommendation } from "@/playback/TasteProfile";
import { dontPlayExplicit, useDontPlayExplicit } from "@/settings/dontPlayExplicit";
import { useYtMusicEnabled } from "@/settings/ytMusic";

import { currentHomeArrangement, useHomeArrangement } from "./homeArrangementSetting";
import { useDiscoverFocus } from "./discoverFocus";
import { lookedUpProfileOf } from "./artistGenres";
import { artistMixPools } from "./artistMixPools";
import {
  discoverSlidersNow,
  discoverLevelNow,
  setMixSlidersListener,
  useDiscoverLevel,
  type MixSectionId,
} from "./discoverMixLevel";
import { homeRecommendationSnapshot as recommendationSnapshot } from "./recommendationSnapshot";
import { homeTurnOf } from "./homeWork";
import { buildHomeMixes } from "./homeMixBuild";
import { askKnownVideosOf, knownVideosNow, refreshKnownVideos, useKnownVideos } from "./mixKnown";
import { noteMixesShown } from "./mixPreDownload";
import { similarOffline, withSimilar } from "./similarArtists";
import { chartArtists } from "./ytChart";
import { artistRadioCacheId } from "./cachedArtistRadio";
import { mixRadioPages, readMixArtistRadio } from "./mixArtistRadio";
import { mixRadioCacheIds, readMixRadios } from "./mixRadioReads";
import { readMixBuildLibrary } from "./mixBuildLibrary";
import { sharedRead } from "@/lib/sharedRead";
import { appLog } from "@/log/appLog";
import { online } from "@/native/waveNative";
import { runGenreMixBuild } from "./genreMixBuild";
import { forgetRenamedGenreMixes } from "./renamedGenreMixes";
import { queueMixArtistGenres, type ArtistLookupMeter } from "./mixArtistGenreLookup";
import { knownLibraryFinder } from "@/ytmusic/libraryFinder";
import { createMixReranker, sameSliders } from "./mixRerank";
import { rankingPopularity } from "@/library/radioPopularity";

export type { MixSectionId } from "./discoverMixLevel";

/** A build or re-rank takes no step while Home is out of sight (#1351). */
const recommendationTurnEffect = homeTurnOf(recommendationTurn);
const settledTurnEffect = homeTurnOf(settledTurn);

// Home's local answer is available before the recommendation index on a cold start.
let emptyLibrary = false;
const buildableRows = (): MixSectionId[] =>
  discoverMixRowsToBuild(currentHomeArrangement().discoverRows, { empty: emptyLibrary });

/** Artist mixes rank only their own radios, including on offline slider reranks. */
const radioMixes = (
  seeds: readonly DiscoverMixSeed[],
  inputs: MixBuildInputs,
  avoid: ReadonlySet<string> | undefined,
  live: boolean,
) =>
  Effect.gen(function* () {
    // A rerank reads every seed's cached radio in one read (#1580).
    const cached = live ? null : yield* mixRadioPages.getMany(mixRadioCacheIds(seeds));
    const pages = yield* readMixRadios(seeds, (artist) =>
      cached === null
        ? readMixArtistRadio(artist)
        : Effect.succeed(cached.get(artistRadioCacheId(artist.name)) ?? null),
    );
    const songs = pages.flat().flatMap((page) => page.songs);
    yield* inputs.matchRadios(songs);
    const sliders = discoverSlidersNow();
    const popularityOf = yield* rankingPopularity(sliders.popularity, songs);
    const profileOf = (name: string) => inputs.profiles.profileOf(name) ?? lookedUpProfileOf(name);
    // A mix never brings a disliked song; one disliked after the build leaves as it's blended (`useBlend`).
    const disliked = yield* Effect.promise(currentDislikedSongs);
    const mixes = yield* runSteps(
      rankedDiscoverMixesSteps(
        seeds.map((seed, i) => ({ seed, pages: pages[i] ?? [] })),
        {
          known: inputs.library.known,
          library: { ...inputs.library, graph: inputs.graph },
          taste: inputs.taste,
          profileOf,
          ...(popularityOf === undefined ? {} : { popularityOf }),
          disliked,
        },
        sliders,
        avoid,
        discoverLevelNow(),
      ),
      recommendationTurnEffect,
    );
    return { mixes, sliders };
  });

/** The sliders each build's mixes were ranked at: the section's `rankedWith` once they're saved. */
const rankedAt = new WeakMap<DiscoverMixes, MixSliders>();

/** Saves [built] as [id]'s mixes, with the sliders they were ranked at. */
const saveBuilt = (id: MixSectionId, built: DiscoverMixes): void => {
  SECTIONS[id].saved.set(built);
  // New mixes bring new songs to ask about (#1583).
  refreshKnownVideos();
  reranker.saved(id, rankedAt.get(built) ?? null);
};

/** Builds use the last completed indexes; derivations warm separately on focus. */
const readMixBuildInputs = Effect.gen(function* () {
  const snapshot = recommendationSnapshot.peek();
  const store = yield* LibraryStore;
  const { library, matchRadios } = yield* readMixBuildLibrary(
    snapshot.library,
    store,
    recommendationTurnEffect,
    knownLibraryFinder(),
  );
  const profiles = yield* runSteps(libraryMixProfilesSteps(library), recommendationTurnEffect);
  return {
    library,
    matchRadios,
    graph: snapshot.graph,
    taste: latestTasteProfile(),
    profiles,
  };
});

type MixBuildInputs = Effect.Success<typeof readMixBuildInputs>;

/**
 * The inputs rows building at the same time share: one read of the Library
 * and its genre profiles for all of them, not one each (#1437). A build that
 * starts after it finished reads them again.
 */
const sharedMixBuildInputs = sharedRead(readMixBuildInputs, { keepMs: 0 });
const mixBuildInputs: Effect.Effect<MixBuildInputs, unknown, LibraryStore | BackgroundWorkName> =
  sharedMixBuildInputs.get;

/** Ranks the saved seeds again from local inputs and cached radios, with the saved exclusions. */
const rerankedOf = (id: MixSectionId, saved: DiscoverMixes) =>
  Effect.gen(function* () {
    if (id === "genre-mixes") {
      const inputs = yield* genreMixInputs;
      const { seeds, avoid } = discoverMixesRerun(saved, inputs.library.artists);
      const sliders = discoverSlidersNow();
      const mixes = yield* runGenreMixBuild(
        faithfulGenreMixesSteps(seeds, inputs, sliders, avoid),
        () => Effect.void,
        (artist) => inputs.readRadio(artist),
        recommendationTurnEffect,
      );
      return { mixes: { ...saved, mixes }, sliders };
    }
    const inputs = yield* mixBuildInputs;
    const { seeds, avoid } = discoverMixesRerun(saved, inputs.library.artists);
    const avoidSongs = avoid.size === 0 ? undefined : avoid;
    const { mixes, sliders } = yield* radioMixes(seeds, inputs, avoidSongs, false);
    return { mixes: rerankedDiscoverMixes(saved, mixes), sliders };
  });

/**
 * Re-ranks a row's saved mixes at the sliders now (`rerankedOf`), at once
 * and offline, and saves them as the same build, so Home's tiles and the
 * mix pages crossfade to them; only when the sliders differ from those the
 * saved mixes were ranked at, which are kept with them (`mixRerank`). The
 * re-ranked set replaces itself in what a refresh avoids.
 */
const reranker = createMixReranker<MixSectionId, DiscoverMixes>({
  buildable: (id) => buildableRows().includes(id),
  slidersNow: discoverSlidersNow,
  saved: (id) => SECTIONS[id].saved.get(),
  building: (id) => SECTIONS[id].building.get(),
  rankedWith: {
    get: (id) => SECTIONS[id].rankedWith.get(),
    set: (id, sliders) => SECTIONS[id].rankedWith.set(sliders),
  },
  rank: (id, saved) => {
    const startedAt = Date.now();
    return appRuntime
      .runPromise(
        settledTurnEffect.pipe(
          Effect.andThen(Effect.result(rerankedOf(id, saved))),
          namedWork("Home mixes rerank"),
          asBackgroundReads,
        ),
      )
      .then((result) => {
        appLog(
          "info",
          "WaveTiming",
          `${discoverRowTitle(id)} rerank ${Result.isSuccess(result) ? "done" : "failed"} after=${Date.now() - startedAt}ms`,
        );
        return Result.isSuccess(result)
          ? { ranked: true as const, ...result.success }
          : { ranked: false as const };
      });
  },
  save: (id, mixes) => {
    const mixSection = SECTIONS[id];
    mixSection.saved.set(mixes);
    refreshKnownVideos();
    mixSection.shown.set(mixesShown(mixSection.shown.get(), mixes, Date.now()));
  },
});

setMixSlidersListener(reranker.rerank);

/**
 * Builds Artist mixes from the owner's all-time most played artists, picked
 * at random (`Math.random`) leaning towards the most played, and the
 * Library's when plays are short, then artists similar to the Library's when
 * its artists are too few (those the phone has read: `similarOffline`), then
 * the top artists of YouTube Music's chart while slots are left (read once a
 * week only then, else as kept: `chartArtists`). "nothing-to-build-from"
 * when there are no seeds (no plays, an empty Library and no chart), null
 * when no seed made a usable mix: either way what was saved stays, and a
 * later visit can try again. A refresh passes [avoid] (`mixRefreshAvoid`):
 * other artists, other songs.
 */
const buildArtistMixes = (inputs: MixBuildInputs, avoid?: MixRefreshAvoid) =>
  Effect.gen(function* () {
    const library = inputs.library;
    const pools = yield* withSimilar(
      { ...(yield* artistMixPools(library, avoid)), profileOf: inputs.profiles.profileOf },
      similarOffline,
    );
    const needsChart = yield* runSteps(artistMixNeedsChartSteps(pools), recommendationTurnEffect);
    const seeds = yield* runSteps(
      artistMixSeedsSteps(
        needsChart ? { ...pools, chart: yield* chartArtists } : pools,
        Math.random,
      ),
      recommendationTurnEffect,
    );
    if (seeds.length === 0) return "nothing-to-build-from" as const;
    const avoidSongs = avoid?.songs;
    const ranked = yield* radioMixes(seeds, inputs, avoidSongs, true);
    const built = discoverMixesBuilt(
      ranked.mixes,
      Date.now(),
      seeds,
      avoidSongs === undefined ? {} : { avoid: avoidSongs },
    );
    if (built !== null) rankedAt.set(built, ranked.sliders);
    return built;
  });

interface GenreBuildTiming extends ArtistLookupMeter {
  readonly page: (source: "cache" | "live") => void;
  readonly saved: () => void;
}

/** Reads genre mix inputs from local storage. A song's album tag precedes its artist profile. */
const genreMixInputs = Effect.gen(function* () {
  const { library, catalog } = yield* Effect.all(
    {
      library: recommendationSnapshot.library,
      catalog: recommendationSnapshot.catalog,
    },
    { concurrency: "unbounded" },
  );
  const store = yield* LibraryStore;
  const { profileOf: libraryProfileOf } = yield* runSteps(
    libraryMixProfilesSteps(library),
    recommendationTurnEffect,
  );
  const graph = recommendationSnapshot.peek().graph;
  const tags = new Map<string, string | null>();
  const hints = new Map<string, readonly string[]>();
  const readTags = (songs: Iterable<YtAlbumSong>) =>
    Effect.gen(function* () {
      const ids = yield* runSteps(
        mapSteps(songs, ({ videoId }) => videoId),
        recommendationTurnEffect,
      );
      const rows = yield* store.streamedSongGenres(ids);
      yield* runSteps(
        mapSteps(rows, ({ id, genre }) => {
          if (typeof id === "string") tags.set(id, genre);
        }),
        recommendationTurnEffect,
      );
      for (const [id, hinted] of yield* store.streamGenreHints(ids)) hints.set(id, hinted);
    });
  const catalogSongs = yield* runSteps(
    mapSteps(catalog, ({ song }) => song),
    recommendationTurnEffect,
  );
  const nonD = yield* runSteps(
    mapSteps(library.known.nonD, ({ song }) => song),
    recommendationTurnEffect,
  );
  yield* readTags(catalogSongs);
  yield* readTags(nonD);
  return {
    library: {
      ...library,
      graph,
      profileOf: (name: string) => libraryProfileOf(name) ?? lookedUpProfileOf(name),
    },
    known: library.known,
    catalog,
    catalogSongs,
    libraryProfileOf,
    taste: latestTasteProfile(),
    disliked: yield* Effect.promise(currentDislikedSongs),
    genreOf: (videoId: string) => tags.get(videoId),
    hintsOf: (videoId: string) => hints.get(videoId),
    readRadio: (artist: Pick<DiscoverMixSeed, "name" | "browseId">, timing?: GenreBuildTiming) =>
      Effect.gen(function* () {
        const id = artistRadioCacheId(artist.name);
        const live = timing !== undefined && online();
        const page = live
          ? yield* readMixArtistRadio(artist, timing.page).pipe(Effect.orElseSucceed(() => null))
          : yield* mixRadioPages.getFresh(id);
        if (page === null) return undefined;
        if (timing !== undefined) {
          if (!live) timing.page("cache");
          yield* Effect.forkDetach(queueMixArtistGenres(page.songs, libraryProfileOf, timing));
        }
        yield* readTags(page.songs);
        return { id, artists: [artist.name], songs: page.songs } satisfies RadioRankingPage;
      }),
  };
});

/** Whether this launch deleted the genre mixes kept under their old key (`forgetRenamedGenreMixes`). */
let renamedForgotten = false;

/**
 * Save the complete local families, then let short families widen by one artist at a time.
 * A refresh ([pulled]) that makes no mix saves nothing, so Home keeps the mixes it shows.
 */
const buildGenreMixes = (
  avoid: MixRefreshAvoid | undefined,
  timing: GenreBuildTiming,
  pulled: boolean,
) =>
  Effect.gen(function* () {
    if (!renamedForgotten) {
      renamedForgotten = true;
      forgetRenamedGenreMixes(Storage);
    }
    const inputs = yield* genreMixInputs;
    const seeds = yield* runSteps(
      genreMixSeedsSteps(inputs.library, avoid, Infinity),
      recommendationTurnEffect,
    );
    if (seeds.length === 0) return "nothing-to-build-from" as const;
    const sliders = discoverSlidersNow();
    const builtAt = Date.now();
    const built = (mixes: readonly DiscoverMix[], keepEmpty: boolean) =>
      discoverMixesBuilt(mixes, builtAt, seeds, {
        keepEmpty,
        ...(avoid === undefined ? {} : { avoid: avoid.songs }),
      });
    const snapshot = (mixes: readonly DiscoverMix[]) => built(mixes, true)!;
    const publish = (mixes: DiscoverMixes): void => {
      rankedAt.set(mixes, sliders);
      SECTIONS["genre-mixes"].nothingToBuildFrom.set(false);
      saveBuilt("genre-mixes", mixes);
      if (mixes.mixes.length > 0) timing.saved();
    };
    let saved: DiscoverMixes | undefined;
    yield* runGenreMixBuild(
      faithfulGenreMixesSteps(seeds, inputs, sliders, avoid?.songs),
      (mixes, phase) =>
        Effect.gen(function* () {
          if (mixes.length > 0) {
            saved = snapshot(mixes);
            publish(saved);
          }
          if (phase === "local")
            yield* Effect.forkDetach(
              queueMixArtistGenres(inputs.catalogSongs, inputs.libraryProfileOf, timing),
            );
        }),
      (artist) => inputs.readRadio(artist, timing),
      recommendationTurnEffect,
    );
    if (saved !== undefined) return saved;
    // A completed empty attempt records the day without leaving yesterday's mixes on Home;
    // a refresh's keeps them (`refreshMixes` says it couldn't make new ones).
    const empty = built([], !pulled);
    if (empty === null) return null;
    publish(empty);
    return empty;
  });

/** What a build made, for its line in the app log. */
const builtOutcome = (built: DiscoverMixes | null | "nothing-to-build-from"): string => {
  if (built === "nothing-to-build-from") return "nothing to build from";
  const count = built?.mixes.length ?? 0;
  return count === 0 ? "no mix" : count === 1 ? "1 mix" : `${count} mixes`;
};

/** Each row builds independently from the last completed inputs. */
const loggedBuild = (ids: readonly MixSectionId[], pulled: boolean, avoid?: MixRefreshAvoid) =>
  Effect.suspend(() => {
    const genre = ids.includes("genre-mixes");
    const startedAt = Date.now();
    let first: number | undefined;
    const pages = { live: 0, cache: 0 };
    let deezerArtists = 0;
    let deezerBytes = 0;
    let done = false;
    // The build's own bytes, kept for the line that counts its Deezer lookups once they're done.
    let buildBytes = 0;
    let lookupsLogged = false;
    // The Deezer lookups the build queued run on after it (`queueMixArtistGenres`): a second
    // line counts them all once they finish, so before and after compare the real data use.
    const logLookups = (): void => {
      if (lookupsLogged) return;
      lookupsLogged = true;
      appLog(
        "info",
        "WaveTiming",
        `Genre mixes Deezer lookups done after=${Date.now() - startedAt}ms deezerArtists=${deezerArtists} deezerBytes=${deezerBytes} bytes=${buildBytes + deezerBytes}`,
      );
    };
    const timing: GenreBuildTiming = {
      page: (source) => {
        pages[source]++;
      },
      saved: () => {
        first ??= Date.now() - startedAt;
      },
      lookup: () => {
        deezerArtists++;
      },
      received: (bytes) => {
        deezerBytes += bytes;
      },
      settled: () => {
        if (done) logLookups();
      },
    };
    return withNetworkLog(
      `${ids.length === 1 ? discoverRowTitle(ids[0]!) : "Home mixes"} ${pulled ? "refresh" : "build"}`,
      buildHomeMixes(
        ids,
        Effect.void,
        (id) =>
          id === "genre-mixes"
            ? buildGenreMixes(avoid, timing, pulled)
            : Effect.flatMap(mixBuildInputs, (inputs) => buildArtistMixes(inputs, avoid)),
        settledTurnEffect,
      ).pipe(asBackgroundReads),
      (results) =>
        results
          .map(
            ({ id, result }) =>
              `${discoverRowTitle(id)}: ${Result.isSuccess(result) ? builtOutcome(result.success) : "failed"}`,
          )
          .join(", "),
      genre
        ? (durationMs, bytes) => {
            done = true;
            buildBytes = bytes;
            appLog(
              "info",
              "WaveTiming",
              `Genre mixes first=${first === undefined ? "none" : `${first}ms`} done=${durationMs}ms radioLive=${pages.live} radioCache=${pages.cache} deezerArtists=${deezerArtists} bytes=${bytes + deezerBytes}`,
            );
          }
        : undefined,
    );
  });

/** When a build made no mixes: try again after a while, not on every visit. */
const RETRY_MS = 10 * 60 * 1000;

/** One of Home's mix sections: its saved mixes, its build and how a build is going. */
interface MixSection {
  /**
   * The mixes last built, kept on this phone (not synced: they're built from
   * its plays). Mixes saved in an older format read as none (Core's
   * `parseDiscoverMixes`), so they're built again on the next Home visit.
   */
  readonly saved: PersistedSetting<DiscoverMixes | null>;
  /**
   * Whether the last build found no seeds at all: the section hides instead
   * of showing its skeleton. Kept on the phone, so a Library that has
   * nothing to build from doesn't flash a skeleton on every launch.
   */
  readonly nothingToBuildFrom: PersistedSetting<boolean>;
  /**
   * The sets of mixes the section showed today (Core's `mixesShown`): what
   * a refresh avoids. The day's automatic build starts it afresh.
   */
  readonly shown: PersistedSetting<ShownMixes[]>;
  /**
   * How long a build that found nothing to build from waits for the next:
   * none for Artist mixes, so the visit after an import builds at once;
   * a while for Genre mixes, whose Library may have no eligible family.
   */
  readonly nothingRetryMs: number;
  /**
   * A build going on: Home coming back into focus meanwhile doesn't start
   * another, and the section says it's updating over the saved mixes.
   */
  readonly building: ExternalStore<boolean>;
  readonly failed: ExternalStore<boolean>;
  /** After a build that made no mixes: no build before then (ms since the epoch). */
  retryAt: number | null;
  /**
   * The sliders the saved mixes were last ranked at, kept with them so
   * mixes loaded at startup don't re-rank (#1564); null: not known (saved
   * by a Wave from before it, or put back by an Undo).
   */
  readonly rankedWith: PersistedSetting<MixSliders | null>;
}

const flag = (key: string) =>
  persistedSetting<boolean>({
    key,
    read: (stored) => stored === "1",
    write: (value) => (value ? "1" : null),
  });

const section = (key: string, nothingRetryMs: number, keepEmpty = false): MixSection => ({
  saved: persistedSetting<DiscoverMixes | null>({
    key,
    read: (stored) => parseDiscoverMixes(stored, { keepEmpty }),
    write: (mixes) => (mixes === null ? null : storedDiscoverMixes(mixes)),
    // Stringified and written on a later turn, not on the one that re-ranked or built them (#1582).
    asyncWrite: true,
  }),
  nothingToBuildFrom: flag(`${key}.nothingToBuildFrom`),
  shown: persistedSetting<ShownMixes[]>({
    key: `${key}.shown`,
    read: parseMixesShown,
    write: (memory) => (memory.length === 0 ? null : storedMixesShown(memory)),
  }),
  nothingRetryMs,
  building: makeExternalStore(false),
  failed: makeExternalStore(false),
  retryAt: null,
  rankedWith: persistedSetting<MixSliders | null>({
    key: `${key}.rankedWith`,
    read: (stored) => (stored === null ? null : readMixSliders(stored)),
    // Kept at the defaults too: nothing kept means not known.
    write: (sliders) =>
      sliders === null
        ? null
        : JSON.stringify({ faithfulness: sliders.faithfulness, popularity: sliders.popularity }),
    equals: (a, b) => (a === null || b === null ? a === b : sameSliders(a, b)),
  }),
});

const SECTIONS: Record<MixSectionId, MixSection> = {
  // Discover mixes' key: Artist mixes took its place.
  "artist-mixes": section("home.discoverMixes", 0),
  "genre-mixes": section("home.faithfulGenreMixes", RETRY_MS, true),
};

// A re-blend asks which of the saved mixes' new songs the owner knows now, not every video (#1583).
askKnownVideosOf(() =>
  discoverMixesNewVideos(Object.values(SECTIONS).map((section) => section.saved.get())),
);

/** The exact saved pool a tap resolves against the Library. A rebuild replaces it. */
export const savedMixById = (id: string) =>
  SECTIONS[mixSectionOfId(id)].saved.get()?.mixes.find((mix) => mix.id === id);

/** The saved mix behind a queue's persisted Discover context, if it still exists. */
export const savedDiscoverMixForContinuation = (id: string) => {
  const mix = savedMixById(id);
  return mix === undefined
    ? null
    : {
        mix,
        title: discoverMixCaption(
          blendDiscoverMix(mix, { level: 5 }),
          currentLocalisation().strings,
        ).title,
      };
};

/**
 * Starts each due row independently ([played]: the owner has counted plays).
 * Saved mixes remain visible until that row saves a successful build.
 */
const refresh = (played: boolean, onlyEmpty = false): void => {
  const ids = homeMixBuildsDue(
    (Object.keys(SECTIONS) as MixSectionId[])
      .filter((id) => !onlyEmpty || SECTIONS[id].saved.get() === null)
      .map((id) => ({
        id,
        saved: SECTIONS[id].saved.get(),
        building: SECTIONS[id].building.get(),
        retryAt: SECTIONS[id].retryAt,
      })),
    {
      now: Date.now(),
      played,
      discover: { rows: currentHomeArrangement().discoverRows, empty: emptyLibrary },
      // Mixes seeded from the chart alone give way once the Library can seed.
      librarySeeds: libraryCanSeedArtistMixes(recommendationSnapshot.peek().library?.artists ?? []),
    },
  );
  if (ids.length === 0) {
    return;
  }
  // Claim every row before yielding: another focus callback cannot launch it again.
  for (const id of ids) {
    SECTIONS[id].building.set(true);
    SECTIONS[id].failed.set(false);
  }
  // Save each row as soon as its radios finish.
  for (const id of ids) {
    const mixSection = SECTIONS[id];
    void appRuntime
      .runPromise(Effect.result(loggedBuild([id], false)))
      .then((attempt) => {
        const result = Result.isSuccess(attempt)
          ? attempt.success[0]!.result
          : Result.fail(attempt.failure);
        const built = Result.isSuccess(result) ? result.success : null;
        mixSection.failed.set(built === null);
        if (built !== null && built !== "nothing-to-build-from") {
          mixSection.retryAt = null;
          mixSection.nothingToBuildFrom.set(false);
          saveBuilt(id, built);
          mixSection.shown.set(mixesShown([], built, Date.now()));
        } else if (built === "nothing-to-build-from") {
          const wait = mixSection.nothingRetryMs;
          mixSection.retryAt = wait === 0 ? null : Date.now() + wait;
          mixSection.nothingToBuildFrom.set(true);
        } else {
          mixSection.retryAt = Date.now() + RETRY_MS;
          if (Result.isSuccess(result)) mixSection.nothingToBuildFrom.set(false);
        }
      })
      .catch(() => {
        mixSection.failed.set(true);
        mixSection.retryAt = Date.now() + RETRY_MS;
      })
      .finally(() => {
        mixSection.building.set(false);
        reranker.afterward(id);
      });
  }
};

/** The toast after a refresh saved new mixes; its Undo puts the previous ones back. */

/**
 * Builds [id]'s mixes again now, for new ones (the owner tapped its refresh
 * or Try again, or pulled Home down): only that section, whether or not a build is
 * due, its new mixes avoiding the seeds and new songs it showed today where
 * others are left (Core's `mixRefreshAvoid`). Does nothing while the
 * section builds. Its saved mixes stay, "Updating…" in the header, until
 * the new ones are saved and crossfade in, counting as the section's build
 * for the day; a "New mixes" toast then offers Undo (no toast when [toast]
 * is false, as for Home's pull), which puts the
 * previous set back while the toast shows. A refresh that makes no mixes
 * keeps the current mixes and says so. Mixes reuse fresh radios or
 * read their first pages with an eight-second network deadline.
 */
export const refreshMixes = (id: MixSectionId, toast = true): void => {
  const mixSection = SECTIONS[id];
  if (!buildableRows().includes(id) || mixSection.building.get()) return;
  const { saved, shown, building } = mixSection;
  const now = Date.now();
  const previous = saved.get();
  const memory = previous === null ? shown.get() : mixesShown(shown.get(), previous, now);
  building.set(true);
  mixSection.failed.set(false);
  void appRuntime
    .runPromise(Effect.result(loggedBuild([id], true, mixRefreshAvoid(memory, now))))
    .then((result) => {
      const row = Result.isSuccess(result)
        ? result.success[0]!.result
        : Result.fail(result.failure);
      const built = Result.isSuccess(row) ? row.success : null;
      if (built === null || built === "nothing-to-build-from") {
        mixSection.failed.set(true);
        return;
      }
      mixSection.retryAt = null;
      mixSection.nothingToBuildFrom.set(false);
      saveBuilt(id, built);
      shown.set(mixesShown(memory, built, Date.now()));
      if (!toast || previous === null || (id === "genre-mixes" && previous.mixes.length === 0))
        return;
      const { strings } = currentLocalisation();
      void showToast(strings.discover.newMixes, {
        label: strings.discover.undo,
        run: () => {
          // Another build saved since: Undo would throw its mixes away.
          if (saved.get() !== built || building.get()) return;
          const undone = undoneMixRefresh(previous, built, Date.now());
          saved.set(undone);
          refreshKnownVideos();
          // It was ranked at the sliders of its time, not known now: the next focus ranks it again.
          reranker.saved(id, null);
          shown.set(mixesShown(shown.get(), undone, Date.now()));
        },
      });
    })
    .catch(() => mixSection.failed.set(true))
    .finally(() => {
      building.set(false);
      reranker.afterward(id);
    });
};

/**
 * How [id]'s saved mixes are blended now: its level, leaving out Library
 * songs [tracks] (the Library's songs by id) doesn't have, new songs the
 * owner streamed or put in a playlist since the build (as of the last
 * re-blend, `refreshKnownVideos`), songs the owner disliked, and explicit songs while Don't play
 * explicit is on (Core's `discoverMixKeep`). Without [tracks] (Home, which
 * doesn't read every song; or the Library not read yet), every one counts
 * as there, flagged as the build saw it.
 */
const useBlend = (
  id: MixSectionId,
  tracks: ReadonlyMap<number, SongRow> | null,
): DiscoverMixBlend => {
  const level = useDiscoverLevel();
  const dontPlayExplicit = useDontPlayExplicit();
  const knownVideos = useKnownVideos();
  const disliked = useDislikedSongs();
  return useMemo(
    () => ({
      level,
      keep: discoverMixKeep({
        dontPlayExplicit,
        library: tracks,
        disliked,
        ...(knownVideos === null ? {} : { knownVideos }),
      }),
    }),
    [level, tracks, dontPlayExplicit, knownVideos, disliked],
  );
};

/**
 * [mix]'s songs that stream, in its order: its new songs and its familiar
 * songs the phone has no file for. What its Download downloads.
 */
export const newSongsOf = (mix: BlendedDiscoverMix): YtAlbumSong[] =>
  mix.songs.flatMap((song) => (song.source === "stream" ? [song.song] : []));

/** The Library's songs by id (the shared `songs` query), or null until it's read. */
export const useLibraryTracks = (): ReadonlyMap<number, SongRow> | null => {
  const songs = useLibraryQuery(libraryListQueries.songs, null);
  return useMemo(
    () => (songs === null ? null : new Map(songs.map((song) => [song.id, song]))),
    [songs],
  );
};

/**
 * What the Home mix section [id] shows (`discoverMixesSection`): the last
 * mixes built, blended by its level (saying they're updating while a
 * rebuild runs), a skeleton while the first ones build, or nothing while YT
 * Music is off, or for Genre mixes while the Library is [empty] (no tagged
 * songs). The screen warms both rows through `useDiscoverMixesFocus`.
 */
export const useDiscoverMixes = (
  id: MixSectionId,
  empty = false,
  active = true,
  drawn = active,
): DiscoverMixesSection => {
  const shown = useMixesSection(id, empty, active);
  // The start of what Home shows is fetched ahead on Wi-Fi.
  useEffect(() => noteMixesShown(id, shown, drawn), [id, shown, drawn]);
  return shown;
};

/** What the mix section [id] shows (`useDiscoverMixes`), read without fetching anything ahead. */
const useMixesSection = (
  id: MixSectionId,
  empty: boolean,
  active: boolean,
): DiscoverMixesSection => {
  const { saved, nothingToBuildFrom, building, failed } = SECTIONS[id];
  const enabled = useYtMusicEnabled();
  const mixes = saved.useValue();
  const blend = useBlend(id, null);
  const nothing = nothingToBuildFrom.useValue();
  const rebuilding = useSyncExternalStore(building.subscribe, building.get);
  const buildFailed = useSyncExternalStore(failed.subscribe, failed.get);
  return useMemo(
    () =>
      discoverMixesSection(mixes, {
        ytMusic: enabled && active,
        nothingToBuildFrom: nothing,
        blend,
        building: rebuilding,
        failed: buildFailed,
        noTaggedSongs: id === "genre-mixes" && empty,
      }),
    [id, mixes, enabled, active, nothing, blend, rebuilding, buildFailed, empty],
  );
};

/**
 * The Artist mixes as DJ reads them for its grid (Core's `djOpeningGrid`):
 * what their row would show, or nothing while the arrangement doesn't build
 * them (their row removed, and no empty Library's Magic Queue row to feed).
 * It starts no build and leaves what Home fetches ahead as it is.
 */
export const useBuiltArtistMixes = (): DiscoverMixesSection =>
  useMixesSection("artist-mixes", false, buildableRows().includes("artist-mixes"));

/**
 * The mix [id] as last built (an artist or a genre mix), blended by its
 * section's level with the Library songs [tracks] has (`useLibraryTracks`),
 * or null when there's none (YT Music off, rebuilt without it, or too short
 * with Don't play explicit on: Core's `savedDiscoverMix`).
 */
export const useDiscoverMix = (
  id: string,
  tracks: ReadonlyMap<number, SongRow> | null,
): BlendedDiscoverMix | null => {
  const sectionId = mixSectionOfId(id);
  const enabled = useYtMusicEnabled();
  const mixes = SECTIONS[sectionId].saved.useValue();
  const blend = useBlend(sectionId, tracks);
  // Opening a mix's page or menu re-blends it with what the owner knows now.
  useEffect(refreshKnownVideos, []);
  return useMemo(
    () => (enabled ? savedDiscoverMix(mixes, id, blend) : null),
    [enabled, mixes, id, blend],
  );
};

/** Re-blend at tap time without subscribing Home to the full Library. */
export const currentDiscoverMix = (id: string, tracks: ReadonlyMap<number, SongRow>) => {
  const knownVideos = knownVideosNow();
  return savedDiscoverMix(SECTIONS[mixSectionOfId(id)].saved.get(), id, {
    level: discoverLevelNow(),
    keep: discoverMixKeep({
      dontPlayExplicit: dontPlayExplicit(),
      library: tracks,
      disliked: dislikedSongsNow(),
      ...(knownVideos === null ? {} : { knownVideos }),
    }),
  });
};

/** The mix [id]'s title as its page says it, whatever its level; null when none has that id, or with YT Music off. */
export const useDiscoverMixTitle = (id: string | null): string | null => {
  const { strings } = useLocalisation();
  const enabled = useYtMusicEnabled();
  const mixes = SECTIONS[mixSectionOfId(id ?? "")].saved.useValue();
  const mix = enabled && id !== null ? mixes?.mixes.find((saved) => saved.id === id) : undefined;
  return mix === undefined ? null : strings.discover.mixTitle(discoverMixName(mix.seed, strings));
};

/** Only buildable rows warm inputs on focus or when the owner adds one back. */
const focusMixes = (played: boolean): void => {
  if (buildableRows().length === 0) return;
  for (const id of buildableRows()) reranker.rerank(id);
  refreshKnownVideos();
  const previousLibrary = recommendationSnapshot.peek().library;
  void appRuntime
    .runPromise(recommendationSnapshot.library)
    .then((library) => {
      // A newly completed index can provide seeds a cold or empty Library did not have.
      if (library !== previousLibrary) refresh(played);
      void appRuntime
        .runPromise(tasteProfileForRecommendation(library).pipe(namedWork("Taste profile")))
        .catch(() => {});
    })
    .catch(() => {});
  const previousGraph = recommendationSnapshot.peek().graph;
  if (buildableRows().includes("genre-mixes"))
    void appRuntime
      .runPromise(recommendationSnapshot.graph.pipe(namedWork("Artist graph")))
      .then((graph) => {
        const genre = SECTIONS["genre-mixes"];
        if (graph !== previousGraph && genre.saved.get() === null) {
          genre.retryAt = null;
          refresh(played, true);
        }
      })
      .catch(() => {});
  // Focus changes leave the in-flight attempt running to completion.
  refresh(played);
};

export const useDiscoverMixesFocus = (
  enabled: boolean,
  played: boolean | undefined,
  empty = false,
): void => {
  const { discoverRows } = useHomeArrangement();
  // Slider reranks and refreshes read it before Home's first focus too.
  useEffect(() => {
    emptyLibrary = empty;
  }, [empty]);
  const focus = useCallback(
    (hasPlays: boolean) => {
      emptyLibrary = empty;
      if (discoverMixRowsToBuild(discoverRows, { empty }).length > 0) focusMixes(hasPlays);
    },
    [empty, discoverRows],
  );
  useDiscoverFocus(enabled, played, focus);
};
