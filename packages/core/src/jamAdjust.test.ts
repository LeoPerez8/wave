import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  artistGraph,
  completeMagicRadioBatch,
  DEFAULT_DJ_SETTINGS,
  djVarietyCandidates,
  JAM_TOP_ARTISTS,
  jamSessionArtists,
  magicArtistKey,
  magicSessionMemberTastes,
  OWNER_TASTE_MEMBER,
  parseMagicSession,
  startMagicQueue,
  storedMagicSession,
  ytTrackId,
  type DjSettings,
  type MagicTasteAccount,
  type MagicTasteMember,
  type OrbitScore,
  type RankedRadioSong,
  type TasteProfile,
} from "./index.ts";

const NOW = 1_800_000_000_000;

/** Another account whose taste's artists are [artists], strongest first. */
const account = (name: string, artists: readonly string[]): MagicTasteAccount => ({
  accountId: `acc-${name.toLowerCase()}`,
  name,
  photo: null,
  summary: {
    at: NOW,
    orbit: Array.from({ length: 9 }, (_, at) => ({
      recordingKey: `${name}-${at}`,
      videoId: `v-${name}-${at}`,
      title: `${name}'s song ${at}`,
      credit: name,
      album: null,
      albumArtist: name,
      durationMs: 200_000,
    })),
    taste: {
      songs: [],
      artists: artists.map((artist, at): OrbitScore => [magicArtistKey(artist), 10 - at]),
      genres: [],
    },
    disliked: [],
  },
});

/** The owner's taste profile, liking [artists], strongest first. */
const ownTaste = (artists: readonly string[]): TasteProfile => ({
  at: NOW,
  songs: new Map(),
  artists: new Map(artists.map((artist, at) => [magicArtistKey(artist), 10 - at])),
  genres: new Map(),
});

/** A Jam of [members], started with DJ's Adjust [settings] and the owner's [own] taste. */
const jam = (
  members: readonly MagicTasteMember[],
  settings: Partial<DjSettings> = {},
  own: TasteProfile | null = null,
) =>
  startMagicQueue(
    { kind: "list", id: "jam", title: "Jam" },
    [{ trackId: "1", artists: [], genre: null, style: null }],
    {
      id: "jam",
      random: () => 0,
      tasteMembers: members,
      ownTaste: own,
      // Discover's New music level, which a Jam doesn't follow.
      ytShare: 0.6,
      // The seed songs' own artists, which a Jam doesn't measure from.
      radio: { artists: ["Seed Artist", "Seed Artist"], profile: null },
      dj: { ...DEFAULT_DJ_SETTINGS, ...settings },
    },
  )!.session;

/** A graph where each artist's page lists the others as "Fans might also like". */
const graphOf = (pages: Record<string, string[]>) =>
  artistGraph({
    catalog: [],
    pages: Object.entries(pages).map(([name, similar]) => ({
      name,
      similar: similar.map((other) => ({ name: other, browseId: `UC${other}`, audience: null })),
    })),
    plays: [],
  });

let nextVideo = 0;

/** A ranked radio song by [artist], streamed unless this Library has it ([source]). */
const songBy = (
  artist: string,
  source: RankedRadioSong["source"] = "stream",
  score = 10,
): RankedRadioSong => {
  const videoId = `v${nextVideo++}`;
  return {
    trackId: source === "stream" ? ytTrackId(videoId) : String(nextVideo),
    artists: [magicArtistKey(artist)],
    genre: null,
    style: null,
    source,
    song: {
      videoId,
      title: `Song ${videoId}`,
      artists: [artist],
      album: null,
      albumId: null,
      durationMs: 200_000,
      artworkUrl: null,
      explicit: false,
    },
    radio: { id: "song:seed", position: 0 },
    score,
  };
};

/** [count] songs by each of [artists], the artists taking turns. */
const songsBy = (count: number, ...artists: string[]): RankedRadioSong[] =>
  Array.from({ length: count }, () => artists.map((artist) => songBy(artist))).flat();

describe("a Jam's artists", () => {
  test("are the members' top artists, taking turns, each once", () => {
    const marina = account("Marina", ["Deftones", "Tool", "Mogwai", "Low", "Slint"]);
    const caio = account("Caio", ["Bjork", "Deftones", "Air"]);
    assert.equal(JAM_TOP_ARTISTS, 3);
    assert.deepEqual(
      jamSessionArtists([OWNER_TASTE_MEMBER, marina, caio], ownTaste(["Sade", "Prince"])),
      ["sade", "deftones", "bjork", "prince", "tool", "mogwai", "air"],
    );
  });

  test("leave out what a member dislikes, and the owner while their taste is unknown", () => {
    const marina = account("Marina", ["Deftones"]);
    const disliking: MagicTasteAccount = {
      ...marina,
      summary: {
        ...marina.summary,
        taste: {
          ...marina.summary.taste,
          artists: [
            ["deftones", 5],
            ["nickelback", -9],
          ],
        },
      },
    };
    assert.deepEqual(jamSessionArtists([OWNER_TASTE_MEMBER, disliking], null), ["deftones"]);
  });

  test("are what the session measures Artist variety from, not its seed songs' artists", () => {
    const session = jam([account("Marina", ["Deftones"]), account("Caio", ["Bjork"])]);
    assert.deepEqual(session.radioArtists, ["deftones", "bjork"]);
    // A restart keeps them.
    assert.deepEqual(
      parseMagicSession(JSON.parse(storedMagicSession(session)))!.radioArtists,
      session.radioArtists,
    );
  });

  test("a Jam whose members like no artist yet measures from its seed songs' artists", () => {
    assert.deepEqual(jam([account("Marina", []), account("Caio", [])]).radioArtists, [
      "Seed Artist",
    ]);
  });
});

describe("Artist variety in a Jam", () => {
  // Deftones is Marina's, Bjork is Caio's; the others are their neighbours, nearest first.
  const graph = graphOf({
    Deftones: ["Near D"],
    Bjork: ["Near B"],
    "Near D": ["Far D"],
    "Near B": ["Far B"],
  });
  const members = [account("Marina", ["Deftones"]), account("Caio", ["Bjork"])];
  const candidates = songsBy(6, "Stranger", "Far D", "Near D", "Deftones", "Far B", "Bjork");
  const batch = (variety: DjSettings["variety"]): Set<string> => {
    const session = jam(members, { variety });
    const pools = djVarietyCandidates(session, graph, { seed: candidates, liked: [] }, 10);
    return new Set(
      completeMagicRadioBatch(session, pools.seed, pools.liked).songs.map(
        (song) => song.song!.artists[0]!,
      ),
    );
  };

  test("at Same artists a batch stays within the members' top artists", () => {
    assert.deepEqual(batch("low"), new Set(["Deftones", "Bjork"]));
  });

  test("at Wander a batch reaches further out", () => {
    const wide = batch("high");
    assert.ok(wide.has("Deftones") && wide.has("Bjork"));
    for (const further of ["Near D", "Far D", "Far B"]) assert.ok(wide.has(further), further);
  });
});

describe("New music in a Jam", () => {
  test("its share follows DJ's New music, not Discover's level", () => {
    const members = [account("Marina", ["Deftones"]), account("Caio", ["Bjork"])];
    assert.deepEqual(
      ([0, 1, 3, 5] as const).map((newMusic) => jam(members, { newMusic }).ytShare),
      [0, 0.2, 0.6, 1],
    );
  });

  test("counts the songs new to the owner, whoever's taste brought them", () => {
    // Marina's favourite artist's songs the owner lacks are new; those the owner's Library has aren't.
    const session = jam([account("Marina", ["Deftones"]), account("Caio", ["Bjork"])], {
      newMusic: 1,
    });
    const streamed = songsBy(10, "Deftones", "Bjork");
    const owned = Array.from({ length: 10 }, (_, at) =>
      songBy(at % 2 === 0 ? "Deftones" : "Bjork", "library", 5),
    );
    const picked = completeMagicRadioBatch(session, [...streamed, ...owned], []).songs;
    assert.equal(picked.length, 9);
    assert.equal(picked.filter((song) => song.source === "stream").length, 2);
  });
});

describe("Adjust in a Jam whose batches are shared by its members' tastes", () => {
  const marina = account("Marina", ["Deftones"]);
  const caio = account("Caio", ["Bjork"]);
  const members = [OWNER_TASTE_MEMBER, marina, caio];
  const own = ownTaste(["Sade"]);
  const tastesOf = (session: ReturnType<typeof jam>) =>
    magicSessionMemberTastes(session, own, (key) => key);
  const streams = (songs: readonly RankedRadioSong[]) =>
    songs.filter((song) => song.source === "stream").length;

  test("Mostly new keeps its share of new songs, though only Library songs suit the members", () => {
    const session = jam(members, { newMusic: 4 }, own);
    // New songs nobody's taste scores, ranked first; the Library's songs by the members' artists.
    const fresh = songsBy(10, "Stranger", "Newcomer");
    const owned = Array.from({ length: 12 }, (_, at) =>
      songBy(["Sade", "Deftones", "Bjork"][at % 3]!, "library", 5),
    );
    const picked = completeMagicRadioBatch(
      session,
      [...fresh, ...owned],
      [],
      undefined,
      tastesOf(session),
    ).songs;
    assert.equal(picked.length, 9);
    assert.equal(streams(picked), Math.round(9 * 0.8));
  });

  test("Mostly new at Same artists keeps both: the members' artists, and its new songs", () => {
    const session = jam(members, { newMusic: 4, variety: "low" }, own);
    const graph = graphOf({ Deftones: ["Near D"], Bjork: ["Near B"], Sade: ["Near S"] });
    // The Library's songs rank above the new ones, all by the members' artists or their neighbours.
    const owned = Array.from({ length: 12 }, (_, at) =>
      songBy(["Sade", "Deftones", "Bjork"][at % 3]!, "library", 20),
    );
    const fresh = songsBy(6, "Sade", "Near D", "Deftones", "Bjork", "Near B");
    const pools = djVarietyCandidates(
      session,
      graph,
      { seed: [...owned, ...fresh], liked: [] },
      10,
    );
    const picked = completeMagicRadioBatch(
      session,
      pools.seed,
      pools.liked,
      undefined,
      tastesOf(session),
    ).songs;
    assert.equal(picked.length, 9);
    assert.equal(streams(picked), Math.round(9 * 0.8));
    for (const song of picked)
      assert.ok(
        ["Sade", "Deftones", "Bjork"].includes(song.song!.artists[0]!),
        song.song!.artists[0],
      );
  });
});
