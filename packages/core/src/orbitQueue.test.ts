import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { catalogueOf } from "./localisation.ts";
import {
  magicQueueLabel,
  magicQueueLibraryOnlyLine,
  magicQueueRunsWithoutYtMusic,
  magicSessionAccounts,
  magicSessionDisliked,
  magicSessionTaste,
  orbitQueueSeeds,
  orbitRecordingKeys,
  orbitSongSeed,
  OWNER_TASTE_MEMBER,
  parseMagicSession,
  recordedPlayContext,
  startMagicQueue,
  startStreamedMagicQueue,
  storedMagicSession,
  type MagicSeed,
  type MagicSession,
  type MagicSong,
  type OrbitSong,
  type OrbitSummary,
  type TasteProfile,
} from "./index.ts";

const NOW = 1_800_000_000_000;

const orbitSong = (n: number, videoId: string | null = null): OrbitSong => ({
  recordingKey: `key-${n}`,
  videoId,
  title: `Song ${n}`,
  credit: `Artist ${n}`,
  album: `Album ${n}`,
  albumArtist: `Artist ${n}`,
  durationMs: 200_000 + n,
});

const SUMMARY: OrbitSummary = {
  at: NOW,
  orbit: Array.from({ length: 9 }, (_, n) => orbitSong(n + 1)),
  taste: {
    songs: [
      ["key-1", 4],
      ["yt:vid9", 2],
      ["key-lost", 1],
    ],
    artists: [["artist 1", 3]],
    genres: [["rock", 1]],
  },
  disliked: ["key-2", "yt:bad", "key-lost"],
};

const MARINA = { accountId: "acc-marina", name: "Marina", summary: SUMMARY };

/** This phone's Library: two of the summary's songs, by recording key. */
const LIBRARY: Readonly<Record<string, number>> = { "key-1": 7, "key-2": 8 };
const libraryId = (key: string): number | undefined => LIBRARY[key];

const OWN_TASTE: TasteProfile = {
  at: NOW - 1,
  songs: new Map([["42", 5]]),
  artists: new Map([["own artist", 5]]),
  genres: new Map([["jazz", 5]]),
};

const SEED: MagicSeed = { kind: "track", id: "7", title: "Song 1" };
const SEED_SONG: MagicSong = { trackId: "7", artists: [], genre: null, style: null };

const orbitSession = (): MagicSession =>
  startMagicQueue(SEED, [SEED_SONG], { id: "orbit", random: () => 0, tasteMembers: [MARINA] })!
    .session;

describe("a Magic Queue that follows another account's taste", () => {
  test("Up Next names whose orbit it follows", () => {
    assert.equal(magicQueueLabel(orbitSession()), "Magic Queue · Marina's orbit");
    assert.equal(
      magicQueueLabel(orbitSession(), catalogueOf("pt-BR")),
      "Fila Mágica · órbita de Marina",
    );
  });

  test("a streamed orbit song starts a session that follows the same taste", () => {
    const { session } = startStreamedMagicQueue(
      {
        videoId: "vid9",
        title: "Song 9",
        artists: ["Artist 9"],
        album: null,
        durationMs: 1,
        artworkUrl: null,
        explicit: false,
      },
      { id: "streamed", tasteMembers: [MARINA] },
    );
    assert.deepEqual(session.tasteMembers, [MARINA]);
    assert.equal(magicQueueLabel(session), "Magic Queue · Marina's orbit");
  });

  test("a saved session keeps whose taste it follows, so it resumes offline", () => {
    const resumed = parseMagicSession(JSON.parse(storedMagicSession(orbitSession())));
    assert.deepEqual(resumed?.tasteMembers, [MARINA]);
    assert.equal(magicQueueLabel(resumed!), "Magic Queue · Marina's orbit");
  });

  test("a saved session whose taste owner can't be read doesn't resume as the owner's own", () => {
    const saved = JSON.parse(storedMagicSession(orbitSession())) as Record<string, unknown>;
    saved["tasteOwner"] = { accountId: "acc-marina", name: "Marina", summary: { at: NOW } };
    assert.equal(parseMagicSession(saved), null);
  });

  test("its plays are recorded under the orbit, by the account it follows", () => {
    const session = orbitSession();
    assert.deepEqual(recordedPlayContext({ kind: "magic", id: session.id }, session), {
      kind: "orbit",
      id: "acc-marina",
    });
  });

  test("it ranks with the summary's taste, on this phone's Library, never the owner's own", () => {
    const taste = magicSessionTaste(orbitSession(), OWN_TASTE, libraryId);
    assert.deepEqual(
      [...taste.songs],
      [
        ["7", 4],
        ["yt:vid9", 2],
      ],
    );
    assert.deepEqual([...taste.artists], [["artist 1", 3]]);
    assert.deepEqual([...taste.genres], [["rock", 1]]);
  });

  test("a Magic Queue of the owner's own taste, or none, ranks with the owner's taste", () => {
    const own = startMagicQueue(SEED, [SEED_SONG], { id: "own", random: () => 0 })!.session;
    assert.equal(magicSessionTaste(own, OWN_TASTE, libraryId), OWN_TASTE);
    assert.equal(magicSessionTaste(null, OWN_TASTE, libraryId), OWN_TASTE);
  });

  test("it leaves out what the account it follows disliked, beside the owner's dislikes", () => {
    const own = new Set(["42"]);
    assert.deepEqual([...magicSessionDisliked(orbitSession(), own, libraryId)].sort(), [
      "42",
      "8",
      "yt:bad",
    ]);
    const ownSession = startMagicQueue(SEED, [SEED_SONG], { id: "own", random: () => 0 })!.session;
    assert.equal(magicSessionDisliked(ownSession, own, libraryId), own);
  });

  test("with YT Music off it keeps playing from the Library, and Up Next says so", () => {
    const own = startMagicQueue(SEED, [SEED_SONG], { id: "own", random: () => 0 })!.session;
    assert.equal(magicQueueRunsWithoutYtMusic(orbitSession()), true);
    assert.equal(magicQueueRunsWithoutYtMusic(own), false);
    assert.equal(magicQueueRunsWithoutYtMusic({ ...own, continuation: true }), true);
    assert.equal(magicQueueLibraryOnlyLine(orbitSession(), false), true);
    assert.equal(magicQueueLibraryOnlyLine(orbitSession(), true), false);
    assert.equal(magicQueueLibraryOnlyLine(own, false), false);
  });

  describe("its seed songs", () => {
    const summary: OrbitSummary = {
      ...SUMMARY,
      orbit: [
        orbitSong(1, "v1"),
        { ...orbitSong(2, "v2"), credit: "Ana & Bia", album: null },
        orbitSong(3),
        ...SUMMARY.orbit.slice(3),
      ],
    };
    const playable = (key: string): number | undefined => (key === "key-1" ? 7 : undefined);

    test("a song plays from the Library's file, else streams by its video, else is searched for", () => {
      const { seeds, libraryOnly } = orbitQueueSeeds(summary, "all", {
        playableId: playable,
        ytMusic: true,
      });
      assert.equal(libraryOnly, false);
      assert.equal(seeds.length, 9);
      assert.deepEqual(seeds[0], { from: "library", trackId: 7, title: "Song 1" });
      assert.deepEqual(seeds[1], {
        from: "stream",
        song: {
          videoId: "v2",
          title: "Song 2",
          artists: ["Ana", "Bia"],
          album: null,
          durationMs: 200_002,
          artworkUrl: null,
          explicit: false,
        },
      });
      assert.deepEqual(seeds[2], {
        from: "search",
        song: {
          title: "Song 3",
          artists: ["Artist 3"],
          album: "Album 3",
          durationMs: 200_003,
          artworkUrl: null,
        },
      });
    });

    test("a tap on one song seeds with that song alone", () => {
      const { seeds } = orbitQueueSeeds(summary, 1, { playableId: playable, ytMusic: true });
      assert.deepEqual(
        seeds.map((seed) => seed.from),
        ["stream"],
      );
    });

    test("with YT Music off only the Library's songs seed it", () => {
      const all = orbitQueueSeeds(summary, "all", { playableId: playable, ytMusic: false });
      assert.deepEqual(all, {
        seeds: [{ from: "library", trackId: 7, title: "Song 1" }],
        libraryOnly: true,
      });
      assert.deepEqual(orbitQueueSeeds(summary, 1, { playableId: playable, ytMusic: false }), {
        seeds: [],
        libraryOnly: true,
      });
    });
  });

  test("one song alone (a Listening now line) is found as an orbit song is", () => {
    const playable = (key: string): number | undefined => (key === "key-1" ? 7 : undefined);
    assert.deepEqual(orbitSongSeed(orbitSong(1, "v1"), playable), {
      from: "library",
      trackId: 7,
      title: "Song 1",
    });
    assert.equal(orbitSongSeed(orbitSong(2, "v2"), playable).from, "stream");
    assert.equal(orbitSongSeed(orbitSong(3), playable).from, "search");
  });

  test("the recording keys this phone looks up are the summary's, without its streams", () => {
    assert.deepEqual(orbitRecordingKeys(SUMMARY), [
      ...SUMMARY.orbit.map((song) => song.recordingKey),
      "key-lost",
    ]);
  });
});

describe("a Magic Queue's taste members", () => {
  const stored = (session: MagicSession): Record<string, unknown> =>
    JSON.parse(storedMagicSession(session)) as Record<string, unknown>;

  test("a session saved with one taste owner resumes following that one member", () => {
    const saved = stored(orbitSession());
    delete saved["tasteMembers"];
    saved["tasteOwner"] = MARINA;
    const resumed = parseMagicSession(JSON.parse(JSON.stringify(saved)));
    assert.deepEqual(resumed?.tasteMembers, [MARINA]);
    assert.equal(resumed?.["tasteOwner" as keyof MagicSession], undefined);
    assert.equal(magicQueueLabel(resumed!), "Magic Queue · Marina's orbit");
    assert.deepEqual(magicSessionAccounts(resumed), [MARINA]);
  });

  test("a saved list of members resumes in order, the owner's marker and photos kept", () => {
    const caio = { accountId: "acc-caio", name: "Caio", photo: "https://p/caio", summary: SUMMARY };
    const members = [OWNER_TASTE_MEMBER, MARINA, caio];
    const session = startMagicQueue(SEED, [SEED_SONG], {
      id: "jam",
      random: () => 0,
      tasteMembers: members,
    })!.session;
    const resumed = parseMagicSession(JSON.parse(storedMagicSession(session)));
    assert.deepEqual(resumed?.tasteMembers, members);
    assert.deepEqual(magicSessionAccounts(resumed), [MARINA, caio]);
  });

  test("a saved list with a member that can't be read doesn't resume", () => {
    for (const member of [{ accountId: "acc-x", name: "X" }, { owner: "yes" }, null, "acc-x"]) {
      const saved = stored(orbitSession());
      saved["tasteMembers"] = [MARINA, member];
      assert.equal(parseMagicSession(saved), null, JSON.stringify(member));
    }
    const saved = stored(orbitSession());
    saved["tasteMembers"] = { accountId: "acc-marina" };
    assert.equal(parseMagicSession(saved), null);
  });

  test("a session with no members, or none saved, follows the owner's own taste", () => {
    const none = startMagicQueue(SEED, [SEED_SONG], {
      id: "own",
      random: () => 0,
      tasteMembers: [],
    })!.session;
    assert.equal("tasteMembers" in none, false);
    const saved = stored(none);
    saved["tasteMembers"] = [];
    const resumed = parseMagicSession(saved)!;
    assert.equal("tasteMembers" in resumed, false);
    assert.deepEqual(magicSessionAccounts(resumed), []);
    assert.deepEqual(magicSessionAccounts(null), []);
  });

  test("the owner alone as a member is a Magic Queue of the owner's own taste", () => {
    const session = startMagicQueue(SEED, [SEED_SONG], {
      id: "self",
      random: () => 0,
      tasteMembers: [OWNER_TASTE_MEMBER],
    })!.session;
    assert.equal(magicSessionTaste(session, OWN_TASTE, libraryId), OWN_TASTE);
    const own = new Set(["42"]);
    assert.equal(magicSessionDisliked(session, own, libraryId), own);
    assert.equal(magicQueueRunsWithoutYtMusic(session), false);
    assert.equal(magicQueueLibraryOnlyLine(session, false), false);
    assert.equal(magicQueueLabel(session), "Magic Queue · from Song 1");
    assert.deepEqual(recordedPlayContext({ kind: "magic", id: "self" }, session), {
      kind: "magic",
      id: "self",
    });
  });
});
