import assert from "node:assert/strict";
import { test } from "node:test";
import { searchLeadSong, searchSongGroups } from "./index.ts";

const hits = [
  { id: "plain", timed: false },
  { id: "synced", timed: true },
];
test("a phrase promotes the first timed hit over unrelated results", () => {
  assert.equal(searchLeadSong("other", true, hits), "synced");
});

test("title and short queries keep their top result, as do equally good timed matches", () => {
  assert.equal(searchLeadSong("plain", false, hits), "plain");
  assert.equal(searchLeadSong("synced", true, [{ id: "other", timed: true }, ...hits]), "synced");
  assert.equal(searchLeadSong(null, true, hits), "synced");
  assert.equal(searchLeadSong("other", true, [{ id: "plain", timed: false }]), "other");
});

test("songs chosen by the pills are selected in the order their sections stand", () => {
  const input = {
    phrase: false,
    current: true,
    matches: [],
    lead: null,
    songs: ["a"],
    covers: ["b"],
    total: 1,
    identity: (id: string) => id,
  };
  const chosen = (...sections: ("songs" | "coversAndRemixes" | "albums")[]) =>
    searchSongGroups({ ...input, sections }).selectable;
  assert.deepEqual(chosen("songs", "coversAndRemixes"), ["a", "b"]);
  assert.deepEqual(chosen("coversAndRemixes", "albums", "songs"), ["b", "a"]);
});

test("only current phrase matches leave Songs, and the cap counts unseen tracks", () => {
  const input = {
    sections: [],
    phrase: true,
    current: true,
    matches: ["a", "b"],
    lead: "a",
    songs: ["a", "b", "c"],
    covers: [],
    total: 10,
    identity: (id: string) => id,
  };
  assert.deepEqual(searchSongGroups(input), {
    remaining: ["c"],
    covers: [],
    total: 8,
    selectable: ["a", "c"],
  });
  assert.equal(searchSongGroups({ ...input, current: false }).total, 9);
  assert.equal(searchSongGroups({ ...input, phrase: false }).total, 9);
  assert.deepEqual(
    searchSongGroups({ ...input, lead: null, sections: ["songs", "lyrics"] }).selectable,
    ["c"],
  );
  assert.deepEqual(searchSongGroups({ ...input, lead: null, sections: ["songs"] }).selectable, [
    "a",
    "b",
    "c",
  ]);
});
