import assert from "node:assert/strict";
import { test } from "node:test";
import {
  EMPTY_QUEUE,
  finishSteps,
  magicArtistKey,
  magicOpeningSteps,
  magicQueueEdits,
  magicSignal,
  rankRadioSongs,
  upNextMove,
  reduceQueue,
  startMagicQueue,
  type RankedRadioSong,
} from "./index.ts";

const start = () => {
  const session = startMagicQueue(
    { kind: "track", id: "seed", title: "seed" },
    [{ trackId: "seed", artists: [magicArtistKey("Seed")], genre: null, style: null }],
    { id: "session", random: () => 0, ytShare: 1 },
  )!.session;
  const state = reduceQueue(EMPTY_QUEUE, {
    type: "play",
    context: { kind: "magic", id: session.id },
    trackIds: ["seed"],
  }).state;
  return { session, state };
};
const pool = Array.from({ length: 12 }, (_, i): RankedRadioSong => {
  const id = String(i + 1);
  return {
    trackId: "yt:" + id,
    artists: [magicArtistKey(id)],
    genre: null,
    style: null,
    source: "stream",
    score: 20 - i,
    radio: { id: "radio", position: i },
    song: {
      videoId: id,
      title: id,
      artists: [id],
      album: null,
      albumId: null,
      durationMs: 180000,
      artworkUrl: null,
      explicit: false,
    },
  };
});
test("a shuffled playlist continues once after all original tracks, even with a manual addition", () => {
  const base = start();
  const session = {
    ...base.session,
    continuation: true,
    faithful: true,
    seed: { ...base.session.seed, kind: "playlist" as const },
  };
  const state = {
    ...reduceQueue(base.state, { type: "append", trackIds: ["last"] }).state,
    shuffle: true,
  };
  const input = { session, state, seed: pool, liked: [] };
  const update = finishSteps(magicOpeningSteps(input));
  assert.ok(update);
  const joined = reduceQueue(state, update.command).state;
  assert.equal(joined.shuffle, true);
  assert.deepEqual(joined.entries.slice(0, 2), state.entries);
  assert.equal(joined.entries.length, 12);
  assert.equal(update.opening.visible.size, 10);
  assert.equal(
    finishSteps(
      magicOpeningSteps({
        ...input,
        state: joined,
        session: update.batch.session,
        previous: update.opening,
      }),
    ),
    null,
  );
  const edited = reduceQueue(state, { type: "append", trackIds: ["manual"] }).state;
  assert.equal(reduceQueue(edited, update.command).state, edited);
  for (const repeat of ["one", "all"] as const)
    assert.equal(finishSteps(magicOpeningSteps({ ...input, state: { ...state, repeat } })), null);
});

const first = () => {
  const initial = start();
  const result = finishSteps(magicOpeningSteps({ ...initial, seed: pool, liked: [] }))!;
  return {
    state: reduceQueue(initial.state, result.command).state,
    session: result.batch.session,
    previous: result.opening,
  };
};

test("an opening pass publishes just five checked recommendations", () => {
  const { state, session } = first();
  assert.deepEqual(
    state.entries.map((e) => e.trackId),
    ["seed", "yt:1", "yt:2", "yt:3", "yt:4", "yt:5"],
  );
  assert.equal(session.batches, 1);
  assert.equal(session.used.includes("yt:6"), false);
});

test("the tenth song can climb to second but cannot displace the prepared next song", () => {
  const current = first();
  const seed = [pool[9]!, ...pool.filter((s) => s !== pool[9] && s !== pool[3])];
  const result = finishSteps(magicOpeningSteps({ ...current, seed, liked: [] }))!;
  const done = reduceQueue(current.state, result.command);
  assert.equal(done.playback, "keep");
  assert.deepEqual(
    done.state.entries.map((e) => e.trackId),
    ["seed", "yt:1", "yt:10", "yt:2", "yt:3", "yt:5", "yt:6", "yt:7", "yt:8", "yt:9"],
  );
  assert.equal(done.state.entries[1], current.state.entries[1]);
  assert.equal(done.state.entries[3]?.key, current.state.entries[2]?.key);
  assert.equal(result.batch.session.batches, 1);
  assert.deepEqual(result.batch.session.picks?.["yt:10"]?.at, { batch: 1, place: 2 });
  assert.deepEqual(magicQueueEdits(current.session, current.state, done.state).removed, []);
  assert.equal(reduceQueue(done.state, result.command).state, done.state);
});

test("listener moves, additions and removals survive a rerank after skipping", () => {
  const current = first();
  let state = reduceQueue(current.state, { type: "next" }).state;
  const moved = state.entries[5]!;
  state = reduceQueue(state, { type: "move", ...upNextMove(state, moved.key, 1) }).state;
  state = reduceQueue(state, { type: "remove", key: current.state.entries[4]!.key }).state;
  state = reduceQueue(state, { type: "addToQueue", trackIds: ["yt:9"] }).state;
  const result = finishSteps(
    magicOpeningSteps({ ...current, state, seed: pool.toReversed(), liked: [] }),
  )!;
  const after = reduceQueue(state, result.command).state;
  assert.deepEqual(
    after.entries.slice(0, 4).map((e) => e.trackId),
    ["seed", "yt:1", "yt:9", "yt:12"],
  );
  assert.equal(after.entries[4]?.key, moved.key);
  assert.equal(
    after.entries.some((e) => e.trackId === "yt:4"),
    false,
  );
  assert.equal(after.entries.filter((e) => e.trackId === "yt:9").length, 1);
  assert.equal(
    after.entries.indexOf(state.entries.find((e) => e.trackId === "yt:9")!),
    state.entries.findIndex((e) => e.trackId === "yt:9"),
  );
  assert.equal(after.entries.filter((e) => e.contextIndex !== null).length, 10);
});

test("a manual copy remains by key and doesn't pin the automatic copy", () => {
  const current = first();
  const state = reduceQueue(current.state, { type: "playNext", trackIds: ["yt:5"] }).state;
  const result = finishSteps(magicOpeningSteps({ ...current, state, seed: pool, liked: [] }))!;
  const after = reduceQueue(state, result.command).state;
  assert.deepEqual(
    after.entries.filter((e) => e.trackId === "yt:5"),
    [state.entries[1]],
  );
  assert.deepEqual(magicQueueEdits(current.session, state, after), {
    added: [],
    removed: [],
    restored: [],
  });
});

test("a hand-positioned pick in the middle leaves the actual earlier positions for new arrivals", () => {
  const current = first();
  const state = reduceQueue(current.state, {
    type: "move",
    ...upNextMove(current.state, current.state.entries[5]!.key, 2),
  }).state;
  const result = finishSteps(
    magicOpeningSteps({ ...current, state, seed: pool.toReversed(), liked: [] }),
  )!;
  const after = reduceQueue(state, result.command).state;
  assert.equal(after.entries[3]?.trackId, "yt:5");
  for (const [index, entry] of after.entries.slice(1).entries()) {
    assert.deepEqual(result.batch.session.picks?.[entry.trackId]?.at, {
      batch: 1,
      place: index + 1,
    });
  }
});

test("a short pool keeps a Library recording once, skips disliked songs, and can fill with a mismatch", () => {
  const initial = start();
  const song = pool[0]!.song!;
  const local = { ...pool[0]!, trackId: "file", source: "library" as const };
  const seed = rankRadioSongs(
    { artists: ["Seed"], profile: new Map([["rock", 1]]) },
    {
      pages: [
        {
          id: "seed",
          artists: ["Seed"],
          songs: [
            song,
            { ...song, videoId: "version", title: song.title + " (Live)" },
            pool[1]!.song!,
            pool[2]!.song!,
          ],
        },
      ],
      inLibrary: (s) => (s.videoId === song.videoId ? local : null),
      disliked: new Set(["yt:2"]),
      streamGenresOf: (id) => (id === "3" ? { genres: ["Country"] } : null),
    },
    { reserveStreamMismatches: true },
  );
  const result = finishSteps(magicOpeningSteps({ ...initial, seed, liked: [] }))!;
  assert.deepEqual(result.batch.trackIds, ["file", "yt:3"]);
  assert.ok(result.batch.session.used.includes("yt:1"));
});

test("a displaced song can reenter once, with no subsequent batch or stale update", () => {
  const current = first();
  const middle = finishSteps(
    magicOpeningSteps({ ...current, seed: pool.toReversed(), liked: [] }),
  )!;
  const state = reduceQueue(current.state, middle.command).state;
  assert.ok(!state.entries.some((e) => e.trackId === "yt:2"));
  const input = {
    session: middle.batch.session,
    previous: middle.opening,
    state,
    seed: pool,
    liked: [],
  };
  const final = finishSteps(magicOpeningSteps(input))!;
  assert.deepEqual(
    reduceQueue(state, final.command).state.entries.map((e) => e.trackId),
    ["seed", ...pool.slice(0, 9).map((s) => s.trackId)],
  );
  assert.equal(final.batch.session.batches, 1);
  assert.equal(
    finishSteps(magicOpeningSteps({ ...input, session: { ...input.session, batches: 2 } })),
    null,
  );
  assert.equal(
    finishSteps(
      magicOpeningSteps({ ...input, state: reduceQueue(state, { type: "clearUpNext" }).state }),
    ),
    null,
  );
});

test("a real play of the same recording in old history does not count as an opening pick", () => {
  const initial = start();
  const played = reduceQueue(EMPTY_QUEUE, {
    type: "play",
    trackIds: ["yt:2", "seed"],
    startIndex: 1,
    context: initial.state.context!,
  }).state;
  const result = finishSteps(
    magicOpeningSteps({ ...initial, state: played, seed: pool, liked: [] }),
  )!;
  assert.deepEqual(result.batch.session.picks?.["yt:2"]?.at, { batch: 1, place: 2 });
});

test("returning to the seed does not make an already skipped pick replaceable again", () => {
  const current = first();
  const session = magicSignal(current.session, { kind: "skip", song: pool[3]! });
  const result = finishSteps(
    magicOpeningSteps({ ...current, session, seed: pool.toReversed(), liked: [] }),
  )!;
  const after = reduceQueue(current.state, result.command).state;
  assert.equal(after.entries[4], current.state.entries[4]);
});

test("a checked reserve can displace all five mismatches before the next song is prepared", () => {
  const opening = pool.slice(0, 5).map((song) => ({ ...song, outOfGenre: true as const }));
  const checkedVideos = new Set(["1", "2", "3", "4", "5", "8"]);
  const current = start();
  const seed = [...opening, ...pool.slice(5)];
  const result = finishSteps(magicOpeningSteps({ ...current, seed, liked: [], checkedVideos }))!;
  assert.deepEqual(result.batch.trackIds, ["yt:8", "yt:1", "yt:2", "yt:3", "yt:4"]);
  const fallback = finishSteps(
    magicOpeningSteps({
      ...current,
      seed: opening,
      liked: [],
      fallback: () => ({ seed: pool.slice(5), liked: [] }),
      checkedVideos,
    }),
  )!;
  assert.equal(fallback.batch.trackIds[0], "yt:8");
});
