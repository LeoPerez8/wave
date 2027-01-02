/**
 * How a Magic Queue batch treats songs of another genre than its seed's (#2600): one rule for
 * files and radio songs, from the ranking to the batch, on invented songs.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  artistProfilesKnown,
  completeMagicRadioBatch,
  djVarietyCandidates,
  magicArtistKey,
  magicRadioReadPlan,
  magicVarietySession,
  OWNER_TASTE_MEMBER,
  parseArtistProfiles,
  rankRadioSongs,
  startMagicQueue,
  storedArtistProfiles,
  withArtistProfiles,
  type MagicSession,
  type MagicSong,
  type MixSliderStep,
  type RankedRadioSong,
  type TasteProfile,
  type YtAlbumSong,
} from "./index.ts";

const RAP = new Map([["hiphop", 1]]);

/** A file by the seed's artist, so near the seed whatever its genre. */
const file = (trackId: string, genre: string | null, artist = "Seed"): MagicSong => ({
  trackId,
  artists: [magicArtistKey(artist)],
  genre,
  style: null,
});
const files = (count: number, genre: string | null, from = 0): MagicSong[] =>
  Array.from({ length: count }, (_, at) => file(String(from + at), genre));

/** The seed's radio, each song by [artist] or, without one, by an artist of its own name. */
const radio = (names: readonly string[], artist?: string): readonly YtAlbumSong[] =>
  names.map((name) => ({
    videoId: name,
    title: name,
    artists: [artist ?? name],
    album: null,
    albumId: null,
    durationMs: 180_000,
    artworkUrl: null,
    explicit: false,
  }));
const numbered = (prefix: string, count: number): string[] =>
  Array.from({ length: count }, (_, at) => `${prefix}${at}`);

const started = (options: Partial<MagicSession> = {}): MagicSession => ({
  ...startMagicQueue({ kind: "track", id: "seed", title: "Seed" }, [file("seed", "hiphop")], {
    id: "genre",
    random: () => 0,
    ytShare: 0.6,
    radio: {
      artists: ["Seed"],
      profile: RAP,
      song: { id: "song:seed", title: "Seed", artists: ["Seed"], durationMs: 180_000 },
    },
  })!.session,
  ...options,
});

interface Heard {
  readonly step: MixSliderStep;
  readonly songs?: readonly YtAlbumSong[];
  readonly library?: readonly MagicSong[];
  readonly session?: MagicSession;
  readonly profile?: ReadonlyMap<string, number> | null;
}

const ranked = ({ step, songs = [], library = [], profile = RAP }: Heard) =>
  rankRadioSongs(
    { artists: ["Seed"], profile },
    {
      pages: [{ id: "song:seed", artists: ["Seed"], songs }],
      library,
      // An artist whose name starts with "pop" is known to make pop; "rap" makes rap, others are unknown.
      profileOf: (artist) =>
        artist.startsWith("pop") ? new Map([["pop", 1]]) : artist.startsWith("rap") ? RAP : null,
    },
    { faithfulness: step, libraryFallback: true },
  );

/** A batch as both apps pick it: ranked, varied, completed. */
const batch = (heard: Heard) => {
  const session = heard.session ?? started();
  const pools = djVarietyCandidates(
    magicVarietySession(session, { faithfulness: heard.step, popularity: 3 }),
    null,
    { seed: ranked(heard), liked: [] },
    9,
  );
  return completeMagicRadioBatch(session, pools.seed, pools.liked);
};
const ids = (from: number, count: number): string[] =>
  files(count, null, from).map((f) => f.trackId);
const popFiles = (songs: readonly RankedRadioSong[]) =>
  songs.filter((song) => song.genre === "pop" && song.source === "library").length;

describe("Files of another genre than the seed's", () => {
  for (const step of [1, 2, 3] as const) {
    test(`take no place at step ${step} when enough songs fit`, () => {
      const { songs } = batch({
        step,
        songs: radio(numbered("v", 20)),
        library: files(20, "pop"),
      });
      assert.equal(songs.length, 9);
      assert.equal(popFiles(songs), 0);
    });

    test(`leave the files that fit and New music their share at step ${step}`, () => {
      const { songs } = batch({
        step,
        songs: radio(numbered("v", 20), "Seed"),
        library: [...files(10, "pop"), ...files(10, "hiphop", 10)],
      });
      assert.equal(popFiles(songs), 0);
      assert.equal(songs.filter((song) => song.source === "stream").length, 5);
      assert.equal(songs.filter((song) => song.genre === "hiphop").length, 4);
    });

    test(`fill only the missing places of a short batch at step ${step}, after the songs that fit`, () => {
      const { trackIds, songs } = batch({
        step,
        songs: radio(numbered("v", 3)),
        library: [...files(10, "pop"), ...files(2, "hiphop", 10)],
      });
      assert.deepEqual(trackIds.slice(0, 5).toSorted(), ["10", "11", "yt:v0", "yt:v1", "yt:v2"]);
      assert.equal(songs.length, 9);
      assert.equal(popFiles(songs.slice(5)), 4);
    });

    test(`still play at step ${step} when nothing else can, as offline`, () => {
      assert.deepEqual(batch({ step, library: files(4, "pop") }).trackIds, ids(0, 4));
    });
  }

  for (const step of [4, 5] as const)
    test(`keep their places at step ${step}`, () => {
      // Two by each artist, so Artist variety leaves them their places (#2708).
      const library = numbered("", 20).map((id) => file(id, "pop", `Artist ${Number(id) % 10}`));
      const heard = { step, songs: radio(numbered("v", 20)), library };
      assert.equal(popFiles(batch(heard).songs), 4);
    });

  test("are left out by what's known of their artist too, when they have no genre of their own", () => {
    const heard = { step: 3, songs: radio(numbered("v", 20)) } as const;
    const by = (artist: string) => numbered("", 10).map((id) => file(id, null, artist));
    const known = by("pop star");
    assert.ok(ranked({ ...heard, library: known }).every((s) => s.song !== null || s.outOfGenre));
    const unknown = by("somebody");
    assert.ok(ranked({ ...heard, library: unknown }).every((s) => s.outOfGenre === undefined));
  });

  test("an unknown genre, of the song or of the seed, leaves nothing out", () => {
    for (const step of [1, 2, 3, 4, 5] as const) {
      const songs = radio([...numbered("v", 20), ...numbered("pop", 3)]);
      const kept = (heard: Heard) => ranked(heard).filter((song) => !song.outOfGenre).length;
      assert.equal(kept({ step, songs: songs.slice(0, 20), library: files(5, null) }), 25);
      assert.equal(kept({ step, songs, library: files(5, "pop"), profile: null }), 28);
    }
  });

  for (const step of [2, 3] as const) {
    test(`read past incompatible streams before filling a low New music batch at step ${step}`, () => {
      const session = started({ ytShare: 0.2 });
      const first = radio([...numbered("pop", 12), ...numbered("v", 3)]);
      const pools = djVarietyCandidates(
        magicVarietySession(session, { faithfulness: step, popularity: 3 }),
        null,
        { seed: ranked({ step, songs: first }), liked: [] },
      );
      assert.equal(magicRadioReadPlan(session, pools.seed, pools.liked, false).seedLow, true);
      const more = [...first, ...radio(numbered("rap", 10))];
      const { songs } = batch({ step, session, songs: more });
      assert.equal(songs.length, 9);
      assert.ok(songs.every((song) => song.genreFit !== "differs"));
      assert.equal(batch({ step, session, songs: first }).songs.length, 9);
    });
  }

  test("leave a radio short of songs that fit to read on", () => {
    const heard = { step: 1, songs: radio(numbered("v", 6)), library: files(20, "pop") } as const;
    const session = started();
    const plan = magicRadioReadPlan(
      session,
      djVarietyCandidates(magicVarietySession(session, { faithfulness: 1, popularity: 3 }), null, {
        seed: ranked(heard),
        liked: [],
      }).seed,
      [],
      false,
    );
    assert.equal(plan.seedLow, true);
  });
});

describe("What fills a batch the songs that fit can't", () => {
  test("a mood's unknown songs come before files of another genre, whichever pool brought them", () => {
    const matched = ranked({
      step: 3,
      songs: radio(["match"]),
      library: files(3, "pop"),
    });
    const unknown = ranked({
      step: 3,
      songs: radio(["unsure0", "unsure1"]),
      library: files(12, "pop", 3),
    });
    const { trackIds } = completeMagicRadioBatch(started(), matched, [], () => ({
      seed: unknown,
      liked: [],
    }));
    assert.deepEqual(trackIds, ["yt:match", "yt:unsure0", "yt:unsure1", ...ids(0, 6)]);
  });

  test("a DJ artist whose only songs are files of another genre keeps their turn", () => {
    const session = started({
      djArtistSeeds: ["Rapper", "Crooner"],
      djTurns: { batch: 0, turns: [magicArtistKey("Rapper"), magicArtistKey("Crooner"), null] },
    });
    const candidates = ranked({
      step: 3,
      songs: radio(["Rapper", ...numbered("v", 12)]),
      library: [file("1", "pop", "Crooner"), file("2", "pop", "Neighbour")],
    });
    const { songs } = completeMagicRadioBatch(session, candidates, []);
    assert.deepEqual(
      songs.slice(0, 3).map((song) => song.trackId),
      ["yt:Rapper", "1", "yt:v0"],
    );
    assert.equal(songs.length, 9);
    assert.equal(popFiles(songs), 1);
  });

  test("a version that fits comes before the original as a file of another genre", () => {
    const candidates = ranked({
      step: 3,
      songs: radio(["Night Drive (Live)"], "Seed"),
      library: [{ ...file("1", "pop"), title: "Night Drive" }],
    });
    const batchOf = (...pools: Parameters<typeof completeMagicRadioBatch>) =>
      completeMagicRadioBatch(...pools).trackIds;
    assert.deepEqual(batchOf(started(), candidates, []), ["yt:Night Drive (Live)"]);
    // As one of a mood's unknown songs, too.
    const [version, original] = candidates;
    assert.deepEqual(
      batchOf(started(), [original!], [], () => ({ seed: [version!], liked: [] })),
      ["yt:Night Drive (Live)"],
    );
  });

  /** A Jam's batch of [heard], where the owner likes [owner]'s songs and Ana likes [ana]'s. */
  const jamBatch = (owner: string, ana: string, heard: Heard) => {
    const likes = (artist: string): TasteProfile => ({
      at: 0,
      songs: new Map(),
      artists: new Map([[magicArtistKey(artist), 5]]),
      genres: new Map(),
    });
    const session = started({
      batches: 1,
      tasteMembers: [OWNER_TASTE_MEMBER, OWNER_TASTE_MEMBER],
    });
    return completeMagicRadioBatch(session, ranked(heard), [], undefined, [
      { member: "owner", taste: likes(owner) },
      { member: "ana", taste: likes(ana) },
    ]).songs;
  };

  test("a Jam member with no song that fits gets their share from their files", () => {
    const songs = jamBatch("v0", "Crooner", {
      step: 3,
      songs: radio(numbered("v", 12)),
      library: numbered("", 3).map((id) => file(id, "pop", "Crooner")),
    });
    assert.equal(songs.length, 10);
    assert.equal(popFiles(songs), 3);
  });

  test("a Jam member's files take no place past New music's share while their songs fit", () => {
    const songs = jamBatch("Rapper", "Crooner", {
      step: 3,
      songs: [...radio(numbered("r", 10), "Rapper"), ...radio(numbered("c", 10), "Crooner")],
      library: numbered("", 5).map((id) => file(id, "pop", "Crooner")),
    });
    assert.equal(songs.length, 10);
    assert.equal(popFiles(songs), 0);
  });
});

test("the genre Genre mixes looked up for an artist reaches the ranking, whenever it was stored", () => {
  const stored = withArtistProfiles(new Map(), [
    ["Pop Star", new Map([["pop", 1]]), 1_700_000_000_000],
    ["Early Star", new Map([["pop", 1]])],
  ]);
  const picks = rankRadioSongs(
    { artists: ["Seed"], profile: RAP },
    {
      pages: [
        { id: "song:seed", artists: ["Seed"], songs: radio(["Pop Star", "Early Star", "New"]) },
      ],
      profileOf: artistProfilesKnown(parseArtistProfiles(storedArtistProfiles(stored))),
    },
    { faithfulness: 1 },
  );
  assert.deepEqual(
    picks.map((song) => song.trackId),
    ["yt:New"],
  );
});
