import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_MIX_SLIDERS,
  artistGraph,
  discoverMixName,
  mixKnownSongs,
  magicArtistKey,
  rankedDiscoverMixes,
  rankedDiscoverMixesSteps,
  type DiscoverMixSeed,
  type YtAlbumSong,
} from "./index.ts";
import { artistHopsFrom } from "./djVariety.ts";

const song = (videoId: string, artist: string): YtAlbumSong => ({
  videoId,
  title: `Song ${videoId}`,
  artists: [artist],
  album: null,
  albumId: null,
  durationMs: 200_000,
  artworkUrl: null,
  explicit: false,
});
const run = (prefix: string, count: number, artist: string) =>
  Array.from({ length: count }, (_, n) => song(`${prefix}${n}`, artist));

const portishead: DiscoverMixSeed = {
  kind: "artist",
  id: "artist:portishead",
  name: "Portishead",
  from: "plays",
};
const electronic: DiscoverMixSeed = {
  kind: "genre",
  id: "genre:electronic",
  name: "Electronic",
  genre: "Electronic",
  from: "plays",
  artists: [{ id: 2, name: "Daft Punk" }],
};
const library = { artists: [{ id: 1, name: "Portishead" }], songs: [] };
const known = mixKnownSongs({
  library: [],
  playedRecordingKeys: [],
  streamedPlays: [
    { song: song("p0", "Portishead"), recordingKey: null, plays: 1, firstPlayedAt: 0 },
  ],
  playlisted: [],
});

test("both rows rank each seed's radio pages and leave out known songs and earlier mixes' songs", () => {
  const mixes = rankedDiscoverMixes(
    [
      {
        seed: portishead,
        pages: [{ id: "Portishead", artists: ["Portishead"], songs: run("p", 14, "Tricky") }],
      },
      {
        seed: electronic,
        pages: [
          {
            id: "Daft Punk",
            artists: ["Daft Punk"],
            songs: [...run("p", 4, "Tricky"), ...run("d", 12, "Justice")],
          },
        ],
      },
    ],
    { library, known },
    { faithfulness: 1, popularity: 3 },
  );
  assert.deepEqual(
    mixes.map((mix) => mix.id),
    ["artist:portishead", "genre:electronic"],
  );
  const [artist, genre] = mixes;
  assert.ok(
    artist!.songs.every((found) => found.videoId !== "p0"),
    "a played song is known",
  );
  assert.ok(
    genre!.songs.every((found) => found.videoId.startsWith("d")),
    "the artist mix took the radios' shared songs",
  );
});

test("Artist variety puts the artist mix seed's own songs before graph neighbours", () => {
  const graph = artistGraph({
    catalog: [],
    pages: [
      { name: "Portishead", similar: [{ name: "Tricky", browseId: "UC-tricky", audience: null }] },
    ],
    plays: [],
  });
  const hopsOf = artistHopsFrom(["Portishead"], graph);
  assert.equal(hopsOf([magicArtistKey("Portishead")]), 0);
  assert.equal(hopsOf([magicArtistKey("Tricky")]), 1);
  const mixes = rankedDiscoverMixes(
    [
      {
        seed: portishead,
        pages: [
          {
            id: "Portishead",
            artists: ["Portishead"],
            songs: [...run("t", 12, "Tricky"), ...run("p", 12, "Portishead")],
          },
        ],
      },
    ],
    { library: { ...library, graph }, known },
    { faithfulness: 1, popularity: 3 },
  );
  assert.ok(mixes[0]!.songs.slice(0, 10).every((found) => found.artists.includes("Portishead")));
});

test("Close mixes in a neighbour between the seed's songs", () => {
  const graph = artistGraph({
    catalog: [],
    pages: [
      { name: "Portishead", similar: [{ name: "Tricky", browseId: "UC-tricky", audience: null }] },
    ],
    plays: [],
  });
  const mixes = rankedDiscoverMixes(
    [
      {
        seed: portishead,
        pages: [
          {
            id: "Portishead",
            artists: ["Portishead"],
            songs: [...run("t", 4, "Tricky"), ...run("p", 13, "Portishead")],
          },
        ],
      },
    ],
    { library: { ...library, graph }, known },
    { faithfulness: 2, popularity: 3 },
  );
  assert.deepEqual(
    mixes[0]!.songs.slice(0, 10).map((found) => found.videoId),
    ["p1", "t0", "p2", "p3", "t1", "p4", "p5", "t2", "p6", "p7"],
  );
});

test("a seed whose radio brought nothing makes no mix", () => {
  assert.deepEqual(
    rankedDiscoverMixes([{ seed: portishead, pages: [] }], { library, known }, DEFAULT_MIX_SLIDERS),
    [],
  );
});

test("a mix is named after its seed artist, or its genre family with capital initials", () => {
  assert.equal(discoverMixName(portishead), "Portishead");
  assert.equal(discoverMixName({ name: "hip hop", genre: "hip hop" }), "Hip Hop");
  assert.equal(discoverMixName(electronic), "Electronic");
});

test("each seed's songs are ranked a step at a time, not all before the first step", () => {
  const scored: string[] = [];
  const steps = rankedDiscoverMixesSteps(
    [portishead, { ...portishead, id: "artist:tricky", name: "Tricky" }].map((seed, n) => ({
      seed,
      pages: [{ id: seed.name, artists: [seed.name], songs: run(`s${n}-`, 20, "Massive Attack") }],
    })),
    {
      library,
      known,
      popularityOf: (videoId) => {
        scored.push(videoId);
        return 0;
      },
    },
    { faithfulness: 3, popularity: 1 },
  );
  steps.next();
  assert.ok(scored.length <= 1, `the first step scored ${scored.length} songs`);
});

test("Artist variety walks the artist graph a step at a time, not all in one step", () => {
  const near = Array.from({ length: 30 }, (_, n) => `Near ${n}`);
  const built = artistGraph({
    catalog: [],
    pages: [
      {
        name: "Portishead",
        similar: near.map((name) => ({ name, browseId: `UC${name}`, audience: null })),
      },
      ...near.map((name) => ({
        name,
        similar: [{ name: "Portishead", browseId: "UCPortishead", audience: null }],
      })),
    ],
    plays: [],
  });
  let read = 0;
  const edges = new Map(built.edges);
  const get = edges.get.bind(edges);
  edges.get = (key) => {
    read++;
    return get(key);
  };
  const steps = rankedDiscoverMixesSteps(
    [
      {
        seed: portishead,
        pages: [{ id: "Portishead", artists: ["Portishead"], songs: run("w", 20, "Near 1") }],
      },
    ],
    { library: { ...library, graph: { ...built, edges } }, known },
    { faithfulness: 2, popularity: 3 },
  );
  let most = 0;
  for (let before = read; !steps.next().done; before = read) most = Math.max(most, read - before);
  assert.ok(read > near.length, `the walk read ${read} edge lists`);
  assert.ok(most <= 1, `a step read ${most} edge lists`);
});

test("Artist variety orders a radio a step per song", () => {
  const pages = [
    { id: "Portishead", artists: ["Portishead"], songs: run("step-", 40, "Portishead") },
  ];
  const stepsWith = (graph: ReturnType<typeof artistGraph> | undefined) => {
    const steps = rankedDiscoverMixesSteps(
      [{ seed: portishead, pages }],
      { library: { ...library, ...(graph === undefined ? {} : { graph }) }, known },
      { faithfulness: 1, popularity: 3 },
    );
    let count = 0;
    while (!steps.next().done) count++;
    return count;
  };
  const empty = artistGraph({ catalog: [], pages: [], plays: [] });
  assert.ok(stepsWith(empty) - stepsWith(undefined) >= 40);
});
