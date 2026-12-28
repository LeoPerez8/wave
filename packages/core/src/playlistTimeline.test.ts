import assert from "node:assert/strict";
import test from "node:test";
import {
  latestMissingTimelineSongs,
  latestMissingTimelineRemovals,
  playlistTimelineDays,
  playlistTimelineKind,
  recoverTimelineSongs,
  searchTimelineAction,
  timelineCopySongs,
  timelineRecoveryIsCurrent,
  type TimelineAction,
  type TimelineSong,
} from "./playlistTimeline.ts";

const song = (id: string, title = id): TimelineSong => ({ id, title, artists: ["Björk"] });
const action = (
  id: string,
  at: number,
  kind: TimelineAction["kind"],
  before: string[],
  after: string[],
): TimelineAction => ({
  id,
  at,
  kind,
  authorId: "owner",
  before: before.map((x) => song(x)),
  after: after.map((x) => song(x)),
});

test("timeline groups changed days newest first and keeps actions chronological within each day", () => {
  assert.deepEqual(
    playlistTimelineDays(
      [action("b", 86_400_001, "add", [], ["b"]), action("a", 86_400_000, "remove", ["a"], [])],
      "UTC",
    ).map((d) => [d.day, d.actions.map((a) => a.id)]),
    [["1970-01-02", ["a", "b"]]],
  );
});

test("a local day boundary follows the viewer's time zone", () => {
  const justAfterUtcMidnight = Date.parse("2025-01-01T02:00:00Z");
  assert.equal(
    playlistTimelineDays(
      [action("a", justAfterUtcMidnight, "add", [], ["a"])],
      "America/Sao_Paulo",
    )[0]?.day,
    "2024-12-31",
  );
});

test("action boundaries ignore no-op batches and identify add, remove and move", () => {
  assert.equal(playlistTimelineKind([song("a")], [song("a")]), null);
  assert.equal(playlistTimelineKind([song("a")], [song("a"), song("b")]), "add");
  assert.equal(playlistTimelineKind([song("a"), song("b")], [song("b")]), "remove");
  assert.equal(playlistTimelineKind([song("a"), song("b")], [song("b"), song("a")]), "move");
});

test("search matches accent-folded title and artist words and returns each song once", () => {
  const change = action("a", 1, "remove", ["x", "y"], []);
  assert.deepEqual(
    searchTimelineAction(change, "bjork X").map((s) => s.id),
    ["x"],
  );
  assert.deepEqual(
    searchTimelineAction(action("move", 2, "move", ["a", "b", "c"], ["b", "a", "c"]), "").map(
      (s) => s.id,
    ),
    ["b", "a"],
  );
});

test("removed list uses the latest removal and excludes songs present now", () => {
  const actions = [
    action("old", 1, "remove", ["a", "b"], ["b"]),
    action("new", 2, "remove", ["a", "b"], []),
  ];
  assert.deepEqual(
    latestMissingTimelineSongs(actions, []).map((s) => s.id),
    ["a", "b"],
  );
  assert.deepEqual(
    latestMissingTimelineSongs(actions, [song("a")]).map((s) => s.id),
    ["b"],
  );
  const removed: TimelineAction = {
    id: "removed",
    at: 3,
    kind: "remove",
    authorId: null,
    before: [{ ...song("old-entry", "A"), songKey: "recording-a" }],
    after: [],
  };
  assert.deepEqual(
    latestMissingTimelineSongs([removed], [{ ...song("new-entry", "A"), songKey: "recording-a" }]),
    [],
  );
  const sameMillisecond = [
    { ...action("first", 9, "remove", ["a"], []), sequence: 1 },
    { ...action("second", 9, "remove", ["a"], []), before: [song("a", "Latest")], sequence: 2 },
  ];
  assert.deepEqual(
    latestMissingTimelineRemovals([...sameMillisecond].reverse(), []).map(({ actionId, song }) => [
      actionId,
      song.title,
    ]),
    [["second", "Latest"]],
  );
  assert.equal(latestMissingTimelineSongs(sameMillisecond, [])[0]?.title, "Latest");
  assert.deepEqual(latestMissingTimelineSongs(sameMillisecond, [], new Set(["second"])), []);
});

test("recovery follows a surviving historical neighbour and appends when neither survives", () => {
  assert.deepEqual(
    recoverTimelineSongs([song("a"), song("c")], [song("a"), song("b"), song("c")], ["b"]).map(
      (s) => s.id,
    ),
    ["a", "b", "c"],
  );
  assert.deepEqual(
    recoverTimelineSongs([song("x")], [song("a"), song("b")], ["a", "b"]).map((s) => s.id),
    ["x", "a", "b"],
  );
});

test("copy detaches song identities and recovery validates the selected version", () => {
  const original = song("a");
  const copied = timelineCopySongs([original])[0]!;
  assert.notEqual(copied.id, original.id);
  assert.notStrictEqual(copied.artists, original.artists);
  assert.equal(timelineRecoveryIsCurrent(["a", "b"], ["a", "b"]), true);
  assert.equal(timelineRecoveryIsCurrent(["a", "b"], ["b", "a"]), false);
  assert.deepEqual(recoverTimelineSongs([song("a")], [song("a"), song("b")], ["a"]), [song("a")]);
});

test("recovery skips the same recording across different entry ids", () => {
  const original = { ...song("old"), songKey: "same" };
  const current = { ...song("new"), songKey: "same" };
  assert.deepEqual(recoverTimelineSongs([current], [original], ["old"]), [current]);
});

test("Timeline recovery excludes unavailable songs, live entries and live recordings", async () => {
  const { canRecoverTimelineSong } = await import("./index.ts");
  const eligible = (id: string, songKey?: string, source = "local") =>
    canRecoverTimelineSong({ id, songKey, source }, new Set(["live"]), new Set(["held"]));
  assert.equal(eligible("missing"), true);
  assert.equal(eligible("missing", undefined, "unavailable"), false);
  assert.equal(eligible("live", "different"), false);
  assert.equal(eligible("other", "held"), false);
  assert.equal(eligible("held"), false);
});
