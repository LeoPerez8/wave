/**
 * #863's proof: the same ranking input on the JS thread and in a second JS runtime through
 * react-native-worklets, comparing order, time and how long the handover holds the JS thread.
 * Only `app/dev/ranking-proof.tsx` loads it, and it needs a bundle built with
 * EXPO_PUBLIC_WAVE_WORKLET_BUNDLE=1 (Worklets' Bundle Mode). It writes nothing to playlists.
 */
import {
  drawPlaylistSeeds,
  openPlaylistRankingKept,
  playlistRankingAsk,
  playlistRankingFixture,
  playlistRankingKept,
  playlistRankingOrder,
  playlistRecommendations,
  playlistRecommendationsSteps,
  rankPlaylistAsk,
  type ArtistProfiles,
  type PlaylistRankingAsk,
  type PlaylistRankingKept,
  type PlaylistRankingOpened,
  type PlaylistRecommendationSources,
  type PlaylistRecommendationTrack,
} from "@wave/core";
import * as Effect from "effect/Effect";
import {
  createWorkletRuntime,
  isBundleModeEnabled,
  runOnRuntimeAsync,
  type WorkletRuntime,
} from "react-native-worklets";

import { lookedUpArtistProfiles, lookedUpProfileOf } from "@/home/artistGenres";
import { recommendationSnapshot } from "@/home/recommendationSnapshot";
import { recommendationTurnEffect } from "@/lib/recommendationWork";
import { runSteps } from "@/lib/stepped";
import { LibraryStore } from "@/library/LibraryStore";
import { playlistRecommendationInput } from "@/library/playlistRecommendationSource";
import { playlistSuggestionRadios } from "@/library/playlistSuggestionRadios";
import { appRuntime } from "@/library/runtime";
import { appLog } from "@/log/appLog";
import { online as phoneOnline } from "@/native/waveNative";

/** As many offers as a renewal ranks (`PLAYLIST_SAVED_OFFERS`, the reserve's size in #857). */
const COUNT = 20;

export interface ProofInput {
  readonly label: string;
  readonly playlist: readonly PlaylistRecommendationTrack[];
  readonly sources: PlaylistRecommendationSources;
  readonly profiles: ArtistProfiles;
}

declare const globalThis: { __waveRankingKept?: PlaylistRankingOpened; HermesInternal?: Hermes };
interface Hermes {
  readonly getInstrumentedStats?: () => Record<string, number>;
}

const heapOnRuntime = (): number => {
  "worklet";
  return globalThis.HermesInternal?.getInstrumentedStats?.().js_allocatedBytes ?? -1;
};

/** Loads Core on the second runtime; [ms] is how long that first touch took. */
const loadCoreOnRuntime = (): { ms: number; heap: number } => {
  "worklet";
  const start = performance.now();
  void playlistRankingOrder([]);
  return { ms: performance.now() - start, heap: heapOnRuntime() };
};

const keepOnRuntime = (
  kept: PlaylistRankingKept,
): { openMs: number; heap: number; enteredAt: number } => {
  "worklet";
  const enteredAt = Date.now();
  const start = performance.now();
  globalThis.__waveRankingKept = openPlaylistRankingKept(kept);
  return { openMs: performance.now() - start, heap: heapOnRuntime(), enteredAt };
};

const keepJsonOnRuntime = (json: string): { parseMs: number; enteredAt: number } => {
  "worklet";
  const enteredAt = Date.now();
  const start = performance.now();
  globalThis.__waveRankingKept = openPlaylistRankingKept(JSON.parse(json));
  return { parseMs: performance.now() - start, enteredAt };
};

const rankOnRuntime = (
  ask: PlaylistRankingAsk,
): { rankMs: number; order: string; offers: number; enteredAt: number } => {
  "worklet";
  const enteredAt = Date.now();
  const start = performance.now();
  const ranked = rankPlaylistAsk(globalThis.__waveRankingKept!, ask);
  const rankMs = performance.now() - start;
  return { rankMs, order: playlistRankingOrder(ranked), offers: ranked.length, enteredAt };
};

const median = (samples: readonly number[]): number => {
  const sorted = [...samples].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
};
const round = (ms: number) => Math.round(ms * 10) / 10;
const summary = (samples: readonly number[]) => ({
  median: round(median(samples)),
  runs: samples.map(round),
});

/** A later turn, so a frame can paint and the log can flush between runs. */
const breathe = () => new Promise<void>((done) => setTimeout(done, 50));

/** Watches frames until the returned function is called, which gives the longest gap between two. */
const watchFrames = (): (() => number) => {
  let longest = 0;
  let last = performance.now();
  let frame = requestAnimationFrame(function tick(now) {
    longest = Math.max(longest, performance.now() - last);
    last = performance.now();
    void now;
    frame = requestAnimationFrame(tick);
  });
  return () => {
    cancelAnimationFrame(frame);
    return Math.max(longest, performance.now() - last);
  };
};

let runtime: WorkletRuntime | undefined;
let runtimeCreateMs: number | undefined;
let coreLoad: { ms: number; heap: number } | undefined;
const ensureRuntime = async (): Promise<WorkletRuntime> => {
  if (runtime === undefined) {
    const start = performance.now();
    runtime = createWorkletRuntime({ name: "wave-ranking-proof", enableNetworking: false });
    runtimeCreateMs = performance.now() - start;
    coreLoad = await runOnRuntimeAsync(runtime, loadCoreOnRuntime);
  }
  return runtime;
};

/** A copy of [value], so Worklets' cache of what it has serialized doesn't answer the next run. */
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Measures [input] [runs] times each way and says what it found through [report] and the log. */
export const runRankingProof = async (
  input: ProofInput,
  runs: number,
  report: (line: string) => void,
): Promise<void> => {
  if (!isBundleModeEnabled()) throw new Error("This bundle wasn't built in Bundle Mode");
  const say = (name: string, value: unknown) => {
    const line = `${input.label} ${name} ${JSON.stringify(value)}`;
    report(line);
    console.log(`[wave-ranking-proof] ${line}`);
    appLog("info", "WaveTiming", `Ranking proof: ${line}`);
  };
  const { playlist, sources, profiles } = input;
  say("input", {
    songs: sources.library.length,
    playlist: playlist.length,
    pages: sources.pages?.length ?? 0,
    radioSongs: (sources.pages ?? []).reduce((sum, page) => sum + page.songs.length, 0),
    graphArtists: sources.graph?.edges.size ?? 0,
    profiles: profiles.size,
    runs,
  });

  const second = await ensureRuntime();
  say("runtime", {
    createHoldMs: round(runtimeCreateMs ?? -1),
    coreLoadMs: round(coreLoad?.ms ?? -1),
    heapAfterCore: coreLoad?.heap,
  });

  // Today's ranking, as a visit runs it: 4 ms slices between frames.
  const steppedMs: number[] = [];
  const steppedGaps: number[] = [];
  for (let run = 0; run < runs; run++) {
    await breathe();
    const frames = watchFrames();
    const start = performance.now();
    await Effect.runPromise(
      runSteps(playlistRecommendationsSteps(playlist, sources, COUNT), recommendationTurnEffect),
    );
    steppedMs.push(performance.now() - start);
    steppedGaps.push(frames());
  }
  say("today-sliced", { ms: summary(steppedMs), longestFrameGapMs: summary(steppedGaps) });

  // The same work in one go: its CPU cost, and the order everything is compared with.
  let expected = "";
  const wholeMs: number[] = [];
  for (let run = 0; run < runs; run++) {
    await breathe();
    const start = performance.now();
    const ranked = playlistRecommendations(playlist, sources, COUNT);
    wholeMs.push(performance.now() - start);
    expected = playlistRankingOrder(ranked);
  }
  say("today-whole", { ms: summary(wholeMs), offers: expected === "" ? 0 : expected.split("\n").length });

  // Parcels are built on the JS thread too: that is part of the hold.
  const kept = playlistRankingKept(sources, profiles);
  const ask = playlistRankingAsk(playlist, sources, COUNT);
  const buildStart = performance.now();
  playlistRankingKept(sources, profiles);
  const keptBuildMs = performance.now() - buildStart;
  const json = JSON.stringify(kept);
  say("sizes", {
    keptJsonBytes: json.length,
    askJsonBytes: JSON.stringify(ask).length,
    keptBuildMs: round(keptBuildMs),
  });

  // Handing the Library over: Worklets' deep copy, held on this thread while it serializes.
  const keepHold: number[] = [];
  const keepTrip: number[] = [];
  const keepOpen: number[] = [];
  const keepEnter: number[] = [];
  let heap = -1;
  for (let run = 0; run < runs; run++) {
    await breathe();
    const copy = fresh(kept);
    const start = performance.now();
    const startedAt = Date.now();
    const answer = runOnRuntimeAsync(second, keepOnRuntime, copy);
    keepHold.push(performance.now() - start);
    const done = await answer;
    keepTrip.push(performance.now() - start);
    keepOpen.push(done.openMs);
    keepEnter.push(done.enteredAt - startedAt);
    heap = done.heap;
  }
  say("handover-copy", {
    holdMs: summary(keepHold),
    tripMs: summary(keepTrip),
    openOnRuntimeMs: summary(keepOpen),
    enteredAfterMs: summary(keepEnter),
    heapAfterKeep: heap,
  });

  // The same Library as one JSON string: the hold is the stringify and one string's copy.
  const jsonHold: number[] = [];
  const jsonParse: number[] = [];
  for (let run = 0; run < runs; run++) {
    await breathe();
    const start = performance.now();
    const text = JSON.stringify(kept);
    const answer = runOnRuntimeAsync(second, keepJsonOnRuntime, text);
    jsonHold.push(performance.now() - start);
    jsonParse.push((await answer).parseMs);
  }
  say("handover-json", { holdMs: summary(jsonHold), parseOnRuntimeMs: summary(jsonParse) });

  // Ranking there, the Library kept: only the ask crosses each time.
  const askHold: number[] = [];
  const rankMs: number[] = [];
  const rankTrip: number[] = [];
  const rankGaps: number[] = [];
  let sameOrder = true;
  let order = "";
  for (let run = 0; run < runs; run++) {
    await breathe();
    const copy = fresh(ask);
    const frames = watchFrames();
    const start = performance.now();
    const answer = runOnRuntimeAsync(second, rankOnRuntime, copy);
    askHold.push(performance.now() - start);
    const done = await answer;
    rankTrip.push(performance.now() - start);
    rankGaps.push(frames());
    rankMs.push(done.rankMs);
    order = done.order;
    sameOrder &&= done.order === expected;
  }
  say("second-runtime", {
    askHoldMs: summary(askHold),
    rankMs: summary(rankMs),
    tripMs: summary(rankTrip),
    longestFrameGapMs: summary(rankGaps),
  });
  say("order", {
    same: sameOrder,
    offers: order === "" ? 0 : order.split("\n").length,
    firstOffer: expected.split("\n")[0] ?? null,
  });
};

export const fixtureInput = (songs: number): ProofInput => ({
  label: `fixture-${songs}`,
  ...playlistRankingFixture({ songs }),
});

/**
 * The real Library and a real playlist ([playlistId], or the longest): the read a visit makes,
 * except that the seeds are drawn without saving the draw, so it changes no later suggestions.
 */
export const realInput = (playlistId: number | null): Promise<ProofInput> =>
  appRuntime.runPromise(
    Effect.gen(function* () {
      const store = yield* LibraryStore;
      const lists = yield* store.listPlaylists;
      const id =
        playlistId ??
        [...lists].sort((a, b) => b.trackCount - a.trackCount)[0]?.id ??
        (yield* Effect.die(new Error("No playlist to rank for")));
      yield* Effect.ignore(recommendationSnapshot.graph);
      const input = yield* playlistRecommendationInput(id);
      const graph = recommendationSnapshot.peek().graph;
      const { seeds } = drawPlaylistSeeds(input.playlist, { recent: [], random: Math.random });
      const online = phoneOnline();
      const pages = yield* playlistSuggestionRadios(`ranking-proof:${id}`, seeds, {
        online,
        low: false,
      });
      return {
        label: `real-${id}`,
        playlist: input.playlist,
        profiles: lookedUpArtistProfiles(),
        sources: { ...input, pages, seeds, graph, profileOf: lookedUpProfileOf, online },
      };
    }),
  );
