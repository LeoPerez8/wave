import assert from "node:assert/strict";
import { test } from "node:test";

import { partyCatalogue, partyStreams } from "./index.ts";

const track = {
  id: 876543,
  path: "/private/music/file",
  thumbPath: "/private/art",
  albumId: 765432,
  hidden: false,
  explicit: "clean" as const,
  title: "Song",
  artist: "Artist",
  album: "Record",
  durationMs: 150000,
};

test("guests see only public metadata while the host resolves opaque ids privately", () => {
  const catalogue = partyCatalogue([track], false, () => "guest-token");
  const songs = [
    { id: "guest-token", title: "Song", credit: "Artist", album: "Record", durationMs: 150000 },
  ];
  assert.deepEqual(catalogue.songs, songs);
  assert.deepEqual(JSON.parse(JSON.stringify(catalogue)), { songs });
  assert.equal(catalogue.sourceFor("guest-token"), track.id);
  assert.equal(catalogue.sourceFor(String(track.id)), undefined);
});

test("only visible local files get ids and explicit filtering follows the owner's setting", () => {
  const tracks = [
    { ...track, id: 1, path: null },
    { ...track, id: 2, hidden: true },
    { ...track, id: 3, explicit: "explicit" as const },
    { ...track, id: 4, explicit: "unknown" as const },
  ];
  let serial = 0;
  const nextId = () => "opaque-" + ++serial;
  const filtered = partyCatalogue(tracks, true, nextId);
  assert.deepEqual(
    filtered.songs.map((song) => song.id),
    ["opaque-1"],
  );
  assert.equal(filtered.sourceFor("opaque-1"), 4);
  const unfiltered = partyCatalogue(tracks, false, nextId);
  assert.deepEqual(
    unfiltered.songs.map((song) => unfiltered.sourceFor(song.id)),
    [3, 4],
  );
  assert.equal(unfiltered.sourceFor("opaque-1"), undefined);
});

test("a repeated or empty token cannot route a request to the wrong file", () => {
  assert.throws(() => partyCatalogue([track, { ...track, id: 2 }], false, () => "same"));
  assert.throws(() => partyCatalogue([track], false, () => ""));
});

test("two people searching for the same stream vote on one opaque song", () => {
  const song = {
    videoId: "secret",
    title: "Song",
    artists: ["A", "B"],
    album: null,
    durationMs: null,
    explicit: false,
    artworkUrl: "https://private",
  };
  const streams = partyStreams();
  const first = streams.offer([song, { ...song, explicit: true, videoId: "blocked" }], true, [
    "token",
    "unused",
  ]);
  assert.deepEqual(first, [
    { id: "token", title: "Song", credit: "A & B", album: "", durationMs: 0 },
  ]);
  assert.deepEqual(streams.offer([song], false, ["other"]), first);
  assert.equal(streams.sourceFor("token"), song);
  assert.equal(streams.sourceFor("secret"), undefined);
  assert.equal(streams.sourceFor("unused"), undefined);
  streams.clear();
  assert.equal(streams.sourceFor("token"), undefined);
});
