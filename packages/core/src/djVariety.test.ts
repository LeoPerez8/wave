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

/** Who the batch of 10 picked from [candidates] at [variety] credits, song by song. */
const batchArtists = (
  variety: DjSettings["variety"],
  candidates: readonly RankedRadioSong[],
  over: Parameters<typeof djVarietyCandidates>[1] = graph,
  liked: readonly RankedRadioSong[] = [],
): string[] => {
  const started = session({ variety });
  const pools = djVarietyCandidates(started, over, { seed: candidates, liked }, 10);
  return completeMagicRadioBatch(started, pools.seed, pools.liked).songs.map((song) =>
    song.song!.artists.join(" & "),
  );
};

const count = (artists: readonly string[], name: string): number =>
  artists.filter((artist) => artist === name).length;

describe("Artist variety in a DJ session", () => {
  test("offers Low, Medium and High, in that order", () => {
    assert.deepEqual(DJ_VARIETIES, ["low", "close", "medium", "wide", "high"]);
  });

  test("Low keeps a batch to the selected artists", () => {
    const artists = batchArtists("low", songsBy(12, "Picked", "Near A", "Far A", "Stranger"));
    assert.equal(artists.length, 10);
    assert.deepEqual(new Set(artists), new Set(["Picked"]));
  });

  test("Low counts a song the selected artist shares with someone else", () => {
    const artists = batchArtists("low", [songBy("Stranger", "Picked"), ...songsBy(12, "Picked")]);
    assert.equal(artists[0], "Stranger & Picked");
  });

  test("Low fills a short batch from the direct neighbours only", () => {
    const artists = batchArtists("low", [
      ...songsBy(8, "Stranger", "Far A", "Near A", "Near B"),
      ...songsBy(3, "Picked"),
    ]);
    assert.equal(artists.length, 10);
    assert.equal(count(artists, "Picked"), 3);
    assert.equal(count(artists, "Near A") + count(artists, "Near B"), 7);
  });

  test("Medium adds the direct neighbours", () => {
    const artists = batchArtists(
      "medium",
      songsBy(6, "Stranger", "Far A", "Near A", "Picked", "Near B"),
    );
    assert.equal(artists.length, 10);
    assert.deepEqual(new Set(artists), new Set(["Picked", "Near A", "Near B"]));
    // Ranked ahead of Picked's songs, a neighbour's are not a fill: they're in at once.
    assert.equal(artists[0], "Near A");
  });

  test("Close reaches some direct neighbours, fewer than Medium", () => {
    const candidates = songsBy(12, "Picked", "Near A", "Far A");
    const neighbours = (variety: DjSettings["variety"]) =>
      count(batchArtists(variety, candidates), "Near A");
    assert.equal(neighbours("low"), 0);
    assert.equal(neighbours("close"), 3);
    assert.equal(neighbours("medium"), 5);
  });

  test("Wide reaches some artists two hops out, fewer than High", () => {
    const far = Array.from({ length: 10 }, (_, i) => `Far ${i}`);
    const wideGraph = graphOf({ Picked: ["Near A"], "Near A": far });
    const candidates = far.flatMap((artist) => [
      songBy("Picked"),
      songBy("Near A"),
      songBy(artist),
    ]);
    const twoHops = (variety: DjSettings["variety"]) =>
      batchArtists(variety, candidates, wideGraph).filter((artist) => far.includes(artist)).length;
    assert.equal(twoHops("medium"), 0);
    assert.equal(twoHops("wide"), 3);
    assert.equal(twoHops("high"), 8);
  });

  test("Close and Wide fill a short batch from the rest of the next hop first", () => {
    const artists = batchArtists("close", [
      ...songsBy(2, "Picked"),
      ...songsBy(4, "Far A", "Far B"),
      ...songsBy(6, "Near A"),
    ]);
    assert.equal(artists.length, 10);
    assert.equal(count(artists, "Near A"), 6);
  });

  test("Medium fills a short batch from two hops out before anyone else", () => {
    const artists = batchArtists("medium", [
      ...songsBy(4, "Stranger", "Farther"),
      ...songsBy(4, "Far B"),
      ...songsBy(3, "Picked", "Near A"),
    ]);
    assert.equal(artists.length, 10);
    assert.equal(count(artists, "Far B"), 4);
    assert.equal(count(artists, "Stranger") + count(artists, "Farther"), 0);
  });

  test("High allows the two-hop neighbourhood, an artist at most once per batch", () => {
    const candidates = [
      ...songsBy(3, "Picked", "Near A", "Near B", "Far A", "Far B", "Farther", "Stranger"),
      // More artists two hops out, so ten different ones are allowed.
      ...["Far C", "Far D", "Far E", "Far F", "Far G", "Far H"].map((name) => songBy(name)),
    ];
    const wide = graphOf({
      Picked: ["Near A", "Near B"],
      "Near A": ["Far A", "Far C", "Far D", "Far E"],
      "Near B": ["Far B", "Far F", "Far G", "Far H"],
      "Far A": ["Farther"],
    });
    const artists = batchArtists("high", candidates, wide);
    assert.equal(artists.length, 10);
    assert.equal(new Set(artists).size, 10);
    assert.equal(count(artists, "Farther") + count(artists, "Stranger"), 0);
    assert.ok(artists.includes("Far A") && artists.includes("Far B"));
  });

  test("High counts every artist a song credits", () => {
    const pools = djVarietyCandidates(session({ variety: "high" }), graph, {
      seed: [
        songBy("Picked", "Near A"),
        songBy("Near A"),
        songBy("Picked"),
        ...songsBy(2, "Near B", "Far A"),
      ],
      liked: [],
    });
    assert.deepEqual(
      pools.seed.map((song) => song.song!.artists.join(" & ")),
      ["Picked & Near A", "Near B", "Far A"],
    );
  });

  test("High fills a short batch with other artists once before repeating anyone", () => {
    const strangers = ["S1", "S2", "S3", "S4", "S5", "S6"];
    const artists = batchArtists("high", [
      ...songsBy(4, "Picked", "Near A"),
      ...strangers.flatMap((name) => songsBy(2, name)),
    ]);
    assert.equal(artists.length, 10);
    assert.equal(new Set(artists).size, 8);
    for (const name of strangers) assert.equal(count(artists, name), 1, name);
    // Nobody else is left, so the closest artist repeats.
    assert.equal(count(artists, "Picked"), 3);
  });

  test("High credits no artist of a mood's matched songs again in its unknown fill", () => {
    const started = session({ variety: "high" });
    const names = (songs: readonly RankedRadioSong[]) =>
      songs.map((song) => song.song!.artists.join(" & "));
    const matched = { seed: [songBy("Picked"), songBy("Near A")], liked: [] };
    const unknown = { seed: [songBy("Picked"), songBy("Near B"), songBy("Far A")], liked: [] };
    const unfilled = djVarietyMoodPools(started, graph, matched, unknown, 0);
    assert.deepEqual(names(unfilled.matched.seed), ["Picked", "Near A"]);
    assert.deepEqual(names(unfilled.unknown.seed), ["Near B", "Far A"]);
    // Filled, the unknown pool repeats a matched song's artist only once nobody else is left.
    const filled = djVarietyMoodPools(started, graph, matched, unknown, 10);
    assert.deepEqual(names(filled.unknown.seed), ["Near B", "Far A", "Picked"]);
  });

  test("with several moods, a song filled in from farther out still takes its mood's turn", () => {
    const started = session({ variety: "low", mood: ["energetic", "relaxing"] });
    const names = (songs: readonly RankedRadioSong[]) => songs.map((song) => song.song!.artists[0]);
    // The picked artist's songs are relaxing; Near A's, outside Low's reach, are energetic.
    const relaxing = songsBy(2, "Picked");
    const energetic = songsBy(6, "Near A");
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
      ["Near A", "Picked", "Near A", "Picked", "Near A", "Near A"],
    );
    // One mood ranks as before: the reach first, then the fill.
    const one = session({ variety: "low", mood: ["relaxing"] });
    assert.deepEqual(names(djVarietyMoodPools(one, graph, matched, none, 6, fits).matched.seed), [
      "Picked",
      "Picked",
      "Near A",
      "Near A",
      "Near A",
      "Near A",
    ]);
  });

  test("a batch isn't left empty when the graph knows nobody", () => {
    for (const variety of DJ_VARIETIES) {
      for (const over of [null, graphOf({})]) {
        const artists = batchArtists(variety, songsBy(6, "Stranger", "Picked"), over);
        assert.equal(artists.length, 10, variety);
        assert.equal(count(artists, "Picked"), 6, variety);
      }
    }
  });

  test("asked for no fill, it gives only what the step allows", () => {
    const candidates = songsBy(2, "Picked", "Near A", "Far A", "Stranger");
    const allowed = (variety: DjSettings["variety"]) =>
      djVarietyCandidates(session({ variety }), graph, { seed: candidates, liked: [] }).seed.map(
        (song) => song.song!.artists[0],
      );
    assert.deepEqual(allowed("low"), ["Picked", "Picked"]);
    assert.deepEqual(allowed("medium"), ["Picked", "Near A", "Picked", "Near A"]);
    assert.deepEqual(allowed("high"), ["Picked", "Near A", "Far A"]);
  });

  test("limits the songs learned radios bring too", () => {
    const liked = songsBy(6, "Stranger", "Near A");
    const artists = batchArtists("low", songsBy(12, "Picked"), graph, liked);
    assert.equal(artists.length, 10);
    assert.deepEqual(new Set(artists), new Set(["Picked"]));
    // High holds an artist once across both pools.
    const once = djVarietyCandidates(session({ variety: "high" }), graph, {
      seed: songsBy(1, "Picked", "Near A"),
      liked,
    });
    assert.deepEqual(once.liked, []);
  });

  test("a short batch still comes out whole when a filled learned song repeats a seed one", () => {
    const seed = [...songsBy(4, "Picked"), ...songsBy(4, "Stranger")];
    // The learned radio brings one of the seed's songs again, and more by someone outside.
    const liked = [{ ...seed[5]! }, ...songsBy(3, "Stranger")];
    const artists = batchArtists("low", seed, null, liked);
    assert.equal(artists.length, 10);
    assert.equal(count(artists, "Picked"), 4);
  });

  test("a fill ranks behind the songs the step allows", () => {
    const pools = djVarietyCandidates(
      session({ variety: "low" }),
      graph,
      { seed: [...songsBy(12, "Stranger"), ...songsBy(2, "Picked")], liked: [] },
      10,
    );
    assert.deepEqual(
      pools.seed.slice(0, 3).map((song) => song.song!.artists[0]),
      ["Picked", "Picked", "Stranger"],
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
  const candidates = songsBy(2, "Picked", "Near A", "Far A", "Stranger");
  const { dj: _dj, ...plain } = session();
  const allowed = (from: Parameters<typeof magicVarietySession>[0], faithfulness: 1 | 3 | 5) =>
    djVarietyCandidates(magicVarietySession(from, { faithfulness, popularity: 3 }), graph, {
      seed: candidates,
      liked: [],
    }).seed.map((song) => song.song!.artists[0]);

  test("its slider's step sets how far a batch may reach", () => {
    assert.deepEqual(allowed(plain, 1), ["Picked", "Picked"]);
    assert.deepEqual(allowed(plain, 3), ["Picked", "Near A", "Picked", "Near A"]);
    assert.deepEqual(allowed(plain, 5), ["Picked", "Near A", "Far A"]);
  });

  test("a DJ session keeps its own Artist variety", () => {
    assert.deepEqual(allowed(session({ variety: "low" }), 5), ["Picked", "Picked"]);
  });
});
