/** #592: faithful cold-Home read replay; JS boundaries, not a native renderer. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { setImmediate } from "node:timers/promises";
import * as Effect from "effect/Effect";
import { runTestPromise, runTestSync } from "../../../src/lib/steppedTesting.ts";
import { sql } from "drizzle-orm";
import type { DiscoverMixes, MixSliderStep } from "@wave/core";

import { traceQueries } from "@wave/client/testing";
import { startupReplay } from "../startupReplay.ts";
import { freeTurnTasks, measureCooperative } from "../cooperative.ts";
import { percentiles } from "../measure.ts";
import { loadLibraryStore } from "../store.ts";
import type { FastAgainBench } from "../types.ts";

const round = (value: number) => Number(value.toFixed(3));
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

export const bench: FastAgainBench = {
  name: "homeOpening",
  async run(context) {
    const { fixture } = context;
    const store = await loadLibraryStore(context.root, fixture.db);
    if (store.homeAdded === undefined || store.playlistSeedDraw === undefined)
      return [
        {
          read: "coldLaunch",
          status: "unavailable",
          reason: "This revision predates the replayed Home queries",
        },
      ];
    const core = await context.loadModule<typeof import("@wave/core")>(
      "packages/core/src/index.ts",
    );
    const stats = await context.loadModule<typeof import("../../../src/stats/Stats.ts")>(
      "apps/mobile/src/stats/Stats.ts",
    );
    const modulePath = "apps/mobile/src/home/homeOpening.ts";
    const opening = existsSync(resolve(context.root, modulePath))
      ? await context.loadModule<typeof import("../../../src/home/homeOpening.ts")>(modulePath)
      : null;
    const { magicQueuePagesRead } = await context.loadModule<
      typeof import("../../../src/home/magicQueuePagesRead.ts")
    >("apps/mobile/src/home/magicQueuePagesRead.ts");
    const { readPlaylistSeedIds } = await context.loadModule<
      typeof import("../../../src/home/playlistSeedIds.ts")
    >("apps/mobile/src/home/playlistSeedIds.ts");
    const knownPath = "apps/mobile/src/home/knownVideosRead.ts";
    const knownModule = existsSync(resolve(context.root, knownPath))
      ? await context.loadModule<typeof import("../../../src/home/knownVideosRead.ts")>(knownPath)
      : null;
    let knownRead = knownModule?.createKnownVideosRead(store.knownVideos);
    const savedMixes: DiscoverMixes[] = ["artist", "genre"].map((kind) => ({
      builtAt: fixture.now,
      playSeeds: true,
      mixes: Array.from({ length: 4 }, (_, mix) => ({
        id: `${kind}:${mix}`,
        seed: { kind: kind as "artist" | "genre", name: `Seed ${mix}` },
        songs: Array.from({ length: 50 }, (_entry, song) => ({
          videoId: `mix-${kind}-${mix}-${song}`,
          title: `New song ${song}`,
          artists: [`Seed ${mix}`],
          album: null,
          albumId: null,
          durationMs: 180_000,
          artworkUrl: null,
          explicit: false,
        })),
        familiar: [
          {
            source: "library",
            track: { id: fixture.songIds[1]!, title: "Known song", artist: `Seed ${mix}` },
          },
        ],
      })),
    }));
    const shownMixes = (saved: DiscoverMixes, videos: readonly string[]) => {
      const section = core.discoverMixesSection(saved, {
        ytMusic: true,
        nothingToBuildFrom: false,
        blend: {
          level: 3,
          keep: core.discoverMixKeep({
            dontPlayExplicit: false,
            library: null,
            knownVideos: new Set(videos),
          }),
        },
      });
      assert.equal(section.kind, "mixes");
      return section.kind === "mixes"
        ? section.mixes.map((mix) => ({ ...mix, caption: core.discoverMixCaption(mix) }))
        : [];
    };
    // The pages Home showed last, as its cold start keeps them: every song is still there.
    const playable = runTestSync(store.playableSongIds);
    const shownPages = [0, 9, 18].map((from) => playable.slice(from, from + 9));
    const magicSong = core.magicLibrarySongs(runTestSync(store.listArtists));
    const byId = new Map(
      runTestSync(store.listSongs).map((song) => [String(song.id), magicSong(song)]),
    );
    const taste = core.tasteProfile(
      runTestSync(store.tasteHistory),
      (id) => byId.get(id),
      fixture.now,
    );
    const magicQueueRow = (plan: Parameters<typeof magicQueuePagesRead>[1], popularity = 3) =>
      magicQueuePagesRead(core.seededRandom("home-opening"), plan).read(store, {
        entryVideoIds: readPlaylistSeedIds(store),
        popularity: Effect.succeed((id) => (Number(id) % 10) / 10),
        taste: Effect.succeed(taste),
        levels: () => ({ level: 3, popularity: popularity as MixSliderStep }),
        now: () => fixture.now,
      });
    const keptRow = magicQueueRow({ kind: "keep", pages: shownPages }).pipe(
      Effect.map((pages) => pages.map((page) => page.map(core.magicQueueSeedId))),
    );

    const steps: readonly [string, () => unknown][] = [
      ["homeAdded", () => runTestSync(store.homeAdded)],
      ["homePlays", () => runTestSync(store.homePlays)],
      ["homeFavorites", () => runTestSync(store.homeFavorites)],
      // The remaining Home readers are intentionally included, not attributed to this ticket's fix.
      [
        "recapAvailability",
        () => core.availableRecaps(runTestSync(store.countedListening), fixture.now),
      ],
      [
        "mostPlayedOfAllTime",
        () => runTestSync(stats.topAlbumsAndArtists(store, "all", core.STATS_TOP, 5)),
      ],
      ["libraryCounts", () => runTestSync(store.countLibrary)],
      ["listeningSums", () => runTestSync(store.listeningSums)],
      ["magicQueueRow", () => runTestSync(keptRow)],
      [
        "mixFocusKnownVideosAndDueChecks",
        () => {
          return Promise.all(
            savedMixes.map(async (saved) => {
              const videos =
                knownRead === undefined
                  ? runTestSync(store.knownVideos)
                  : await runTestPromise(knownRead.get);
              assert.equal(core.discoverMixesDue(saved, { now: fixture.now, played: true }), false);
              return { videos, mixes: shownMixes(saved, videos) };
            }),
          );
        },
      ],
    ];
    const startup = await startupReplay(context, store);
    const oldNow = Date.now;
    Date.now = () => fixture.now;
    try {
      const replay = async (trace: boolean) => {
        knownRead?.dispose();
        knownRead = knownModule?.createKnownVideosRead(store.knownVideos);
        const results: unknown[] = [];
        const durations: number[] = [];
        const work: { read: string; rowsRead: number; statements: number }[] = [];
        for (const [read, run] of steps) {
          // Separate scheduled Library reads yield to the event loop, as the app's timer adapter does.
          await setImmediate();
          const start = performance.now();
          if (trace) {
            const measured = traceQueries(fixture.db, run);
            results.push(await measured.result);
            work.push({
              read,
              rowsRead: measured.queries.reduce((sum, q) => sum + q.rows, 0),
              statements: measured.queries.length,
            });
          } else results.push(await run());
          durations.push(performance.now() - start);
        }
        // Measure complete JS tasks between actual injected free turns, including the last task.
        const startupTasks: number[] = [];
        const { turn, end } = freeTurnTasks((ms) => startupTasks.push(ms));
        if (trace) {
          const measured = traceQueries(fixture.db, () => runTestSync(startup.run(Effect.void)));
          results.push(measured.result);
          work.push({
            read: "startupScanImportsYtResumeDuplicates",
            rowsRead: measured.queries.reduce((sum, query) => sum + query.rows, 0),
            statements: measured.queries.length,
          });
        } else {
          results.push(await runTestPromise(startup.run(turn)));
          end();
        }
        durations.push(startupTasks.reduce((sum, ms) => sum + ms, 0));
        return { results, durations, work, startupTasks };
      };
      startup.reset();
      const traced = await replay(true);
      const expected = hash(traced.results);
      const totals: number[] = [];
      const elapsed: number[] = [];
      const tasks: number[][] = [...steps.map(() => [] as number[]), [] as number[]];
      const startupLongest: number[] = [];
      const startupCounts: number[] = [];
      let cpuMicros = 0;
      for (let i = 0; i < context.runs; i++) {
        startup.reset();
        const cpu = process.cpuUsage();
        const start = performance.now();
        const run = await replay(false);
        elapsed.push(performance.now() - start);
        const used = process.cpuUsage(cpu);
        cpuMicros += used.user + used.system;
        totals.push(run.durations.reduce((sum, ms) => sum + ms, 0));
        run.durations.forEach((ms, index) => tasks[index]!.push(ms));
        startupLongest.push(Math.max(0, ...run.startupTasks));
        startupCounts.push(run.startupTasks.length);
        assert.deepEqual(run.results, traced.results);
        assert.equal(hash(run.results), expected);
      }
      // Exercise the production time boundary as well: even its first rAF starts no read.
      if (opening !== null) {
        const frames: (() => void)[] = [];
        let started = false;
        const first = traceQueries(fixture.db, () => {
          opening.afterHomeFrame(
            () => {
              started = true;
            },
            { request: (run) => frames.push(run), cancel: () => {} },
          );
          frames.shift()!();
        });
        assert.equal(started, false);
        assert.equal(first.queries.length, 0);
        frames.shift()!();
        assert.equal(started, true);
      }
      const coldLaunch = {
        read: "coldLaunch",
        ...percentiles(totals),
        cpuMs: round(cpuMicros / 1000 / context.runs),
        rowsRead: traced.work.reduce((sum, step) => sum + step.rowsRead, 0),
        statements: traced.work.reduce((sum, step) => sum + step.statements, 0),
        longestSyncTaskMs: round(
          Math.max(...tasks.slice(0, steps.length).flat(), ...startupLongest),
        ),
        notifications: 0,
        resultKey: expected,
        details: {
          source:
            "faithful replay of selected-worktree LibraryStore + Stats + Core + Magic Queue row's read; shown pages and saved mixes standing; YT Music enabled, offline radio cache",
          semanticEquality:
            "complete local slice payloads, recap availability, album/artist rankings, overview inputs, the three kept pages' ids, both known-video answers, eight blended mix payloads/captions and startup read/import/pause/duplicate results",
          firstFrameWaitsFor: opening === null ? ["homeAdded", "homePlays", "homeFavorites"] : [],
          firstFrameRowsRead:
            opening === null
              ? traced.work.slice(0, 3).reduce((sum, step) => sum + step.rowsRead, 0)
              : 0,
          firstFrameStatements:
            opening === null
              ? traced.work.slice(0, 3).reduce((sum, step) => sum + step.statements, 0)
              : 0,
          firstContentWaitsFor:
            opening === null ? "all three local slices" : "only the section's own slice",
          firstFrameBoundary:
            "first section-bearing frame's data dependencies, not the earlier title-only frame; no native paint measurement",
          totalSynchronousJsMs: percentiles(totals),
          openingReaderSynchronousJsMs: percentiles(
            totals.map((total, i) => total - tasks[steps.length]![i]!),
          ),
          elapsedReplayMs: percentiles(elapsed),
          untilSettled:
            "all mounted cold-Home readers conservatively define the opening horizon; startup follows settlement only in production after variant; full total includes startup completion; scheduler/animation waits excluded",
          steps: traced.work.map((work, index) => ({
            ...work,
            ...percentiles(tasks[index]!),
            longestSyncTaskMs: round(
              Math.max(...(index === steps.length ? startupLongest : tasks[index]!)),
            ),
          })),
          readsAfterSettled: startup.stepped ? ["startupScanImportsYtResumeDuplicates"] : [],
          startup: {
            release: startup.stepped
              ? "after global WaveTiming settlement and three quiet frame intervals"
              : "after first content; no settlement gate (ti)",
            order: [
              "scan",
              "link imports",
              "YT library import resume",
              "replacement check after scan",
            ],
            tasks: startupCounts,
            longestTaskSamplesMs: startupLongest.map(round),
            totalSynchronousJsMs: percentiles(tasks[steps.length]!),
            source:
              "selected-worktree startupJobs when present, otherwise faithful replay of ti LibraryScan/playlistImports/ytLibraryImport/replacementDuplicates using selected store/Core",
            scenario:
              "unchanged incremental scan, one retained 20-song Spotify link import, one kept YT library source paused offline, due replacement check with zero pairs; source reads and pairing still scale with the Library",
            omissions:
              "native filesystem discovery/audio decoding, KV JSON load/save, UI notifications and Android services; native scanner emits no changed/missing files; no network request; modules warmed",
          },
          omitted:
            "React/render/layout/native paint, KV-setting reads, network; taste derivation and mix builds are not due with standing saved choices; selected-worktree modules/SQLite are warmed, cold refers to screen query/pick caches",
          notificationsScope:
            "replay includes startup store writes but no subscribed UI observers; not a React commit counter",
          followups:
            "#594 owns versioned knownVideos, return and stepped mix builds; #598 owns Recap availability",
        },
      };
      const returnRuns: number[] = [];
      let returnWork = { rowsRead: 0, statements: 0 },
        returnKey = "",
        returnCpu = 0;
      const focus = steps.at(-1)![1];
      // Startup changed playlists. Deliver that production invalidation and refresh outside
      // this separate unchanged-return case, rather than silently keep a pre-startup version.
      knownRead?.change({ kind: "playlists" });
      await focus();
      const warmReturn = traceQueries(fixture.db, focus);
      const visibleReturn = await warmReturn.result;
      returnWork = {
        rowsRead: warmReturn.queries.reduce((sum, query) => sum + query.rows, 0),
        statements: warmReturn.queries.length,
      };
      returnKey = hash(visibleReturn);
      if (knownRead !== undefined) assert.equal(returnWork.statements, 0);
      for (let i = 0; i < context.runs; i++) {
        const cpu = process.cpuUsage(),
          start = performance.now();
        const result = await focus();
        returnRuns.push(performance.now() - start);
        const used = process.cpuUsage(cpu);
        returnCpu += used.user + used.system;
        assert.equal(hash(result), returnKey);
      }
      const returnHome = {
        read: "returnToHome/mixes",
        ...percentiles(returnRuns),
        cpuMs: round(returnCpu / 1000 / context.runs),
        ...returnWork,
        longestSyncTaskMs: round(Math.max(...returnRuns)),
        notifications: 0,
        resultKey: returnKey,
        details: {
          source:
            "actual source-versioned known-video reader + store, saved due checks and complete blends; historical focus reads before",
          unchangedInputs: true,
          scope:
            "both mix sections on a warm tab return; mounted local/pick payloads retained; other feature-owned focus readers excluded",
        },
      };
      const row = (
        read: string,
        plan: Parameters<typeof magicQueuePagesRead>[1],
        popularity?: number,
      ) =>
        measureCooperative(
          fixture.db,
          read,
          context.runs,
          (turn) => Effect.andThen(turn, magicQueueRow(plan, popularity)),
          // SQLite's own draw differs on every run: only the pages' sizes can be compared.
          (pages) => JSON.stringify(pages.map((page) => page.length)),
        );
      const fresh = { kind: "fresh" } as const;
      const rows = [await row("magicQueueRow/fresh", fresh)];
      fixture.db.run(sql`WITH RECURSIVE n(x) AS (VALUES(0) UNION ALL
        SELECT x + 1 FROM n WHERE x < 39999)
        INSERT INTO playlist_items
          (playlist_id, yt_song, order_key, added_at, changed_at, sync_id, phone_id)
        SELECT ${fixture.playlistId}, json_object('videoId', printf('e%010d', x),
          'title', 'Entry ' || x, 'artists', json_array('Online artist ' || (x / 7)), 'album', NULL,
          'albumId', NULL, 'artworkUrl', NULL, 'durationMs', 180000, 'explicit', json('false')),
          printf('z%06d', x), 0, 0, 'entry-' || x, 'phone' FROM n`);
      rows.push(
        await row("magicQueueRow/kept, 40,000 entries", { kind: "keep", pages: shownPages }),
        await row("magicQueueRow/fresh, 40,000 entries", fresh),
        await row("magicQueueRow/fresh, 40,000 entries, hits", fresh, 1),
      );
      return [coldLaunch, returnHome, ...rows];
    } finally {
      knownRead?.dispose();
      Date.now = oldNow;
    }
  },
};
