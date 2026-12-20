import assert from "node:assert/strict";
import { test } from "node:test";
import { searchLeadSong } from "./index.ts";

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
