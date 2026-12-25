import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  artistMixSeeds,
  blendDiscoverMix,
  catalogueOf,
  discoverMix,
  discoverMixCaption,
  discoverMixFamiliarPool,
  discoverMixesBuilt,
  discoverMixesDue,
  genreFamily,
  genreProfile,
  artistGraph,
  genreMixSeeds,
  mixKnownSongs,
  mixSectionOfId,
  mixSeedArtists,
  parseDiscoverMixes,
  songFamilies,
  storedDiscoverMixes,
} from "./index.ts";

interface Fixture {
  readonly genre: string | null;
  readonly artist: number;
  readonly plays?: number;
  /** Every value of a multi-value genre tag, where [genre] is the first. */
  readonly genres?: readonly string[];
}

const ARTISTS = [
  { id: 1, name: "Bad Omens" },
  { id: 2, name: "Sleep Token" },
  { id: 3, name: "Spiritbox" },
  { id: 4, name: "Nothing But Thieves" },
  { id: 5, name: "Kendrick Lamar" },
  { id: 6, name: "Various Artists" },
  { id: 7, name: "Slowdive" },
  { id: 8, name: "Daft Punk" },
];

/** A Library of [songs], with ids from 1 in order and their plays. */
const libraryOf = (songs: readonly Fixture[]) => ({
  artists: ARTISTS,
  songs: songs.map((song, at) => ({
    id: at + 1,
    title: `Song ${at + 1}`,
    artist: ARTISTS.find((artist) => artist.id === song.artist)?.name ?? "",
    artistIds: [song.artist],
    durationMs: 200_000,
    addedAt: at,
    genre: song.genre,
    ...(song.genres === undefined ? {} : { genres: song.genres }),
  })),
  plays: songs.map((song, at) => ({ id: at + 1, countedPlays: song.plays ?? 0 })),
});

/** [count] songs of [genre] by [artist], each with [plays]. */
const songsOf = (count: number, genre: string | null, artist: number, plays = 0): Fixture[] =>
  Array.from({ length: count }, () => ({ genre, artist, plays }));

/** A random source that always answers [value]. */
const always = (value: number) => () => value;

describe("Genre families", () => {
  test("gather near-synonym tags under one family, whatever their case", () => {
    const names = ["Metalcore", "post-hardcore", "ALTERNATIVE METAL", "Nu Metal"].map(
      (tag) => genreFamily(tag)?.name,
    );
    assert.deepEqual(names, ["Metal", "Metal", "Metal", "Metal"]);
    assert.deepEqual(
      ["Rock", "Alternative", "Indie Rock", "hard rock"].map((tag) => genreFamily(tag)?.name),
      ["Rock", "Rock", "Rock", "Rock"],
    );
    assert.deepEqual(
      ["Rap/Hip Hop", "Hip-Hop", "Trap"].map((tag) => genreFamily(tag)?.name),
      ["Hip-Hop", "Hip-Hop", "Hip-Hop"],
    );
    assert.equal(genreFamily("Metalcore")?.key, genreFamily("Nu Metal")?.key);
    assert.notEqual(genreFamily("Metalcore")?.key, genreFamily("Rock")?.key);
  });

  test("group Brazilian funk tags regardless of case or accents", () => {
    const tags = [
      "Funk Carioca",
      "funk brasileiro",
      "Brazilian Funk",
      "BAILE FUNK",
      "Funk Mandelão",
      "funk mandelao",
      "FUNK OSTENTAÇÃO",
      "funk ostentacao",
      "Funk Paulista",
      "Funk Consciente",
      "Brega Funk",
      "Funk Automotivo",
      "Funk de BH",
      "Funk Proibidão",
      "Funk Melody",
      "Brazilian Phonk",
    ];
    for (const tag of tags)
      assert.deepEqual(genreFamily(tag), { key: "brazilianfunk", name: "Brazilian Funk" }, tag);
    assert.equal(genreFamily("Funk")?.name, "R&B");
    assert.equal(genreFamily("R&B")?.name, "R&B");
    assert.equal(genreFamily("Soul")?.name, "R&B");
    assert.equal(genreFamily("Soul & Funk")?.name, "R&B");
    assert.equal(genreFamily("Funk Metal")?.name, "Metal");
    assert.equal(genreFamily("Bossa Nova")?.name, "Jazz");
    assert.equal(genreFamily("Café Jazz")?.key, "caféjazz");
  });

  test("read Deezer's combined Rap/Funk Brasileiro genre from the artist's other tags", () => {
    assert.equal(genreProfile([{ genre: "Rap/Funk Brasileiro" }]), null);
    assert.deepEqual(
      genreProfile([{ genre: "Rap/Funk Brasileiro" }, { genre: "Funk Carioca" }]),
      new Map([["brazilianfunk", 1]]),
    );
    assert.deepEqual(
      genreProfile([{ genre: "Rap/Funk Brasileiro" }, { genre: "Rap" }]),
      new Map([["hiphop", 1]]),
    );
    assert.deepEqual(
      genreProfile([{ genre: "Rap/Funk Brasileiro; Pop" }, { genre: "Funk Carioca" }]),
      new Map([
        ["pop", 0.25],
        ["brazilianfunk", 0.75],
      ]),
    );
    assert.deepEqual(
      genreProfile([{ genre: "Rap; Funk Brasileiro" }]),
      new Map([
        ["hiphop", 0.5],
        ["brazilianfunk", 0.5],
      ]),
    );
  });

  test("resolve Rap/Funk Brasileiro by the artist: Brazilian funk, rap, or unknown", () => {
    const graph = artistGraph({
      catalog: [],
      plays: [],
      pages: [
        { name: "MC Novo", similar: ["MC Fioti", "MC Hariel", "Emicida"] },
        { name: "Rapper Novo", similar: ["Emicida", "Criolo", "MC Fioti"] },
        { name: "Dividido", similar: ["MC Fioti", "Emicida"] },
      ].map(({ name, similar }) => ({
        name,
        similar: similar.map((name) => ({ name, browseId: name, audience: null })),
      })),
    });
    const profiles = new Map([
      ["MC Fioti", genreProfile([{ genre: "Funk Ostentação" }])],
      ["MC Hariel", genreProfile([{ genre: "Funk Paulista" }])],
      ["Emicida", genreProfile([{ genre: "Rap" }, { genre: "Rap/Funk Brasileiro" }])],
      ["Criolo", genreProfile([{ genre: "Hip Hop" }])],
    ]);
    const profileOf = (artist: string) => profiles.get(artist);
    const classify = (artist: string) =>
      genreFamily("Rap/Funk Brasileiro", { artists: [artist], graph, profileOf })?.name ?? null;
    assert.equal(classify("MC Fioti"), "Brazilian Funk");
    assert.equal(classify("Emicida"), "Hip-Hop");
    assert.equal(classify("MC Novo"), "Brazilian Funk");
    assert.equal(classify("Rapper Novo"), "Hip-Hop");
    assert.equal(classify("Dividido"), null);
    assert.equal(classify("Unknown Artist"), null);
    assert.equal(genreFamily("Rap/Funk Brasileiro"), null);
    const families = (artist: string, genre = "Rap/Funk Brasileiro") =>
      songFamilies({ genre }, { artists: [artist], graph, profileOf }).map(({ name }) => name);
    assert.deepEqual(families("MC Novo"), ["Brazilian Funk"]);
    assert.deepEqual(families("Rapper Novo"), ["Hip-Hop"]);
    assert.deepEqual(families("Unknown Artist"), []);
    assert.deepEqual(families("Unknown Artist", "Rap/Funk Brasileiro; Funk Carioca"), [
      "Brazilian Funk",
    ]);
    assert.deepEqual(songFamilies({ genre: "Rap/Funk Brasileiro" }), []);
  });

  test("resolve a bare Funk tag from the artist's other tags or a majority of known neighbours", () => {
    const graph = artistGraph({
      catalog: [],
      plays: [],
      pages: [
        { name: "MC Teste", similar: ["MC Fioti", "MC Hariel", "James Brown", "Unknown Artist"] },
        { name: "MC Empate", similar: ["MC Fioti", "James Brown"] },
      ].map(({ name, similar }) => ({
        name,
        similar: similar.map((name) => ({ name, browseId: name, audience: null })),
      })),
    });
    const profiles = new Map([
      ["MC Fioti", genreProfile([{ genre: "Funk Ostentação" }])],
      ["MC Hariel", genreProfile([{ genre: "Funk Paulista" }])],
      ["James Brown", genreProfile([{ genre: "Soul" }])],
    ]);
    const profileOf = (artist: string) => profiles.get(artist);
    const classify = (artist: string) =>
      genreFamily("Funk", { artists: [artist], graph, profileOf })?.name;
    assert.equal(classify("MC Fioti"), "Brazilian Funk");
    assert.equal(classify("MC Teste"), "Brazilian Funk");
    assert.equal(classify("MC Empate"), "R&B");
    assert.equal(classify("James Brown"), "R&B");
    assert.equal(classify("Unknown Artist"), "R&B");
    assert.equal(genreFamily("Soul", { artists: ["MC Fioti"], graph, profileOf })?.name, "R&B");
  });

  test("a style is in its genre's family, by the stores' Portuguese name too", () => {
    const families: Readonly<Record<string, readonly string[]>> = {
      Metal: ["Gothic Metal", "Grindcore"],
      Rock: ["Rock gótico", "Rock progressivo", "Rock e Roll", "Rockabilly"],
      "Hip-Hop": ["Rap alternativo", "Underground Rap"],
      Electronic: ["Dark Ambient", "Drum'n'bass"],
      Classical: ["Música clássica", "Clássica", "Ópera"],
      Reggae: ["Reggae raiz"],
      Soundtrack: ["Trilhas sonoras originais"],
    };
    for (const [family, tags] of Object.entries(families))
      for (const tag of tags) assert.equal(genreFamily(tag)?.name, family, tag);
  });

  test("make an unknown tag its own family, as typed", () => {
    assert.equal(genreFamily(" Shoegaze ")?.name, "Shoegaze");
    assert.equal(genreFamily("shoegaze")?.key, genreFamily("SHOEGAZE")?.key);
    assert.notEqual(genreFamily("Shoegaze")?.key, genreFamily("Metal")?.key);
  });

  test("a family's own name is of the family", () => {
    assert.equal(genreFamily("Metal")?.key, genreFamily("Metalcore")?.key);
    assert.equal(genreFamily("hip-hop")?.name, "Hip-Hop");
  });

  test("no tag is no family", () => {
    assert.equal(genreFamily(""), null);
    assert.equal(genreFamily("   "), null);
  });
});

describe("Genre mixes' families", () => {
  test("make one mix of near-synonym tags", () => {
    const library = libraryOf([
      ...songsOf(2, "Metalcore", 1),
      ...songsOf(2, "Post-Hardcore", 2),
      ...songsOf(2, "Alternative Metal", 3),
    ]);
    const seeds = genreMixSeeds(library);
    assert.deepEqual(
      seeds.map((seed) => seed.name),
      ["Metal"],
    );
    assert.equal(seeds[0]?.kind, "genre");
    assert.equal(seeds[0]?.genre, "Metal");
  });

  test("bare Funk songs count toward the same genre mix and familiar share", () => {
    const library = {
      ...libraryOf([
        ...songsOf(3, "Funk", 1, 10),
        ...songsOf(1, "Funk; Funk Paulista", 1, 10),
        ...songsOf(1, "Funk Carioca", 3),
        ...songsOf(1, "Funk", 4),
        ...songsOf(5, "Funk", 2),
      ]),
      artists: [
        { id: 1, name: "MC Teste" },
        { id: 2, name: "James Brown" },
        { id: 3, name: "MC Fioti" },
        { id: 4, name: "MC Vizinho" },
      ],
      graph: artistGraph({
        catalog: [],
        plays: [],
        pages: [
          {
            name: "MC Vizinho",
            similar: [{ name: "MC Fioti", browseId: "fioti", audience: null }],
          },
        ],
      }),
    };
    const known = mixKnownSongs({
      library: library.songs,
      playedRecordingKeys: [],
      playlisted: [],
    });
    const seeds = genreMixSeeds(library);
    assert.deepEqual(
      seeds.map(({ id }) => id),
      ["genre:brazilianfunk", "genre:rb"],
    );
    for (const [seed, wanted] of [
      [seeds[0]!, [1, 2, 3, 4, 5, 6]],
      [seeds[1]!, [7, 8, 9, 10, 11]],
    ] as const) {
      const pool = discoverMixFamiliarPool(seed, {
        radio: [],
        known,
        library,
        taken: { tracks: new Set(), videos: new Set() },
        length: 20,
      });
      assert.deepEqual(
        pool
          .flatMap((song) => (song.source === "library" ? [song.track.id] : []))
          .sort((a, b) => a - b),
        wanted,
      );
    }
  });

  test("Library songs tagged Rap/Funk Brasileiro count in their artist's family", () => {
    const library = {
      ...libraryOf([
        ...songsOf(3, "Funk Carioca", 1, 10),
        ...songsOf(2, "Rap/Funk Brasileiro", 1, 10),
        ...songsOf(3, "Rap", 2, 5),
        ...songsOf(2, "Rap/Funk Brasileiro", 2, 5),
        ...songsOf(5, "Rap/Funk Brasileiro", 3, 50),
      ]),
      artists: [
        { id: 1, name: "MC Teste" },
        { id: 2, name: "Emicida" },
        { id: 3, name: "Ninguém Sabe" },
      ],
    };
    const seeds = genreMixSeeds(library);
    assert.deepEqual(
      seeds.map(({ id }) => id),
      ["genre:brazilianfunk", "genre:hiphop"],
    );
  });

  test("need five Library songs", () => {
    const library = libraryOf([...songsOf(4, "Shoegaze", 7, 50), ...songsOf(5, "House", 8)]);
    assert.deepEqual(
      genreMixSeeds(library).map((seed) => seed.name),
      ["Electronic"],
    );
  });

  test("are ranked by their songs' counted plays, then by how many songs they have, four at most", () => {
    const library = libraryOf([
      ...songsOf(5, "Rock", 4, 1),
      ...songsOf(9, "Metalcore", 1),
      ...songsOf(6, "Trap", 5),
      ...songsOf(5, "Shoegaze", 7, 3),
      ...songsOf(7, "House", 8),
      ...songsOf(20, null, 2, 100),
    ]);
    assert.deepEqual(
      genreMixSeeds(library).map((seed) => seed.name),
      ["Shoegaze", "Rock", "Metal", "Electronic"],
    );
  });

  test("read an unknown tag as typed, one family whatever its case", () => {
    const library = libraryOf([...songsOf(3, "Shoegaze", 7), ...songsOf(3, "shoegaze", 7)]);
    const seeds = genreMixSeeds(library);
    assert.deepEqual(
      seeds.map((seed) => seed.name),
      ["Shoegaze"],
    );
  });

  test("grow from the three most played artists in the family", () => {
    const library = libraryOf([
      ...songsOf(2, "Metalcore", 1, 40),
      ...songsOf(2, "Post-Hardcore", 2, 30),
      ...songsOf(2, "Alternative Metal", 3, 20),
      ...songsOf(2, "Nu Metal", 6, 50),
      ...songsOf(2, "Metal", 8, 10),
      // Played a lot, but not in the family.
      ...songsOf(5, "Rock", 4, 900),
      ...songsOf(1, "Metal", 4),
    ]);
    const metal = () =>
      genreMixSeeds(library)
        .find((seed) => seed.name === "Metal")
        ?.artists?.map((artist) => artist.name);
    assert.deepEqual(metal(), ["Bad Omens", "Sleep Token", "Spiritbox"]);
  });

  test("a pull draws the next three artists, then recycles the least recently shown", () => {
    const library = libraryOf([
      ...songsOf(1, "Metal", 1, 60),
      ...songsOf(1, "Metal", 2, 50),
      ...songsOf(1, "Metal", 3, 40),
      ...songsOf(1, "Metal", 4, 30),
      ...songsOf(1, "Metal", 7, 20),
      ...songsOf(1, "Metal", 8, 10),
    ]);
    const artists = (shown: [string, number][]) =>
      genreMixSeeds(library, {
        mixes: new Map(),
        artists: new Map(shown),
        songs: new Set(),
      })[0]?.artists?.map((artist) => artist.name);
    assert.deepEqual(artists([]), ["Bad Omens", "Sleep Token", "Spiritbox"]);
    assert.deepEqual(
      artists([
        ["bad omens", 1],
        ["sleep token", 1],
        ["spiritbox", 1],
      ]),
      ["Nothing But Thieves", "Slowdive", "Daft Punk"],
    );
    assert.deepEqual(
      artists([
        ["bad omens", 3],
        ["sleep token", 1],
        ["spiritbox", 2],
        ["nothing but thieves", 4],
        ["slowdive", 4],
        ["daft punk", 4],
      ]),
      ["Sleep Token", "Spiritbox", "Bad Omens"],
    );
  });

  test("leave out a family whose artists can't seed", () => {
    const library = libraryOf([...songsOf(9, "Soundtrack", 6, 90), ...songsOf(5, "Rock", 4)]);
    assert.deepEqual(
      genreMixSeeds(library).map((seed) => seed.name),
      ["Rock"],
    );
  });

  test("have different ids", () => {
    const library = libraryOf([...songsOf(5, "Rock", 4), ...songsOf(5, "Metal", 1)]);
    const ids = genreMixSeeds(library).map((seed) => seed.id);
    assert.equal(new Set(ids).size, 2);
  });
});

describe("Genre mixes for artists without a genre", () => {
  const graph = artistGraph({
    catalog: [],
    plays: [],
    pages: [
      {
        name: "Sleep Token",
        similar: ["Kendrick Lamar", "Bad Omens", "Spiritbox"].map((name) => ({
          name,
          browseId: name,
          audience: null,
        })),
      },
    ],
  });

  test("inherit the family with most closeness-weighted known neighbour support", () => {
    const library = {
      ...libraryOf([
        ...songsOf(5, null, 2, 10),
        ...songsOf(1, "Hip-Hop", 5),
        ...songsOf(1, "Metalcore", 1),
        ...songsOf(1, "Metal", 3),
      ]),
      graph,
    };
    const [seed] = genreMixSeeds(library);
    assert.equal(seed?.name, "Metal");
    assert.deepEqual(
      seed?.artists?.map((artist) => artist.name),
      ["Sleep Token", "Bad Omens", "Spiritbox"],
    );
  });

  test("stay out without any neighbour with a known family, including on a cold graph", () => {
    const library = libraryOf(songsOf(5, null, 2, 10));
    assert.deepEqual(genreMixSeeds({ ...library, graph }), []);
    assert.deepEqual(genreMixSeeds({ ...library, graph: null }), []);
  });

  test("use closeness rather than neighbour counts and can read already-kept profiles", () => {
    const library = {
      ...libraryOf(songsOf(5, null, 2)),
      graph: {
        names: new Map([
          ["kendrick lamar", "Kendrick Lamar"],
          ["bad omens", "Bad Omens"],
          ["spiritbox", "Spiritbox"],
        ]),
        edges: new Map([
          [
            "sleep token",
            new Map([
              ["kendrick lamar", 0.9],
              ["bad omens", 0.2],
              ["spiritbox", 0.2],
            ]),
          ],
        ]),
      },
      profileOf: (name: string) =>
        name === "Sleep Token"
          ? null
          : new Map([[name === "Kendrick Lamar" ? "hiphop" : "metal", 1]]),
    };
    assert.equal(genreMixSeeds(library)[0]?.name, "Hip-Hop");
  });

  test("an inherited custom family keeps the tagged family's spelling", () => {
    const library = { ...libraryOf([...songsOf(5, null, 2), ...songsOf(1, "Shoegaze", 1)]), graph };
    assert.equal(genreMixSeeds(library)[0]?.name, "Shoegaze");
  });

  test("keep an artist's tagged family instead of replacing it with neighbours'", () => {
    const library = {
      ...libraryOf([...songsOf(5, "Pop", 2), ...songsOf(1, "Metal", 1), ...songsOf(1, "Metal", 3)]),
      graph,
    };
    assert.equal(genreMixSeeds(library)[0]?.name, "Pop");
  });
});

describe("A song with several genres", () => {
  test("adds half of itself and of its plays to each of two families", () => {
    const library = libraryOf([
      ...songsOf(6, "Metalcore; Pop", 1, 10),
      ...songsOf(3, "Metal", 2),
      ...songsOf(2, "Pop", 5),
      ...songsOf(1, "Rock", 4, 31),
      ...songsOf(4, "Rock", 4),
      ...songsOf(1, "House", 8, 29),
      ...songsOf(4, "House", 8),
    ]);
    assert.deepEqual(
      genreMixSeeds(library).map((seed) => seed.name),
      ["Rock", "Metal", "Pop", "Electronic"],
    );
  });

  test("counts once, fully, in a family two of its genres share", () => {
    const library = libraryOf([
      ...songsOf(5, "Rap/Hip Hop", 5),
      ...songsOf(5, "Metalcore / Deathcore", 1),
    ]);
    assert.deepEqual(
      genreMixSeeds(library).map((seed) => seed.name),
      ["Hip-Hop", "Metal"],
    );
  });

  test('splits a tag joined with "/"', () => {
    const library = libraryOf([...songsOf(4, "Rock/Pop", 4), ...songsOf(3, "Rock", 4, 1)]);
    assert.deepEqual(
      genreMixSeeds(library).map((seed) => seed.name),
      ["Rock"],
    );
  });

  test("counts every value of a multi-value tag", () => {
    const library = libraryOf([
      ...songsOf(4, null, 1).map((song) => ({
        ...song,
        genre: "Metalcore",
        genres: ["Metalcore", "Electronic"],
      })),
      ...songsOf(3, "Techno", 8, 1),
      ...songsOf(3, "Metal", 2),
    ]);
    assert.deepEqual(
      genreMixSeeds(library).map((seed) => seed.name),
      ["Electronic", "Metal"],
    );
  });

  test("may join the familiar share of any of its families", () => {
    const library = libraryOf([
      ...songsOf(5, "Metal", 1),
      ...songsOf(5, "Rock", 4),
      ...songsOf(1, "Metalcore; Indie Rock", 2, 5),
    ]);
    const known = mixKnownSongs({
      library: library.songs,
      playedRecordingKeys: [],
      playlisted: [],
    });
    const pools = genreMixSeeds(library).map((seed) =>
      discoverMixFamiliarPool(seed, {
        radio: [],
        known,
        library,
        taken: { tracks: new Set(), videos: new Set() },
        length: 20,
      }).map((song) => (song.source === "library" ? song.track.id : song.song.videoId)),
    );
    assert.deepEqual(
      pools.map((pool) => pool[0]),
      [11, 11],
    );
  });

  test("make up a family's five songs in thirds", () => {
    const library = libraryOf(songsOf(15, "Metal; Rock; Pop", 1));
    assert.deepEqual(
      genreMixSeeds(library).map((seed) => seed.name),
      ["Metal", "Rock", "Pop"],
    );
  });

  test("inflates no family when most of the Library has several", () => {
    const library = libraryOf([
      ...songsOf(4, "Metalcore; Rock", 1),
      ...songsOf(4, "Rock; Pop", 4),
      ...songsOf(4, "Pop; Metalcore", 5),
    ]);
    assert.deepEqual(
      genreMixSeeds(library).map((seed) => seed.name),
      [],
    );
  });
});

const radioSongs = (count: number) =>
  Array.from({ length: count }, (_, n) => ({
    videoId: `v${n}`,
    title: `Song ${n}`,
    artists: [n % 2 === 0 ? "Architects" : "Spiritbox"],
    album: null,
    albumId: null,
    durationMs: 200_000,
    artworkUrl: null,
    explicit: false,
    video: false,
  }));
const seedOf = (genre: string) =>
  genreMixSeeds(libraryOf([...songsOf(3, genre, 1, 10), ...songsOf(3, genre, 2, 5)]))[0]!;

describe("A genre mix", () => {
  test("names a Brazilian funk mix in the listener's language", () => {
    const seed = seedOf("Funk Carioca");
    const mix = discoverMix(seed, radioSongs(12));
    assert.ok(mix !== null);
    const shown = blendDiscoverMix(mix, { level: 5 });
    assert.equal(discoverMixCaption(shown, catalogueOf("en")).title, "Brazilian Funk mix");
    assert.equal(discoverMixCaption(shown, catalogueOf("pt-BR")).title, "Mix de Funk Brasileiro");
  });

  test("is named after its family, keeps its seed artists, and is saved and read back as one", () => {
    const seed = seedOf("Metalcore");
    const mix = discoverMix(seed, radioSongs(12));
    assert.ok(mix !== null);
    assert.deepEqual(mix.seed, {
      kind: "genre",
      name: "Metal",
      from: "plays",
      genre: "Metal",
      artists: ["Bad Omens", "Sleep Token"],
    });
    assert.equal(discoverMixCaption(blendDiscoverMix(mix, { level: 5 })).title, "Metal mix");
    const built = discoverMixesBuilt([mix], 1, [seed]);
    const again = parseDiscoverMixes(storedDiscoverMixes(built!));
    assert.deepEqual(again?.mixes[0]?.seed, mix.seed);
    assert.equal(again?.mixes[0]?.id, "genre:metal");
  });

  test("built once the owner has plays isn't due again that day, though none of its families was played", () => {
    const now = new Date(2026, 9, 18, 12).getTime();
    const library = libraryOf([...songsOf(5, "Metalcore", 1), ...songsOf(2, null, 4, 30)]);
    const seeds = genreMixSeeds(library);
    const mix = discoverMix(seeds[0]!, radioSongs(12));
    assert.ok(mix !== null);
    const built = discoverMixesBuilt([mix], now, seeds);
    assert.equal(discoverMixesDue(built, { now: now + 60_000, played: true }), false);
  });

  test("built before the owner had plays is due once plays arrive", () => {
    const now = new Date(2026, 9, 18, 12).getTime();
    const library = libraryOf(songsOf(5, "Metalcore", 1));
    const seeds = genreMixSeeds(library);
    const mix = discoverMix(seeds[0]!, radioSongs(12));
    assert.ok(mix !== null);
    const built = discoverMixesBuilt([mix], now, seeds);
    assert.equal(discoverMixesDue(built, { now: now + 60_000, played: true }), true);
  });

  test("takes its Library pool from its family's songs, the most played first", () => {
    const library = libraryOf([
      ...songsOf(1, "Metalcore", 1, 3),
      ...songsOf(1, "Rock", 4, 50),
      ...songsOf(1, "Post-Hardcore", 2, 9),
      ...songsOf(1, "Nu Metal", 3),
      ...songsOf(1, "metal", 1, 1),
      ...songsOf(1, null, 1, 70),
      ...songsOf(1, "Deathcore", 2),
    ]);
    const [seed] = genreMixSeeds(library);
    const pool = discoverMixFamiliarPool(seed!, {
      radio: [],
      known: mixKnownSongs({
        library: library.songs,
        playedRecordingKeys: [],
        playlisted: [],
      }),
      library,
      taken: { tracks: new Set([4]), videos: new Set() },
      length: 20,
    });
    assert.deepEqual(
      pool.map((song) => (song.source === "library" ? song.track.id : song.song.videoId)),
      [3, 1, 5, 7],
    );
  });

  test("of an unknown tag typed in lowercase is capitalised", () => {
    const mix = discoverMix(seedOf("dream pop shoegaze"), radioSongs(12));
    assert.equal(
      mix && discoverMixCaption(blendDiscoverMix(mix, { level: 5 })).title,
      "Dream Pop Shoegaze mix",
    );
  });
});

describe("A mix's seed", () => {
  const library = libraryOf([...songsOf(3, "Metalcore", 1, 10), ...songsOf(3, "Metal", 2, 5)]);
  const genre = genreMixSeeds(library)[0]!;
  const artist = artistMixSeeds(
    { played: [{ id: 3, name: "Spiritbox", countedPlays: 4 }] },
    always(0),
  )[0]!;

  test("grows from a genre mix's seed artists, or an artist mix's own artist", () => {
    assert.deepEqual(
      mixSeedArtists(genre).map((seedArtist) => seedArtist.name),
      ["Bad Omens", "Sleep Token"],
    );
    assert.deepEqual(
      mixSeedArtists(artist).map((seedArtist) => seedArtist.name),
      ["Spiritbox"],
    );
  });

  test("tells by its mix's id which section the mix is of", () => {
    assert.equal(mixSectionOfId(genre.id), "genre-mixes");
    assert.equal(mixSectionOfId(artist.id), "artist-mixes");
  });
});
