import assert from "node:assert/strict";
import { test } from "node:test";

import {
  EMPTY_QUEUE,
  goToSuggestionsPillAfter,
  playingPlaylistItem,
  playingSongAway,
  playingSongMarks,
  playingSongRows,
  playingSongScroll,
  playlistPillShown,
  playlistQueueItems,
  reduceQueue,
  unsearchedTrackId,
  ytTrackId,
  type UnsearchedSong,
  type YtSong,
} from "./index.ts";

const ytSong = (videoId: string): YtSong => ({
  videoId,
  title: videoId,
  artists: ["Artist"],
  album: null,
  durationMs: 200_000,
  artworkUrl: null,
  explicit: false,
});
const listed: UnsearchedSong = {
  title: "Listed",
  artists: ["Artist"],
  album: null,
  durationMs: null,
  artworkUrl: null,
};
const library = (itemId: number, id: number) =>
  ({ source: "library", track: { id }, itemId }) as const;

// Song 7 is there twice, as items 11 and 13.
const entries = [
  library(10, 5),
  library(11, 7),
  { source: "stream", song: ytSong("abc"), itemId: 12 } as const,
  library(13, 7),
  { source: "unsearched", song: listed, itemId: 14 } as const,
  {
    source: "unavailable",
    song: { ...listed, reason: "notFound" },
    itemId: 15,
  } as const,
];
const rows = (itemId: number | null, ...ids: string[]) =>
  playingSongRows(entries, { itemId, playingIds: new Set(ids) });

test("the entry the queue plays is the one, however many copies the playlist holds", () => {
  assert.deepEqual(rows(13, "7"), [3]);
  assert.deepEqual(rows(11, "7"), [1]);
});

test("without an entry from the queue, or once it left the playlist, every copy counts", () => {
  assert.deepEqual(rows(null, "7"), [1, 3]);
  assert.deepEqual(rows(99, "7"), [1, 3]);
});

test("a streamed song and an unsearched one are found by the ids they play as", () => {
  assert.deepEqual(rows(null, ytTrackId("abc")), [2]);
  assert.deepEqual(rows(null, unsearchedTrackId(listed)), [4]);
});

test("a playlist without the playing song, or nothing playing, has no row", () => {
  assert.deepEqual(rows(null, "8"), []);
  assert.deepEqual(rows(null), []);
});

test("the queue names the playing entry of the playlist it plays, until it's removed", () => {
  const kept = entries.filter((entry) => entry.source === "library");
  const queue = reduceQueue(
    EMPTY_QUEUE,
    {
      type: "play",
      trackIds: ["5", "7", "7"],
      startIndex: 2,
      context: { kind: "playlist", id: "3" },
      contextItems: playlistQueueItems(kept),
    },
    Math.random,
  ).state;
  assert.equal(playingPlaylistItem(queue, 3), 13);
  assert.equal(playingPlaylistItem(queue, 4), null, "another playlist's page");
  assert.equal(playingPlaylistItem(queue, null), null, "a playlist Wave doesn't keep");
  assert.equal(playingPlaylistItem(EMPTY_QUEUE, 3), null);
  const removed = reduceQueue(queue, {
    type: "playlistItemsRemoved",
    playlistId: 3,
    itemIds: [13],
  }).state;
  assert.equal(playingPlaylistItem(removed, 3), null);
});

// A 700 dp list whose last 100 dp are under the mini player: 600 in sight.
const view = { rowHeight: 50, listHeight: 700, bottomInset: 100 };
const away = (scroll: number, ...tops: number[]) =>
  playingSongAway({ ...view, scroll, tops })?.direction ?? null;

test("the arrow points towards the song, and any part of its row in sight counts as on screen", () => {
  assert.equal(away(0, 600), "down", "right under the mini player's edge");
  assert.equal(away(1, 600), null);
  assert.equal(away(649, 600), null);
  assert.equal(away(650, 600), "up");
});

test("no pill leads anywhere without a row or before the list is laid out", () => {
  assert.equal(away(1000), null);
  assert.equal(playingSongAway({ ...view, listHeight: 0, scroll: 0, tops: [900] }), null);
});

test("of several copies the nearest is the one, and one on screen is enough", () => {
  const nearest = (scroll: number) =>
    playingSongAway({ ...view, scroll, tops: [100, 3000] })?.top ?? null;
  assert.equal(nearest(400), 100);
  assert.equal(nearest(2000), 3000);
  assert.equal(nearest(2500), null);
});

test("the playing song's pill wins, and Go to Suggestions returns once it's gone", () => {
  assert.equal(playlistPillShown("dragging", "up", "away"), "songUp");
  assert.equal(playlistPillShown("gliding", "down", "away"), "songDown");
  assert.equal(playlistPillShown("gliding", null, "away"), "suggestions");
  assert.equal(playlistPillShown("gliding", "up", "inSight"), "songUp");
  assert.equal(playlistPillShown("gliding", null, "inSight"), null);
  assert.equal(playlistPillShown("hidden", "up", "away"), null, "only after a scroll");
});

test("once Go to Suggestions or the title is tapped, the song's pill never takes its place", () => {
  for (const away of ["up", "down"] as const)
    assert.equal(playlistPillShown("tapped", away, "away"), null);
  assert.equal(playlistPillShown("tapped", null, "away"), "suggestions", "it stays for its wait");
  assert.equal(playlistPillShown("tapped", null, "inSight"), null);
});

test("a tap on the song's pill leaves none, and its own scroll brings none back", () => {
  const gone = goToSuggestionsPillAfter("gliding", "wentToSong");
  assert.equal(gone, "hidden");
  assert.equal(goToSuggestionsPillAfter(gone, "scrolled"), "hidden");
  assert.equal(goToSuggestionsPillAfter("dragging", "wentToSong"), "dragging", "a finger holds on");
});

const going = (top: number, scroll: number, reduceMotion = false) =>
  playingSongScroll({ ...view, top, scroll, floor: 60, reduceMotion });

test("a tap puts the song in the middle of what's in sight, animated only when near", () => {
  assert.deepEqual(going(2000, 1000), { offset: 1725, animated: true });
  assert.deepEqual(going(9000, 0), { offset: 8725, animated: false });
  assert.deepEqual(going(2000, 1000, true), { offset: 1725, animated: false });
});

test("a song near the top never pulls Find in Playlist into sight", () => {
  assert.equal(going(200, 1000).offset, 60);
});

test("the native list's marks are where the answer changes", () => {
  const tops = [100, 3000];
  const marks = playingSongMarks({ ...view, tops });
  const answer = (scroll: number) => {
    const at = playingSongAway({ ...view, scroll, tops });
    return at === null ? "here" : `${at.direction} ${at.top}`;
  };
  for (let scroll = 0; scroll < 4000; scroll += 1) {
    if (answer(scroll) === answer(scroll + 1)) continue;
    assert.ok(
      marks.some((mark) => mark >= scroll && mark <= scroll + 1),
      `${answer(scroll)} → ${answer(scroll + 1)} at ${scroll}`,
    );
  }
  assert.deepEqual(playingSongMarks({ ...view, tops: [] }), []);
});
