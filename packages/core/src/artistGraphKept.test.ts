/**
 * The kept artist graph build (#1587): a sequence of writes taken in one at a
 * time gives the graph a build from scratch gives, and a graph handed out
 * before a write stays as it was.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  artistGraph,
  createArtistGraphBuild,
  finishSteps,
  type ArtistGraph,
  type ArtistGraphPlay,
  type ArtistGraphSources,
  type CatalogSong,
} from "./index.ts";

const MINUTE = 60_000;

/** A small deterministic random source (mulberry32). */
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// Spellings that share a key, so "the name as last seen" is tested too.
const ARTISTS = [
  "Massive Attack",
  "MASSIVE ATTACK",
  "Portishead",
  "portishead",
  "Tricky",
  "Björk",
  "Bjork",
  "Burial",
  "Various Artists",
  "Sade",
  "Moloko",
  "Air",
];

const song = (videoId: string, artists: string[], seeds: string[], at: number): CatalogSong => ({
  song: {
    videoId,
    title: videoId,
    artists,
    album: null,
    albumId: null,
    durationMs: 200_000,
    artworkUrl: null,
    explicit: false,
  },
  firstSeenAt: at,
  lastSeenAt: at,
  radios: seeds.map((seedName) => ({ seed: seedName.toLowerCase(), seedName, lastSeenAt: at })),
});

/** Every key either graph knows, each with its name and its neighbours in key order. */
const flat = (graph: ArtistGraph, keys: Iterable<string>) => {
  const out: Record<string, { name: string | undefined; edges: [string, number][] | null }> = {};
  for (const key of [...new Set(keys)].sort()) {
    const edges = graph.edges.get(key);
    out[key] = {
      name: graph.names.get(key),
      edges: edges === undefined ? null : [...edges].sort(([a], [b]) => (a < b ? -1 : 1)),
    };
  }
  return out;
};

const assertSame = (kept: ArtistGraph, scratch: ArtistGraph, at: string) => {
  const keys = [...scratch.names.keys(), ...kept.names.keys(), ...scratch.edges.keys()];
  assert.deepEqual(flat(kept, keys), flat(scratch, keys), at);
  assert.deepEqual(
    [...kept.names.keys()].sort(),
    [...scratch.names.keys()].sort(),
    `${at}: the same artists`,
  );
  assert.deepEqual(
    [...kept.edges.keys()].sort(),
    [...scratch.edges.keys()].sort(),
    `${at}: the same artists with neighbours`,
  );
};

describe("The kept artist graph build", () => {
  test("takes in writes one at a time and gives the graph a build from scratch gives", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const next = random(seed);
      const pick = <T>(of: readonly T[]): T => of[Math.floor(next() * of.length)]!;
      const some = (most: number) =>
        Array.from({ length: 1 + Math.floor(next() * most) }, () => pick(ARTISTS));

      let catalog: CatalogSong[] = [];
      let pages: ArtistGraphSources["pages"] = [];
      const committed: ArtistGraphPlay[] = [];
      let tail: ArtistGraphPlay[] = [];
      let clock = 0;
      let videos = 0;
      const play = (): ArtistGraphPlay => {
        clock += Math.floor(next() * 50 * MINUTE);
        const skipped = next() < 0.15;
        return {
          startedAt: clock,
          listenedMs: skipped ? 10_000 : 3 * MINUTE,
          endReason: skipped ? "skipped" : "completed",
          artists: some(2),
        };
      };

      const build = createArtistGraphBuild();
      const id = (entry: CatalogSong) => entry.song.videoId;
      const scratch = () => artistGraph({ catalog, pages, plays: [...committed, ...tail] });
      const held: { graph: ArtistGraph; scratch: ArtistGraph }[] = [];

      for (let step = 0; step < 120; step++) {
        const write = next();
        if (write < 0.3) {
          // A play ends; the one going on (the tail) may change before it does.
          if (tail.length > 0 && next() < 0.5) committed.push(...tail.splice(0));
          finishSteps(build.plays(committed.slice(committed.length - countNew(committed))));
          tail = next() < 0.6 ? [play()] : [];
          finishSteps(build.tentativePlays(tail));
        } else if (write < 0.55) {
          // A radio or artist page adds songs, or brings known ones again with its radio.
          const seedName = pick(ARTISTS);
          const at = clock;
          const bring = Array.from({ length: 1 + Math.floor(next() * 4) }, () =>
            catalog.length > 0 && next() < 0.4 ? pick(catalog).song.videoId : `v${videos++}`,
          );
          for (const videoId of new Set(bring)) {
            const index = catalog.findIndex((entry) => entry.song.videoId === videoId);
            if (index === -1) catalog.push(song(videoId, some(2), [seedName], at));
            else {
              const before = catalog[index]!;
              const radios = before.radios.filter((radio) => radio.seed !== seedName.toLowerCase());
              catalog[index] = {
                ...before,
                // Now and then the song's credits change too.
                song: next() < 0.2 ? { ...before.song, artists: some(2) } : before.song,
                lastSeenAt: at,
                radios: [...radios, { seed: seedName.toLowerCase(), seedName, lastSeenAt: at }],
              };
            }
          }
          finishSteps(build.syncCatalog(catalog, id));
        } else if (write < 0.65) {
          // The prune: songs leave, old radios stop counting, and a song can come back.
          const leaving = new Set(catalog.filter(() => next() < 0.2).map(id));
          const cutoff = clock - Math.floor(next() * 200 * MINUTE);
          catalog = catalog
            .filter((entry) => !leaving.has(id(entry)))
            .map((entry) =>
              entry.radios.some((radio) => radio.lastSeenAt <= cutoff)
                ? { ...entry, radios: entry.radios.filter((radio) => radio.lastSeenAt > cutoff) }
                : entry,
            );
          if (leaving.size > 0 && next() < 0.5)
            catalog.push(song([...leaving][0]!, some(2), [pick(ARTISTS)], clock));
          finishSteps(build.syncCatalog(catalog, id));
        } else if (write < 0.75) {
          // The same catalog read again: new objects, the same rows.
          catalog = catalog.map((entry) => ({ ...entry, radios: [...entry.radios] }));
          finishSteps(build.syncCatalog(catalog, id));
        } else if (write < 0.85) {
          // An artist page is saved: the pages are taken in again.
          const name = pick(ARTISTS);
          pages = [
            ...pages.filter((page) => page.name !== name),
            {
              name,
              similar: some(4).map((other) => ({ name: other, browseId: other, audience: null })),
            },
          ];
          build.resetPages();
          finishSteps(build.pages(pages));
        } else if (write < 0.92) {
          // A song's credits change: every play is taken in again.
          for (const [i, entry] of committed.entries())
            committed[i] = { ...entry, artists: some(2) };
          build.resetPlays();
          finishSteps(build.plays(committed));
          finishSteps(build.tentativePlays(tail));
        } else {
          held.push({ graph: build.graph(), scratch: scratch() });
        }
        assertSame(build.graph(), scratch(), `seed ${seed}, step ${step}`);
      }
      for (const [i, { graph, scratch: then }] of held.entries())
        assertSame(graph, then, `seed ${seed}: graph ${i} held across later writes`);
    }
  });

  test("a graph handed out before a play keeps its neighbours, though it never asked for them", () => {
    const build = createArtistGraphBuild();
    const plays = (artists: string[][], from: number): ArtistGraphPlay[] =>
      artists.map((of, i) => ({
        startedAt: from + i * 4 * MINUTE,
        listenedMs: 3 * MINUTE,
        endReason: "completed",
        artists: of,
      }));
    const first = plays([["Air"], ["Moloko"]], 0);
    const then = plays([["Air"], ["Sade"]], 8 * MINUTE);
    finishSteps(build.plays(first));
    const before = build.graph();
    finishSteps(build.plays(then));
    const after = build.graph();
    const none = { catalog: [], pages: [] };
    assertSame(before, artistGraph({ ...none, plays: first }), "before the play");
    assertSame(after, artistGraph({ ...none, plays: [...first, ...then] }), "after it");
    assert.equal([...before.edges.get("air")!.keys()].join(), "moloko");
  });
});

/** How many of [plays] the build hasn't taken in yet: the test feeds only those. */
const fed = new WeakMap<ArtistGraphPlay[], number>();
function countNew(plays: ArtistGraphPlay[]): number {
  const taken = fed.get(plays) ?? 0;
  fed.set(plays, plays.length);
  return plays.length - taken;
}
