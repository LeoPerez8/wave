/**
 * The shared controls claim the interaction they are (#2786), through the counter the app log's
 * summary reads: the real scroll wrapper, player commands and dislike, with the player stubbed.
 */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";
import { EMPTY_QUEUE, reduceQueue, ytTrackId, type QueueCommand } from "@wave/core";

import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const harness = {
  state: EMPTY_QUEUE,
  commands: [] as string[],
  dispatch(command: QueueCommand): void {
    harness.commands.push(command.type);
    harness.state = reduceQueue(harness.state, command).state;
  },
};
Object.assign(globalThis, { interactionCountsTest: harness });

const queueState = "{ get: () => globalThis.interactionCountsTest.state }";
const urls = [
  "./interactionCounts.ts",
  "../motion/HeldScrollLock.tsx",
  "../playback/actions.ts",
  "../library/dislikeSongs.ts",
].map((url) => import.meta.resolve(url));
const [
  { interactionCounter, registerScrollTiming, endScroll, showInteractionRoute },
  { HeldScrollView },
  actions,
  { dislikeSongs },
] = await loadWithStubs<
  [
    typeof import("./interactionCounts.ts"),
    typeof import("../motion/HeldScrollLock.tsx"),
    typeof import("../playback/actions.ts"),
    typeof import("../library/dislikeSongs.ts"),
  ]
>(
  urls as never,
  stubImports(urls, /^(react$|@wave\/|effect\/|@\/lib\/interactionCounts$|@\/playback\/actions$)/, {
    "react-native": {
      findNodeHandle: "(target) => target",
      ScrollView: '"scroll"',
      Animated: '{ ScrollView: "scroll" }',
    },
    "./heldTouchState": { heldTouchStart: "() => null", subscribeHeldTouch: "() => () => {}" },
    "@/library/runtime": { appRuntime: "{ runPromise: (work) => Effect.runPromise(work) }" },
    "./Queue": {
      Queue: `Effect.succeed({
        dispatch: (command) =>
          Effect.sync(() => globalThis.interactionCountsTest.dispatch(command)),
      })`,
      queueState,
    },
    "@/playback/Queue": { queueState },
    "./Player": {
      Player:
        "Effect.succeed({ play: Effect.void, pause: Effect.void, seekTo: () => Effect.void })",
      playbackState: "{ get: () => ({ playWhenReady: true }) }",
    },
    "./dislikes": {
      dislikedSongsNow: "() => new Set()",
      loadDislikes: "async () => {}",
      forgetDislikes: "async () => []",
      keepDislikes: "async () => {}",
    },
    "./favorites": { ytSongStarredNow: "() => false" },
  }),
);

const counted = () => {
  interactionCounter.left();
  return interactionCounter.take().map(({ kind, count }) => `${kind} ${count}`);
};

beforeEach(() => {
  counted();
  harness.commands = [];
  harness.state = EMPTY_QUEUE;
  harness.dispatch({
    type: "play",
    trackIds: ["video1", "video2"].map(ytTrackId),
    context: { kind: "songs", id: null },
  });
});

test("a fling ends once on rest, interruption, leaving the route or unmount", async () => {
  const started: number[] = [];
  const stopped: number[] = [];
  registerScrollTiming({
    begin(id, screen, tag) {
      assert.equal(screen, "/artist/[id]");
      assert.equal(tag, 7);
      started.push(id);
    },
    end: (id) => stopped.push(id),
  });
  showInteractionRoute(["(tabs)", "artist", "[id]"]);
  let screen!: ReturnType<typeof create>;
  let ended = 0;
  await act(async () => {
    screen = create(createElement(HeldScrollView, { onMomentumScrollEnd: () => void ended++ }));
  });
  const props = screen.root.findByType("scroll" as never).props;
  for (const reason of ["rest", "touch", "route", "unmount"]) {
    interactionCounter.touchStarted(0, 0);
    props["onScrollBeginDrag"]({ currentTarget: 7 });
    assert.equal(started.length, stopped.length + 1);
    if (reason === "rest") props["onMomentumScrollEnd"]({});
    if (reason === "touch") endScroll();
    if (reason === "route") {
      showInteractionRoute([]);
      showInteractionRoute(["artist", "[id]"]);
    }
    if (reason === "unmount") await act(async () => screen.unmount());
    assert.deepEqual(stopped, started);
  }
  assert.equal(ended, 1);
  assert.deepEqual(counted(), ["scroll 4"]);
  showInteractionRoute([]);
});

test("a drag of any shared scroll view is a scroll, and the screen still hears it", async () => {
  let heard = 0;
  for (const props of [{}, { onScrollBeginDrag: () => void heard++ }]) {
    let screen!: ReturnType<typeof create>;
    await act(async () => {
      screen = create(createElement(HeldScrollView, props));
    });
    interactionCounter.touchStarted(0, 0);
    interactionCounter.touchTaken();
    screen.root.findByType("scroll" as never).props["onScrollBeginDrag"]({});
    await act(async () => screen.unmount());
  }
  assert.equal(heard, 1);
  assert.deepEqual(counted(), ["scroll 2"]);
});

test("the player's commands count as skips, play or pause, and seeks", async () => {
  await actions.skipToNext();
  await actions.skipToPrevious();
  await actions.togglePlayPause();
  actions.seekTo(1000, "scrubber");
  assert.deepEqual(counted(), ["skip 2", "playPause 1", "seek 1"]);
});

test("the skip after a dislike of the playing song is Wave's, and counts nothing", async () => {
  const song = {
    videoId: "video1",
    title: "Night Ferry",
    artists: ["The Harbor Lights"],
    album: null,
    durationMs: 180_000,
    artworkUrl: null,
  };
  await dislikeSongs({ tracks: [], ytSongs: [song as never] }, true, () => null);
  assert.deepEqual(harness.commands, ["play", "next"], "the disliked song was skipped");
  assert.deepEqual(counted(), []);
});
