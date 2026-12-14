import test from "node:test";
import assert from "node:assert/strict";
import { developmentBatch, signedOutRadio } from "../../../scripts/development.ts";
import { queueCaptureReport } from "@wave/client";

const library = {
  artists: [{ id: 1, name: "Artist" }],
  songs: [1, 2].map((id) => ({
    id,
    title: "Seed " + id,
    artist: "Artist",
    artistIds: [1],
    durationMs: 200000,
    genre: null,
    videoId: "seed000000" + id,
  })),
};

test("a fresh radio produces only a replayable development batch with no listening observations", async () => {
  const asked: string[] = [];
  const result = await developmentBatch(
    library,
    new Set(["1"]),
    () => true,
    async (id) => {
      asked.push(id);
      return Array.from({ length: 20 }, (_, i) => ({
        title: "Song " + i,
        artists: ["Artist " + i],
        videoId: "song" + String(i).padStart(7, "0"),
        durationMs: 180000,
        album: null,
        albumId: null,
        artworkUrl: null,
        explicit: false,
      }));
    },
  );
  assert.deepEqual(asked, ["seed0000002"]);
  assert.ok(result);
  assert.equal(result.phase, "start");
  assert.equal(result.playableTail, "2");
  assert.equal(result.elapsedMs, null);
  assert.equal(result.reached, undefined);
  assert.equal(result.accepted.length, 9);
  const { development, ordinary, evaluation } = queueCaptureReport([result]).cohorts;
  assert.equal(development.reproduced, 1);
  assert.equal(ordinary.sessions + evaluation.sessions, 0);
});
test("offline and empty radios never count Library fallback as radio evidence", async () => {
  let calls = 0;
  const empty = async () => {
    calls++;
    return [];
  };
  assert.equal(await developmentBatch(library, new Set(), () => false, empty), null);
  assert.equal(calls, 0);
  assert.equal(await developmentBatch(library, new Set(), () => true, empty), null);
  assert.equal(calls, 1);
});

test("repeated seed rows cannot qualify a Library fallback", async () => {
  const batch = await developmentBatch(
    library,
    new Set(),
    () => true,
    async (videoId) =>
      [1, 2].map(() => ({
        videoId,
        title: "Seed",
        artists: ["Artist"],
        durationMs: 200000,
        album: null,
        albumId: null,
        artworkUrl: null,
        explicit: false,
      })),
  );
  assert.equal(batch, null);
});

const item = (type: string) => ({
  playlistPanelVideoRenderer: {
    videoId: "example0001",
    title: { runs: [{ text: "Title" }] },
    longBylineText: { runs: [{ text: "Artist" }] },
    navigationEndpoint: {
      watchEndpoint: {
        watchEndpointMusicSupportedConfigs: {
          watchEndpointMusicConfig: { musicVideoType: type },
        },
      },
    },
  },
});

test("only request radio metadata for the video ID and keep songs, excluding videos", async () => {
  const panel = { contents: [item("MUSIC_VIDEO_TYPE_ATV"), item("MUSIC_VIDEO_TYPE_OMV")] };
  const songs = await signedOutRadio("seed0000001", async (url, init) => {
    assert.equal(url, "https://music.youtube.com/youtubei/v1/next");
    assert.equal(init?.credentials, "omit");
    assert.equal(init?.redirect, "error");
    assert.deepEqual(init?.headers, { "content-type": "application/json" });
    assert.equal(JSON.parse(String(init?.body)).playlistId, "RDAMVMseed0000001");
    return Response.json({
      contents: {
        singleColumnMusicWatchNextResultsRenderer: {
          tabbedRenderer: {
            watchNextTabbedResultsRenderer: {
              tabs: [
                {
                  tabRenderer: {
                    content: { musicQueueRenderer: { content: { playlistPanelRenderer: panel } } },
                  },
                },
              ],
            },
          },
        },
      },
    });
  });
  assert.deepEqual(
    songs.map((song) => song.title),
    ["Title"],
  );
});
