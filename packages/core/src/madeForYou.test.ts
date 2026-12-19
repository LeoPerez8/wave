import assert from "node:assert/strict";
import { test } from "node:test";

import { en } from "./catalogueEn.ts";
import { ptBR as ptBr } from "./cataloguePtBr.ts";
import {
  madeForYouEmpty,
  madeForYouHomeCards,
  madeForYouName,
  madeForYouPlaylists,
  madeForYouSummary,
  parseSmartPlaylistsShown,
  switchSmartPlaylist,
  throwbackWindow,
  throwbackWindows,
  type MadeForYouInputs,
} from "./index.ts";

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date(2026, 11, 17, 15, 0).getTime();

interface Song {
  readonly id: number;
  readonly addedAt: number;
}

const song = (id: number, addedAt = NOW - 400 * DAY): Song => ({ id, addedAt });

const inputs = (
  over: Partial<MadeForYouInputs<Song, string>> = {},
): MadeForYouInputs<Song, string> => ({
  now: NOW,
  songs: [],
  lastCountedAt: new Map(),
  favorites: new Map(),
  disliked: () => false,
  oldestPlayAt: null,
  throwbackPlays: new Map(),
  releases: [],
  chart: [],
  ytMusic: true,
  ...over,
});

const ways = {
  songKey: (entry: { source: string; track?: Song; song?: string }) =>
    entry.source === "library" ? `id:${entry.track?.id}` : `yt:${entry.song}`,
  recordingKey: (entry: Song) => `rec:${entry.id}`,
  shown: [] as readonly string[],
};

const ids = (list: readonly { source: string; track?: Song; song?: string }[]) =>
  list.map((entry) => (entry.source === "library" ? entry.track?.id : entry.song));

test("a week is seven local days around today minus the step, clamped to the month's end", () => {
  const march31 = new Date(2026, 2, 31, 12).getTime();
  const week = throwbackWindow(march31, { unit: "month", count: 1 });
  assert.equal(new Date(week.start).getDate(), 25);
  assert.equal(new Date(week.start).getMonth(), 1);
  assert.equal(week.end - week.start >= 7 * DAY - 3600_000, true);
  assert.equal(new Date(week.end).getDate(), 4);
  assert.equal(new Date(week.end).getMonth(), 2);
});

test("steps run while the week ends after the oldest counted play", () => {
  const steps = throwbackWindows(NOW, NOW - 2.5 * 365 * DAY).map((window) => window.id);
  assert.deepEqual(steps, [
    "throwback-1m",
    "throwback-3m",
    "throwback-6m",
    "throwback-1y",
    "throwback-2y",
  ]);
  assert.deepEqual(throwbackWindows(NOW, null), []);
});

test("a Throwbacks step reaches Home with 5 songs, ordered by plays that week", () => {
  const week = throwbackWindow(NOW, { unit: "year", count: 1 });
  const songs = [1, 2, 3, 4, 5, 6].map((id) => song(id));
  const plays = [1, 1, 1, 2, 3, 4, 5, 6].map((id, index) => ({
    id,
    at: week.start + DAY + index,
    imported: true,
  }));
  const all = madeForYouPlaylists(
    inputs({
      songs,
      oldestPlayAt: NOW - 3 * 365 * DAY,
      throwbackPlays: new Map([[week.id, plays]]),
    }),
    ways,
  );
  const year = all.find((playlist) => playlist.id === "throwback-1y");
  assert.equal(year?.songs[0]?.plays, 3);
  assert.equal(ids(year?.songs ?? [])[0], 1);
  assert.equal(
    madeForYouHomeCards(all).some((playlist) => playlist.id === "throwback-1y"),
    true,
  );
  // Month steps don't count BlackPlayer's estimated dates.
  const month = throwbackWindow(NOW, { unit: "month", count: 1 });
  const monthOnly = madeForYouPlaylists(
    inputs({
      songs,
      oldestPlayAt: NOW - 3 * 365 * DAY,
      throwbackPlays: new Map([
        [month.id, plays.map((play) => ({ ...play, at: month.start + DAY }))],
      ]),
    }),
    { ...ways, shown: ["throwback-1m"] },
  );
  assert.deepEqual(monthOnly.find((playlist) => playlist.id === "throwback-1m")?.songs, []);
});

test("a favorite is forgotten after 6 months; one never played counts from its star", () => {
  const songs = [song(1), song(2), song(3)];
  const all = madeForYouPlaylists(
    inputs({
      songs,
      favorites: new Map([
        [1, NOW - 300 * DAY],
        [2, NOW - 1 * DAY],
        [3, NOW - 400 * DAY],
      ]),
      lastCountedAt: new Map([[3, NOW - 10 * DAY]]),
    }),
    ways,
  );
  assert.deepEqual(ids(all.find((playlist) => playlist.id === "forgotten-favorites")!.songs), [1]);
});

test("Never played draws the same 50 all day and leaves out the disliked", () => {
  const songs = Array.from({ length: 80 }, (_, index) => song(index + 1));
  const draw = (now: number) =>
    ids(
      madeForYouPlaylists(
        inputs({
          now,
          songs,
          disliked: (entry) => entry.source === "library" && entry.track.id === 7,
        }),
        ways,
      ).find((playlist) => playlist.id === "never-played")!.songs,
    );
  assert.equal(draw(NOW).length, 50);
  assert.deepEqual(draw(NOW), draw(NOW + 3600_000));
  assert.notDeepEqual(draw(NOW), draw(NOW + DAY));
  assert.equal(draw(NOW).includes(7), false);
});

test("Global top leaves with YT Music off, and New releases waits for its first answer", () => {
  const off = madeForYouPlaylists(inputs({ ytMusic: false, releases: null }), ways);
  assert.equal(
    off.some((playlist) => playlist.id === "global-top"),
    false,
  );
  assert.equal(off.find((playlist) => playlist.id === "releases-for-you")?.status, "loading");
  assert.equal(madeForYouHomeCards(off).length, 0);
});

test("names, lines and empty sentences read in both languages", () => {
  assert.equal(madeForYouName("throwback-1y", ptBr), "Lembranças · há\u00a01\u00a0ano");
  assert.equal(madeForYouName("throwback-3m", en), "Throwbacks · 3\u00a0months\u00a0ago");
  const week = throwbackWindow(NOW, { unit: "year", count: 1 });
  assert.equal(
    madeForYouSummary({ id: week.id, window: week }, NOW, ptBr, "pt-BR"),
    "Tocadas em 14–20 dez 2025 · muda todo dia",
  );
  assert.equal(
    madeForYouEmpty({ id: week.id, window: week }, en, "en"),
    "You didn't play anything between 14 and 20 Dec.",
  );
});

test("the shown list keeps unknown ids and the order they were switched on", () => {
  const shown = parseSmartPlaylistsShown('["global-top","from-the-future"]');
  assert.deepEqual(switchSmartPlaylist(shown, "never-played", true), [
    "global-top",
    "from-the-future",
    "never-played",
  ]);
  assert.deepEqual(switchSmartPlaylist(shown, "global-top", false), ["from-the-future"]);
});
