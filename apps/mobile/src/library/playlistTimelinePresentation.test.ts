import assert from "node:assert/strict";
import { test } from "node:test";

import {
  timelineVersionFromHistory,
  timelineChangeRows,
  legacyTimelineRows,
  recoverableTimelineIds,
  timelineHighlights,
  timelineDaysForSearch,
  timelineRemovals,
  visibleLegacyPlaylistTimelineRecords,
  reliableTimelineAuthorName,
} from "./playlistTimelinePresentation.ts";
import type { StoredTimelineRecord, StoredTimelineSong } from "@wave/client";

const song = (id: string, title = id): StoredTimelineSong => ({
  id,
  title,
  artists: ["Artist"],
  source: "library",
});
const legacyRecord = (id: string, at: number): StoredTimelineRecord => ({
  id,
  at,
  kind: "legacy",
  authorId: null,
  complete: false,
  sequence: 1,
  pushed: false,
  before: [],
  after: [],
});
const storedRecord = (
  id: string,
  at: number,
  kind: StoredTimelineRecord["kind"],
  before: readonly StoredTimelineSong[] = [],
  after: readonly StoredTimelineSong[] = [],
): StoredTimelineRecord => ({
  id,
  at,
  kind,
  authorId: null,
  complete: kind !== "legacy",
  sequence: at,
  pushed: false,
  before,
  after,
});

test("a search finds the early batch but opens the final action of that day", () => {
  const first = storedRecord("first", 1, "add", [], [song("alpha")]);
  const last = storedRecord("last", 2, "remove", [song("alpha"), song("b")], [song("alpha")]);
  const days = timelineDaysForSearch([last, first, legacyRecord("old", 3)], "alpha");
  assert.deepEqual(
    days.map((d) => [d.endId, d.actions.map((a) => a.id)]),
    [["last", ["first"]]],
  );
});

test("search retains every song in a matching batch so its context stays visible", () => {
  const action = storedRecord(
    "batch",
    1,
    "remove",
    [song("a", "Match me"), song("b", "Context")],
    [],
  );
  assert.deepEqual(
    timelineChangeRows(timelineDaysForSearch([action], "match")).flatMap((row) =>
      row.type === "song" ? [row.song.id] : [],
    ),
    ["a", "b"],
  );
  assert.deepEqual(timelineChangeRows(timelineDaysForSearch([action], "absent")), []);
});

test("only Removed hides the latest batch and can reveal it, even with identical titles", () => {
  const a = song("a", "Same"),
    b = song("b", "Same");
  const records = [
    storedRecord("first", 1, "remove", [a, b], [b]),
    storedRecord("last", 2, "remove", [b], []),
  ];
  const entries = [
    { syncId: "a", ...song("a") },
    { syncId: "b", ...song("b") },
  ];
  const rows = timelineRemovals(entries, records, ["last"]);
  assert.deepEqual(
    rows.map((row) => [row.action?.id, row.hidden]),
    [
      ["first", false],
      ["last", true],
    ],
  );
  assert.equal(timelineDaysForSearch(records, "")[0]?.endId, "last");
  assert.equal(timelineRemovals(entries, records, [])[1]?.hidden, false);
});

test("legacy removals support reveal without offering a version", () => {
  const legacy = legacyRecord("legacy:a", 1);
  assert.equal(
    timelineRemovals([{ syncId: "a", ...song("a") }], [legacy], [legacy.id])[0]?.hidden,
    true,
  );
  assert.deepEqual(timelineDaysForSearch([legacy], ""), []);
  assert.deepEqual(visibleLegacyPlaylistTimelineRecords([legacy]), [legacy]);
});

test("only known collaborative members receive a timeline author credit", () => {
  const members = [{ accountId: "member-1", name: "Marina" }];
  assert.equal(reliableTimelineAuthorName("member-1", members), "Marina");
  assert.equal(reliableTimelineAuthorName("removed-member", members), null);
  assert.equal(reliableTimelineAuthorName(null, members), null);
});

test("highlight accented word prefixes without matching inside other words", () => {
  assert.deepEqual(timelineHighlights("Céu e museu", "ceu"), [
    { text: "Céu", match: true },
    { text: " e museu", match: false },
  ]);
  assert.deepEqual(timelineHighlights("Museu", "seu"), [{ text: "Museu", match: false }]);
});

test("Removed searches word prefixes across accented titles and artists, including legacy rows", () => {
  const entries = [
    { syncId: "a", title: "C\u00e9u", artists: ["Jo\u00e3o"] },
    { syncId: "b", title: "Museu", artists: ["Joao"] },
  ];
  const records = [legacyRecord("legacy:a", 1), storedRecord("new", 2, "remove", [song("b")])];
  assert.deepEqual(
    timelineRemovals(entries, records, [], "jo ce").map((row) => row.entry.syncId),
    ["a"],
  );
  assert.deepEqual(timelineRemovals(entries, records, [], "seu"), []);
});

test("a tied removal uses the last sequence even when the tombstone has an earlier entry ID", () => {
  const a = { ...song("a"), songKey: "recording" };
  const b = { ...a, id: "b" };
  const records = [
    { ...storedRecord("last", 1, "remove", [b]), sequence: 2 },
    storedRecord("first", 1, "remove", [a]),
  ];
  const entries = [{ ...a, syncId: "a" }];
  assert.equal(timelineRemovals(entries, records, ["last"])[0]?.hidden, true);
  assert.equal(timelineRemovals(entries, records.toReversed(), [])[0]?.action?.id, "last");
});

test("a recording added back under a new entry ID cannot be recovered again", () => {
  const old = { ...song("old"), songKey: "held" };
  const current = [{ ...old, id: "new" }, song("same")];
  assert.deepEqual(
    [
      ...recoverableTimelineIds(
        [old, song("same"), song("missing"), { ...song("bad"), source: "unavailable" }],
        current,
      ),
    ],
    ["missing"],
  );
});

test("recovered legacy songs stay searchable only in Changes", () => {
  const records = [storedRecord("legacy:a", 1, "legacy", [song("a", "Old song")])];
  for (const query of ["old", "artist"]) {
    assert.equal(legacyTimelineRows(records, [], query)[0]?.record.id, "legacy:a");
    assert.deepEqual(timelineRemovals([], records, [], query), []);
  }
});

test("legacy Changes searches available titles and artists and highlights their prefixes", () => {
  const records = [legacyRecord("legacy:a", 1), legacyRecord("legacy:b", 2)];
  const entries = [{ syncId: "a", title: "Céu", artists: ["João"] }];
  assert.equal(legacyTimelineRows(records, entries, "").length, 2);
  assert.deepEqual(legacyTimelineRows(records, entries, "absent"), []);
  const rows = legacyTimelineRows(records, entries, "jo ce");
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.record.id, "legacy:a");
  assert.deepEqual(
    [rows[0]?.song?.title, rows[0]?.song?.artists[0]].map(
      (text) => timelineHighlights(text ?? "", "jo ce").find((part) => part.match)?.text,
    ),
    ["Cé", "Jo"],
  );
});

test("a large Timeline batch has independently mountable songs between its heading and controls", () => {
  const songs = Array.from({ length: 1000 }, (_, i) => song(String(i)));
  const days = timelineDaysForSearch([storedRecord("batch", 1, "add", [], songs)], "999");
  const rows = timelineChangeRows(days);
  assert.deepEqual(
    rows.slice(0, 3).map((row) => row.type),
    ["day", "action", "song"],
  );
  assert.equal(rows.length, 1003);
  assert.equal(rows.at(-1)?.type, "versions");
  assert.equal(new Set(rows.map((row) => row.key)).size, rows.length);
});

test("opening a version reuses the selected side and never invents a legacy snapshot", () => {
  const removal = storedRecord("remove", 2, "remove", [song("gone")], []);
  const records = [legacyRecord("old", 1), removal];
  assert.equal(timelineVersionFromHistory(records, "remove", "before")?.songs, removal.before);
  assert.equal(timelineVersionFromHistory(records, "remove", "after")?.songs, removal.after);
  assert.equal(timelineVersionFromHistory(records, "old", "after"), undefined);
  assert.equal(timelineVersionFromHistory(records, "unknown", "before"), undefined);
});
