import assert from "node:assert/strict";
import { test } from "node:test";

import { en } from "./catalogueEn.ts";
import { ptBR } from "./cataloguePtBr.ts";
import {
  isMadeForYouId,
  madeForYouEmpty,
  madeForYouHomeCards,
  madeForYouLoading,
  madeForYouName,
  madeForYouNeedsYouTubeMusic,
  smartPlaylistsInPlaylists,
  smartPlaylistSwitches,
  madeForYouPlaylists,
  madeForYouSummary,
  type MadeForYouChartEntry,
  type MadeForYouInputs,
  type MadeForYouPlaylist,
} from "./index.ts";

interface Song {
  readonly id: number;
  readonly addedAt: number;
}

interface Video {
  readonly videoId: string;
}

const NOW = new Date(2026, 11, 19, 15).getTime();

const chartOf = (count: number): MadeForYouChartEntry<Video>[] =>
  Array.from({ length: count }, (_, index) => ({
    position: index + 1,
    song: { videoId: `v${index + 1}` },
  }));

const inputs = (
  over: Partial<MadeForYouInputs<Song, Video>> = {},
): MadeForYouInputs<Song, Video> => ({
  now: NOW,
  arrived: [],
  listening: [],
  rows: new Map(),
  disliked: () => false,
  ytMusic: true,
  chart: chartOf(3),
  chartCopies: { byVideo: new Map(), byRecording: new Map() },
  dislikedStream: () => false,
  releases: null,
  ...over,
});

const globalTop = (over: Partial<MadeForYouInputs<Song, Video>> = {}) =>
  madeForYouPlaylists(inputs(over)).find((playlist) => playlist.id === "global-top");

/** Each row as `position:video` for a stream, `position:#id` for a Library copy. */
const rows = (playlist: MadeForYouPlaylist<Song, Video> | undefined) =>
  playlist?.songs.map(
    (entry) =>
      `${entry.position}:${entry.source === "library" ? `#${entry.track.id}` : entry.song.videoId}`,
  );

test("Western top is the chart's top 50 in chart order, each row with its chart position", () => {
  const top = globalTop({ chart: chartOf(100) });
  assert.equal(top?.status, "ready");
  assert.equal(top?.songs.length, 50);
  assert.deepEqual(rows(top)?.slice(0, 3), ["1:v1", "2:v2", "3:v3"]);
  assert.equal(rows(top)?.at(-1), "50:v50");
});

test("a row the chart read dropped leaves a gap: the others keep the chart's own positions", () => {
  const chart = chartOf(60).filter((entry) => entry.position !== 2);
  const top = globalTop({ chart });
  assert.deepEqual(rows(top)?.slice(0, 3), ["1:v1", "3:v3", "4:v4"]);
  // Only chart places 1 to 50 count, so one dropped row leaves 49, not the 51st in its place.
  assert.equal(top?.songs.length, 49);
  assert.equal(rows(top)?.at(-1), "50:v50");
});

test("an entry the Library has is the Library row (its downloaded video first, else the same recording)", () => {
  const downloaded = { id: 7, addedAt: 1 };
  const sameRecording = { id: 8, addedAt: 2 };
  const otherRecording = { id: 9, addedAt: 3 };
  const top = globalTop({
    chartCopies: {
      byVideo: new Map([["v1", downloaded]]),
      byRecording: new Map([
        ["v1", otherRecording],
        ["v3", sameRecording],
      ]),
    },
  });
  assert.deepEqual(rows(top), ["1:#7", "2:v2", "3:#8"]);
});

test("two chart places that are one Library song keep it once, at the better place", () => {
  const song = { id: 7, addedAt: 1 };
  const top = globalTop({
    chart: chartOf(4),
    chartCopies: {
      // The official video at 3 and its audio at 1 are the same recording.
      byVideo: new Map([["v3", song]]),
      byRecording: new Map([["v1", song]]),
    },
  });
  // Place 3 stays empty, as for a dislike: nothing moves up.
  assert.deepEqual(rows(top), ["1:#7", "2:v2", "4:v4"]);
});

test("one video at two chart places is in once, at the better place", () => {
  const chart = [...chartOf(3), { position: 4, song: { videoId: "v2" } }];
  assert.deepEqual(rows(globalTop({ chart })), ["1:v1", "2:v2", "3:v3"]);
});

test("a disliked song leaves without a stand-in, by its video or its Library copy", () => {
  const top = globalTop({
    chart: chartOf(60),
    chartCopies: { byVideo: new Map([["v3", { id: 3, addedAt: 1 }]]), byRecording: new Map() },
    dislikedStream: (song) => song.videoId === "v1",
    disliked: (song) => song.id === 3,
  });
  assert.deepEqual(rows(top)?.slice(0, 2), ["2:v2", "4:v4"]);
  assert.equal(top?.songs.length, 48);
  assert.equal(rows(top)?.at(-1), "50:v50");
});

test("Western top waits for its first chart read, then is empty or has songs", () => {
  const waiting = globalTop({ chart: null });
  assert.equal(waiting?.status, "loading");
  assert.deepEqual(waiting?.songs, []);
  const empty = globalTop({ chart: [] });
  assert.equal(empty?.status, "ready");
  assert.deepEqual(empty?.songs, []);
});

test("Home shows Western top once read with songs, in its place before Just arrived", () => {
  const arrived = [{ id: 1, addedAt: NOW - 1000 }];
  const cards = (over: Partial<MadeForYouInputs<Song, Video>>) =>
    madeForYouHomeCards(madeForYouPlaylists(inputs({ arrived, ...over }))).map(
      (playlist) => playlist.id,
    );
  assert.deepEqual(cards({}), ["global-top", "just-arrived"]);
  assert.deepEqual(cards({ chart: null }), ["just-arrived"]);
  assert.deepEqual(cards({ chart: [] }), ["just-arrived"]);
});

test("with YT Music off Western top leaves Home and Playlists, greyed in the card, and comes back", () => {
  // Not even through the Library copies it has: the whole playlist needs YT Music.
  const copies = { byVideo: new Map([["v1", { id: 1, addedAt: 1 }]]), byRecording: new Map() };
  const off = madeForYouPlaylists(inputs({ ytMusic: false, chartCopies: copies }));
  assert.deepEqual(off.find((playlist) => playlist.id === "global-top")?.songs, []);
  assert.equal(
    madeForYouHomeCards(off).some((playlist) => playlist.id === "global-top"),
    false,
  );
  assert.deepEqual(smartPlaylistsInPlaylists(off, ["global-top"], false), []);
  assert.deepEqual(
    smartPlaylistSwitches(off, ["global-top"], false).find((row) => row.id === "global-top"),
    { id: "global-top", on: false, needsYouTubeMusic: true },
  );
  assert.equal(madeForYouNeedsYouTubeMusic("global-top"), true);
  assert.equal(madeForYouNeedsYouTubeMusic("just-arrived"), false);
  const on = madeForYouPlaylists(inputs({ ytMusic: true, chartCopies: copies }));
  assert.deepEqual(
    madeForYouHomeCards(on).map((playlist) => playlist.id),
    ["global-top"],
  );
  assert.deepEqual(
    smartPlaylistsInPlaylists(on, ["global-top"], true).map((playlist) => playlist.id),
    ["global-top"],
  );
});

test("Western top's name, summary, empty sentence and lines read in both languages", () => {
  assert.equal(isMadeForYouId("global-top"), true);
  assert.equal(madeForYouName("global-top", en), "Western top");
  assert.equal(madeForYouName("global-top", ptBR), "Top ocidental");
  assert.equal(madeForYouSummary("global-top", en), "Every week · YouTube Music charts");
  assert.equal(madeForYouSummary("global-top", ptBR), "Toda semana · paradas do YouTube Music");
  assert.equal(madeForYouEmpty("global-top", en), "Nothing on the chart this week.");
  assert.equal(madeForYouEmpty("global-top", ptBR), "Nada na parada nesta semana.");
  assert.equal(madeForYouLoading("global-top", en), "Getting the chart…");
  assert.equal(madeForYouLoading("global-top", ptBR), "Buscando a parada…");
  assert.equal(en.madeForYou.offlineCount(7), "No connection: only the 7 in your Library play");
  assert.equal(en.madeForYou.offlineCount(1), "No connection: only the 1 in your Library plays");
  assert.equal(ptBR.madeForYou.offlineCount(7), "Sem conexão: tocam só as 7 da Biblioteca");
  assert.equal(ptBR.madeForYou.offlineCount(1), "Sem conexão: toca só a 1 da Biblioteca");
  assert.equal(en.madeForYou.card.needsYtMusic, "Needs YouTube Music");
  assert.equal(ptBR.madeForYou.card.needsYtMusic, "Precisa do YouTube Music");
});
