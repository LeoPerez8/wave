import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { catalogueOf } from "./localisation.ts";
import {
  blendedTaste,
  DEFAULT_DJ_SETTINGS,
  jamFirstSong,
  jamOpeners,
  jamQueueSeeds,
  jamSeed,
  magicBatchRadios,
  magicQueueLabel,
  magicSessionDisliked,
  magicSessionSliders,
  magicSessionTaste,
  OWNER_MEMBER_ID,
  OWNER_TASTE_MEMBER,
  parseMagicSession,
  startMagicQueue,
  storedMagicSession,
  type MagicSeedSong,
  type MagicSession,
  type MagicTasteAccount,
  type MagicTasteMember,
  type OrbitScore,
  type OrbitSong,
  type TasteProfile,
} from "./index.ts";

const NOW = 1_800_000_000_000;

const orbitSong = (key: string, videoId: string | null = `v-${key}`): OrbitSong => ({
  recordingKey: key,
  videoId,
  title: `Song ${key}`,
  credit: `Artist ${key}`,
  album: null,
  albumArtist: `Artist ${key}`,
  durationMs: 200_000,
});

const account = (
  name: string,
  {
    orbit = Array.from({ length: 9 }, (_, n) => orbitSong(`${name}-${n}`)),
    songs = [],
    artists = [],
    genres = [],
    disliked = [],
  }: {
    orbit?: readonly OrbitSong[];
    songs?: readonly OrbitScore[];
    artists?: readonly OrbitScore[];
    genres?: readonly OrbitScore[];
    disliked?: readonly string[];
  } = {},
): MagicTasteAccount => ({
  accountId: `acc-${name.toLowerCase()}`,
  name,
  photo: null,
  summary: { at: NOW, orbit, taste: { songs, artists, genres }, disliked },
});

/** This phone's Library, by recording key. */
const LIBRARY: Readonly<Record<string, number>> = { "key-a": 1, "key-b": 2, "key-c": 3 };
const libraryId = (key: string): number | undefined => LIBRARY[key];

const NO_TASTE: TasteProfile = { at: NOW, songs: new Map(), artists: new Map(), genres: new Map() };

const jam = (members: readonly MagicTasteMember[], seedSongs?: readonly MagicSeedSong[]) =>
  startMagicQueue(
    { kind: "list", id: "jam", title: "Jam" },
    [{ trackId: "1", artists: [], genre: null, style: null }],
    {
      id: "jam",
      random: () => 0,
      tasteMembers: members,
      ...(seedSongs === undefined
        ? {}
        : { radio: { songs: seedSongs, artists: [], profile: null } }),
    },
  )!.session;

/** The keys of [scores], strongest first. */
const ranked = (scores: ReadonlyMap<string, number>): string[] =>
  [...scores].sort(([, a], [, b]) => b - a).map(([key]) => key);

describe("a Jam's taste", () => {
  test("a Jam favors strong mutual taste even across different listening volumes", () => {
    const profile = (scores: Record<string, number>): TasteProfile => ({
      at: NOW,
      songs: new Map(Object.entries(scores)),
      artists: new Map(),
      genres: new Map(),
    });
    const { songs } = blendedTaste([
      profile({ favorite: 100, balanced: 70, split: 90, solo: 100 }),
      profile({ favorite: 0.5, balanced: 7.5, split: 4, own: 10 }),
    ]);
    assert.equal(songs.get("solo"), 1);
    assert.equal(songs.get("favorite"), 1.075);
    assert.equal(songs.get("split"), 1.5);
    assert.ok(Math.abs(songs.get("balanced")! - 1.8) < 1e-10);
  });

  test("every member counts the same: a heavy listener doesn't drown out a light one", () => {
    const heavy = account("Heavy", { artists: [["metal band", 900]], genres: [["metal", 400]] });
    const light = account("Light", { artists: [["folk duo", 3]], genres: [["folk", 1]] });
    const taste = magicSessionTaste(jam([heavy, light]), NO_TASTE, libraryId);
    assert.equal(taste.artists.get("metal band"), taste.artists.get("folk duo"));
    assert.equal(taste.genres.get("metal"), taste.genres.get("folk"));
  });

  test("two weak preferences together no longer outrank a favorite", () => {
    const marina = account("Marina", {
      songs: [
        ["key-a", 10],
        ["key-b", 3],
      ],
      artists: [
        ["solo star", 10],
        ["shared band", 3],
      ],
      genres: [
        ["pop", 10],
        ["rock", 3],
      ],
    });
    const caio = account("Caio", {
      songs: [
        ["key-c", 10],
        ["key-b", 3],
      ],
      artists: [
        ["other star", 10],
        ["shared band", 3],
      ],
      genres: [
        ["jazz", 10],
        ["rock", 3],
      ],
    });
    const taste = magicSessionTaste(jam([marina, caio]), NO_TASTE, libraryId);
    assert.equal(ranked(taste.artists).at(-1), "shared band");
    assert.equal(ranked(taste.genres).at(-1), "rock");
    assert.equal(ranked(taste.songs).at(-1), "2");
  });

  test("the more members share one, the higher it ranks", () => {
    const shared = (name: string, also: boolean) =>
      account(name, {
        artists: [
          [`${name} own`, 10],
          ["two share", 5],
          ...(also ? ([["three share", 5]] as const) : []),
        ],
      });
    const members = [
      shared("A", true),
      shared("B", true),
      account("C", { artists: [["three share", 5]] }),
    ];
    const taste = magicSessionTaste(jam(members), NO_TASTE, libraryId);
    assert.deepEqual(ranked(taste.artists).slice(0, 2), ["three share", "two share"]);
  });

  test("the owner in it brings their live taste profile, blended alike", () => {
    const own: TasteProfile = { ...NO_TASTE, artists: new Map([["own artist", 50]]) };
    const marina = account("Marina", { artists: [["her artist", 2]] });
    const taste = magicSessionTaste(jam([OWNER_TASTE_MEMBER, marina]), own, libraryId);
    assert.equal(taste.artists.get("own artist"), taste.artists.get("her artist"));
  });

  test("while the owner's taste is unknown, the other members' stands", () => {
    const marina = account("Marina", { artists: [["her artist", 2]] });
    const caio = account("Caio", { artists: [["his artist", 2]] });
    const alone = magicSessionTaste(jam([OWNER_TASTE_MEMBER, marina]), null, libraryId);
    assert.deepEqual([...alone!.artists], [["her artist", 2]]);
    const two = magicSessionTaste(jam([OWNER_TASTE_MEMBER, marina, caio]), null, libraryId);
    assert.deepEqual(ranked(two!.artists).toSorted(), ["her artist", "his artist"]);
  });

  test("it leaves out every member's dislikes beside the owner's", () => {
    const marina = account("Marina", { disliked: ["key-a", "yt:bad1"] });
    const caio = account("Caio", { disliked: ["key-c", "yt:bad2", "key-not-here"] });
    const disliked = magicSessionDisliked(
      jam([OWNER_TASTE_MEMBER, marina, caio]),
      new Set(["42"]),
      libraryId,
    );
    assert.deepEqual([...disliked].toSorted(), ["1", "3", "42", "yt:bad1", "yt:bad2"]);
  });
});

describe("a Jam's queue", () => {
  test("Up Next names its people in order, the owner as you", () => {
    const marina = account("Marina");
    const caio = account("Caio");
    const session = jam([OWNER_TASTE_MEMBER, marina, caio]);
    assert.equal(magicQueueLabel(session), "Magic Queue · Jam with you, Marina, Caio");
    assert.equal(
      magicQueueLabel(session, catalogueOf("pt-BR")),
      "Fila Mágica · Jam com você, Marina, Caio",
    );
    assert.equal(magicQueueLabel(jam([caio, marina])), "Magic Queue · Jam with Caio, Marina");
  });

  test("its seed is named by its accounts, titled in the owner's language", () => {
    const members = [OWNER_TASTE_MEMBER, account("Marina"), account("Caio")];
    for (const language of ["en", "pt-BR"] as const) {
      const catalogue = catalogueOf(language);
      const named = { ...catalogue, dj: { ...catalogue.dj, modeJam: `Jam (${language})` } };
      assert.deepEqual(jamSeed(members, named), {
        kind: "list",
        id: "jam:acc-marina,acc-caio",
        title: `Jam (${language})`,
      });
    }
  });

  test("its seeds are every member's orbit, the owner's In your orbit for the owner, each once", () => {
    const shared = orbitSong("key-a", "shared");
    const marina = account("Marina", {
      songs: [["key-a", 5]],
      orbit: [
        orbitSong("m1"),
        shared,
        ...Array.from({ length: 7 }, (_, n) => orbitSong(`m${n + 2}`)),
      ],
    });
    const caio = account("Caio", {
      songs: [["key-a", 5]],
      orbit: [shared, ...Array.from({ length: 8 }, (_, n) => orbitSong(`c${n + 1}`))],
    });
    const ownOrbit = [{ from: "library" as const, trackId: 99, title: "Mine" }];
    const seeds = jamQueueSeeds([OWNER_TASTE_MEMBER, caio, marina], {
      playableId: () => libraryId,
      ytMusic: true,
      ownOrbit,
    });
    // The opening song comes first: Caio's top one, which Marina has too.
    assert.deepEqual(seeds[0], {
      seed: { from: "library", trackId: 1, title: "Song key-a" },
      members: ["acc-caio", "acc-marina"],
    });
    assert.deepEqual(seeds[1], { seed: ownOrbit[0], members: [OWNER_MEMBER_ID] });
    assert.equal(seeds.length, 1 + 1 + 8 + 8);
    const streamed = seeds.find(
      (seed) => seed.seed.from === "stream" && seed.seed.song.videoId === "v-m1",
    );
    assert.deepEqual(streamed?.members, ["acc-marina"]);
  });

  test("with YouTube Music off only the Library's songs seed it", () => {
    const seeds = jamQueueSeeds([account("Marina"), account("Caio")], {
      playableId: () => libraryId,
      ytMusic: false,
      ownOrbit: [],
    });
    assert.deepEqual(seeds, []);
  });

  test("the first song named plays first, whatever the random draw", () => {
    const started = startMagicQueue(
      { kind: "list", id: "jam", title: "Jam" },
      ["1", "2", "3"].map((trackId) => ({ trackId, artists: [], genre: null, style: null })),
      { id: "jam", random: () => 0, first: ["9", "3", "2"] },
    );
    assert.equal(started?.first, "3");
  });
});

describe("a Jam's radios", () => {
  const seed = (id: string, artist: string, members: readonly string[]): MagicSeedSong => ({
    id,
    title: id,
    artists: [artist],
    durationMs: null,
    plays: 0,
    members,
  });
  const marina = account("Marina");
  const caio = account("Caio");
  const SEEDS = [
    seed("song:you1", "You A", [OWNER_MEMBER_ID]),
    seed("song:you2", "You B", [OWNER_MEMBER_ID]),
    seed("song:m1", "Marina A", ["acc-marina"]),
    seed("song:m2", "Marina B", ["acc-marina"]),
    seed("song:c1", "Caio A", ["acc-caio"]),
    seed("song:c2", "Caio B", ["acc-caio"]),
  ];
  const memberOf = (id: string): string => SEEDS.find((each) => each.id === id)!.members![0]!;

  /** The members whose seeds [batches] batches read, in each batch's order. */
  const turns = (session: MagicSession, batches: number): string[][] => {
    const read: string[][] = [];
    let current = session;
    for (let batch = 0; batch < batches; batch++) {
      const drawn = magicBatchRadios(current, () => 0);
      read.push(drawn.seeds.map((each) => memberOf(each.id)));
      current = { ...drawn.session, batches: drawn.session.batches + 1 };
    }
    return read;
  };

  test("each batch reads radios from different members, never the same one first twice running", () => {
    const read = turns(jam([OWNER_TASTE_MEMBER, marina, caio], SEEDS), 4);
    for (const batch of read) assert.equal(new Set(batch).size, batch.length);
    for (const batch of read) assert.equal(batch.length, 3);
    for (let at = 1; at < read.length; at++) assert.notEqual(read[at]![0], read[at - 1]![0]);
  });

  test("with two members the turn alternates who reads first", () => {
    const read = turns(jam([marina, caio], SEEDS.slice(2)), 3);
    assert.deepEqual(
      read.map((batch) => batch[0]),
      ["acc-marina", "acc-caio", "acc-marina"],
    );
  });

  test("the turn is saved with the session, so a restart reads on from it", () => {
    const first = magicBatchRadios(jam([OWNER_TASTE_MEMBER, marina, caio], SEEDS), () => 0);
    const resumed = parseMagicSession(JSON.parse(storedMagicSession(first.session)))!;
    assert.equal(resumed.jamTurn, first.session.jamTurn);
    assert.deepEqual(
      magicBatchRadios(resumed, () => 0).seeds.map((each) => each.id),
      first.seeds.map((each) => each.id),
    );
    assert.deepEqual(
      resumed.seedSongs?.map((each) => each.members),
      SEEDS.map((each) => each.members),
    );
  });

  test("a member with no seed is passed over", () => {
    const read = turns(jam([OWNER_TASTE_MEMBER, marina, caio], SEEDS.slice(2)), 2);
    for (const batch of read) assert.equal(batch.includes(OWNER_MEMBER_ID), false);
  });
});

describe("a saved Jam", () => {
  test("resumes with its members, its turn and DJ's Adjust choices", () => {
    const settings = { ...DEFAULT_DJ_SETTINGS, variety: "close" as const };
    const session = startMagicQueue(
      { kind: "list", id: "jam", title: "Jam" },
      [{ trackId: "1", artists: [], genre: null, style: null }],
      {
        id: "jam",
        random: () => 0,
        tasteMembers: [OWNER_TASTE_MEMBER, account("Marina")],
        dj: settings,
      },
    )!.session;
    const resumed = parseMagicSession(JSON.parse(storedMagicSession({ ...session, jamTurn: 1 })))!;
    assert.deepEqual(resumed.tasteMembers, session.tasteMembers);
    assert.equal(resumed.jamTurn, 1);
    assert.deepEqual(resumed.dj, settings);
    assert.deepEqual(
      magicSessionSliders(resumed, { faithfulness: 1, popularity: 1 }),
      magicSessionSliders(session, { faithfulness: 1, popularity: 1 }),
    );
  });
});

describe("a Jam's first song", () => {
  /** [keys] as orbit songs, then filler up to nine. */
  const orbitOf = (name: string, keys: readonly string[]): OrbitSong[] => [
    ...keys.map((key) => orbitSong(key)),
    ...Array.from({ length: 9 - keys.length }, (_, n) => orbitSong(`${name}-${n}`)),
  ];
  const first = (
    members: readonly MagicTasteMember[],
    options: { ownTaste?: TasteProfile | null; disliked?: ReadonlySet<string> } = {},
  ) =>
    jamFirstSong(members, {
      playableId: () => libraryId,
      ytMusic: true,
      ownOrbit: [],
      ...options,
    });

  test("a strong pair beats three weak matches, even when the weak song is in an orbit", () => {
    const marina = account("Marina", {
      orbit: orbitOf("m", ["key-a", "key-b"]),
      songs: [
        ["key-a", 29.6],
        ["key-b", 50],
        ["m-top", 100],
      ],
    });
    const caio = account("Caio", {
      songs: [
        ["key-a", 24.5],
        ["c-top", 100],
      ],
    });
    const ownTaste: TasteProfile = {
      ...NO_TASTE,
      songs: new Map([
        ["1", 20.8],
        ["2", 75],
        ["3", 100],
      ]),
    };
    assert.deepEqual(first([OWNER_TASTE_MEMBER, marina, caio], { ownTaste }), {
      seed: { from: "library", trackId: 2, title: "Song key-b" },
      members: [OWNER_MEMBER_ID, "acc-marina"],
    });
  });

  test("a Library opener joins the orbit video and recording scores only once per person", () => {
    const marina = account("Marina", {
      orbit: orbitOf("m", ["m-top", "key-b"]),
      songs: [["yt:v-key-b", 3]],
    });
    const caio = account("Caio", {
      songs: [
        ["key-b", 2],
        ["yt:v-key-b", 1],
      ],
    });
    assert.deepEqual(first([marina, caio]), {
      seed: { from: "library", trackId: 2, title: "Song key-b" },
      members: ["acc-marina", "acc-caio"],
    });
  });

  test("the song the most members share opens it, from their orbits and top taste", () => {
    const marina = account("Marina", {
      orbit: orbitOf("m", ["m-top", "key-a", "key-b"]),
      songs: [
        ["key-a", 5],
        ["key-b", 3],
      ],
    });
    const caio = account("Caio", {
      orbit: orbitOf("c", ["key-a"]),
      songs: [
        ["key-a", 5],
        ["key-b", 4],
      ],
    });
    const dani = account("Dani", { orbit: orbitOf("d", ["key-b"]), songs: [["key-b", 5]] });
    assert.deepEqual(first([marina, caio, dani]), {
      seed: { from: "library", trackId: 2, title: "Song key-b" },
      members: ["acc-marina", "acc-caio", "acc-dani"],
    });
  });

  test("a Library song keeps its video scores when breaking a tie", () => {
    const songs = [
      ["yt:v-key-b", 100],
      ["key-a", 50],
    ] as const;
    const marina = account("Marina", { orbit: orbitOf("m", ["key-a", "key-b"]), songs });
    assert.deepEqual(first([marina, account("Caio", { songs })])?.seed, {
      from: "library",
      trackId: 2,
      title: "Song key-b",
    });
  });

  test("a tie goes to the song with the higher blended score", () => {
    const songs = [
      ["key-c", 10],
      ["key-a", 6],
    ] as const;
    const marina = account("Marina", { orbit: orbitOf("m", ["key-a", "key-c"]), songs });
    const caio = account("Caio", { orbit: orbitOf("c", ["key-a", "key-c"]), songs });
    assert.deepEqual(first([marina, caio])?.seed, {
      from: "library",
      trackId: 3,
      title: "Song key-c",
    });
  });

  test("the owner's live taste counts a strong match beyond the 300 shared scores", () => {
    const songs = new Map<string, number>();
    for (let id = 4; id < 304; id++) songs.set(String(id), 100);
    songs.set("2", 50);
    const marina = account("Marina", { songs: [["key-b", 5]] });
    assert.deepEqual(
      first([OWNER_TASTE_MEMBER, marina], { ownTaste: { ...NO_TASTE, songs } })?.seed,
      {
        from: "library",
        trackId: 2,
        title: "",
      },
    );
  });

  test("the owner needs a strong song score even for In your orbit", () => {
    const marina = account("Marina", {
      orbit: orbitOf("m", ["m-top", "key-b"]),
      songs: [["key-b", 3]],
    });
    const ownTaste: TasteProfile = { ...NO_TASTE, songs: new Map([["2", 5]]) };
    assert.deepEqual(first([OWNER_TASTE_MEMBER, marina], { ownTaste })?.members, [
      OWNER_MEMBER_ID,
      "acc-marina",
    ]);
    const ownOrbit = [{ from: "library" as const, trackId: 1, title: "Mine" }];
    const withOrbit = jamFirstSong(
      [OWNER_TASTE_MEMBER, account("Caio", { orbit: orbitOf("c", ["key-a"]) })],
      {
        playableId: () => libraryId,
        ytMusic: true,
        ownOrbit,
      },
    );
    assert.deepEqual(withOrbit?.members, [OWNER_MEMBER_ID]);
  });

  test("a song two members like only in their taste opens from the Library", () => {
    const marina = account("Marina", { songs: [["key-c", 3]] });
    const caio = account("Caio", { songs: [["key-c", 1]] });
    assert.deepEqual(first([marina, caio])?.seed, { from: "library", trackId: 3, title: "" });
  });

  test("without a strong song, maximize the least enthusiastic member's artist score", () => {
    const marina = account("Marina", {
      orbit: [
        { ...orbitSong("key-a"), credit: "Outlier" },
        { ...orbitSong("key-b"), credit: "Runner" },
      ],
      artists: [
        ["outlier", 100],
        ["runner", 11],
        ["shared", 53],
      ],
    });
    const caio = account("Caio", {
      artists: [
        ["outlier", 4],
        ["runner", 9],
        ["shared", 28],
        ["solo", 100],
      ],
    });
    const shared = { from: "library", trackId: 3, title: "Ours", credit: "Shared" } as const;
    const members = [marina, caio, OWNER_TASTE_MEMBER];
    const options = {
      playableId: () => libraryId,
      ytMusic: true,
      ownOrbit: [{ from: "library", trackId: 4, title: "Mine" }, shared],
      ownTaste: {
        ...NO_TASTE,
        artists: new Map([
          ["outlier", 10],
          ["runner", 2.9],
          ["shared", 1.7],
        ]),
      },
    } as const;
    assert.deepEqual(jamFirstSong(members, options), { seed: shared, members: [OWNER_MEMBER_ID] });
    assert.deepEqual(jamFirstSong(members, { ...options, disliked: new Set(["3"]) }), {
      seed: { from: "library", trackId: 2, title: "Song key-b" },
      members: ["acc-marina"],
    });
  });

  test("weak overlap falls back to the owner's first playable orbit song when participating", () => {
    const guest = account("Marina", {
      orbit: orbitOf("m", ["key-a", "key-b"]),
      songs: [
        ["key-a", 10],
        ["key-b", 4],
      ],
    });
    const options = {
      playableId: () => libraryId,
      ytMusic: true,
      ownOrbit: [
        { from: "library", trackId: 4, title: "Disliked" },
        { from: "library", trackId: 3, title: "Mine" },
      ],
      ownTaste: {
        ...NO_TASTE,
        songs: new Map([
          ["2", 5],
          ["3", 10],
        ]),
      },
      disliked: new Set(["4"]),
    } as const;
    assert.deepEqual(jamFirstSong([guest, OWNER_TASTE_MEMBER], options), {
      seed: options.ownOrbit[1],
      members: [OWNER_MEMBER_ID],
    });
    assert.deepEqual(jamFirstSong([guest], options)?.members, ["acc-marina"]);
  });

  test("with nothing shared, the first picked member who isn't the owner's top orbit song opens it", () => {
    const marina = account("Marina");
    const caio = account("Caio");
    assert.deepEqual(first([OWNER_TASTE_MEMBER, caio, marina]), {
      seed: {
        from: "stream",
        song: {
          videoId: "v-Caio-0",
          title: "Song Caio-0",
          artists: ["Artist Caio-0"],
          album: null,
          durationMs: 200_000,
          artworkUrl: null,
          explicit: false,
        },
      },
      members: ["acc-caio"],
    });
    assert.equal(first([OWNER_TASTE_MEMBER]), null);
  });

  test("a disliked song never opens it, shared or not", () => {
    const marina = account("Marina", {
      orbit: orbitOf("m", ["key-a", "key-b"]),
      songs: [["key-a", 5]],
    });
    const caio = account("Caio", {
      orbit: orbitOf("c", ["key-a", "key-c"]),
      songs: [["key-a", 5]],
    });
    const disliked = new Set(["1"]);
    assert.deepEqual(first([marina, caio], { disliked }), {
      seed: { from: "library", trackId: 2, title: "Song key-b" },
      members: ["acc-marina"],
    });
    assert.deepEqual(first([caio, marina], { disliked }), {
      seed: { from: "library", trackId: 3, title: "Song key-c" },
      members: ["acc-caio"],
    });
  });

  test("its seeds start with it", () => {
    const marina = account("Marina", {
      orbit: orbitOf("m", ["m-top", "key-b"]),
      songs: [["key-b", 3]],
    });
    const caio = account("Caio", {
      orbit: orbitOf("c", ["c-top", "key-b"]),
      songs: [["key-b", 3]],
    });
    const seeds = jamQueueSeeds([marina, caio], {
      playableId: () => libraryId,
      ytMusic: true,
      ownOrbit: [],
    });
    assert.deepEqual(seeds[0]?.seed, { from: "library", trackId: 2, title: "Song key-b" });
    assert.equal(seeds.length, 1 + 8 + 8);
  });

  test("the phone opens on the first seed that plays, never a disliked or explicit-filtered one", () => {
    const explicit = new Set(["yt:x"]);
    assert.deepEqual(
      jamOpeners([null, "1", "yt:x", "2", "yt:y"], {
        disliked: new Set(["1"]),
        passOver: (trackId) => explicit.has(trackId),
      }),
      ["2", "yt:y"],
    );
  });
});
