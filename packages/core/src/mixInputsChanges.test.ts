import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  MIX_INPUTS_KEPT,
  MIX_INPUTS_STALE,
  mixInputsAfter,
  mixInputsJoined,
  mixInputsKept,
  type LibraryChange,
} from "./index.ts";

const after = (...changes: LibraryChange[]) => changes.reduce(mixInputsAfter, MIX_INPUTS_KEPT);

describe("What Home's mix inputs read again after writes", () => {
  test("nothing, when no write reached them", () => {
    assert.deepEqual(after(), MIX_INPUTS_KEPT);
  });

  test("nothing after a star or a folder change: stars aren't a mix input", () => {
    assert.deepEqual(
      after({ kind: "favorites", ids: [4] }, { kind: "favorites" }, { kind: "folders" }),
      MIX_INPUTS_KEPT,
    );
  });

  test("a Library song's play reads that song's plays again, nothing else", () => {
    assert.deepEqual(after({ kind: "plays", ids: [7], burst: true }), {
      ...MIX_INPUTS_KEPT,
      plays: [7],
    });
  });

  test("several plays read each song played once", () => {
    assert.deepEqual(
      after({ kind: "plays", ids: [7], burst: true }, { kind: "plays", ids: [3, 7], burst: true })
        .plays,
      [7, 3],
    );
  });

  test("a play without its song (a streamed song, a sync, an import) reads every play again", () => {
    assert.equal(
      after({ kind: "plays", ids: [7], burst: true }, { kind: "plays", burst: true }).plays,
      true,
    );
    assert.equal(after({ kind: "plays" }, { kind: "plays", ids: [7], burst: true }).plays, true);
  });

  test("a streamed song's play reads the streamed plays again, and no Library song's plays", () => {
    const streamed: LibraryChange = { kind: "plays", streamedOnly: true, burst: true };
    assert.deepEqual(after(streamed), { ...MIX_INPUTS_KEPT, streamedPlays: true });
    assert.deepEqual(after({ kind: "plays", ids: [7], burst: true }, streamed), {
      ...MIX_INPUTS_KEPT,
      plays: [7],
      streamedPlays: true,
    });
    assert.equal(mixInputsKept(after(streamed)), false);
    assert.equal(mixInputsJoined(MIX_INPUTS_KEPT, after(streamed)).streamedPlays, true);
  });

  test("a playlist edit reads that playlist's entries again; an unnamed one every playlist", () => {
    const one = after({ kind: "playlists", ids: [2] }, { kind: "playlists", ids: [5, 2] });
    assert.deepEqual(one, { ...MIX_INPUTS_KEPT, playlists: [2, 5] });
    assert.equal(after({ kind: "playlists", ids: [2] }, { kind: "playlists" }).playlists, true);
  });

  test("a scan batch reads the Library and plays again, and keeps the playlists' entries", () => {
    assert.deepEqual(after({ kind: "tracks", ids: [1, 2], burst: true, scanned: true }), {
      ...MIX_INPUTS_KEPT,
      tracks: true,
      plays: true,
    });
  });

  test("another Library change also reads the playlists again: a song can take over entries", () => {
    assert.deepEqual(after({ kind: "tracks", ids: [1] }), {
      ...MIX_INPUTS_KEPT,
      tracks: true,
      plays: true,
      playlists: true,
    });
  });

  test("a streamed songs change reads them again", () => {
    assert.deepEqual(after({ kind: "streamed" }), { ...MIX_INPUTS_KEPT, streamed: true });
  });

  test("a read that didn't end gives back what it was to read", () => {
    const taken = after({ kind: "plays", ids: [7], burst: true }, { kind: "playlists", ids: [2] });
    const since = after({ kind: "plays", ids: [3], burst: true }, { kind: "streamed" });
    assert.deepEqual(mixInputsJoined(since, taken), {
      tracks: false,
      plays: [3, 7],
      playlists: [2],
      streamed: true,
      streamedPlays: false,
    });
    assert.deepEqual(mixInputsJoined(MIX_INPUTS_KEPT, MIX_INPUTS_STALE), MIX_INPUTS_STALE);
    assert.equal(mixInputsKept(mixInputsJoined(MIX_INPUTS_KEPT, MIX_INPUTS_KEPT)), true);
  });
});
