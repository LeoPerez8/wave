import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { catalogueOf } from "./localisation.ts";
import {
  artistGraph,
  completeMagicRadioBatch,
  DEFAULT_DJ_SETTINGS,
  DJ_VARIETIES,
  djArtistTile,
  djFirstRadioSong,
  djVarietyCandidates,
  djVarietyMoodPools,
  magicDjFirstSong,
  magicVarietySession,
  magicArtistKey,
  magicRadioReadPlan,
  magicSignal,
  parseMagicSession,
  storedMagicSession,
  startDjQueue,
  startStreamedMagicQueue,
  ytTrackId,
  type DjMood,
  type DjSettings,
  type RankedRadioSong,
} from "./index.ts";

/** A graph where each artist's page lists the others as "Fans might also like", closest first. */
const graphOf = (pages: Record<string, string[]>) =>
  artistGraph({
    catalog: [],
    pages: Object.entries(pages).map(([name, similar]) => ({
      name,
      similar: similar.map((other) => ({ name: other, browseId: `UC${other}`, audience: null })),
    })),
    plays: [],
  });

/**
 * Picked is the selected artist. Near A and Near B are its direct neighbours,
 * Far A and Far B theirs (two hops out), Farther is three hops out and
 * Stranger isn't in the graph.
 */
const graph = graphOf({
  Picked: ["Near A", "Near B"],
  "Near A": ["Far A"],
  "Near B": ["Far B"],
  "Far A": ["Farther"],
});

let nextVideo = 0;

/** A ranked radio song by [artists], each call a new one. */
const songBy = (...artists: string[]): RankedRadioSong => {
  const videoId = `v${nextVideo++}`;
  return {
    trackId: ytTrackId(videoId),
    artists: artists.map(magicArtistKey),
    genre: null,
    style: null,
    source: "stream",
    song: {
      videoId,
      title: `Song ${videoId}`,
      artists,
      album: null,
      albumId: null,
      durationMs: 200_000,
      artworkUrl: null,
      explicit: false,
    },
    radio: { id: "artist:picked", position: 0 },
    score: 10,
  };
};

/** [count] songs by each of [artists], the artists taking turns. */
const songsBy = (count: number, ...artists: string[]): RankedRadioSong[] =>
  Array.from({ length: count }, () => artists.map((artist) => songBy(artist))).flat();

const session = (settings: Partial<DjSettings> = {}, picked: string[] = ["Picked"]) =>
  startDjQueue(
    picked.map((name) => djArtistTile(name)!),
    { id: "dj1", settings: { ...DEFAULT_DJ_SETTINGS, ...settings } },
  )!;

/** Eleven more artists, each a direct neighbour of Picked's, closest first. */
const others = Array.from({ length: 11 }, (_, i) => `Other ${i}`);
const wideGraph = graphOf({ Picked: others });

/**
 * Who the batch of 10 picked from [candidates] at [variety] credits, song by
 * song, in a session that has had [batches] already.
 */
const batchArtists = (
  variety: DjSettings["variety"],
  candidates: readonly RankedRadioSong[],
  over: Parameters<typeof djVarietyCandidates>[1] = graph,
  liked: readonly RankedRadioSong[] = [],
  batches = 0,
): string[] => {
  const started = { ...session({ variety }), batches };
  const pools = djVarietyCandidates(started, over, { seed: candidates, liked }, 10);
  return completeMagicRadioBatch(started, pools.seed, pools.liked).songs.map((song) =>
    song.song!.artists.join(" & "),
  );
};

const count = (artists: readonly string[], name: string): number =>
  artists.filter((artist) => artist === name).length;

describe("Artist variety in a DJ session", () => {
  test("each step holds one or two artists more than the one below (#2057)", () => {
    const candidates = songsBy(10, "Picked", ...others);
    const held = (variety: DjSettings["variety"], batches: number) =>
      new Set(batchArtists(variety, candidates, wideGraph, [], batches)).size;
    // The first batch, and every other one after, holds the step's most; the rest its least.
    assert.deepEqual(
      DJ_VARIETIES.map((variety) => [held(variety, 0), held(variety, 1)]),
      [
        [2, 2],
        [4, 3],
        [6, 5],
        [8, 7],
        [10, 9],
      ],
    );
  });

  test("Low holds the selected artist and the nearest other, every batch", () => {
    const candidates = songsBy(12, "Stranger", "Far A", "Picked", "Near A");
    for (const batches of [0, 1])
      assert.deepEqual(
        new Set(batchArtists("low", candidates, graph, [], batches)),
        new Set(["Picked", "Near A"]),
      );
  });

  test("a song counts by the closest artist it credits", () => {
    const artists = batchArtists(
      "low",
      [songBy("Stranger", "Picked"), ...songsBy(12, "Picked")],
      graph,
      [],
      1,
    );
    assert.equal(artists.length, 10);
    assert.equal(artists[0], "Stranger & Picked");
  });

  test("nearer artists come in first, whatever their songs' rank", () => {
    const artists = batchArtists(
      "close",
      songsBy(6, "Stranger", "Farther", "Far A", "Near A", "Picked", "Near B"),
    );
    assert.deepEqual(new Set(artists), new Set(["Picked", "Near A", "Near B", "Far A"]));
    // Each leads with their best song, in ranked order.
    assert.deepEqual(artists.slice(0, 4), ["Far A", "Near A", "Picked", "Near B"]);
  });

  test("an artist holds at most a batch's share of the step's least count", () => {
    const artists = batchArtists("close", [
      ...songsBy(12, "Picked"),
      ...songsBy(3, "Near A", "Near B", "Far A"),
    ]);
    assert.equal(artists.length, 10);
    // Ten songs over Close's three artists at least: three by the selected one at most (#2708).
    assert.equal(count(artists, "Picked"), 3);
    assert.equal(new Set(artists).size, 4);
  });

  test("a short batch fills from the other artists, nearest first", () => {
    const artists = batchArtists("low", [
      ...songsBy(8, "Stranger", "Far A"),
      ...songsBy(3, "Picked"),
      ...songsBy(2, "Near B"),
    ]);
    assert.equal(artists.length, 10);
    assert.equal(count(artists, "Picked"), 3);
    assert.equal(count(artists, "Near B"), 2);
    assert.equal(count(artists, "Far A"), 5);
  });

  test("a mood's matched songs' artists count towards the step in its unknown fill", () => {
    const started = session({ variety: "low" });
    const names = (songs: readonly RankedRadioSong[]) =>
      songs.map((song) => song.song!.artists.join(" & "));
    const matched = { seed: [songBy("Picked"), songBy("Near A")], liked: [] };
    const unknown = { seed: [songBy("Picked"), songBy("Near B"), songBy("Far A")], liked: [] };
    const unfilled = djVarietyMoodPools(started, graph, matched, unknown, 0);
    assert.deepEqual(names(unfilled.matched.seed), ["Picked", "Near A"]);
    assert.deepEqual(names(unfilled.unknown.seed), ["Picked"]);
    // Filled, the unknown pool takes the other artists behind, nearest first.
    const filled = djVarietyMoodPools(started, graph, matched, unknown, 10);
    assert.deepEqual(names(filled.unknown.seed), ["Picked", "Near B", "Far A"]);
  });

  test("with several moods, a song filled in from farther out still takes its mood's turn", () => {
    const started = session({ variety: "low", mood: ["energetic", "relaxing"] });
    const names = (songs: readonly RankedRadioSong[]) => songs.map((song) => song.song!.artists[0]);
    // Picked's and Near B's songs are relaxing; Far A's, past Low's two artists, are energetic.
    const relaxing = [songBy("Picked"), songBy("Near B")];
    const energetic = songsBy(6, "Far A");
    const fits = new Map<RankedRadioSong, readonly DjMood[]>([
      ...relaxing.map((song) => [song, ["relaxing"]] as const),
      ...energetic.map((song) => [song, ["energetic"]] as const),
    ]);
    const matched = {
      seed: [energetic[0]!, relaxing[0]!, energetic[1]!, relaxing[1]!, ...energetic.slice(2)],
      liked: [],
    };
    const none = { seed: [], liked: [] };
    assert.deepEqual(
      names(djVarietyMoodPools(started, graph, matched, none, 6, fits).matched.seed),
      ["Far A", "Picked", "Far A", "Near B", "Far A", "Far A"],
    );
    // One mood ranks as before: the step's artists first, then the fill.
    const one = session({ variety: "low", mood: ["relaxing"] });
    assert.deepEqual(names(djVarietyMoodPools(one, graph, matched, none, 6, fits).matched.seed), [
      "Picked",
      "Near B",
      "Far A",
      "Far A",
      "Far A",
      "Far A",
    ]);
  });

  test("a batch isn't left empty when the graph knows nobody", () => {
    for (const variety of DJ_VARIETIES) {
      for (const over of [null, graphOf({})]) {
        const artists = batchArtists(variety, songsBy(6, "Stranger", "Picked"), over);
        assert.equal(artists.length, 10, variety);
        assert.ok(artists.includes("Picked"), variety);
      }
    }
  });

  test("asked for no fill, it gives only the step's artists", () => {
    const candidates = songsBy(2, "Picked", "Near A", "Far A", "Stranger");
    const allowed = (variety: DjSettings["variety"]) =>
      djVarietyCandidates(session({ variety }), graph, { seed: candidates, liked: [] }).seed.map(
        (song) => song.song!.artists[0],
      );
    assert.deepEqual(allowed("low"), ["Picked", "Near A", "Picked", "Near A"]);
    assert.deepEqual(allowed("close"), [
      "Picked",
      "Near A",
      "Far A",
      "Stranger",
      "Picked",
      "Near A",
      "Far A",
      "Stranger",
    ]);
  });

  test("counts the artists learned radios bring too", () => {
    const liked = songsBy(6, "Stranger", "Near A");
    const artists = batchArtists("low", songsBy(12, "Picked"), graph, liked);
    assert.equal(artists.length, 10);
    assert.deepEqual(new Set(artists), new Set(["Picked", "Near A"]));
  });

  test("a short batch still comes out whole when a filled learned song repeats a seed one", () => {
    const seed = [...songsBy(4, "Picked"), ...songsBy(4, "Stranger")];
    // The learned radio brings one of the seed's songs again, and more by someone outside.
    const liked = [{ ...seed[5]! }, ...songsBy(3, "Stranger")];
    const artists = batchArtists("low", seed, null, liked, 1);
    assert.equal(artists.length, 10);
    assert.equal(count(artists, "Picked"), 4);
  });

  test("a fill ranks behind the step's artists", () => {
    const pools = djVarietyCandidates(
      session({ variety: "low" }),
      graph,
      {
        seed: [...songsBy(12, "Stranger"), ...songsBy(2, "Picked"), ...songsBy(2, "Near A")],
        liked: [],
      },
      10,
    );
    assert.deepEqual(
      pools.seed.slice(0, 5).map((song) => song.song!.artists[0]),
      ["Picked", "Near A", "Picked", "Near A", "Stranger"],
    );
  });

  test("every selected artist counts as picked", () => {
    const started = session({ variety: "low" }, ["Picked", "Stranger"]);
    const pools = djVarietyCandidates(
      started,
      graph,
      { seed: songsBy(6, "Stranger", "Picked", "Near A"), liked: [] },
      10,
    );
    assert.deepEqual(
      new Set(pools.seed.map((song) => song.song!.artists[0])),
      new Set(["Picked", "Stranger"]),
    );
  });

  test("the first batch covers selected artist tiles at every variety level", () => {
    for (const variety of DJ_VARIETIES) {
      const selected = ["A", "B", "C", "D"];
      const started = session({ variety }, selected);
      const candidates = [...songsBy(3, "A", "B", "C", "D"), ...songsBy(12, "A")];
      const pools = djVarietyCandidates(started, graphOf({}), { seed: candidates, liked: [] }, 10);
      const songs = completeMagicRadioBatch(started, pools.seed, pools.liked).songs;
      for (const artist of selected)
        assert.ok(
          songs.some((song) => song.song!.artists.includes(artist)),
          `${variety}: ${artist}`,
        );
    }
  });

  test("the first batch counts an already-playing Library artist and covers the remaining artists", () => {
    const started = {
      ...magicDjFirstSong(session({ variety: "low" }, ["A", "B", "C", "D"]), ["A"]),
      used: ["first-library-song"],
    };
    const candidates = [...songsBy(4, "B", "C", "D"), ...songsBy(12, "A")];
    const pools = djVarietyCandidates(started, null, { seed: candidates, liked: [] }, 9);
    const songs = completeMagicRadioBatch(started, pools.seed, pools.liked).songs;
    assert.equal(songs.length, 9);
    assert.deepEqual(
      songs.slice(0, 3).map((song) => song.song!.artists[0]),
      ["B", "C", "D"],
    );
    for (const artist of ["B", "C", "D"])
      assert.ok(
        songs.some((song) => song.song!.artists.includes(artist)),
        artist,
      );
  });

  test("the first batch counts an already-playing radio artist and covers the remaining artists", () => {
    const started = {
      ...magicDjFirstSong(session({ variety: "medium" }, ["A", "B", "C", "D"]), ["A"]),
      used: ["first-radio-song"],
    };
    const candidates = [
      ...songsBy(4, "B", "C", "D"),
      ...songsBy(12, "A"),
      ...songsBy(10, "Near A"),
    ];
    const pools = djVarietyCandidates(started, graph, { seed: candidates, liked: [] }, 9);
    const songs = completeMagicRadioBatch(started, pools.seed, pools.liked).songs;
    assert.equal(songs.length, 9);
    assert.deepEqual(
      songs.slice(0, 3).map((song) => song.song!.artists[0]),
      ["B", "C", "D"],
    );
    for (const artist of ["B", "C", "D"])
      assert.ok(
        songs.some((song) => song.song!.artists.includes(artist)),
        artist,
      );
  });

  test("coverage leaves the remaining places in each Artist variety's ranked pool", () => {
    const varietyGraph = graphOf({
      A: ["Near A1", "Near A2"],
      B: ["Near B1", "Near B2"],
      C: ["Near C1", "Near C2"],
      D: ["Near D1", "Near D2"],
      "Near A1": ["Far A1"],
      "Near A2": ["Far A2"],
      "Near B1": ["Far B1"],
      "Near B2": ["Far B2"],
      "Near C1": ["Far C1"],
      "Near C2": ["Far C2"],
      "Near D1": ["Far D1"],
      "Near D2": ["Far D2"],
    });
    for (const variety of DJ_VARIETIES) {
      const started = session({ variety }, ["A", "B", "C", "D"]);
      const candidates = [
        ...songsBy(2, "A", "B", "C", "D"),
        ...songsBy(
          4,
          "Near A1",
          "Near A2",
          "Near B1",
          "Near B2",
          "Near C1",
          "Near C2",
          "Near D1",
          "Near D2",
          "Far A1",
          "Far A2",
          "Far B1",
          "Far B2",
          "Far C1",
          "Far C2",
          "Far D1",
          "Far D2",
          "Stranger",
        ),
      ];
      const pools = djVarietyCandidates(started, varietyGraph, { seed: candidates, liked: [] }, 10);
      const songs = completeMagicRadioBatch(started, pools.seed, pools.liked).songs;
      const artists = songs.map((song) => song.song!.artists[0]!);
      for (const artist of ["A", "B", "C", "D"])
        assert.ok(artists.includes(artist), `${variety}: missing ${artist}`);
      assert.equal(songs.length, 10, variety);
      for (let index = 1; index < artists.length; index++)
        assert.notEqual(artists[index], artists[index - 1], variety);
      if (variety === "low")
        assert.ok(
          artists.every(
            (artist) => artist.startsWith("Near ") || ["A", "B", "C", "D"].includes(artist),
          ),
        );
      if (variety === "medium")
        assert.ok(artists.every((artist) => !artist.startsWith("Far") && artist !== "Stranger"));
      if (variety === "high") assert.equal(new Set(artists).size, artists.length);
    }
  });

  test("a selected artist without candidates is skipped", () => {
    const started = session({ variety: "low" }, ["A", "B", "Unavailable"]);
    const candidates = [...songsBy(5, "A"), ...songsBy(5, "B")];
    const pools = djVarietyCandidates(started, null, { seed: candidates, liked: [] }, 10);
    const songs = completeMagicRadioBatch(started, pools.seed, pools.liked).songs;
    assert.equal(songs.length, 10);
    assert.ok(songs.some((song) => song.song!.artists.includes("A")));
    assert.ok(songs.some((song) => song.song!.artists.includes("B")));
  });

  test("the first batch covers selected artists with Library-only songs", () => {
    const started = session({ variety: "low" }, ["A", "B"]);
    const candidates = ["A", "B"].flatMap((artist) =>
      songsBy(3, artist).map((song) => ({ ...song, song: null, source: "library" as const })),
    );
    const pools = djVarietyCandidates(started, null, { seed: candidates, liked: [] }, 10);
    const songs = completeMagicRadioBatch(started, pools.seed, pools.liked).songs;
    assert.ok(songs.some((song) => song.artists.includes(magicArtistKey("A"))));
    assert.ok(songs.some((song) => song.artists.includes(magicArtistKey("B"))));
  });

  test("leaves any other Magic Queue's candidates as they are", () => {
    const ordinary = startStreamedMagicQueue(songBy("Picked").song!, { id: "m1" }).session;
    const pools = { seed: songsBy(3, "Stranger", "Far A"), liked: songsBy(2, "Stranger") };
    assert.equal(djVarietyCandidates(ordinary, graph, pools, 10), pools);
  });
});

describe("New music in a DJ session", () => {
  test("Adjust's text is in both languages", () => {
    const pt = catalogueOf("pt-BR").dj;
    assert.equal(pt.adjust, "Ajustar");
    assert.equal(pt.artistVariety, "Variedade de artistas");
    assert.deepEqual(pt.varietySteps, {
      low: "Mesmos artistas",
      close: "Próximos",
      medium: "Equilibrado",
      wide: "Amplo",
      high: "Explorar",
    });
  });

  test("sets the New music share the session starts at", () => {
    assert.deepEqual(
      ([1, 3, 5] as const).map((newMusic) => session({ newMusic }).ytShare),
      [0.2, 0.6, 1],
    );
  });

  test("signals leave the selected New music share unchanged", () => {
    const streamed = songBy("Near A");
    for (const newMusic of [1, 3, 5] as const) {
      const started = session({ newMusic });
      for (const kind of ["skip", "removed", "favorite", "download"] as const) {
        assert.equal(magicSignal(started, { kind, song: streamed }).ytShare, started.ytShare);
      }
    }
  });

  test("the choices are saved with the session and read back after a restart", () => {
    const chosen = session({ variety: "high", newMusic: 1, faithfulness: 2 });
    const read = parseMagicSession(JSON.parse(JSON.stringify(chosen)))!;
    assert.deepEqual(read.dj, {
      ...DEFAULT_DJ_SETTINGS,
      variety: "high",
      newMusic: 1,
      faithfulness: 2,
    });
    assert.equal(read.ytShare, 0.2);
    const candidates = songsBy(12, "Stranger", "Picked", "Near A", "Far A");
    assert.deepEqual(
      djVarietyCandidates(read, graph, { seed: candidates, liked: [] }, 10),
      djVarietyCandidates(chosen, graph, { seed: candidates, liked: [] }, 10),
    );
  });

  test("several moods are saved with the session, and an older build's single mood reads as one", () => {
    const chosen = session({ mood: ["relaxing", "energetic"] });
    assert.deepEqual(parseMagicSession(JSON.parse(storedMagicSession(chosen)))!.dj!.mood, [
      "relaxing",
      "energetic",
    ]);
    // What an older build saved, and what it reads of a session saved now: its first mood.
    const older = JSON.parse(storedMagicSession(session({ mood: ["upbeat"] })));
    assert.equal(older.dj.mood, "upbeat");
    assert.equal(JSON.parse(storedMagicSession(chosen)).dj.mood, "relaxing");
    assert.deepEqual(parseMagicSession(older)!.dj!.mood, ["upbeat"]);
    assert.deepEqual(parseMagicSession(JSON.parse(JSON.stringify(chosen)))!.dj!.mood, [
      "relaxing",
      "energetic",
    ]);
  });
});

describe("the first song of a DJ queue from a radio", () => {
  /** [song]'s YT Music song, as a radio page lists it. */
  const page = (...songs: RankedRadioSong[]) => songs.map((song) => song.song!);
  const noProfile = () => null;

  test("takes the first song the batch could take", () => {
    const [first, second] = page(songBy("Picked"), songBy("Picked"));
    assert.equal(
      djFirstRadioSong(session(), "artist:picked", [first!, second!], { profileOf: noProfile }),
      first,
    );
  });

  test("skips a video, a disliked song, a used song and a learned recording", () => {
    const [video, disliked, used, learned, kept] = page(
      songBy("Picked"),
      songBy("Picked"),
      songBy("Picked"),
      songBy("Picked"),
      songBy("Picked"),
    );
    const started = {
      ...session(),
      used: [ytTrackId(used!.videoId)],
      likedRadios: [
        {
          id: "song:learned",
          title: learned!.title,
          artists: learned!.artists,
          durationMs: learned!.durationMs,
        },
      ],
    };
    assert.equal(
      djFirstRadioSong(
        started,
        "artist:picked",
        [{ ...video!, video: true }, disliked!, used!, learned!, kept!],
        { profileOf: noProfile, disliked: new Set([ytTrackId(disliked!.videoId)]) },
      ),
      kept,
    );
  });

  test("keeps to Artist variety: Low takes only a selected artist's song", () => {
    const [near, picked] = page(songBy("Near A"), songBy("Picked"));
    assert.equal(
      djFirstRadioSong(session({ variety: "low" }), "artist:picked", [near!, picked!], {
        profileOf: noProfile,
        graph,
      }),
      picked,
    );
    assert.equal(
      djFirstRadioSong(session({ variety: "medium" }), "artist:picked", [near!, picked!], {
        profileOf: noProfile,
        graph,
      }),
      near,
    );
  });

  test("with no song in reach, takes the nearest, as the batch fills", () => {
    const [far, stranger, near] = page(songBy("Far A"), songBy("Stranger"), songBy("Near A"));
    assert.equal(
      djFirstRadioSong(session({ variety: "low" }), "artist:picked", [stranger!, far!, near!], {
        profileOf: noProfile,
        graph,
      }),
      near,
    );
  });

  test("gives none when the page has no song the batch could take", () => {
    const [video] = page(songBy("Picked"));
    assert.equal(
      djFirstRadioSong(session(), "artist:picked", [{ ...video!, video: true }], {
        profileOf: noProfile,
      }),
      null,
    );
  });
});

describe("a Magic Queue that isn't DJ's keeps to Discover's Artist variety (#1753)", () => {
  const candidates = songsBy(2, "Picked", ...others);
  const { dj: _dj, ...plain } = session();
  const allowed = (from: Parameters<typeof magicVarietySession>[0], faithfulness: 1 | 3 | 5) =>
    djVarietyCandidates(magicVarietySession(from, { faithfulness, popularity: 3 }), wideGraph, {
      seed: candidates,
      liked: [],
    }).seed.map((song) => song.song!.artists[0]);

  test("its slider's step sets how many artists a batch holds", () => {
    assert.deepEqual(allowed(plain, 1), ["Picked", "Other 0", "Picked", "Other 0"]);
    assert.equal(new Set(allowed(plain, 3)).size, 6);
    assert.equal(new Set(allowed(plain, 5)).size, 10);
  });

  test("a DJ session keeps its own Artist variety", () => {
    assert.equal(new Set(allowed(session({ variety: "low" }), 5)).size, 2);
  });
});

describe("an artist's share of a batch with Library files (#2708)", () => {
  const { dj: _dj, ...plain } = session();
  const picked = magicArtistKey("Picked");
  const files = (count: number, artist: string): RankedRadioSong[] =>
    songsBy(count, artist).map((song) => ({ ...song, song: null, source: "library" as const }));

  /** Four batches of a Magic Queue at [step], each song's artist and source. */
  const batches = (
    step: 1 | 3 | 5,
    ytShare: number,
    candidates: readonly RankedRadioSong[],
  ): RankedRadioSong[][] => {
    let current = { ...plain, ytShare };
    return Array.from({ length: 4 }, () => {
      const pools = djVarietyCandidates(
        magicVarietySession(current, { faithfulness: step, popularity: 3 }),
        wideGraph,
        { seed: candidates, liked: [] },
        10,
      );
      const batch = completeMagicRadioBatch(current, pools.seed, pools.liked);
      current = { ...batch.session, ytShare };
      return [...batch.songs];
    });
  };
  const byPicked = (songs: readonly RankedRadioSong[]) =>
    songs.filter((song) => song.artists.includes(picked)).length;
  const fromLibrary = (songs: readonly RankedRadioSong[]) =>
    songs.filter((song) => song.source === "library").length;
  const streams = () => songsBy(8, "Picked", ...others);

  for (const ytShare of [0, 0.4, 0.6, 0.8, 1])
    test(`Wander plays the seed artist at most once a batch with New music at ${ytShare * 100}%`, () => {
      for (const songs of batches(5, ytShare, [...files(30, "Picked"), ...streams()])) {
        assert.equal(songs.length, 10);
        assert.ok(byPicked(songs) <= 1, `${byPicked(songs)} by the seed artist`);
        assert.ok(new Set(songs.map((song) => song.artists[0])).size >= 9);
      }
    });

  test("Balanced plays the seed artist at most twice a batch", () => {
    for (const songs of batches(3, 0.6, [...files(30, "Picked"), ...streams()])) {
      assert.equal(songs.length, 10);
      assert.ok(byPicked(songs) <= 2);
    }
  });

  test("other artists' files keep the familiar places, however far down they rank", () => {
    const candidates = [
      ...files(30, "Picked"),
      ...streams(),
      ...["Other 7", "Other 8", "Other 9", "Other 10"].flatMap((artist) => files(6, artist)),
    ];
    for (const songs of batches(5, 0.6, candidates)) {
      assert.equal(fromLibrary(songs), 4);
      assert.ok(byPicked(songs) <= 1);
    }
  });

  test("the seed artist goes past the limit when nothing else can play", () => {
    const [first] = batches(5, 0.6, [...files(30, "Picked"), ...songsBy(1, "Other 0")]);
    assert.equal(first!.length, 10);
    assert.equal(byPicked(first!), 9);
  });

  /** One later batch at Wander from [seed] and [liked], filled from [fallback]. */
  const wander = (
    ytShare: number,
    seed: readonly RankedRadioSong[],
    liked: readonly RankedRadioSong[] = [],
    fallback: readonly RankedRadioSong[] = [],
    faithful = false,
  ) => {
    const current = { ...plain, ytShare, batches: 1, ...(faithful ? { faithful: true } : {}) };
    const varied = magicVarietySession(current, { faithfulness: 5, popularity: 3 });
    const pools = djVarietyCandidates(varied, wideGraph, { seed, liked }, 10);
    return completeMagicRadioBatch(current, pools.seed, pools.liked, () => ({
      seed: fallback,
      liked: [],
    })).songs;
  };
  const byOthers = (count: number) => songsBy(count, ...others);

  test("liked radios' other artists come before the seed artist goes past the limit", () => {
    const seed = [...songsBy(20, "Picked"), ...files(20, "Picked")];
    const songs = wander(0.6, seed, byOthers(5));
    assert.equal(songs.length, 10);
    assert.ok(byPicked(songs) <= 1);
  });

  for (const ytShare of [0.4, 0.6, 0.8, 1])
    test(`other artists' files come before it too with New music at ${ytShare * 100}%`, () => {
      const owned = others.flatMap((artist) => files(5, artist));
      const songs = wander(ytShare, [...songsBy(30, "Picked"), ...owned]);
      assert.equal(songs.length, 10);
      assert.ok(byPicked(songs) <= 1);
    });

  test("a mood's unknown songs come before it too", () => {
    const songs = wander(0.6, songsBy(20, "Picked"), [], byOthers(5));
    assert.equal(songs.length, 10);
    assert.ok(byPicked(songs) <= 1);
  });

  test("a faithful session's fallback keeps the limit", () => {
    const fallback = [...songsBy(10, "Picked"), ...byOthers(5)];
    const songs = wander(0.6, songsBy(1, "Picked"), [], fallback, true);
    assert.equal(songs.length, 10);
    assert.equal(byPicked(songs), 1);
  });

  test("it keeps it with no song by the seed artist in the session's own ranking", () => {
    const fallback = [...songsBy(10, "Picked"), ...byOthers(5)];
    const songs = wander(0.6, songsBy(1, "Other 0"), [], fallback, true);
    assert.equal(songs.length, 10);
    assert.ok(byPicked(songs) <= 1);
  });

  test("a radio with enough artists isn't read on for the limit's sake", () => {
    const candidates = [...songsBy(20, "Picked"), ...songsBy(1, ...others)];
    for (const batches of [0, 1]) {
      const current = { ...plain, batches };
      const varied = magicVarietySession(current, { faithfulness: 5, popularity: 3 });
      const pools = djVarietyCandidates(varied, wideGraph, { seed: candidates, liked: [] });
      assert.equal(magicRadioReadPlan(current, pools.seed, pools.liked, false).seedLow, false);
    }
  });

  test("a radio whose other artists can't fill a batch is read on, however many they are", () => {
    // Close wants three artists: three songs by the selected one and one by each other are five.
    const varied = magicVarietySession(
      { ...plain, batches: 1 },
      { faithfulness: 2, popularity: 3 },
    );
    const candidates = [...songsBy(20, "Picked"), ...songsBy(1, "Other 0", "Other 1")];
    const pools = djVarietyCandidates(varied, wideGraph, { seed: candidates, liked: [] });
    assert.equal(magicRadioReadPlan(plain, pools.seed, pools.liked, false).seedLow, true);
  });

  test("a radio with only the seed artist's songs to spare is read on", () => {
    const varied = magicVarietySession(plain, { faithfulness: 5, popularity: 3 });
    const low = (candidates: readonly RankedRadioSong[]) => {
      const pools = djVarietyCandidates(varied, wideGraph, { seed: candidates, liked: [] });
      return magicRadioReadPlan(plain, pools.seed, pools.liked, false).seedLow;
    };
    assert.equal(low([...songsBy(20, "Picked"), ...songsBy(2, "Other 0")]), true);
    assert.equal(low(streams()), false);
  });

  test("Same artists keeps the seed artist's files unlimited", () => {
    const [first] = batches(1, 0, [...files(30, "Picked"), ...streams()]);
    assert.equal(byPicked(first!), 10);
  });
});
