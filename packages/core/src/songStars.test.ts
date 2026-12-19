import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { mergeSongStars, starLeftId, starWireId, type SongStar } from "./index.ts";

const wire = { fileKey: null, syncId: null, videoId: null, recordingKey: null };

describe("starWireId", () => {
  test("a song with a file goes up under the file's recording key", () => {
    assert.equal(
      starWireId({ ...wire, fileKey: "crush", syncId: "yt:abc", videoId: "abc" }),
      "crush",
    );
  });

  test("without a file, under the id the account holds it under", () => {
    assert.equal(starWireId({ ...wire, syncId: "crush", videoId: "abc" }), "crush");
  });

  test("a song starred here without a file goes up under its video, else its recording key", () => {
    assert.equal(starWireId({ ...wire, videoId: "abc", recordingKey: "crush" }), "yt:abc");
    assert.equal(starWireId({ ...wire, recordingKey: "crush" }), "crush");
    assert.equal(starWireId(wire), null);
  });
});

describe("starLeftId", () => {
  test("a yt: id gives way to the file's recording key", () => {
    assert.equal(starLeftId("yt:abc", "crush"), "yt:abc");
  });

  test("a recording key stays, and an id unchanged leaves nothing", () => {
    assert.equal(starLeftId("old-key", "crush"), null);
    assert.equal(starLeftId("crush", "crush"), null);
    assert.equal(starLeftId(null, "crush"), null);
  });
});

const star = (fields: Partial<SongStar>): SongStar => ({
  addedAt: 100,
  changedAt: 100,
  phoneId: "a",
  deleted: false,
  pushed: true,
  syncId: null,
  ...fields,
});

describe("mergeSongStars", () => {
  test("two live stars become one, starred at the earlier date", () => {
    const { star: merged, removed } = mergeSongStars(
      star({ addedAt: 300, changedAt: 300, syncId: "crush" }),
      star({ addedAt: 200, changedAt: 200, syncId: "crush" }),
    );
    assert.equal(merged.deleted, false);
    assert.equal(merged.addedAt, 200);
    assert.equal(merged.syncId, "crush");
    assert.equal(removed, null);
  });

  test("the later change decides: an unstar after the other's star unstars the song", () => {
    const { star: merged, removed } = mergeSongStars(
      star({ changedAt: 100, syncId: "yt:abc" }),
      star({ changedAt: 200, deleted: true, syncId: "crush" }),
    );
    assert.equal(merged.deleted, true);
    assert.equal(merged.syncId, "crush");
    // The account still holds the live star under the video: it goes.
    assert.equal(removed, "yt:abc");
  });

  test("a live star wins a tie", () => {
    const { star: merged } = mergeSongStars(
      star({ changedAt: 100, deleted: true, phoneId: "z" }),
      star({ changedAt: 100, addedAt: 50 }),
    );
    assert.equal(merged.deleted, false);
    assert.equal(merged.addedAt, 50);
  });

  test("a live star's yt: id gives way to the winner's id; a recording key stays", () => {
    assert.equal(
      mergeSongStars(star({ changedAt: 200, syncId: "crush" }), star({ syncId: "yt:abc" })).removed,
      "yt:abc",
    );
    assert.equal(
      mergeSongStars(star({ changedAt: 200, syncId: "crush" }), star({ syncId: "other" })).removed,
      null,
    );
  });

  test("a pushed tombstone leaves nothing to remove", () => {
    assert.equal(
      mergeSongStars(
        star({ changedAt: 200, syncId: "crush" }),
        star({ deleted: true, pushed: true, syncId: "yt:abc" }),
      ).removed,
      null,
    );
  });

  test("a star without an id takes the other's", () => {
    assert.equal(
      mergeSongStars(star({ changedAt: 200 }), star({ syncId: "yt:abc" })).star.syncId,
      "yt:abc",
    );
  });
});
