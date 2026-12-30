import assert from "node:assert/strict";
import { test } from "node:test";

import type { Catalogue } from "@wave/core";
import type { AlbumRow } from "@wave/client";

import {
  discographyCardDetail,
  ytArtistReleaseCard,
  ytDiscographyKind,
} from "./discographyCardDetail.ts";

const catalogue = (singleOrEp: string): Catalogue =>
  ({
    library: { releaseKinds: { album: "Album", ep: "EP", single: "Single", singleOrEp } },
  }) as Catalogue;

test("Discography captions show known year and release kind without repeating the artist", () => {
  assert.equal(discographyCardDetail(1998, "album", catalogue("Single or EP")), "1998 · Album");
  assert.equal(discographyCardDetail(null, "ep", catalogue("Single or EP")), "EP");
  assert.equal(discographyCardDetail(2020, "single", catalogue("Single or EP")), "2020 · Single");
});

test("Discography captions keep an appearance's distinct artist credit", () => {
  assert.equal(
    discographyCardDetail(2001, "album", catalogue("Single or EP"), "Various Artists"),
    "2001 · Album · Various Artists",
  );
});

test("an untyped Singles & EPs release stays explicitly ambiguous", () => {
  assert.equal(discographyCardDetail(null, null, catalogue("Single or EP")), "Single or EP");
  assert.equal(discographyCardDetail(null, null, catalogue("Single ou EP")), "Single ou EP");
});

test("streamed release type follows provider metadata, with grouping as the fallback", () => {
  const release = {
    kind: "album",
    browseId: "MPRE1",
    title: "Release",
    artists: ["Artist"],
    year: null,
    artworkUrl: null,
  } as const;
  assert.equal(ytDiscographyKind({ ...release, releaseType: "ep" }, "singles"), "ep");
  assert.equal(ytDiscographyKind({ ...release, releaseType: "single" }, "singles"), "single");
  assert.equal(ytDiscographyKind(release, "singles"), null);
  assert.equal(ytDiscographyKind(release, "albums"), "album");
});

test("artist page keeps streamed release kinds on matched Library cards", () => {
  const release = {
    kind: "album",
    browseId: "MPRE1",
    title: "Release",
    artists: ["Artist"],
    year: null,
    artworkUrl: null,
    releaseType: "ep",
  } as const;
  const library = { id: 12, year: 2020 } as AlbumRow;
  assert.deepEqual(ytArtistReleaseCard(release, "singles", library), {
    kind: "library",
    album: library,
    year: 2020,
    releaseKind: "ep",
  });
});

test("an untyped Singles & EPs streamed card keeps its shelf and stays ambiguous", () => {
  const release = {
    kind: "album",
    browseId: "MPRE1",
    title: "Release",
    artists: ["Artist"],
    year: null,
    artworkUrl: null,
  } as const;
  assert.deepEqual(ytArtistReleaseCard(release, "singles", null), {
    kind: "yt",
    album: release,
    shelf: "singles",
    year: null,
  });
});

test("an untyped Singles & EPs local match stays ambiguous instead of defaulting to Album", () => {
  const release = {
    kind: "album",
    browseId: "MPRE1",
    title: "Release",
    artists: ["Artist"],
    year: null,
    artworkUrl: null,
  } as const;
  const library = { id: 12, year: 2020 } as AlbumRow;
  assert.deepEqual(ytArtistReleaseCard(release, "singles", library), {
    kind: "library",
    album: library,
    year: 2020,
    releaseKind: null,
  });
});
