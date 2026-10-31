/**
 * The desktop half of #863's proof: today's ranking, and what handing its input to a second
 * runtime costs, with a Node worker thread standing in for the worklet runtime.
 *
 * Node numbers, not phone numbers: V8 with a JIT, not Hermes, and structuredClone, not Worklets'
 * serializer. They say how sizes and costs scale and whether the order holds. Run from the repo root:
 *
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON apps/mobile/bench/workletRankingProof.ts [--quick]
 */
import {
  openPlaylistRankingKept,
  playlistRankingAsk,
  playlistRankingFixture,
  playlistRankingKept,
  playlistRankingOrder,
  playlistRecommendations,
  playlistRecommendationsSteps,
  rankPlaylistAsk,
  type PlaylistRankingAsk,
  type PlaylistRankingKept,
  type PlaylistRankingOpened,
} from "@wave/core";
import { performance } from "node:perf_hooks";
import { isMainThread, parentPort, Worker } from "node:worker_threads";

import { median } from "./measure.ts";

const COUNT = 20;
const RUNS = 5;
/** A 120 Hz phone's frame, and the 4 ms of work each frame gets today (`runSteps`). */
const FRAME_MS = 1000 / 120;
const SLICE_MS = 4;

type Message =
  | { readonly kind: "keep"; readonly kept: PlaylistRankingKept }
  | { readonly kind: "ask"; readonly ask: PlaylistRankingAsk };

if (!isMainThread) {
  let opened: PlaylistRankingOpened | undefined;
  parentPort!.on("message", (message: Message) => {
    const at = performance.now();
    if (message.kind === "keep") {
      opened = openPlaylistRankingKept(message.kept);
      parentPort!.postMessage({ receivedAt: performance.timeOrigin + at, ms: performance.now() - at });
      return;
    }
    const ranked = rankPlaylistAsk(opened!, message.ask);
    parentPort!.postMessage({
      receivedAt: performance.timeOrigin + at,
      ms: performance.now() - at,
      order: playlistRankingOrder(ranked),
    });
  });
} else {
  const timed = <T>(action: () => T): { ms: number; value: T } => {
    const start = performance.now();
    const value = action();
    return { ms: performance.now() - start, value };
  };
  const medianOf = (action: () => unknown) => {
    const samples: number[] = [];
    action();
    for (let run = 0; run < RUNS; run++) samples.push(timed(action).ms);
    return median(samples);
  };
  const round = (ms: number) => Math.round(ms * 10) / 10;

  const sizes = process.argv.includes("--quick") ? [2_550] : [2_550, 30_000];
  for (const songs of sizes) {
    const { playlist, sources, profiles } = playlistRankingFixture({ songs });
    const kept = playlistRankingKept(sources, profiles);
    const ask = playlistRankingAsk(playlist, sources, COUNT);

    const whole = medianOf(() => playlistRecommendations(playlist, sources, COUNT));
    let steps = 0;
    const stepping = playlistRecommendationsSteps(playlist, sources, COUNT);
    while (!stepping.next().done) steps += 1;
    const expected = playlistRankingOrder(playlistRecommendations(playlist, sources, COUNT));

    const keptJson = JSON.stringify(kept);
    const askJson = JSON.stringify(ask);
    const worker = new Worker(new URL(import.meta.url), {
      execArgv: ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON"],
    });
    const answer = () =>
      new Promise<{ receivedAt: number; ms: number; order?: string }>((resolve, reject) => {
        worker.once("message", resolve);
        worker.once("error", reject);
      });
    /** The worker's turn: how long posting held this thread, the wait for delivery, its own work. */
    const cross = async (message: Message) => {
      const start = performance.now();
      worker.postMessage(message);
      const holdMs = performance.now() - start;
      const reply = await answer();
      return {
        holdMs,
        deliveryMs: reply.receivedAt - (performance.timeOrigin + start) - holdMs,
        workMs: reply.ms,
        order: reply.order,
      };
    };
    const keepRuns = [];
    for (let run = 0; run < RUNS; run++) keepRuns.push(await cross({ kind: "keep", kept }));
    const askRuns = [];
    for (let run = 0; run < RUNS; run++) askRuns.push(await cross({ kind: "ask", ask }));
    await worker.terminate();

    const of = (runs: readonly { holdMs: number; deliveryMs: number; workMs: number }[]) => ({
      holdMs: round(median(runs.map((run) => run.holdMs))),
      deliveryMs: round(median(runs.map((run) => run.deliveryMs))),
      workMs: round(median(runs.map((run) => run.workMs))),
    });
    console.log(
      JSON.stringify(
        {
          note: "Node numbers, not phone numbers",
          songs,
          today: {
            wholeMs: round(whole),
            yields: steps,
            /** At 4 ms per 8.3 ms frame: the CPU time spread over frames, with nothing else due. */
            slicedWallMs: round((whole / SLICE_MS) * FRAME_MS),
            slices: Math.ceil(whole / SLICE_MS),
          },
          sizes: {
            keptBytes: keptJson.length,
            askBytes: askJson.length,
            perSongBytes: Math.round(keptJson.length / songs),
          },
          copies: {
            keptStringifyMs: round(medianOf(() => JSON.stringify(kept))),
            keptParseMs: round(medianOf(() => JSON.parse(keptJson))),
            keptStructuredCloneMs: round(medianOf(() => structuredClone(kept))),
            askStructuredCloneMs: round(medianOf(() => structuredClone(ask))),
          },
          keep: of(keepRuns),
          ask: of(askRuns),
          sameOrder: askRuns.every((run) => run.order === expected),
          closure: {
            structuredCloneOfSources: (() => {
              try {
                structuredClone(sources);
                return "copied";
              } catch (error) {
                return (error as Error).name;
              }
            })(),
            jsonOfSourcesDropsLookup: !("profileOf" in JSON.parse(JSON.stringify(sources))),
          },
        },
        null,
        2,
      ),
    );
  }
}
