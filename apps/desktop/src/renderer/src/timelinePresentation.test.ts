import assert from "node:assert/strict";
import test from "node:test";
import {
  latestMissingTimelineSongs,
  latestMissingTimelineRemovals,
  playlistTimelineDays,
  type TimelineAction,
  type TimelineSong,
} from "@wave/core";
import {
  desktopTimelineDays,
  visibleLegacyRows,
  legacyChanges,
  readTimelinePage,
  timelineDayEnd,
  missingFromPlaylist,
  readLegacyPages,
} from "./timelinePresentation.ts";

const song = (id: string): TimelineSong => ({ id, title: id, artists: ["Wave"] });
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
  before: before.map(song),
  after: after.map(song),
});

test("Changes keeps privately hidden removals visible and desktop reverses only the displayed day", () => {
  const days = playlistTimelineDays(
    [action("early", 1, "remove", ["A"], []), action("late", 2, "remove", ["B"], [])],
    "UTC",
  );
  assert.deepEqual(
    desktopTimelineDays(days, null, "").map((day) => day.actions.map(({ id }) => id)),
    [["late", "early"]],
  );
  assert.deepEqual(
    days[0]?.actions.map(({ id }) => id),
    ["early", "late"],
  );
  assert.deepEqual(
    latestMissingTimelineSongs(
      days.flatMap((day) => day.actions),
      [],
      new Set(["late"]),
    ).map(({ id }) => id),
    ["A"],
  );
});

test("search narrows highlighted action rows without changing the batch count or end of day", () => {
  const days = playlistTimelineDays([action("only", 1, "remove", ["Bravo", "Charlie"], [])], "UTC");
  const shown = desktopTimelineDays(days, null, "brav");
  assert.deepEqual(
    shown[0]?.actions.map(({ id }) => id),
    ["only"],
  );
  assert.equal(shown[0]?.actions[0]?.before.length, 2);
  assert.equal(timelineDayEnd(days[0])?.id, "only");
});

test("calendar filters visible days without changing the full day used for its endpoint", () => {
  const days = playlistTimelineDays(
    [
      action("morning", 1, "remove", ["Bravo"], []),
      action("evening", 2, "add", [], ["Delta"]),
      action("tomorrow", 86400001, "add", [], ["Bravo"]),
    ],
    "UTC",
  );
  const selected = desktopTimelineDays(days, days[1]!.day, "brav");
  assert.equal(selected.length, 1);
  assert.deepEqual(
    selected[0]?.actions.map(({ id }) => id),
    ["morning"],
  );
  assert.equal(selected[0]?.endOfDay.id, "evening");
});

test("a Removed row opens the Before side of its latest removal", () => {
  const removedSong = { ...song("entry-b"), songKey: "recording" };
  const actions = [
    {
      ...action("old", 1, "remove", ["old-entry"], []),
      before: [{ ...removedSong, id: "old-entry" }],
    },
    { ...action("restore", 2, "recover", [], ["entry-b"]), after: [removedSong] },
    { ...action("latest", 3, "remove", ["entry-b"], []), before: [removedSong] },
  ];
  assert.equal(latestMissingTimelineRemovals(actions, [])[0]?.actionId, "latest");
});

test("Removed excludes a recording re-added with a new entry ID", () => {
  const held = new Set(["recording"]);
  assert.equal(missingFromPlaylist({ ...song("old"), songKey: "recording" }, held), false);
  assert.equal(missingFromPlaylist(song("absent"), held), true);
});

test("legacy paging reaches older records even if a page contains only modern removals", async () => {
  const rows = await readLegacyPages(
    async (offset) => ({
      total: 201,
      items: offset === 0 ? [{ timelineActionId: "" }] : [{ timelineActionId: "legacy:old" }],
    }),
    () => true,
  );
  assert.deepEqual(rows, [{ timelineActionId: "legacy:old" }]);
});

test("a split action stays one searchable batch and resumes at the next header", async () => {
  const calls: number[][] = [];
  const page = await readTimelinePage(
    4,
    async (offset, songOffset) => {
      calls.push([offset, songOffset]);
      return {
        records:
          songOffset === 0
            ? [
                { id: "a", songs: ["one"] },
                { id: "b", songs: ["two"] },
              ]
            : [{ id: "b", songs: ["three"] }],
        hiddenIds: ["b"],
        moreSongs: songOffset === 0,
        canRecover: true,
      };
    },
    () => true,
  );
  assert.deepEqual(calls, [
    [4, 0],
    [5, 1],
  ]);
  assert.deepEqual(page.records, [
    { id: "a", songs: ["one"] },
    { id: "b", songs: ["two", "three"] },
  ]);
});

test("legacy Changes retain the original song after recovery clears Removed", () => {
  const record = {
    id: "legacy:a",
    kind: "legacy",
    at: 123,
    songs: [{ title: "Old song", artists: ["Artist"], artworkHash: null }],
  };
  const ids = new Map([[record.id, record]]);
  for (const query of ["old", "artist"]) {
    const rows = legacyChanges([record], []);
    assert.equal(
      visibleLegacyRows(rows, ids, new Set(), "changes", null, query)[0]?.timelineActionId,
      record.id,
    );
    assert.deepEqual(visibleLegacyRows(rows, ids, new Set(), "removed", null, query), []);
  }
});

test("Changes searches legacy title and artist even when privately hidden from Removed", () => {
  const row = {
    timelineActionId: "legacy:one",
    itemId: 1,
    removedAt: new Date(2026, 0, 1).getTime(),
    title: "Café",
    artist: "Ana",
  };
  const ids = new Map([[row.timelineActionId, true]]);
  const hidden = new Set([row.timelineActionId]);
  assert.deepEqual(visibleLegacyRows([row], ids, hidden, "changes", "2026-01-01", "cafe an"), [
    row,
  ]);
  assert.deepEqual(visibleLegacyRows([row], ids, hidden, "changes", null, "other"), []);
  assert.deepEqual(visibleLegacyRows([row], ids, hidden, "removed", null, "cafe"), []);
});
