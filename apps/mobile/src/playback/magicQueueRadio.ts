/** Magic Queue reads its seed's radio and ranks it with the last available Wave signals. */
import { soundDemand } from "@/dj/soundDemand";
import {
  catalogSeedKey,
  magicRadioPagesSteps,
  isRadioAudio,
  djFirstRadioSong,
  djRadioSongAllowed,
  djMoodFiltered,
  djMoodFilteredSteps,
  djFirstMoodFit,
  djFirstSongPick,
  djVarietyMoodPools,
  djVarietyMoodPoolsSteps,
  DJ_FIRST_UNKNOWN_WAIT_MS,
  libraryFinderSteps,
  type MixKnownSongs,
  magicLibraryMapperSteps,
  magicVarietySession,
  magicLibrarySongs,
  magicRadioExclusionsSteps,
  magicRadioReadPlan,
  magicFaithfulGenreProfile,
  magicSeedProfile,
  genreProfile,
  isExplicit,
  streamedTrackId,
  magicYtSong,
  MAGIC_QUEUE_TRANSITIONS_EXPERIMENT,
  magicQueueRunsWithoutYtMusic,
  magicSessionDisliked,
  availableMagicSongsSteps,
  filterSteps,
  mapSteps,
  radioRankingLibrarySteps,
  rankRadioSongsSteps,
  type ArtistGraph,
  type CatalogSong,
  type DjAudioFeatures,
  type DjCandidatePools,
  type DjMoodFit,
  type GenreProfileOf,
  type MagicRanking,
  type MagicSession,
  type MagicSong,
  type StreamGenres,
  type MixSliders,
  type TasteProfile,
  type YtAlbumSong,
  type RankedRadioSong,
  type RadioRankingLibrary,
} from "@wave/core";
import * as Effect from "effect/Effect";
import * as Deferred from "effect/Deferred";
import * as Fiber from "effect/Fiber";

import { lookedUpProfileOf, magicProfileOfSteps } from "@/home/artistGenres";
import { freeTurnEffect } from "@/lib/backgroundWork";
import { magicSessionMoodsNow } from "@/lib/discoverSettings";
import { runSteps } from "@/lib/stepped";
import { dislikedSongsNow, loadDislikes } from "@/library/dislikes";
import { rankingPopularity } from "@/library/radioPopularity";
import { LibraryStore } from "@/library/LibraryStore";
import { songHasFile, type SongRow, type ArtistRow } from "@wave/client";
import { online } from "@/native/waveNative";
import { WaveYtMusic } from "@/native/waveYtMusic";
import { dontPlayExplicit } from "@/settings/dontPlayExplicit";
import { ytMusicEnabled } from "@/settings/ytMusic";
import { YtMusic } from "@/ytmusic/YtMusic";
import type { SongRadioSeed } from "./songRadioSession";
import type { SongRadioRead } from "./songRadioReaders";
import { createAppSongRadioReaders } from "./songRadioSetup";
import {
  followsOrbitSong,
  openingGenreSnapshot,
  radioLibraryFallback,
  radioOnline,
} from "./magicOpeningPass";
import { releaseCandidates } from "./releaseCandidates";
import { sessionOrbitLibraryId } from "./orbitLibrary";

let found: readonly MagicSong[] = [];

const radioReaders = createAppSongRadioReaders("Magic Queue");

/**
 * What a session's [mood] filters by: the catalog's and the Library's mood features and the
 * genres of [catalog]'s songs. Only the opt-in transition experiment can also request features without a mood.
 */
const readMoodFeatures = (
  store: LibraryStore["Service"],
  mood: readonly unknown[],
  catalog: readonly CatalogSong[],
  transitions = false,
) =>
  Effect.gen(function* () {
    // The catalog's features by a join, not its thousands of video ids (#1584).
    const moodFeatures =
      mood.length === 0
        ? new Map()
        : yield* store.djCatalogMoodFeatures().pipe(Effect.orElseSucceed(() => new Map()));
    const libraryMoodFeatures =
      mood.length === 0
        ? new Map()
        : yield* store.djLibraryMoodFeatures().pipe(Effect.orElseSucceed(() => new Map()));
    const genreRows =
      mood.length === 0
        ? []
        : yield* store
            .songGenres(catalog.map(({ song }) => song.videoId))
            .pipe(Effect.orElseSucceed(() => []));
    const moodGenres = new Map(genreRows.map(({ id, genre }) => [String(id), genre] as const));
    const transitionSound = transitions
      ? yield* store.transitionProfiles().pipe(Effect.orElseSucceed(() => new Map()))
      : libraryMoodFeatures;
    const streamSound = transitions
      ? yield* store.streamTransitionProfiles().pipe(Effect.orElseSucceed(() => new Map()))
      : moodFeatures;
    return { moodFeatures, libraryMoodFeatures, moodGenres, transitionSound, streamSound };
  });

/**
 * The radio an old session reads when it saved none (`magicBatchRadios`
 * gives no seed): its artists', from its first seed video when it has one.
 */
const legacySeed = (session: MagicSession): SongRadioSeed => ({
  id: session.seed.kind === "artist" ? `artist:${session.seed.id}` : `song:${session.seed.id}`,
  title: session.seed.title,
  artists: session.radioArtists,
  durationMs: null,
  ...(session.seedVideoIds[0] === undefined ? {} : { videoId: session.seedVideoIds[0] }),
  ...(session.seed.kind === "artist" ? { kind: "artist" as const } : {}),
});

/** Whether a batch's radios read their continuations (`magicRadioReadPlan`). */
interface MagicRadioLow {
  readonly seedLow: boolean;
  readonly likedLow: boolean;
}

const NOT_LOW: MagicRadioLow = { seedLow: false, likedLow: false };

/**
 * A batch's radio reads, started at the tap so the network answers while the
 * batch weighs its Library (#1584). A first page never waits; a continuation
 * waits for the plan the batch ranks from what the radios held at the start.
 */
export interface MagicRadioRead {
  readonly seeds: readonly SongRadioSeed[];
  readonly liked: readonly SongRadioSeed[];
  /** YT Music on and online when the reads started. */
  readonly connected: boolean;
  /** What the radios held when the reads started: the plan ranks it. */
  readonly before: readonly SongRadioRead[];
  readonly plan: Deferred.Deferred<MagicRadioLow>;
  readonly read: Fiber.Fiber<SongRadioRead[]>;
}

/**
 * Settles [handle]'s plan as no continuation unless one was decided, so a
 * batch that stops before its plan leaves no read waiting.
 */
export const releaseMagicRadioRead = (handle: MagicRadioRead | null): Effect.Effect<void> =>
  handle === null ? Effect.void : Effect.asVoid(Deferred.succeed(handle.plan, NOT_LOW));

/**
 * Starts reading, only when online, every radio of the batch ([drawn],
 * `magicBatchRadios`) and the session's liked radios at once; null when
 * YT Music is off and the session isn't a continuation. A cached first page
 * answers at once while its live refresh runs in the background.
 */
export const startMagicRadioRead = (
  session: MagicSession,
  drawn: readonly SongRadioSeed[],
  {
    sessionNow,
    deadlineAt,
    opening = false,
  }: {
    readonly opening?: boolean;
    readonly sessionNow?: () => MagicSession;
    /** When the radio reads stop (epoch ms), if they share a deadline with what came before them. */
    readonly deadlineAt?: number;
  } = {},
) =>
  Effect.gen(function* () {
    if (!ytMusicEnabled() && !magicQueueRunsWithoutYtMusic(session)) return null;
    const yt = yield* YtMusic;
    const context = yield* Effect.context<LibraryStore>();
    const seeds = drawn.length > 0 ? drawn : [legacySeed(session)];
    soundDemand.videos([
      ...session.seedVideoIds,
      ...seeds.flatMap((seed) => (seed.videoId ? [seed.videoId] : [])),
    ]);
    const liked = ((sessionNow?.() ?? session).likedRadios ?? []).filter(
      (radio) =>
        !seeds.some(
          (seed) =>
            seed.id === radio.id ||
            (seed.kind !== "artist" &&
              seed.videoId !== undefined &&
              seed.videoId === radio.videoId),
        ),
    );
    const readers = radioReaders(yt, context);
    const connected = ytMusicEnabled() && radioOnline(session, opening, online());
    const before = yield* readers.current(session.id, [...seeds, ...liked]);
    const plan = yield* Deferred.make<MagicRadioLow>();
    const originalIds = new Set(seeds.map((seed) => seed.id));
    const read = yield* Effect.forkChild(
      readers.read(session.id, [...seeds, ...liked], {
        online: connected,
        ...(deadlineAt === undefined ? {} : { deadlineAt }),
        low: (seed) =>
          Effect.map(Deferred.await(plan), (low) =>
            originalIds.has(seed.id) ? low.seedLow : low.likedLow,
          ),
      }),
    );
    return { seeds, liked, connected, before, plan, read } satisfies MagicRadioRead;
  });

/**
 * Ranks a batch's radios ([drawn], `magicBatchRadios`) with the Library and
 * the session's signals. [radio] is the read the batch started at its tap
 * (`startMagicRadioRead`); without one, the reads start here.
 */
export const magicQueueYtCandidates = (
  session: MagicSession,
  drawn: readonly SongRadioSeed[],
  library: {
    readonly songs: readonly SongRow[];
    readonly artists: readonly ArtistRow[];
    readonly known?: Pick<MixKnownSongs<SongRow>, "inLibrary">;
  },
  {
    catalog,
    graph,
    taste,
    profileOf,
    sliders,
    sessionNow,
    opening = false,
    deadlineAt,
    radio,
  }: {
    readonly opening?: boolean;
    readonly catalog: readonly CatalogSong[];
    readonly graph: ArtistGraph | null;
    readonly taste: TasteProfile | null;
    readonly profileOf: GenreProfileOf;
    readonly sliders: MixSliders;
    readonly sessionNow?: () => MagicSession;
    /** When the radio reads stop (epoch ms), if they share a deadline with what came before them. */
    readonly deadlineAt?: number;
    /** The reads the batch started at its tap. */
    readonly radio?: MagicRadioRead | null;
  },
) =>
  Effect.gen(function* () {
    const handle =
      radio !== undefined
        ? radio
        : yield* startMagicRadioRead(session, drawn, {
            opening,
            ...(sessionNow === undefined ? {} : { sessionNow }),
            ...(deadlineAt === undefined ? {} : { deadlineAt }),
          });
    if (handle === null)
      return {
        candidates: [],
        likedCandidates: [],
        rankings: [],
        opening: null,
        transitionData: null,
        fallback: undefined,
        ranked: 0,
        eligible: 0,
        refilled: null,
      };
    return yield* rankMagicRadios(session, handle, library, {
      opening,
      catalog,
      graph,
      taste,
      profileOf,
      sliders,
      ...(sessionNow === undefined ? {} : { sessionNow }),
    }).pipe(Effect.ensuring(releaseMagicRadioRead(handle)));
  });

const rankMagicRadios = (
  session: MagicSession,
  { seeds, liked, connected, before: held, plan: decided, read: reading }: MagicRadioRead,
  library: {
    readonly songs: readonly SongRow[];
    readonly artists: readonly ArtistRow[];
    readonly known?: Pick<MixKnownSongs<SongRow>, "inLibrary">;
  },
  {
    catalog,
    graph,
    taste,
    profileOf,
    sliders,
    sessionNow,
    opening,
  }: {
    readonly opening?: boolean;
    readonly catalog: readonly CatalogSong[];
    readonly graph: ArtistGraph | null;
    readonly taste: TasteProfile | null;
    readonly profileOf: GenreProfileOf;
    readonly sliders: MixSliders;
    readonly sessionNow?: () => MagicSession;
  },
) =>
  Effect.gen(function* () {
    const yt = yield* YtMusic;
    const context = yield* Effect.context<LibraryStore>();
    const store = yield* LibraryStore;
    // A DJ session's own moods, else Magic Queue's, read once for the batch (#2088).
    const mood = magicSessionMoodsNow(sessionNow?.() ?? session);
    const transitionProfiles =
      MAGIC_QUEUE_TRANSITIONS_EXPERIMENT || process.env.EXPO_PUBLIC_WAVE_QUEUE_CAPTURE === "1";
    const { moodFeatures, libraryMoodFeatures, moodGenres, transitionSound, streamSound } =
      yield* readMoodFeatures(store, mood, catalog, transitionProfiles && session.dj === undefined);
    const artists = [...new Set(seeds.flatMap((seed) => seed.artists))];
    const readers = radioReaders(yt, context);
    const prepareLibrary = (rows: typeof library) =>
      Effect.gen(function* () {
        const playable = yield* runSteps(filterSteps(rows.songs, songHasFile), freeTurnEffect);
        const mapLibrary = yield* runSteps(magicLibraryMapperSteps(rows.artists), freeTurnEffect);
        const explicit = new Set<string>();
        const playableMagic = yield* runSteps(
          mapSteps(playable, (row) => {
            if (opening && isExplicit(row.explicit)) explicit.add(String(row.id));
            return mapLibrary(row);
          }),
          freeTurnEffect,
        );
        const find: MixKnownSongs<SongRow>["inLibrary"] =
          rows.known?.inLibrary ?? (yield* runSteps(libraryFinderSteps(playable), freeTurnEffect));
        return { playableMagic, mapLibrary, explicit, find };
      });
    let { playableMagic, mapLibrary, explicit, find } = yield* prepareLibrary(library);
    const cachedVideos =
      connected || session.continuation
        ? null
        : yield* Effect.tryPromise(() => WaveYtMusic.cachedVideos()).pipe(
            Effect.map((ids) => new Set(ids)),
            Effect.orElseSucceed(() => new Set<string>()),
          );
    // Read before the first ranking; each ranking takes the dislikes as they are by then.
    yield* Effect.promise(loadDislikes);
    // A DJ session's New releases raises the songs on its artists' recent releases; any other keeps the order.
    // Its mood (or Magic Queue's) then splits the ranking into the songs it matches and those it can't tell, and
    // drops the off ones (`djMoodFiltered`). Both go over the whole ranking, the playable Library
    // included, so they run in slices (#1448).
    const rank = (
      group: readonly SongRadioSeed[],
      original: boolean,
      faithfulFallback = false,
      start = false,
    ) =>
      Effect.gen(function* () {
        const ranked = yield* radioRanked(group, original, faithfulFallback, start);
        return yield* runSteps(
          djMoodFilteredSteps(ranked, mood, moodFeatures, moodGenres, libraryMoodFeatures),
          freeTurnEffect,
        );
      });
    // A streamed seed can acquire a confirmed genre between checkpoints.
    const streamId =
      opening && !session.continuation && streamedTrackId(session.seed.id)
        ? session.radioSeed?.videoId
        : undefined;
    const seedProfile = session.faithful ? magicFaithfulGenreProfile : magicSeedProfile;
    const seedRanking = { artists, profile: seedProfile(session, profileOf) };
    // The Library half of the original rankings, weighed once for the signals it was weighed
    // with: a batch ranks its radios several times (#1584).
    let prepared: {
      readonly signals: MagicSession["radioSignals"];
      readonly library: RadioRankingLibrary;
    } | null = null;
    const libraryHalf = (signals: MagicSession["radioSignals"]) =>
      Effect.gen(function* () {
        const last = prepared;
        if (last !== null && last.signals === signals) return last.library;
        const library = yield* runSteps(
          radioRankingLibrarySteps(seedRanking, {
            graph,
            taste,
            profileOf,
            signals: signals ?? [],
            library: playableMagic,
          }),
          freeTurnEffect,
        );
        prepared = { signals, library };
        return library;
      });
    // What the batch ranked, before a mood or Artist variety, for the app log (`logMagicGenres`).
    const rankings: MagicRanking[] = [];
    let frozen: readonly SongRadioRead[] | undefined;
    let checkpoint: MagicSession | undefined;
    const orbitSong = followsOrbitSong(session);
    const availability = () => ({
      online: radioOnline(session, !!opening, online()),
      ytMusic: ytMusicEnabled(),
      cachedVideos,
    });
    const streamPool: YtAlbumSong[] = [];
    const initialSession = () => checkpoint ?? sessionNow?.() ?? session;
    const radioPages = (group: readonly SongRadioSeed[], original: boolean, start: boolean) =>
      Effect.gen(function* () {
        const current = initialSession();
        // The plan ranks what the radios held when their reads started.
        const ids = new Set(group.map((seed) => seed.id));
        const read =
          start || frozen
            ? (start ? held : frozen!).filter(({ seed }) => ids.has(seed.id))
            : yield* readers.current(session.id, group);
        // Old artist radios still provide an offline fallback until an ordered page is saved.
        const familyAllowed = (id: string, songArtists: readonly string[]): boolean =>
          djRadioSongAllowed(current, id, songArtists, profileOf, graph);
        // A song per step (#1448): radios read again with their continuations hold thousands.
        const radios = yield* runSteps(
          magicRadioPagesSteps(
            read,
            original && connected && ytMusicEnabled() ? releaseCandidates(current) : [],
            familyAllowed,
          ),
          freeTurnEffect,
        );
        // Only an offline batch with no radio page reads the catalog: it may hold thousands of songs.
        if (original && radios.length === 0 && !connected) {
          const fallback = yield* runSteps(
            filterSteps(catalog, (entry) =>
              entry.radios.some(
                (radio) =>
                  artists.some((name) => catalogSeedKey(name) === radio.seed) &&
                  familyAllowed(`artist:${radio.seed}`, entry.song.artists),
              ),
            ),
            freeTurnEffect,
          );
          const songs = fallback.map((entry) => entry.song);
          const audio = yield* runSteps(filterSteps(songs, isRadioAudio), freeTurnEffect);
          radios.push({ id: seeds[0]!.id, artists, songs, audio });
        }
        return radios;
      });
    const readOpening = () =>
      Effect.gen(function* () {
        const original = yield* radioPages(seeds, true, false);
        const learned = yield* radioPages(liked, false, false);
        return yield* openingGenreSnapshot(original, learned, streamId, (ids) =>
          store.streamGenres(ids),
        );
      });
    let snapshot: Effect.Success<ReturnType<typeof readOpening>> | undefined;
    const radioRanked = (
      group: readonly SongRadioSeed[],
      original: boolean,
      faithfulFallback: boolean,
      start: boolean,
    ) =>
      Effect.gen(function* () {
        const current = initialSession();
        const radios = snapshot
          ? original
            ? snapshot.seed
            : snapshot.liked
          : yield* radioPages(group, original, start);
        const localFile = (song: YtAlbumSong) => {
          const row = find(song);
          return row !== null && songHasFile(row) ? row : null;
        };
        if (
          opening &&
          !session.continuation &&
          !orbitSong &&
          original &&
          !start &&
          !faithfulFallback &&
          !checkpoint
        ) {
          for (const radio of radios)
            streamPool.push(
              ...radio.audio
                .slice(0, 50)
                .filter((song) => !session.seedVideoIds.includes(song.videoId) && !localFile(song)),
            );
        }
        const exclude = yield* runSteps(
          magicRadioExclusionsSteps(
            current,
            radios.flatMap((radio) => radio.songs),
          ),
          freeTurnEffect,
        );
        const popularity = current.faithful ? 3 : sliders.popularity;
        // Read only when the Popularity slider weighs it, for just the radios' songs (#1582).
        const popularityOf = yield* rankingPopularity(
          popularity,
          radios.flatMap((radio) => radio.audio),
        ).pipe(Effect.orElseSucceed(() => undefined));
        // A stream's own genre, or its hint, as a Library song's: one read for the radios' songs.
        const radioVideos = radios.flatMap((radio) => radio.audio.map((song) => song.videoId));
        soundDemand.videos(radioVideos);
        const streamGenres = snapshot
          ? snapshot.genres
          : yield* store
              .streamGenres(radioVideos)
              .pipe(Effect.orElseSucceed((): ReadonlyMap<string, StreamGenres> => new Map()));
        const signals = current.radioSignals;
        // Ranked in background slices (#1350): a batch never holds the JS thread past 8 ms at a time.
        const ranked = rankRadioSongsSteps(
          seedRanking,
          {
            // Several radios interleave by position before ranking; their videos were left out.
            pages: radios.map(({ id, artists, audio }) => ({ id, artists, songs: audio })),
            graph,
            taste,
            profileOf,
            streamGenresOf: (videoId) => streamGenres.get(videoId),
            library: original ? yield* libraryHalf(signals) : [],
            inLibrary: (song) => {
              const local = localFile(song);
              return local === null ? null : mapLibrary(local);
            },
            signals: signals ?? [],
            ...(popularityOf === undefined ? {} : { popularityOf }),
            // A disliked song never enters a batch, from the radios or the Library.
            disliked: magicSessionDisliked(
              current,
              dislikedSongsNow(),
              sessionOrbitLibraryId(current),
            ),
          },
          {
            ...sliders,
            faithfulness: current.faithful ? (faithfulFallback ? 2 : 1) : sliders.faithfulness,
            popularity,
            exclude,
            preferOrbitMatches: orbitSong,
            reserveStreamMismatches: !!opening && !session.continuation,
            libraryFallback: radioLibraryFallback(current, availability()),
          },
        );
        const songs = yield* runSteps(
          (function* () {
            const all = yield* ranked;
            const songs =
              opening && dontPlayExplicit()
                ? yield* filterSteps(all, (song) =>
                    song.source === "stream" ? !song.song?.explicit : !explicit.has(song.trackId),
                  )
                : all;
            return yield* availableMagicSongsSteps(current, songs, availability());
          })(),
          freeTurnEffect,
        );
        // The plan's ranking only decides what to read.
        if (!start) rankings.push({ songs, genresOf: (videoId) => streamGenres.get(videoId) });
        return songs;
      });
    // A DJ session's Artist variety limits who a batch may hold; any other keeps every song.
    // A mood's unknown songs are kept apart, as the batch's fill once its matched ones run out,
    // and varied in the same pass: High credits no matched song's artist again among them.
    const allowed = (size: number, start = false) =>
      Effect.gen(function* () {
        const seed = yield* rank(seeds, true, false, start);
        const likedRanked = yield* rank(liked, false, false, start);
        const { matched, unknown } = yield* runSteps(
          djVarietyMoodPoolsSteps(
            magicVarietySession(initialSession(), sliders, mood),
            graph,
            { seed: seed.matched, liked: likedRanked.matched },
            { seed: seed.unknown, liked: likedRanked.unknown },
            size,
            new Map([...seed.fits, ...likedRanked.fits]),
          ),
          freeTurnEffect,
        );
        return { ...matched, unknown };
      });
    // Unfilled, so a radio short of allowed songs reads its continuations. The reads began at
    // the tap: a first page didn't wait for this plan, only a continuation does (#1584).
    const before = yield* allowed(0, true);
    const plan = magicRadioReadPlan(
      sessionNow?.() ?? session,
      before.seed,
      before.liked,
      liked.length > 0,
    );
    yield* Deferred.succeed(decided, { seedLow: plan.seedLow, likedLow: plan.likedLow });
    const read = yield* Fiber.join(reading);
    if (opening) frozen = read;
    const previousFound = found;
    const refresh = (live?: MagicSession, latest?: typeof library) =>
      Effect.gen(function* () {
        rankings.length = 0;
        if (live) {
          // Core reopens just this pass's replaceable slots. Don't exclude them here.
          checkpoint = {
            ...live,
            used: session.used,
            usedSongs: session.usedSongs ?? [],
            batches: 0,
          };
        }
        // A cold start may now have its first complete Library snapshot.
        if (latest && latest !== library) {
          library = latest;
          ({ playableMagic, mapLibrary, explicit, find } = yield* prepareLibrary(library));
          profileOf = yield* runSteps(magicProfileOfSteps(library), freeTurnEffect);
          seedRanking.profile = seedProfile(session, profileOf);
          prepared = null;
        }
        if (opening) snapshot = yield* readOpening();
        if (snapshot && streamId && session.seedProfile === null) {
          const profile = genreProfile([
            { genre: null, genres: snapshot.genres.get(streamId)?.genres ?? null },
          ]);
          if (
            profile &&
            (profile.size !== seedRanking.profile?.size ||
              [...profile].some(([key, weight]) => seedRanking.profile?.get(key) !== weight))
          ) {
            seedRanking.profile = profile;
            prepared = null;
          }
        }
        // The radios' answers are handled in slices too: the network wait itself isn't one.
        const { seed: candidates, liked: likedCandidates, unknown } = yield* allowed(plan.size);
        // Ranked again at Close only when the faithful batch comes up short (`completeMagicRadioBatch`).
        // Done now, in slices, so Close never ranks in one block. A DJ session is never faithful: its
        // mood's unknown songs fill a short batch instead.
        const fallback: (() => DjCandidatePools<RankedRadioSong>) | undefined = session.faithful
          ? yield* Effect.map(
              Effect.all([rank(seeds, true, true), rank(liked, false, true)]),
              ([seed, likedRanked]) =>
                () => ({ seed: seed.matched, liked: likedRanked.matched }),
            )
          : unknown.seed.length + unknown.liked.length > 0
            ? () => unknown
            : undefined;
        found = [...candidates, ...likedCandidates, ...unknown.seed, ...unknown.liked];
        return {
          seed: candidates,
          liked: likedCandidates,
          fallback,
          ...(snapshot ? { knownVideos: snapshot.knownVideos } : {}),
          eligible: found.length,
        };
      });
    const { seed: candidates, liked: likedCandidates, fallback, eligible } = yield* refresh();
    const songs = read.reduce((sum, { page }) => sum + (page?.songs.length ?? 0), 0);
    return {
      candidates,
      likedCandidates,
      rankings,
      opening: opening
        ? {
            pool: streamPool,
            refresh,
            songs: () => library.songs,
            profile: () => seedRanking.profile,
          }
        : null,
      transitionData: transitionProfiles
        ? {
            previousFound,
            playableMagic,
            moodFeatures: streamSound,
            libraryMoodFeatures: transitionSound,
          }
        : null,
      fallback,
      ranked: songs,
      eligible,
      refilled: read.every(({ page }) => page === null) ? null : songs,
    };
  });

/**
 * The batch-ranked order for directly selected, playable DJ Library songs, without radio reads:
 * the songs the session's mood matches, and apart the ones it can't tell (`djMoodFiltered`).
 */
export const magicQueueDjLibraryRanking = (
  session: MagicSession,
  candidates: readonly SongRow[],
  library: { readonly songs: readonly SongRow[]; readonly artists: readonly ArtistRow[] },
  {
    catalog,
    graph,
    taste,
    profileOf,
    sliders,
  }: {
    readonly catalog: readonly CatalogSong[];
    readonly graph: ArtistGraph | null;
    readonly taste: TasteProfile | null;
    readonly profileOf: GenreProfileOf;
    readonly sliders: MixSliders;
  },
) =>
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    const mood = session.dj?.mood ?? [];
    const { moodFeatures, libraryMoodFeatures, moodGenres } = yield* readMoodFeatures(
      store,
      mood,
      catalog,
    );
    yield* Effect.promise(loadDislikes);
    const mapLibrary = magicLibrarySongs(library.artists);
    const playable = candidates.filter(songHasFile);
    const playableMagic = yield* runSteps(mapSteps(playable, mapLibrary), freeTurnEffect);
    const ranked = yield* runSteps(
      rankRadioSongsSteps(
        {
          artists: session.radioArtists,
          profile: session.faithful
            ? magicFaithfulGenreProfile(session, profileOf)
            : magicSeedProfile(session, profileOf),
        },
        {
          pages: [],
          graph,
          taste,
          profileOf,
          library: playableMagic,
          signals: session.radioSignals ?? [],
          disliked: dislikedSongsNow(),
        },
        {
          ...sliders,
          faithfulness: session.faithful ? 1 : sliders.faithfulness,
          popularity: session.faithful ? 3 : sliders.popularity,
          libraryFallback: true,
        },
      ),
      freeTurnEffect,
    );
    const { matched, unknown, fits } = djMoodFiltered(
      ranked,
      mood,
      moodFeatures,
      moodGenres,
      libraryMoodFeatures,
    );
    // Varied in one pass, so High credits no matched song's artist again among the unknown ones.
    const varied = djVarietyMoodPools(
      session,
      graph,
      { seed: matched, liked: [] },
      { seed: unknown, liked: [] },
      matched.length + unknown.length,
      fits,
    );
    return { matched: varied.matched.seed, unknown: varied.unknown.seed };
  });

/**
 * The first song a DJ session's first batch could take (`djFirstRadioSong`:
 * dislikes, used and learned songs, family radios, Artist variety) from any
 * selected radio, while its peers keep loading. With a mood, it's a song the
 * cached features say matches it; with none yet, a song the mood can't tell
 * starts once `DJ_FIRST_UNKNOWN_WAIT_MS` has passed or a radio has answered
 * from the network (`djFirstSongPick`), and an off song never does.
 */
export const magicQueueFirstRadioSong = (
  session: MagicSession,
  seeds: readonly SongRadioSeed[],
  deadlineAt: number,
  {
    graph,
    profileOf,
    onSettled,
  }: {
    readonly graph: ArtistGraph | null;
    readonly profileOf: GenreProfileOf;
    readonly onSettled: () => void;
  },
) =>
  Effect.gen(function* () {
    const yt = yield* YtMusic;
    const context = yield* Effect.context<LibraryStore>();
    const store = yield* LibraryStore;
    const readers = radioReaders(yt, context);
    yield* Effect.promise(loadDislikes);
    const first = yield* Deferred.make<YtAlbumSong | null>();
    const mood = session.dj?.mood ?? [];
    const startedAt = Date.now();
    let chosen = false;
    /** The first pick the mood couldn't tell, started if no match comes in time. */
    let unknownFirst: YtAlbumSong | null = null;
    /** Whether a radio's read has answered, and whether every one has. */
    let answered = false;
    let settled = false;
    /** Starts [matched], or the unknown pick once `djFirstSongPick` says it's time. */
    const decide = (matched: YtAlbumSong | null, waitedMs = Date.now() - startedAt) =>
      Effect.suspend(() => {
        if (chosen) return Effect.void;
        const song = djFirstSongPick({
          matched,
          unknown: unknownFirst,
          waitedMs,
          answered,
          settled,
        });
        if (song === undefined) return Effect.void;
        chosen = true;
        return Deferred.succeed(first, song).pipe(Effect.asVoid);
      });
    // A radio with a cached page is told of it before its read answers.
    const cachedFirst = new Set(
      (yield* readers.current(session.id, seeds))
        .filter(({ page }) => page !== null)
        .map(({ seed }) => seed.id),
    );
    const onPage = ({ seed, page }: SongRadioRead): Effect.Effect<void> =>
      Effect.gen(function* () {
        const fromRead = !cachedFirst.delete(seed.id);
        if (chosen) return;
        if (page === null) {
          answered ||= fromRead;
          return yield* decide(null);
        }
        const videoIds = page.songs.map((song) => song.videoId);
        const known =
          mood.length === 0
            ? new Map<string, DjAudioFeatures>()
            : yield* store
                .djMoodFeatures(videoIds)
                .pipe(Effect.orElseSucceed(() => new Map<string, DjAudioFeatures>()));
        const genreRows =
          mood.length === 0
            ? []
            : yield* store.songGenres(videoIds).pipe(Effect.orElseSucceed(() => []));
        const genres = new Map(genreRows.map(({ id, genre }) => [String(id), genre] as const));
        if (chosen) return;
        const moodFit = (song: YtAlbumSong): DjMoodFit =>
          mood.length === 0
            ? "matched"
            : djFirstMoodFit(
                mood,
                known.get(song.videoId) ?? null,
                genres.get(song.videoId) ?? null,
              );
        const song = djFirstRadioSong(session, seed.id, page.songs, {
          graph,
          profileOf,
          disliked: dislikedSongsNow(),
          moodFit,
        });
        answered ||= fromRead;
        if (song !== null && moodFit(song) === "matched") return yield* decide(song);
        if (song !== null) unknownFirst ??= song;
        yield* decide(null);
      });
    if (mood.length > 0)
      yield* Effect.forkDetach(
        Effect.sleep(DJ_FIRST_UNKNOWN_WAIT_MS).pipe(
          Effect.andThen(decide(null, DJ_FIRST_UNKNOWN_WAIT_MS)),
        ),
      );
    yield* Effect.forkDetach(
      readers
        .read(session.id, seeds, {
          online: ytMusicEnabled() && online(),
          low: false,
          deadlineAt,
          onPage,
        })
        .pipe(
          Effect.tap(() =>
            Effect.suspend(() => {
              settled = true;
              return decide(null);
            }),
          ),
          Effect.ensuring(Effect.sync(onSettled)),
        ),
    );
    return yield* Deferred.await(first);
  });

/**
 * Signals use already known genres; this path never looks an artist up. [known]: what the
 * device knows of the stream's genre (`LibraryStore.streamGenres`), which outranks its artists'.
 */
export const magicStreamedSong = (
  track: { readonly id: string; readonly artists: readonly string[] },
  known?: StreamGenres | null,
): MagicSong =>
  (known == null ? found.find((candidate) => candidate.trackId === track.id) : undefined) ??
  magicYtSong({ trackId: track.id, artists: track.artists }, lookedUpProfileOf, known);
