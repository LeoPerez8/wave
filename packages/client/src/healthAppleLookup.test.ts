import { test } from "node:test";
import assert from "node:assert/strict";
import { healthGenreUpdates, preferredHealthGenre } from "./genreClassifier.ts";
test("Library Health uses the recording year for snapshot eligibility", async () => {
  const song = { title: "Freak On a Leash", artist: "Korn", album: null, durationMs: 0 };
  assert.equal(await preferredHealthGenre({ ...song, year: 2020 }, () => false), "Nu Metal");
  assert.equal(await preferredHealthGenre({ ...song, year: 2021 }, () => false), null);
  assert.equal(await preferredHealthGenre(song, () => false), null);
});
test("Library Health drops a Last.fm label the artist doesn't support", async () => {
  const song = { album: "", durationMs: 0, year: 2015, genre: "Rock", path: "1.mp3" };
  const lushLife = { ...song, title: "Lush Life", artist: "Zara Larsson" };
  const supported = { ...song, title: "Numb", artist: "Linkin Park" };
  const broad = { ...song, title: "Uncover", artist: "Zara Larsson" };
  // The only song by its artist in the index.
  const alone = { ...song, title: "Voices Carry", artist: "'Til Tuesday" };
  const files = [lushLife, supported, broad, alone];
  const fills = await Promise.all(files.map((file) => preferredHealthGenre(file, () => false)));
  assert.deepEqual(fills, [null, "Nu Metal", "Pop", null]);
  const updated = await healthGenreUpdates(files);
  assert.deepEqual(
    updated.map((file) => file.lastFmReplacement),
    [undefined, "Nu Metal", "Pop", undefined],
  );
});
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
  const ask = () => preferredHealthGenre({ ...song, year: 2022 }, () => enabled);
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
