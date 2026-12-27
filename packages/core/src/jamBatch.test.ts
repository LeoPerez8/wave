import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { catalogueOf } from "./localisation.ts";
import {
  completeMagicRadioBatch,
  jamEntryAdder,
  magicArtistKey,
  magicJamAttribution,
  magicSessionMemberTastes,
  OWNER_MEMBER_ID,
  OWNER_TASTE_MEMBER,
  parseMagicSession,
  songRowView,
  startMagicQueue,
  storedMagicSession,
  type MagicSession,
  type MagicTasteAccount,
  type MagicTasteMember,
  type RankedRadioSong,
  type TasteProfile,
} from "./index.ts";

const NOW = 1_800_000_000_000;

/** An account whose taste likes the artists [likes]. */
const account = (name: string, likes: readonly string[]): MagicTasteAccount => ({
  accountId: `acc-${name.toLowerCase()}`,
  name,
  photo: name === "Marina" ? "https://photo/marina" : null,
  summary: {
    at: NOW,
    orbit: Array.from({ length: 9 }, (_, n) => ({
      recordingKey: `${name}-${n}`,
      videoId: `v-${name}-${n}`,
      title: `Song ${n}`,
      credit: name,
      album: null,
      albumArtist: name,
      durationMs: 200_000,
    })),
    taste: {
      songs: [],
      artists: likes.map((artist) => [magicArtistKey(artist), 10] as const),
      genres: [],
    },
    disliked: [],
  },
});

const MARINA = account("Marina", ["Marina's"]);
const CAIO = account("Caio", ["Caio's"]);
const TEO = account("Teo", ["Teo's"]);

/** A streamed candidate by [artists], ranked in the order given. */
const song = (id: string, ...artists: readonly string[]): RankedRadioSong => ({
  trackId: `yt:${id}`,
  artists: artists.map(magicArtistKey),
  genre: null,
  style: null,
  source: "stream",
  score: 10,
  radio: { id: "radio", position: 0 },
  song: {
    videoId: id,
    title: id,
    artists: [...artists],
    album: null,
    albumId: null,
    durationMs: 180_000,
    artworkUrl: null,
    explicit: false,
  },
});

/** [count] songs by [artist], their ids prefixed by [prefix]. */
const songsBy = (prefix: string, artist: string, count: number) =>
  Array.from({ length: count }, (_, n) => song(`${prefix}${n}`, artist));

/** A Jam of [members] past its first batch ([batches]), so a batch holds 10 songs. */
const jam = (members: readonly MagicTasteMember[], batches = 1): MagicSession => ({
  ...startMagicQueue(
    { kind: "list", id: "jam", title: "Jam" },
    [{ trackId: "1", artists: [], genre: null, style: null }],
    { id: "jam", random: () => 0, ytShare: 1, tasteMembers: members },
  )!.session,
  batches,
});

const noLibrary = (): undefined => undefined;

const tastesOf = (session: MagicSession, own: TasteProfile | null = null) =>
  magicSessionMemberTastes(session, own, noLibrary);

/** How many of [batch]'s songs are by each of [artists]. */
const countBy = (batch: { readonly songs: readonly RankedRadioSong[] }, artists: string[]) =>
  artists.map(
    (artist) => batch.songs.filter((each) => each.artists.includes(magicArtistKey(artist))).length,
  );

describe("a Jam's batch gives everyone a turn", () => {
  test("with 3 members, a batch holds about a third for each, though one leads the ranking", () => {
    const session = jam([MARINA, CAIO, TEO]);
    // Marina's songs rank first: without shares she'd take the whole batch.
    const ranked = [
      ...songsBy("m", "Marina's", 10),
      ...songsBy("c", "Caio's", 10),
      ...songsBy("t", "Teo's", 10),
    ];
    const batch = completeMagicRadioBatch(session, ranked, [], undefined, tastesOf(session));
    assert.equal(batch.songs.length, 10);
    const counts = countBy(batch, ["Marina's", "Caio's", "Teo's"]);
    assert.ok(
      counts.every((count) => count === 3 || count === 4),
      String(counts),
    );
    assert.equal(
      counts.reduce((sum, count) => sum + count, 0),
      10,
    );
  });

  test("a slight liking for the leading artist leaves the owner's turns for their favorite", () => {
    const session = jam([MARINA, OWNER_TASTE_MEMBER]);
    const own: TasteProfile = {
      at: NOW,
      songs: new Map(),
      artists: new Map([
        [magicArtistKey("Marina's"), 0.01],
        [magicArtistKey("Mine"), 1],
        [magicArtistKey("Avoid"), -20],
      ]),
      genres: new Map(),
    };
    const ranked = [...songsBy("m", "Marina's", 10), ...songsBy("o", "Mine", 10)];
    const batch = completeMagicRadioBatch(session, ranked, [], undefined, tastesOf(session, own));
    assert.deepEqual(countBy(batch, ["Marina's", "Mine"]), [5, 5]);
  });

  test("a shared song fills each sharer's share at once", () => {
    const session = jam([MARINA, CAIO]);
    const shared = song("shared", "Marina's", "Caio's");
    const ranked = [shared, ...songsBy("m", "Marina's", 10), ...songsBy("c", "Caio's", 10)];
    const batch = completeMagicRadioBatch(session, ranked, [], undefined, tastesOf(session));
    assert.equal(batch.songs.length, 10);
    assert.ok(batch.trackIds.includes("yt:shared"));
    // The shared song counted for both: Caio's share holds 4 of his own songs, not 5, and the
    // place it saved goes back to the ranking, which Marina's songs lead.
    assert.deepEqual(
      countBy({ songs: batch.songs.filter((each) => each.trackId !== "yt:shared") }, [
        "Marina's",
        "Caio's",
      ]),
      [5, 4],
    );
    assert.deepEqual(magicJamAttribution(batch.session, "yt:shared").length, 2);
  });

  test("a member with nothing to offer gives their places back to the ranking", () => {
    // Teo's taste scores none of the songs: Marina and Caio's songs fill his places.
    const session = jam([MARINA, CAIO, TEO]);
    const ranked = [...songsBy("m", "Marina's", 10), ...songsBy("c", "Caio's", 10)];
    const batch = completeMagicRadioBatch(session, ranked, [], undefined, tastesOf(session));
    assert.equal(batch.songs.length, 10);
    const [marina, caio] = countBy(batch, ["Marina's", "Caio's"]);
    // Caio keeps his share; the places given back go to the top of the ranking, Marina's.
    assert.ok(caio! >= 3 && caio! <= 4, `Caio ${caio}`);
    assert.equal(marina! + caio!, 10);
    assert.ok(marina! > caio!);
  });

  test("the owner's share is given back while the owner's taste is unknown", () => {
    const session = jam([OWNER_TASTE_MEMBER, MARINA]);
    const ranked = [...songsBy("m", "Marina's", 12)];
    const batch = completeMagicRadioBatch(session, ranked, [], undefined, tastesOf(session));
    assert.equal(batch.songs.length, 10);
  });

  test("the remainder's extra place moves to another member each batch", () => {
    const members = [MARINA, CAIO, TEO];
    const ranked = [
      ...songsBy("m", "Marina's", 10),
      ...songsBy("c", "Caio's", 10),
      ...songsBy("t", "Teo's", 10),
    ];
    const extraOf = (batches: number) => {
      const session = jam(members, batches);
      const counts = countBy(
        completeMagicRadioBatch(session, ranked, [], undefined, tastesOf(session)),
        ["Marina's", "Caio's", "Teo's"],
      );
      return counts.indexOf(4);
    };
    const extras = [1, 2, 3].map(extraOf);
    assert.equal(new Set(extras).size, 3, String(extras));
  });

  test("a batch outside a Jam, or without its tastes, ranks as before", () => {
    const session = jam([MARINA]);
    const ranked = [...songsBy("m", "Marina's", 10), ...songsBy("c", "Caio's", 10)];
    const batch = completeMagicRadioBatch(session, ranked, [], undefined, tastesOf(session));
    assert.deepEqual(countBy(batch, ["Marina's", "Caio's"]), [10, 0]);
    assert.equal(magicJamAttribution(batch.session, "yt:m0").length, 0);
    const jamWithout = completeMagicRadioBatch(jam([MARINA, CAIO]), ranked, []);
    assert.deepEqual(countBy(jamWithout, ["Marina's", "Caio's"]), [10, 0]);
  });
});

describe("a Jam song's attribution", () => {
  const OWN: TasteProfile = {
    at: NOW,
    songs: new Map(),
    artists: new Map([[magicArtistKey("Caio's"), 2]]),
    genres: new Map(),
  };

  test("names the members whose taste scored it, strongest first, and survives a restart", () => {
    const session = jam([OWNER_TASTE_MEMBER, MARINA, CAIO]);
    const shared = song("shared", "Marina's", "Caio's");
    const batch = completeMagicRadioBatch(
      session,
      [shared, ...songsBy("m", "Marina's", 10), ...songsBy("c", "Caio's", 10)],
      [],
      undefined,
      tastesOf(session, OWN),
    );
    // Marina and Caio score it at 10; the owner's weaker liking comes last.
    assert.deepEqual(magicJamAttribution(batch.session, "yt:shared"), [
      MARINA.accountId,
      CAIO.accountId,
      OWNER_MEMBER_ID,
    ]);
    assert.deepEqual(magicJamAttribution(batch.session, "yt:m0"), [MARINA.accountId]);
    const restored = parseMagicSession(JSON.parse(storedMagicSession(batch.session)))!;
    assert.deepEqual(magicJamAttribution(restored, "yt:shared"), [
      MARINA.accountId,
      CAIO.accountId,
      OWNER_MEMBER_ID,
    ]);
    assert.deepEqual(magicJamAttribution(restored, "yt:m0"), [MARINA.accountId]);
  });

  test("Up Next shows the person's photo, else their initial, and stacks a shared song's", () => {
    const session = jam([OWNER_TASTE_MEMBER, MARINA, CAIO]);
    const batch = completeMagicRadioBatch(
      session,
      [song("shared", "Marina's", "Caio's"), ...songsBy("c", "Caio's", 10)],
      [],
      undefined,
      tastesOf(session),
    );
    const owner = { name: "Leo Perez", photoUrl: null };
    assert.deepEqual(jamEntryAdder(batch.session, "yt:c0", owner), {
      initial: "C",
      name: "Caio",
      photoUrl: null,
      more: [],
      orbits: ["Caio"],
    });
    assert.deepEqual(jamEntryAdder(batch.session, "yt:shared", owner), {
      initial: "M",
      name: "Marina",
      photoUrl: "https://photo/marina",
      more: [{ initial: "C", photoUrl: null }],
      orbits: ["Marina", "Caio"],
    });
    assert.equal(jamEntryAdder(batch.session, "yt:unknown", owner), null);
  });

  test("the owner shows as themself, and only over a Jam", () => {
    const session: MagicSession = {
      ...jam([OWNER_TASTE_MEMBER, MARINA]),
      jamAttribution: { "yt:x": [OWNER_MEMBER_ID] },
    };
    assert.deepEqual(
      jamEntryAdder(session, "yt:x", { name: "Leo Perez", photoUrl: "https://photo/leo" }),
      { initial: "L", name: "Leo Perez", photoUrl: "https://photo/leo", more: [], orbits: [null] },
    );
    const notJam: MagicSession = {
      ...jam([MARINA]),
      jamAttribution: { "yt:x": [MARINA.accountId] },
    };
    assert.equal(jamEntryAdder(notJam, "yt:x", { name: "Leo", photoUrl: null }), null);
    assert.equal(jamEntryAdder(null, "yt:x", { name: "Leo", photoUrl: null }), null);
  });

  test("TalkBack reads whose orbit an Up Next song came from, in both languages", () => {
    const row = (orbits: readonly (string | null)[], language: "en" | "pt-BR") =>
      songRowView(
        {
          kind: "queue",
          entry: { key: "k", trackId: "yt:x" },
          track: { title: "Song", artist: "Artist" },
          fromOrbits: orbits,
        },
        { language },
      ).accessibilityLabel;
    assert.match(row(["Marina"], "en"), /, From Marina's orbit$/);
    assert.match(row(["Marina"], "pt-BR"), /, Da órbita de Marina$/);
    assert.match(row([null], "en"), /, From your orbit$/);
    assert.match(row([null], "pt-BR"), /, Da sua órbita$/);
    assert.match(row(["Marina", "Caio"], "en"), /, From Marina's and Caio's orbits$/);
    assert.match(row(["Marina", "Caio"], "pt-BR"), /, Das órbitas de Marina e Caio$/);
  });

  test("the owner's orbit is read first among several, in both languages", () => {
    const fromOrbits = (language: "en" | "pt-BR", orbits: readonly (string | null)[]) =>
      catalogueOf(language).playbackText.fromOrbits(orbits);
    assert.equal(fromOrbits("en", ["Marina", null]), "From your and Marina's orbits");
    assert.equal(fromOrbits("pt-BR", ["Marina", null]), "Da sua órbita e da de Marina");
    assert.equal(
      fromOrbits("en", ["Marina", "Caio", null]),
      "From your, Marina's and Caio's orbits",
    );
    assert.equal(
      fromOrbits("pt-BR", ["Marina", null, "Caio"]),
      "Da sua órbita e das de Marina e Caio",
    );
    assert.equal(
      fromOrbits("pt-BR", ["Marina", "Caio", "Teo"]),
      "Das órbitas de Marina, Caio e Teo",
    );
  });

  test("no orbit reads as nothing, in both languages", () => {
    assert.equal(catalogueOf("en").playbackText.fromOrbits([]), "");
    assert.equal(catalogueOf("pt-BR").playbackText.fromOrbits([]), "");
  });
});
