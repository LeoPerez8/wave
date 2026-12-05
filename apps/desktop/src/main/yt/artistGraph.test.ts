import assert from "node:assert/strict";
import { test } from "node:test";
import { recordPlay } from "@wave/client/db/playHistory";
import { saveYtArtist } from "@wave/client/db/ytArtists";
import { addTrack, openTestDatabase } from "@wave/client/testing";
import { artistNeighbours, type PlayEvent, type YtArtistSaved } from "@wave/core";
import { ARTIST_GRAPH_KEPT_MS, keptArtistGraph, readArtistGraph } from "./artistGraph.ts";

const page = (name: string, similar: readonly string[]): YtArtistSaved => ({
  outcome: "found",
  checkedAt: 1_000,
  browseId: `UC${name}`,
  page: {
    name,
    songs: [],
    albums: [],
    singles: [],
    similar: similar.map((other) => ({ name: other, browseId: `UC${other}`, audience: null })),
  },
});

const played = (trackId: number, startedAt: number): PlayEvent => ({
  trackId: String(trackId),
  startedAt,
  counted: true,
  listenedMs: 180_000,
  durationMs: 180_000,
  endReason: "completed",
  context: null,
  source: "desktop",
});

const names = (graph: ReturnType<typeof readArtistGraph>, name: string) =>
  artistNeighbours(graph, name).map((neighbour) => neighbour.name);

test("the computer's artist graph joins a saved page's similar artists and artists played one after the other", async () => {
  const db = await openTestDatabase();
  saveYtArtist(db, "daft punk", page("Daft Punk", ["Justice"]));
  const air = addTrack(db, { title: "La femme d'argent", artist: "Air" });
  const phoenix = addTrack(db, { title: "1901", artist: "Phoenix" });
  recordPlay(db, played(air, 1_000_000));
  recordPlay(db, played(phoenix, 1_200_000));
  const graph = readArtistGraph(db);
  assert.deepEqual(names(graph, "Daft Punk"), ["Justice"]);
  assert.deepEqual(names(graph, "Air"), ["Phoenix"]);
});

test("the graph is kept for a while, then read again with what was saved since", async () => {
  const db = await openTestDatabase();
  let now = 0;
  const graph = keptArtistGraph(db, () => now);
  assert.deepEqual(names(graph(), "Daft Punk"), []);
  saveYtArtist(db, "daft punk", page("Daft Punk", ["Justice"]));
  now = ARTIST_GRAPH_KEPT_MS - 1;
  assert.deepEqual(names(graph(), "Daft Punk"), []);
  now = ARTIST_GRAPH_KEPT_MS;
  assert.deepEqual(names(graph(), "Daft Punk"), ["Justice"]);
});
