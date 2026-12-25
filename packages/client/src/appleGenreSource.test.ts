/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  APPLE_GENRE_SOURCE,
  APPLE_SEARCH_REQUESTS_PER_MINUTE,
  type GenreRecording,
} from "@wave/core";
import {
  GenreHostPaused,
  GenreHostRefused,
  appleGenreSource,
  createGenreHostQueues,
  type GenreHostQueues,
  type GenreSource,
} from "./genreClassifier.ts";

const song: GenreRecording = {
  title: "Night Drive (feat. Duda)",
  credit: "Aurora Lane, Duda",
  album: "Neon Roads",
  durationMs: 200_000,
};

const result = (fields: Record<string, unknown>) => ({
  wrapperType: "track",
  kind: "song",
  trackId: 11,
  trackName: "Night Drive (feat. Duda)",
  artistName: "Aurora Lane",
  collectionName: "Neon Roads",
  trackTimeMillis: 201_000,
  primaryGenreName: "Pop",
  ...fields,
});

/** A fetch that answers each request with the next of [replies] and records when it was asked. */
const fakeFetch = (replies: readonly (readonly unknown[] | number)[], clock: () => number) => {
  const asked: { url: URL; at: number }[] = [];
  const fetch = (async (input: string | URL | Request) => {
    const reply = replies[asked.length] ?? [];
    asked.push({ url: new URL(String(input)), at: clock() });
    return typeof reply === "number"
      ? new Response("", { status: reply })
      : new Response(JSON.stringify({ resultCount: reply.length, results: reply }), {
          status: 200,
        });
  }) as typeof globalThis.fetch;
  return { fetch, asked };
};

/** [source]'s answer for [recording], asked in its host's turn of [queues]. */
const ask = (queues: GenreHostQueues, source: GenreSource, recording: GenreRecording, at: number) =>
  queues.run(source.host, (request) => source.ask(recording, request, at));

describe("appleGenreSource", () => {
  test("a strict match's genre is the answer; without one, the first artist is searched", async () => {
    let now = 0;
    const { fetch, asked } = fakeFetch(
      [[result({ trackTimeMillis: 260_000, primaryGenreName: "Jazz" })], [result({})]],
      () => now,
    );
    const queues = createGenreHostQueues({ now: () => now, sleep: async (ms) => void (now += ms) });
    const answer = await ask(queues, appleGenreSource(fetch), song, 5);
    assert.deepEqual(answer, {
      source: "apple",
      version: APPLE_GENRE_SOURCE.version,
      checkedAt: 5,
      finding: { trackIds: [11], genreNames: ["Pop"], artist: null },
    });
    assert.deepEqual(
      asked.map(({ url }) => [
        url.host,
        url.searchParams.get("country"),
        url.searchParams.get("term"),
      ]),
      [
        ["itunes.apple.com", "BR", "Night Drive (feat. Duda) Aurora Lane, Duda"],
        ["itunes.apple.com", "BR", "Night Drive Aurora Lane"],
      ],
    );
  });

  test("no strict match anywhere is an answer with no genre", async () => {
    const { fetch } = fakeFetch([[], []], () => 0);
    const queues = createGenreHostQueues({ sleep: async () => {} });
    const answer = await ask(queues, appleGenreSource(fetch), song, 1);
    assert.deepEqual(answer.finding, { trackIds: [], genreNames: [], artist: null });
  });

  test("requests, fallbacks included, stay under the recorded rate in any minute", async () => {
    let now = 0;
    const { fetch, asked } = fakeFetch([], () => now);
    const queues = createGenreHostQueues({ now: () => now, sleep: async (ms) => void (now += ms) });
    const source = appleGenreSource(fetch);
    for (let i = 0; i < 30; i += 1) await ask(queues, source, song, now);
    assert.equal(asked.length, 60);
    for (const { at } of asked) {
      const inMinute = asked.filter((other) => other.at >= at && other.at < at + 60_000).length;
      assert.ok(inMinute <= APPLE_SEARCH_REQUESTS_PER_MINUTE, `${inMinute} requests in a minute`);
    }
  });

  test("a 403 or 429 pauses Apple's queue at once", async () => {
    for (const status of [403, 429]) {
      let now = 0;
      const { fetch, asked } = fakeFetch([status], () => now);
      const source = appleGenreSource(fetch);
      const queues = createGenreHostQueues({ now: () => now, sleep: async () => {} });
      await assert.rejects(ask(queues, source, song, now), GenreHostRefused);
      await assert.rejects(ask(queues, source, song, now), GenreHostPaused);
      assert.equal(asked.length, 1);
      now += 60 * 60_000;
      await ask(queues, source, song, now);
      assert.equal(asked.length, 3);
    }
  });
});
