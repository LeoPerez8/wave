import assert from "node:assert/strict";
import { test } from "node:test";

import { createInLibraryVisits } from "./inLibraryVisits.ts";

test("a visit starts with In Library off", () => {
  const visits = createInLibraryVisits(new Map());
  visits.hold("artist-1");
  assert.equal(visits.on("artist-1"), false);
});

test("the artist page and its Songs screen share the filter while either is open", () => {
  const visits = createInLibraryVisits(new Map());
  const releasePage = visits.hold("artist-1");
  visits.toggle("artist-1");
  const releaseSongs = visits.hold("artist-1");
  assert.equal(visits.on("artist-1"), true);
  visits.toggle("artist-1");
  releaseSongs();
  assert.equal(visits.on("artist-1"), false);
  visits.toggle("artist-1");
  releasePage();
  assert.equal(visits.on("artist-1"), false);
});

test("the next visit starts off again, and each artist has its own", () => {
  const visits = createInLibraryVisits(new Map());
  const release = visits.hold("artist-1");
  visits.hold("artist-2");
  visits.toggle("artist-1");
  assert.equal(visits.on("artist-2"), false);
  release();
  release();
  visits.hold("artist-1");
  assert.equal(visits.on("artist-1"), false);
});

test("a filter whose pill hides while on is off when the pill comes back", () => {
  const visits = createInLibraryVisits(new Map());
  visits.hold("artist-1");
  visits.toggle("artist-1");
  let changes = 0;
  visits.subscribe(() => changes++);
  visits.offer("artist-1", true);
  assert.equal(visits.on("artist-1"), true, "an offered filter stays on");
  assert.equal(changes, 0);
  visits.offer("artist-1", false);
  assert.equal(visits.on("artist-1"), false);
  assert.equal(changes, 1);
  visits.offer("artist-1", false);
  assert.equal(changes, 1, "a filter already off tells nobody");
  visits.toggle("artist-1");
  assert.equal(visits.on("artist-1"), true);
});
