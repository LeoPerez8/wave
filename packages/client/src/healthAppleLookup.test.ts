import { test } from "node:test";
import assert from "node:assert/strict";
import { preferredHealthGenre } from "./genreClassifier.ts";
test("Library Health retries a discovery miss but stops after an answer, conflict, cancellation or refusal", async (t) => {
  const song = {
    title: "Drive (Official Video)",
    artist: "Band",
    album: "Drive",
    durationMs: 201000,
  };
  const hit = {
    wrapperType: "track",
    kind: "song",
    trackId: 1,
    artistName: "Band",
    trackName: "Drive",
    collectionName: "Drive",
    trackTimeMillis: 201000,
    primaryGenreName: "Rock",
  };
  let enabled = true;
  const calls: string[] = [];
  let reply = () => Response.json({ results: calls.length === 1 ? [] : [hit] });
  t.mock.method(globalThis, "fetch", async (input: string) => {
    calls.push(new URL(input).searchParams.get("term")!);
    return reply();
  });
  const ask = () => preferredHealthGenre(song, 2022, () => enabled);
  assert.equal(await ask(), "Rock");
  assert.deepEqual(calls, ["Drive Band", "Drive (Official Video) Band"]);
  reply = () => Response.json({ results: [hit, { ...hit, trackId: 2, primaryGenreName: "Pop" }] });
  assert.equal(await ask(), null);
  assert.equal(calls.length, 3);
  reply = () => {
    enabled = false;
    return Response.json({ results: [] });
  };
  assert.equal(await ask(), null);
  assert.equal(calls.length, 4);
  enabled = true;
  reply = () => new Response(null, { status: 429 });
  assert.equal(await ask(), null);
  assert.equal(await ask(), null);
  assert.equal(calls.length, 5);
});
