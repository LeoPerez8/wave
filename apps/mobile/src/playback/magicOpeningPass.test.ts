import assert from "node:assert/strict";
import { test } from "node:test";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import {
  EMPTY_QUEUE,
  OWNER_TASTE_MEMBER,
  startMagicQueue,
  type MagicTasteAccount,
  finishSteps,
  availableMagicSongs,
  magicArtistKey,
  reduceQueue,
  rankRadioSongs,
  startStreamedMagicQueue,
  type YtAlbumSong,
  type StreamGenres,
} from "@wave/core";
import type { RadioGenreProgress } from "@wave/client/genreClassifier";
import {
  radioLibraryFallback,
  radioOnline,
  openingGenreSnapshot,
  opensWithGenres,
  runMagicOpening,
} from "./magicOpeningPass.ts";

const song = (i: number): YtAlbumSong => ({
  title: "Track " + i,
  artists: ["Artist " + i],
  videoId: String(i),
  album: null,
  albumId: null,
  durationMs: 200_000,
  artworkUrl: null,
  explicit: false,
});
const pool = Array.from({ length: 50 }, (_, i) => song(i));
const progress = (checked: number): RadioGenreProgress => ({
  checked,
  total: 50,
  openingDone: checked >= 6,
  requests: checked,
  failed: 0,
});

const fixture = (faithful = false) => {
  const session = startStreamedMagicQueue(song(0), { id: "test", ytShare: 1, faithful }).session;
  const state = reduceQueue(EMPTY_QUEUE, {
    type: "play",
    context: { kind: "magic", id: "test" },
    trackIds: ["yt:0"],
  }).state;
  const seed = rankRadioSongs(
    { artists: [] },
    { pages: [{ id: "radio", artists: [], songs: pool.slice(1) }] },
  );
  return { seed, session, state, initial: { seed, liked: [] }, shown: [] as number[] };
};

test("checks the seed and five, then lets a late winner pass the automatic picks after a removal", async () => {
  const { initial, shown, seed, session: original, state: queue } = fixture();
  let state = queue;
  let session = original;
  let advance: (p: RadioGenreProgress) => void;
  let finish: () => void;
  const result = await Effect.runPromise(
    runMagicOpening({
      initial,
      pool,
      stream: song(0),
      sessionId: session.id,
      snapshot: () => ({ session, state }),
      select: (steps) => Effect.sync(() => finishSteps(steps)),
      rank: () =>
        Effect.succeed(
          shown.length ? { ...initial, seed: [seed.at(-1)!, ...seed.slice(0, -1)] } : initial,
        ),
      classify: ({ opening, reserve, progress: report }) =>
        Effect.callback((resume) => {
          assert.deepEqual(
            opening.map((s) => s.videoId),
            ["0", "1", "2", "3", "4", "5"],
          );
          assert.equal(reserve.length, 44);
          advance = report;
          finish = () => resume(Effect.succeed(progress(50)));
          report(progress(5));
          assert.equal(shown.length, 0);
          report(progress(6));
        }),
      publish: (update) =>
        Effect.sync(() => {
          state = reduceQueue(state, update.command).state;
          session = update.batch.session;
          shown.push(state.entries.length - 1);
          if (shown.length === 1) {
            state = reduceQueue(state, { type: "remove", key: state.entries[3]!.key }).state;
            advance(progress(10));
          } else if (shown.length === 2) {
            advance(progress(25));
          } else finish();
          return true;
        }),
      urgent: Effect.never,
    }),
  );
  assert.equal(result?.songs, 9);
  assert.deepEqual(shown, [5, 9, 9, 9]);
  assert.deepEqual(
    state.entries.slice(1, 3).map((e) => e.trackId),
    ["yt:1", "yt:49"],
  );
  assert.equal(
    state.entries.some((e) => e.trackId === "yt:3"),
    false,
  );
  assert.equal(session.batches, 1);
});
const dani: MagicTasteAccount = {
  accountId: "dani",
  name: "Dani",
  summary: {
    at: 1,
    orbit: [],
    taste: { songs: [["yt:7", 5]], artists: [], genres: [] },
    disliked: ["yt:2"],
  },
};

test("only a single song opens with genre checks in another person's orbit", () => {
  const start = { id: "test", startedFrom: "other-orbit", tasteMembers: [dani] } as const;
  const { session } = startStreamedMagicQueue(song(0), start);
  const local = startMagicQueue(
    { kind: "track", id: "1", title: "Local" },
    [{ trackId: "1", artists: [], genre: null, style: null }],
    { ...start, random: () => 0 },
  )!;
  assert.equal(opensWithGenres(session), true);
  assert.equal(opensWithGenres(local.session), true);
  assert.equal(opensWithGenres({ ...session, batches: 1 }), false);
  assert.equal(opensWithGenres({ ...session, continuation: true }), false);
  assert.equal(opensWithGenres({ ...session, tasteMembers: [dani, OWNER_TASTE_MEMBER] }), false);
  assert.equal(
    opensWithGenres({ ...session, seed: { kind: "list", id: "all", title: "All" } }),
    false,
  );
});

test("a shuffled continuation checks online picks, but offline files need no classification", () => {
  const { session } = fixture(true);
  const continuation = { ...session, continuation: true };
  assert.equal(opensWithGenres(continuation, true, true), true);
  assert.equal(opensWithGenres(continuation, false, false), false);
  assert.equal(opensWithGenres(session, true, true), false);
});

test("a continuation started without streaming sticks to files until the next batch", () => {
  for (const loss of ["online", "ytMusic"] as const) {
    const { session: original } = fixture(true);
    const session = { ...original, continuation: true };
    const access = { online: true, ytMusic: true };
    access[loss] = false;
    const opening = opensWithGenres(session, false, access.online && access.ytMusic);
    access[loss] = true;
    const picks = (batches: number) => {
      const current = { ...session, batches };
      const where = {
        online: radioOnline(current, opening, access.online),
        ytMusic: access.ytMusic,
        cachedVideos: null,
      };
      const ranked = rankRadioSongs(
        { artists: ["Seed"] },
        {
          pages: [{ id: "radio", artists: [], songs: [song(1)] }],
          library: [
            { trackId: "local", artists: [magicArtistKey("Unrelated")], genre: null, style: null },
          ],
        },
        { libraryFallback: radioLibraryFallback(current, where) },
      );
      return availableMagicSongs(current, ranked, where).map((s) => s.trackId);
    };
    assert.deepEqual(picks(0), ["local"]);
    assert.deepEqual(picks(1), ["yt:1"]);
  }
});

for (const phase of ["checks", "final selection"] as const)
  test(`a continuation switches to an unrelated file when streaming stops during ${phase}`, async () => {
    for (const loss of ["online", "ytMusic"] as const) {
      const { settings } = flow(true);
      const { session: original, state } = settings.snapshot();
      const session = { ...original, continuation: true };
      const where = { online: true, ytMusic: true, cachedVideos: null };
      let checked = false;
      const rank = () => {
        const ranked = rankRadioSongs(
          { artists: ["Seed"] },
          {
            pages: [{ id: "radio", artists: [], songs: pool.slice(1) }],
            library: [
              {
                trackId: "local",
                artists: [magicArtistKey("Unrelated")],
                genre: null,
                style: null,
              },
            ],
          },
          { libraryFallback: radioLibraryFallback(session, where) },
        );
        return { seed: availableMagicSongs(session, ranked, where), liked: [] };
      };
      const shown: string[][] = [];
      await Effect.runPromise(
        runMagicOpening({
          ...settings,
          initial: rank(),
          stream: null,
          snapshot: () => ({ session, state, canStream: where.online && where.ytMusic }),
          select: (steps) =>
            Effect.sync(() => {
              const selected = finishSteps(steps);
              if (checked && phase === "final selection") where[loss] = false;
              return selected;
            }),
          classify: ({ opening }) =>
            Effect.sync(() => {
              assert.equal(opening.length, 5);
              checked = true;
              if (phase === "checks") where[loss] = false;
              return progress(5);
            }),
          rank: () => Effect.sync(rank),
          publish: ({ batch }) =>
            Effect.sync(() => {
              shown.push([...batch.trackIds]);
              return true;
            }),
        }),
      );
      assert.deepEqual(shown, [["local"]]);
    }
  });

test("every automatic source checks just the first five and appends ten once", async () => {
  for (const kind of ["track", "album", "artist", "playlist", "list"] as const) {
    const { settings } = flow(true);
    const { session: original, state } = settings.snapshot();
    const session = { ...original, continuation: true, seed: { ...original.seed, kind } };
    assert.equal(opensWithGenres(session), true);
    assert.equal(opensWithGenres({ ...session, batches: 1 }), false);
    if (kind !== "track") assert.equal(opensWithGenres({ ...session, continuation: false }), false);
    const checked: string[] = [];
    const shown: number[] = [];
    const result = await Effect.runPromise(
      runMagicOpening({
        ...settings,
        stream: null,
        snapshot: () => ({ session, state }),
        classify: ({ opening, reserve }) => {
          assert.equal(reserve.length, 0);
          checked.push(...opening.map((s) => s.videoId));
          return Effect.succeed(progress(5));
        },
        publish: ({ batch }) =>
          Effect.sync(() => {
            shown.push(batch.songs.length);
            return true;
          }),
      }),
    );
    assert.deepEqual(checked, ["1", "2", "3", "4", "5"]);
    assert.deepEqual(shown, [10]);
    assert.equal(result?.songs, 10);
  }
});

const flow = (faithful = false, orbit?: MagicTasteAccount) => {
  const { initial, shown, session: original, state: queue } = fixture(faithful);
  let state = queue;
  let session = orbit ? { ...original, tasteMembers: [orbit] } : original;
  return {
    shown,
    skipToLast: () => {
      state = reduceQueue(state, { type: "jumpTo", key: state.entries.at(-1)!.key }).state;
    },
    replace: () => {
      session = { ...session, id: "replacement" };
    },
    settings: {
      initial,
      pool,
      stream: song(0),
      sessionId: session.id,
      snapshot: () => ({ session, state }),
      rank: () => Effect.succeed(initial),
      select: (steps) => Effect.sync(() => finishSteps(steps)),
      classify: () => Effect.succeed({ ...progress(50), requests: 0 }),
      publish: (update) =>
        Effect.sync(() => {
          state = reduceQueue(state, update.command).state;
          session = update.batch.session;
          shown.push(state.entries.length - 1);
          return true;
        }),
      urgent: Effect.never,
    } satisfies Parameters<typeof runMagicOpening<never, never>>[0],
  };
};

test("the last song ending releases a continuation, but a repeat edit cancels publication", async () => {
  for (const repeat of ["off", "all"] as const) {
    const { settings, shown } = flow(true);
    const { session, state } = settings.snapshot();
    const continuation = { ...session, continuation: true };
    let live = state;
    const result = await Effect.runPromise(
      runMagicOpening({
        ...settings,
        stream: null,
        urgent: Effect.void,
        snapshot: () => ({ session: continuation, state: live }),
        classify: () => Effect.never,
        rank: () =>
          Effect.sync(() => {
            if (live.repeat !== repeat) live = { ...live, repeat };
            return settings.initial;
          }),
      }),
    );
    if (repeat === "off") {
      assert.equal(result?.escaped, true);
      assert.deepEqual(shown, [10]);
    } else {
      assert.equal(result, null);
      assert.deepEqual(shown, []);
    }
  }
});

test("an orbit checks only the seed and first five, publishing a full batch once", async () => {
  const { settings, shown } = flow(false, dani);
  const checks: string[][] = [];
  const result = await Effect.runPromise(
    runMagicOpening({
      ...settings,
      classify: ({ opening, reserve }) => {
        checks.push(
          opening.map((s) => s.videoId),
          reserve.map((s) => s.videoId),
        );
        return Effect.succeed(progress(6));
      },
    }),
  );
  assert.deepEqual(checks, [["0", "1", "2", "3", "4", "5"], []]);
  assert.deepEqual(shown, [9]);
  assert.equal(result?.songs, 9);
});

test("an orbit checks promoted streams before publication, without retrying unknowns", async () => {
  const { settings, shown } = flow(false, dani);
  const checks: string[][] = [];
  const result = await Effect.runPromise(
    runMagicOpening({
      ...settings,
      classify: ({ opening }) => {
        assert.deepEqual(shown, []);
        checks.push(opening.map((song) => song.videoId));
        return checks.length === 1 ? Effect.succeed(progress(6)) : Effect.fail("unknown");
      },
      // The original first pick no longer fits. The sixth now takes a visible place.
      rank: () => Effect.succeed({ seed: settings.initial.seed.slice(1), liked: [] }),
    }),
  );
  assert.deepEqual(checks, [["0", "1", "2", "3", "4", "5"], ["6"]]);
  assert.deepEqual(shown, [9]);
  assert.equal(result?.progress.failed, 1);
});

test("when an orbit seed ends early the opening releases the batch and stops checking", async () => {
  const { settings, shown } = flow(false, dani);
  let stopped = false;
  const result = await Effect.runPromise(
    runMagicOpening({
      ...settings,
      urgent: Effect.void,
      classify: () =>
        Effect.never.pipe(
          Effect.ensuring(
            Effect.sync(() => {
              stopped = true;
            }),
          ),
        ),
    }),
  );
  assert.equal(result?.escaped, true);
  assert.equal(stopped, true);
  assert.deepEqual(shown, [9]);
});

test("cache hits coalesce the two intermediate passes", async () => {
  const { settings, shown } = flow();
  const result = await Effect.runPromise(runMagicOpening(settings));
  assert.deepEqual(shown, [5, 9]);
  assert.equal(result?.progress.requests, 0);
});

test("a classifier failure still delivers a playable opening and finishes", async () => {
  const { settings, shown } = flow();
  const result = await Effect.runPromise(
    runMagicOpening({ ...settings, classify: () => Effect.fail("offline") }),
  );
  assert.deepEqual(shown, [5, 9]);
  assert.equal(result?.progress.failed, 1);
});

test("a replacement during the ranking leaves the new session alone", async () => {
  const { settings, shown, replace } = flow();
  const result = await Effect.runPromise(
    runMagicOpening({
      ...settings,
      rank: () =>
        Effect.sync(() => {
          replace();
          return settings.initial;
        }),
    }),
  );
  assert.equal(result, null);
  assert.deepEqual(shown, []);
});

test("the end of the seed releases five without stopping the reserve checks", async () => {
  const { settings, shown } = flow();
  let end: () => void;
  const result = await Effect.runPromise(
    runMagicOpening({
      ...settings,
      urgent: Effect.void,
      classify: () =>
        Effect.callback((resume) => {
          end = () => resume(Effect.succeed(progress(50)));
        }),
      publish: (update) =>
        settings.publish(update).pipe(Effect.tap(() => Effect.sync(() => end()))),
    }),
  );
  assert.equal(result?.escaped, true);
  assert.deepEqual(shown, [5, 9]);
});
test("a short radio still checks every candidate after the opening", async () => {
  const { settings, shown } = flow();
  const initial = { ...settings.initial, seed: settings.initial.seed.slice(0, 6) };
  const result = await Effect.runPromise(
    runMagicOpening({
      ...settings,
      initial,
      pool: pool.slice(0, 7),
      rank: () => Effect.succeed(initial),
      classify: (work) =>
        Effect.sync(() => {
          assert.deepEqual(
            work.reserve.map((s) => s.videoId),
            ["6"],
          );
          return { ...progress(7), total: 7 };
        }),
    }),
  );
  assert.equal(result?.songs, 6);
  assert.deepEqual(shown, [5, 6]);
});

test("a listener edit while publishing retries selection without restarting the classifier", async () => {
  const { settings, shown } = flow();
  let work = 0;
  let retry = true;
  await Effect.runPromise(
    runMagicOpening({
      ...settings,
      classify: () =>
        Effect.sync(() => {
          work++;
          return progress(50);
        }),
      publish: (update) => {
        if (!retry) return settings.publish(update);
        retry = false;
        return Effect.succeed(false);
      },
    }),
  );
  assert.equal(work, 1);
  assert.deepEqual(shown, [5, 9]);
});

test("an interrupted session stops outstanding checks before a replacement can play", async () => {
  const { settings, shown } = flow();
  const started = Promise.withResolvers<void>();
  let stopped = false;
  const running = Effect.runFork(
    runMagicOpening({
      ...settings,
      classify: () =>
        Effect.callback(() => {
          started.resolve();
          return Effect.sync(() => {
            stopped = true;
          });
        }),
    }),
  );
  await started.promise;
  await Effect.runPromise(Fiber.interrupt(running));
  assert.equal(stopped, true);
  assert.deepEqual(shown, []);
});
test("a stream rejected on first sight can become eligible after classification", async () => {
  const { settings, shown } = flow();
  const result = await Effect.runPromise(
    runMagicOpening({
      ...settings,
      initial: { seed: [], liked: [] },
    }),
  );
  assert.equal(result?.songs, 9);
  assert.deepEqual(shown, [5, 9]);
});

test("rapid skips get the remaining opening slots and release the next batch if those run dry", async () => {
  const { settings, shown, skipToLast } = flow();
  const gate = Promise.withResolvers<void>();
  const result = await Effect.runPromise(
    runMagicOpening({
      ...settings,
      urgent: Effect.promise(() => gate.promise),
      classify: ({ progress: advance }) =>
        Effect.callback(() => {
          advance(progress(6));
        }),
      publish: (update) =>
        settings.publish(update).pipe(
          Effect.map((applied) => {
            skipToLast();
            gate.resolve();
            return applied;
          }),
        ),
    }),
  );
  assert.equal(result?.songs, 9);
  assert.deepEqual(shown, [5, 9]);
});

test("before preparing a mismatch the pass waits for a checked neutral reserve", async () => {
  const { settings, shown } = flow();
  const mismatches = settings.initial.seed
    .slice(0, 5)
    .map((s) => ({ ...s, outOfGenre: true as const }));
  const ranking = { ...settings.initial, seed: [...mismatches, ...settings.initial.seed.slice(5)] };
  let checkReserve: () => void;
  let finish: () => void;
  let first: string | undefined;
  const result = await Effect.runPromise(
    runMagicOpening({
      ...settings,
      classify: ({ progress: report }) =>
        Effect.callback((resume) => {
          checkReserve = () => report(progress(7), "8");
          finish = () => resume(Effect.succeed(progress(50)));
          report(progress(6));
        }),
      rank: () => Effect.succeed(ranking),
      select: (steps) =>
        Effect.sync(() => {
          const update = finishSteps(steps);
          if (update?.needsAlternative) checkReserve();
          return update;
        }),
      publish: (update) =>
        settings.publish(update).pipe(
          Effect.map((ok) => {
            first ??= update.command.trackIds[0];
            finish();
            return ok;
          }),
        ),
    }),
  );
  assert.equal(result?.songs, 9);
  assert.deepEqual(shown, [5, 9]);
  assert.equal(first, "yt:8");
});

test("a reserve checked while ranking waits for fresh evidence before it can become next", async () => {
  const { settings } = flow();
  const read = Promise.withResolvers<void>();
  const ranked = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<RadioGenreProgress>();
  const seed = settings.initial.seed.map((s, i) =>
    i < 5 ? { ...s, outOfGenre: true as const } : s,
  );
  let first: string | undefined;
  const pass = Effect.runPromise(
    runMagicOpening({
      ...settings,
      classify: ({ progress: report }) =>
        Effect.promise(async () => {
          report(progress(6));
          await read.promise;
          report(progress(7), "6");
          ranked.resolve();
          return finish.promise;
        }),
      rank: () =>
        Effect.promise(async () => {
          const stale = !first;
          read.resolve();
          await ranked.promise;
          return {
            seed: stale
              ? seed
              : seed.map((s) => (s.trackId === "yt:6" ? { ...s, outOfGenre: true as const } : s)),
            liked: [],
            knownVideos: new Set(["8"]),
          };
        }),
      publish: (update) =>
        settings.publish(update).pipe(
          Effect.map((ok) => {
            first ??= update.command.trackIds[0];
            finish.resolve(progress(50));
            return ok;
          }),
        ),
    }),
  );
  await pass;
  assert.equal(first, "yt:8");
});

test("a faithful fallback shares primary genre misses until the next checkpoint", async () => {
  const { settings } = flow(true);
  const read = Promise.withResolvers<void>();
  const finished = Promise.withResolvers<void>();
  const complete = Promise.withResolvers<RadioGenreProgress>();
  let classified = false;
  let first: string | undefined;
  const primary: boolean[] = [];
  const fallback: boolean[] = [];
  await Effect.runPromise(
    runMagicOpening({
      ...settings,
      classify: ({ progress: report }) =>
        Effect.promise(async () => {
          report(progress(6));
          await read.promise;
          classified = true;
          report(progress(7), "6");
          finished.resolve();
          return complete.promise;
        }),
      rank: () =>
        Effect.gen(function* () {
          const snapshot = yield* openingGenreSnapshot(
            [{ audio: pool.slice(1, 8) }],
            [{ audio: [song(8)] }],
            "0",
            (ids) =>
              Effect.sync(() => {
                const known = new Map<string, StreamGenres>();
                for (const id of ids) if (Number(id) <= 5) known.set(id, { genres: ["Country"] });
                if (ids.includes("8")) known.set("8", { genres: ["Rock"] });
                if (classified && ids.includes("6")) known.set("6", { genres: ["Jazz"] });
                return known;
              }),
          );
          const ranked = (faithfulness: 1 | 2) =>
            rankRadioSongs(
              { artists: [], profile: new Map([["rock", 1]]) },
              {
                pages: [{ id: "radio", artists: [], songs: pool.slice(1) }],
                streamGenresOf: (id) => snapshot.genres.get(id),
              },
              { reserveStreamMismatches: true, faithfulness },
            );
          const original = ranked(1);
          primary.push(original.find((s) => s.trackId === "yt:6")?.outOfGenre === true);
          read.resolve();
          yield* Effect.promise(() => finished.promise);
          const close = ranked(2);
          fallback.push(close.find((s) => s.trackId === "yt:6")?.outOfGenre === true);
          return {
            seed: original,
            liked: [],
            fallback: () => ({ seed: close, liked: [] }),
            knownVideos: snapshot.knownVideos,
          };
        }),
      publish: (update) =>
        settings.publish(update).pipe(
          Effect.map((ok) => {
            first ??= update.command.trackIds[0];
            complete.resolve(progress(50));
            return ok;
          }),
        ),
    }),
  );
  assert.equal(first, "yt:8");
  assert.deepEqual(primary, [false, true]);
  assert.deepEqual(fallback, [false, true]);
});
