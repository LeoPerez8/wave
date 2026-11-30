import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  discoverMixFamiliarPool,
  discoverMixesOfRadios,
  familyNonD,
  finishSteps,
  identityKey,
  mixKnownSongs,
  mixPoolIndexSteps,
  mixPoolKeep,
  splitCredit,
  type DiscoverMixSeed,
  type DiscoverMixSong,
  type KnownNonDSong,
} from "./index.ts";

/** A small deterministic generator, so the fixture is the same on every run. */
const random = (seed: number) => () => {
  seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
  return seed / 2_147_483_648;
};

const NAMES = ["Portishead", "Massive Attack", "Tricky", "Björk", "Goldfrapp", "Air", "Moby"];

const yt = (videoId: string, artists: string[]) => ({
  videoId,
  title: `Song ${videoId}`,
  artists,
  album: null,
  albumId: null,
  durationMs: 200_000,
  artworkUrl: null,
  explicit: false,
});

/** A Library, its plays and the owner's streamed songs, with co-credits and names written differently. */
const fixture = () => {
  const next = random(1586);
  const pick = <T>(of: readonly T[]): T => of[Math.floor(next() * of.length)]!;
  // Two rows can be one artist written differently ("BJÖRK", "björk").
  const artists = NAMES.flatMap((name, at) => [
    { id: at * 2 + 1, name },
    ...(at % 3 === 0 ? [{ id: at * 2 + 2, name: name.toUpperCase() }] : []),
  ]);
  const songs = Array.from({ length: 240 }, (_, at) => {
    const ids = [pick(artists).id, ...(next() < 0.2 ? [pick(artists).id] : [])];
    return {
      id: at + 1,
      title: `Library ${at}`,
      artist: ids.map((id) => artists.find((artist) => artist.id === id)!.name).join(", "),
      artistIds: ids,
      durationMs: 180_000 + at,
      addedAt: Math.floor(next() * 50),
      genre: null,
    };
  });
  const plays = songs
    .filter(() => next() < 0.4)
    .map((song) => ({ id: song.id, countedPlays: Math.floor(next() * 6) }));
  const credit = (): string => {
    const name = pick(NAMES);
    const written = next() < 0.2 ? name.toLowerCase() : name;
    const roll = next();
    if (roll < 0.15) return `${written} & ${pick(NAMES)}`;
    if (roll < 0.25) return `${written} feat. ${pick(NAMES)}`;
    if (roll < 0.35) return "Someone Else";
    return written;
  };
  const streamed = Array.from({ length: 2_000 }, (_, at) => ({
    song: yt(`s${at}`, next() < 0.15 ? [credit(), credit()] : [credit()]),
    plays: Math.floor(next() * 4),
    firstPlayedAt: Math.floor(next() * 100),
  }));
  const known = mixKnownSongs({
    library: songs,
    playedRecordingKeys: [],
    streamed,
    playlisted: [],
  });
  return { artists, songs, plays, known };
};

const ids = (pool: readonly DiscoverMixSong[]) =>
  pool.map((entry) => (entry.source === "library" ? entry.track.id : entry.song.videoId));

/**
 * An artist mix's share with no radio as it was before the index: its seed
 * artist's Library songs, the most played and then the newest first, then
 * every non-D song crediting one of its seed artists, in the non-D order.
 */
const reference = (
  seed: DiscoverMixSeed,
  { artists, songs, plays, known }: ReturnType<typeof fixture>,
  length: number,
): (number | string)[] => {
  const most = length - Math.round(length / 5);
  const playsOf = new Map(plays.map((entry) => [entry.id, entry.countedPlays]));
  const name = identityKey(seed.name);
  const ofSeed = new Set(artists.filter((a) => identityKey(a.name) === name).map((a) => a.id));
  const rest = songs
    .filter((song) => song.artistIds.some((id) => ofSeed.has(id)))
    .sort((a, b) => (playsOf.get(b.id) ?? 0) - (playsOf.get(a.id) ?? 0) || b.addedAt - a.addedAt);
  const keys = new Set((seed.artists ?? [seed]).map((artist) => identityKey(artist.name)));
  const streams = known.nonD.filter(({ song }) =>
    song.artists.some((credit) => splitCredit(credit).some((part) => keys.has(identityKey(part)))),
  );
  return [...rest.map((song) => song.id), ...streams.map(({ song }) => song.videoId)].slice(
    0,
    most,
  );
};

const artistSeed = (name: string, more: string[] = []): DiscoverMixSeed => ({
  kind: "artist",
  id: `artist:${name}`,
  name,
  from: "plays",
  ...(more.length === 0 ? {} : { artists: [name, ...more].map((of, id) => ({ id, name: of })) }),
});

const none = { tracks: new Set<number>(), videos: new Set<string>() };

describe("A mix's familiar share through the index by artist", () => {
  const rows = fixture();
  const library = { artists: rows.artists, songs: rows.songs, plays: rows.plays };
  const seeds = [
    ...NAMES.map((name) => artistSeed(name)),
    artistSeed("björk"),
    artistSeed("Massive Attack", ["Tricky", "Portishead"]),
    artistSeed("Air", ["Moby", "air"]),
    artistSeed("Nobody Known"),
  ];

  test("is the songs and the order it had when every seed walked every song", () => {
    for (const seed of seeds)
      for (const length of [5, 25, 400]) {
        const pool = discoverMixFamiliarPool(seed, {
          radio: [],
          known: rows.known,
          library,
          taken: none,
          length,
        });
        assert.deepEqual(ids(pool), reference(seed, rows, length), `${seed.name} at ${length}`);
      }
  });

  test("is the same through an index kept with the inputs, and ignores one made of other rows", () => {
    const index = finishSteps(mixPoolIndexSteps(library, rows.known.nonD));
    const other = finishSteps(mixPoolIndexSteps({ artists: [], songs: [] }, []));
    for (const seed of seeds) {
      const of = (pool: typeof index | undefined) =>
        ids(
          discoverMixFamiliarPool(seed, {
            radio: [],
            known: rows.known,
            library: pool === undefined ? library : { ...library, pool: { index: pool } },
            taken: none,
            length: 25,
          }),
        );
      assert.deepEqual(of(index), reference(seed, rows, 25));
      assert.deepEqual(of(other), reference(seed, rows, 25));
    }
  });

  test("a build fills the inputs' keep, and the next build with the same rows reuses its index", () => {
    const keep = mixPoolKeep();
    const kept = { ...library, pool: keep };
    const reads = seeds.slice(0, 3).map((seed, n) => ({
      seed,
      radio: Array.from({ length: 12 }, (_, at) => ({
        ...yt(`new${n}-${at}`, ["Someone New"]),
        video: false,
      })),
    }));
    assert.equal(keep.index === null, true, "reading the inputs makes no index");
    const first = discoverMixesOfRadios(reads, { known: rows.known, library: kept });
    const index = keep.index;
    assert.notEqual(index, null);
    assert.deepEqual(discoverMixesOfRadios(reads, { known: rows.known, library }), first);
    discoverMixesOfRadios(reads, { known: rows.known, library: kept });
    assert.equal(keep.index, index);
    const replayed = { ...kept, plays: [...rows.plays] };
    discoverMixesOfRadios(reads, { known: rows.known, library: replayed });
    assert.notEqual(keep.index, index);
    assert.equal(keep.index!.nonDByArtist, index!.nonDByArtist);
  });

  test("read again, keeps each part whose rows are the same and makes the others again", () => {
    const first = finishSteps(mixPoolIndexSteps(library, rows.known.nonD));
    const samePlaysRead = finishSteps(mixPoolIndexSteps(library, rows.known.nonD, first));
    assert.equal(samePlaysRead.songsByArtist, first.songsByArtist);
    assert.equal(samePlaysRead.nonDByArtist, first.nonDByArtist);
    assert.equal(samePlaysRead.plays, first.plays);
    const newPlays = finishSteps(
      mixPoolIndexSteps({ ...library, plays: [...rows.plays] }, rows.known.nonD, first),
    );
    assert.notEqual(newPlays.plays, first.plays);
    assert.equal(newPlays.songsByArtist, first.songsByArtist);
    assert.equal(newPlays.nonDByArtist, first.nonDByArtist);
    const newNonD = finishSteps(mixPoolIndexSteps(library, [...rows.known.nonD], first));
    assert.notEqual(newNonD.nonDByArtist, first.nonDByArtist);
    assert.equal(newNonD.songsByArtist, first.songsByArtist);
  });
});

describe("The non-D songs by genre family", () => {
  const nonD: KnownNonDSong[] = Array.from({ length: 30 }, (_, at) => ({
    song: yt(`n${at}`, ["Someone"]),
    plays: 0,
    addedAt: 0,
  }));
  const familiesOf = (song: KnownNonDSong["song"]): readonly string[] => {
    const at = Number(song.videoId.slice(1));
    return [...(at % 2 === 0 ? ["rock"] : []), ...(at % 3 === 0 ? ["jazz"] : [])];
  };
  const walked = (walk: ReturnType<ReturnType<typeof familyNonD>["walk"]>, count: number) => {
    const found: string[] = [];
    while (found.length < count) {
      const next = walk.next();
      if (next === undefined) break;
      if (next !== null) found.push(next.song.videoId);
    }
    return found;
  };
  const ofFamily = (family: string) =>
    nonD.filter(({ song }) => familiesOf(song).includes(family)).map(({ song }) => song.videoId);

  test("walks each family's songs in the non-D order, classifying each song once", () => {
    let classified = 0;
    const families = familyNonD(nonD, (song) => {
      classified++;
      return familiesOf(song);
    });
    assert.deepEqual(walked(families.walk("rock"), 3), ofFamily("rock").slice(0, 3));
    assert.equal(classified, 5, "no song past the third rock song");
    assert.deepEqual(walked(families.walk("jazz"), 99), ofFamily("jazz"));
    assert.deepEqual(walked(families.walk("rock"), 99), ofFamily("rock"));
    assert.equal(classified, nonD.length);
    assert.deepEqual(walked(families.walk("pop"), 99), []);
  });

  test("after a reset, classifies again from the first song", () => {
    let classified = 0;
    const families = familyNonD(nonD, (song) => {
      classified++;
      return familiesOf(song);
    });
    walked(families.walk("rock"), 2);
    assert.equal(families.passed("n2"), true);
    assert.equal(families.passed("n9"), false);
    families.reset();
    assert.equal(families.passed("n2"), false);
    assert.deepEqual(walked(families.walk("rock"), 2), ["n0", "n2"]);
    assert.equal(classified, 6);
  });

  test("a genre mix's share walking its family is the one that checked every non-D song", () => {
    const rows = fixture();
    const library = { artists: rows.artists, songs: rows.songs, plays: rows.plays };
    const familyOf = (song: KnownNonDSong["song"]): readonly string[] =>
      NAMES.filter((name) => song.artists.some((credit) => credit.includes(name))).map((name) =>
        name.toLowerCase(),
      );
    const families = familyNonD(rows.known.nonD, familyOf);
    const taken = { tracks: new Set<number>(), videos: new Set<string>() };
    const takenBefore = { tracks: new Set<number>(), videos: new Set<string>() };
    for (const family of ["air", "moby", "air", "tricky"]) {
      const seed: DiscoverMixSeed = {
        kind: "genre",
        id: `genre:${family}`,
        name: family,
        genre: "Nothing Here",
        from: "library",
      };
      const streamMatches = (song: KnownNonDSong["song"]) => familyOf(song).includes(family);
      const sources = { radio: [], known: rows.known, library, length: 60, streamMatches };
      const before = discoverMixFamiliarPool(seed, { ...sources, taken: takenBefore });
      const after = discoverMixFamiliarPool(seed, {
        ...sources,
        taken,
        familyNonD: families.walk(family),
      });
      assert.deepEqual(ids(after), ids(before), family);
      for (const song of after)
        if (song.source === "stream") {
          taken.videos.add(song.song.videoId);
          takenBefore.videos.add(song.song.videoId);
        }
    }
  });
});
