import assert from "node:assert/strict";
import { test } from "node:test";
import {
  rankRadioSongs,
  magicSessionTaste,
  magicSessionDisliked,
  type MagicTasteAccount,
  magicRadioPagesSteps,
  finishSteps,
  startMagicQueue,
  magicSignal,
  parseMagicSession,
  radioRankingBatch,
  magicArtistKey,
  magicYtSong,
  artistGraph,
  completeMagicRadioBatch,
  type YtAlbumSong,
} from "./index.ts";

const song = (videoId: string, artist = videoId): YtAlbumSong => ({
  videoId,
  title: videoId,
  artists: [artist],
  album: null,
  albumId: null,
  durationMs: 180000,
  artworkUrl: null,
  explicit: false,
});
test("Magic Queue can rank a release by a radio artist without adding unrelated or repeated videos", () => {
  const single = song("single", "Singer");
  const known = song("known", "Singer");
  const unrelated = song("other", "Other");
  const radio = [known];
  const bySeed = song("fresh", "SEED");
  const seed = { id: "seed", title: "seed", artists: ["Seed"], durationMs: null };
  const read = [{ seed, page: { songs: radio, continuation: null } }];
  const releases = [single, known, unrelated, bySeed];
  const allowedRadios = finishSteps(magicRadioPagesSteps(read, releases, () => true));
  assert.deepEqual(allowedRadios[0]?.audio, [known, single, bySeed]);
  assert.deepEqual(
    finishSteps(magicRadioPagesSteps(read, releases, (_, artists) => !artists.includes("SEED")))[0]
      ?.audio,
    [known, single],
  );
  assert.deepEqual(finishSteps(magicRadioPagesSteps(read, [], () => true))[0]?.audio, [known]);
  const pages = allowedRadios.map(({ id, artists, audio }) => ({ id, artists, songs: audio }));
  const picks = rankRadioSongs(seed, { pages }, { exclude: new Set(["yt:known"]) });
  assert.deepEqual(
    picks.map(({ trackId }) => trackId),
    ["yt:single", "yt:fresh"],
  );
  assert.deepEqual(radio, [known]);
});

test("Other orbits puts strong guest matches first without importing the listener's favorites", () => {
  const guest: MagicTasteAccount = {
    accountId: "guest",
    name: "Guest",
    summary: {
      at: 1,
      orbit: [],
      taste: {
        songs: [
          ["yt:top", 10],
          ["yt:half", 5],
          ["yt:weak", 1],
        ],
        artists: [],
        genres: [],
      },
      disliked: ["yt:guest-dislike"],
    },
  };
  const own = {
    at: 1,
    songs: new Map([["yt:owner", 100]]),
    artists: new Map(),
    genres: new Map(),
  };
  const session = { tasteMembers: [guest] };
  const ids = ["owner", "weak", "guest-dislike", "own-dislike", "top", "half"];
  const sources = {
    pages: [{ id: "radio", artists: [], songs: ids.map((id) => song(id)) }],
    taste: magicSessionTaste(session, own, () => undefined),
    disliked: magicSessionDisliked(session, new Set(["yt:own-dislike"]), () => undefined),
  };
  const seed = { artists: [] };
  assert.equal(rankRadioSongs(seed, sources)[0]?.trackId, "yt:owner");
  assert.deepEqual(
    rankRadioSongs(seed, sources, { preferOrbitMatches: true }).map((s) => s.trackId),
    ["yt:top", "yt:half", "yt:owner", "yt:weak"],
  );
});

test("a music video in the radio cannot return as audio through a release missing the video flag", () => {
  const release = song("video", "Singer");
  const video = { ...release, video: true };
  const seed = { id: "seed", artists: ["Singer"] };
  const read = [{ seed, page: { songs: [video] } }];
  const [radio] = finishSteps(magicRadioPagesSteps(read, [release], () => true));
  assert.deepEqual(radio?.songs, [video]);
  assert.deepEqual(radio?.audio, []);
});

const page = {
  id: "song:seed",
  artists: ["Seed"],
  songs: [song("first"), song("second"), song("third")],
};
test("radio order leads and every result keeps its radio and position", () => {
  const ranked = rankRadioSongs({ artists: ["Seed"] }, { pages: [page] });
  assert.deepEqual(
    ranked.map(({ trackId }) => trackId),
    ["yt:first", "yt:second", "yt:third"],
  );
  assert.deepEqual(ranked[0]?.radio, { id: "song:seed", position: 0 });
  assert.ok(ranked[0]!.score > ranked[1]!.score);
});
test("unknown genres stay at every step; known incompatible genres get the selected penalty", () => {
  const seed = { artists: ["Seed"], profile: new Map([["reggae", 1]]) };
  const sources = {
    pages: [page],
    profileOf: (name: string) => (name === "first" ? new Map([["metal", 1]]) : null),
  };
  for (const faithfulness of [1, 2, 3, 4, 5] as const) {
    const ranked = rankRadioSongs(seed, sources, { faithfulness });
    assert.ok(ranked.some(({ trackId }) => trackId === "yt:second"));
    assert.equal(
      ranked.some(({ trackId }) => trackId === "yt:first"),
      faithfulness !== 1,
    );
  }
  const score = (faithfulness: 2 | 3 | 4 | 5) =>
    rankRadioSongs(seed, sources, { faithfulness }).find((s) => s.trackId === "yt:first")!.score;
  assert.ok(score(2) < score(3));
  assert.ok(score(3) < score(4));
  assert.equal(score(5), 10);
});

test("a faithful batch leaves out incompatible Library songs and fills only the shortfall at Close", () => {
  const profile = new Map([["reggae", 1]]);
  const make = (trackId: string, genre: string | null): import("./index.ts").MagicSong => ({
    trackId,
    artists: [magicArtistKey(trackId)],
    genre,
    style: null,
  });
  const session = startMagicQueue(
    { kind: "track", id: "seed", title: "Seed" },
    [make("seed", "reggae")],
    { id: "faithful", random: () => 0, faithful: true },
  )!.session;
  const sources = {
    pages: [],
    library: [make("same", "reggae"), make("unknown", null), make("metal", "metal")],
  };
  const faithful = rankRadioSongs({ artists: ["Seed"], profile }, sources, {
    faithfulness: 1,
    libraryFallback: true,
  });
  const close = rankRadioSongs({ artists: ["Seed"], profile }, sources, {
    faithfulness: 2,
    libraryFallback: true,
  });
  assert.deepEqual(
    faithful.map((candidate) => [candidate.trackId, candidate.outOfGenre === true]),
    [
      ["same", false],
      ["unknown", false],
      ["metal", true],
    ],
  );
  assert.deepEqual(completeMagicRadioBatch(session, faithful, []).trackIds, ["same", "unknown"]);
  const batch = completeMagicRadioBatch(session, faithful, [], () => ({ seed: close, liked: [] }));
  assert.deepEqual(batch.trackIds, ["same", "unknown", "metal"]);
  assert.deepEqual(
    batch.songs.map((song) => song.trackId),
    ["same", "unknown", "metal"],
  );
  assert.equal(batch.session.faithful, true);
});

test("a full faithful batch never ranks its Close fallback", () => {
  const make = (trackId: string): import("./index.ts").MagicSong => ({
    trackId,
    artists: [magicArtistKey(trackId)],
    genre: "reggae",
    style: null,
  });
  const session = startMagicQueue({ kind: "track", id: "seed", title: "Seed" }, [make("seed")], {
    id: "full",
    random: () => 0,
    faithful: true,
  })!.session;
  const faithful = rankRadioSongs(
    { artists: ["Seed"], profile: new Map([["reggae", 1]]) },
    {
      pages: [],
      library: Array.from({ length: 12 }, (_, n) => make(`song-${n}`)),
    },
    { faithfulness: 1, libraryFallback: true },
  );
  let ranked = 0;
  const batch = completeMagicRadioBatch(session, faithful, [], () => {
    ranked++;
    return { seed: [], liked: [] };
  });
  assert.ok(batch.trackIds.length >= 9);
  assert.equal(ranked, 0);
});
const librarySong = (trackId: string, artist: string) => ({
  trackId,
  artists: [magicArtistKey(artist)],
  genre: null,
  style: null,
});
test("faithfulness weights incompatible Library tags in radios and additions, marking them up to Balanced", () => {
  const local = { ...librarySong("1", "Seed"), genre: "metal" };
  const added = { ...local, trackId: "2" };
  const unknown = librarySong("3", "Seed");
  const sources = {
    pages: [page],
    library: [local, added, unknown],
    inLibrary: (s: YtAlbumSong) => (s.videoId === "first" ? local : null),
  };
  const scores = [1, 2, 3, 4, 5].map((faithfulness) => {
    const ranked = rankRadioSongs(
      { artists: ["Seed"], profile: new Map([["reggae", 1]]) },
      sources,
      { faithfulness: faithfulness as 1 | 2 | 3 | 4 | 5 },
    );
    assert.equal(ranked.find((s) => s.trackId === "3")?.score, 5);
    assert.deepEqual(
      ranked.flatMap((s) => (s.outOfGenre ? [s.trackId] : [])),
      faithfulness <= 3 ? ["1", "2"] : [],
    );
    return ["1", "2"].map((id) => ranked.find((s) => s.trackId === id)?.score);
  });
  assert.deepEqual(scores, [
    [2, -3],
    [2, -3],
    [5, 0],
    [8, 3],
    [10, 5],
  ]);
});
test("Library songs join from the radio, seed artists or graph neighbours regardless of genre", () => {
  const radio = librarySong("1", "Unrelated");
  const neighbour = librarySong("2", "Neighbour");
  const seedSong = librarySong("3", "Seed");
  const unrelated = librarySong("4", "Elsewhere");
  const graph = artistGraph({
    catalog: [],
    plays: [],
    pages: [{ name: "Seed", similar: [{ name: "Neighbour", browseId: "n", audience: null }] }],
  });
  const ranked = rankRadioSongs(
    { artists: ["Seed"], profile: new Map([["reggae", 1]]) },
    {
      pages: [page],
      graph,
      library: [radio, neighbour, seedSong, unrelated],
      inLibrary: (s) => (s.videoId === "first" ? radio : null),
      profileOf: () => new Map([["metal", 1]]),
    },
    { faithfulness: 1 },
  );
  assert.deepEqual(ranked.map((s) => s.trackId).toSorted(), ["1", "2", "3"]);
  assert.equal(ranked.find((s) => s.trackId === "1")?.source, "library");
});
test("skips lower the artist's next song; positive signals and taste reorder radio songs", () => {
  const sources = { pages: [{ ...page, songs: [song("first", "A"), song("second", "B")] }] };
  const skipped = {
    kind: "skip" as const,
    song: { ...magicYtSong({ trackId: "yt:earlier", artists: ["A"] }, () => null) },
  };
  assert.equal(
    rankRadioSongs({ artists: ["Seed"] }, { ...sources, signals: [skipped] })[0]?.trackId,
    "yt:second",
  );
  for (const kind of ["favorite", "download", "playedThrough", "added"] as const) {
    const positive = {
      kind,
      song: magicYtSong({ trackId: "yt:second", artists: ["B"] }, () => null),
    };
    assert.equal(
      rankRadioSongs({ artists: ["Seed"] }, { ...sources, signals: [positive] })[0]?.trackId,
      "yt:second",
    );
  }
  const taste = {
    at: 0,
    songs: new Map([["yt:second", 100]]),
    artists: new Map(),
    genres: new Map(),
  };
  assert.equal(
    rankRadioSongs({ artists: ["Seed"] }, { ...sources, taste })[0]?.trackId,
    "yt:second",
  );
});
test("played and removed songs stay out, including their Library identities, and duplicates keep the best radio position", () => {
  const local = magicYtSong({ trackId: "1", artists: ["first"] }, () => null);
  const ranked = rankRadioSongs(
    { artists: ["Seed"] },
    {
      pages: [page, { ...page, id: "other", songs: [song("second"), song("first")] }],
      inLibrary: (s) => (s.videoId === "first" ? local : null),
      signals: [
        {
          kind: "removed",
          song: magicYtSong({ trackId: "yt:third", artists: ["third"] }, () => null),
        },
      ],
    },
    { exclude: new Set(["yt:first"]) },
  );
  assert.deepEqual(
    ranked.map((s) => s.trackId),
    ["yt:second"],
  );
  assert.deepEqual(ranked[0]?.radio, { id: "other", position: 0 });
});
test("a batch preserves radio rank within New music's share and fills a short pool", () => {
  const library = Array.from({ length: 10 }, (_, i) =>
    magicYtSong({ trackId: String(i), artists: ["Seed"] }, () => null),
  );
  const ranked = rankRadioSongs(
    { artists: ["Seed"] },
    { pages: [{ ...page, songs: Array.from({ length: 12 }, (_, i) => song(`v${i}`)) }], library },
  );
  const batch = radioRankingBatch(ranked, { size: 9, newMusicShare: 0.6 });
  assert.equal(batch.length, 9);
  assert.equal(batch.filter((s) => s.source === "stream").length, 5);
  assert.deepEqual(
    batch.filter((s) => s.source === "stream").map((s) => s.trackId),
    ["yt:v0", "yt:v1", "yt:v2", "yt:v3", "yt:v4"],
  );
  assert.equal(
    radioRankingBatch(
      ranked.filter((s) => s.source === "stream"),
      { size: 9, newMusicShare: 0.2 },
    ).length,
    9,
  );
});
test("excluding a radio video's Library identity also excludes the artist's Library addition", () => {
  const local = magicYtSong({ trackId: "1", artists: ["Seed"] }, () => null);
  const ranked = rankRadioSongs(
    { artists: ["Seed"] },
    { pages: [page], library: [local], inLibrary: (s) => (s.videoId === "first" ? local : null) },
    { exclude: new Set(["yt:first"]) },
  );
  assert.ok(ranked.every((candidate) => candidate.trackId !== "1"));
});
test("the same radio recording under another video id is offered once", () => {
  const ranked = rankRadioSongs(
    { artists: ["Seed"] },
    {
      pages: [{ ...page, songs: [song("a", "A"), { ...song("b", "A"), title: "a (Remastered)" }] }],
    },
  );
  assert.deepEqual(
    ranked.map((candidate) => candidate.trackId),
    ["yt:a"],
  );
});
test("radio seeds and ranking signals survive a saved Magic Queue and old sessions still load", () => {
  const started = startMagicQueue(
    { kind: "track", id: "1", title: "Seed" },
    [magicYtSong({ trackId: "1", artists: ["Seed"] }, () => null)],
    {
      id: "session",
      random: () => 0,
      radio: {
        artists: ["Seed"],
        profile: null,
        song: { id: "song:1", title: "Seed", artists: ["Seed"], durationMs: 180000 },
      },
    },
  );
  assert.ok(started);
  const learned = magicSignal(started.session, {
    kind: "skip",
    song: magicYtSong({ trackId: "yt:skip", artists: ["Skipped"] }, () => null),
  });
  assert.deepEqual(parseMagicSession(JSON.parse(JSON.stringify(learned))), learned);
  const { radioSeed: _radioSeed, radioSignals: _radioSignals, ...legacy } = learned;
  assert.equal(parseMagicSession(legacy)?.radioSeed, undefined);
  assert.equal(parseMagicSession(legacy)?.radioSignals, undefined);
});

test("popularity is asked for only when the Popularity slider leans, and ranks the same as none at the default", () => {
  const asked: string[] = [];
  const popularityOf = (videoId: string) => {
    asked.push(videoId);
    return videoId === "third" ? 1 : 0;
  };
  const plain = rankRadioSongs({ artists: ["Seed"] }, { pages: [page] });
  const atDefault = rankRadioSongs(
    { artists: ["Seed"] },
    { pages: [page], popularityOf },
    { popularity: 3 },
  );
  assert.deepEqual(asked, []);
  assert.deepEqual(atDefault, plain);
  const leaning = rankRadioSongs(
    { artists: ["Seed"] },
    { pages: [page], popularityOf },
    { popularity: 1 },
  );
  assert.deepEqual(asked, ["first", "second", "third"]);
  const third = (ranked: readonly { trackId: string; score: number }[]) =>
    ranked.find(({ trackId }) => trackId === "yt:third")!.score;
  assert.equal(third(leaning), third(plain) + 1);
});

test("ranking retains the original for Magic Queue even when a remaster ranks first", () => {
  const ranked = rankRadioSongs(
    { artists: ["Seed"] },
    {
      pages: [{ ...page, songs: [{ ...song("b", "A"), title: "a (Remastered)" }, song("a", "A")] }],
    },
  );
  assert.deepEqual(
    ranked.map((candidate) => candidate.trackId),
    ["yt:a"],
  );
});

test("only the opening ranking reserves confirmed mismatches alongside Library files", () => {
  const seed = { artists: ["Seed"], profile: new Map([["rock", 1]]) };
  const sources = {
    pages: [page],
    streamGenresOf: (id: string) =>
      id === "first"
        ? { genres: ["Country"], genreHints: null }
        : id === "second"
          ? { genres: null, genreHints: ["Country"] }
          : null,
  };
  const opening = rankRadioSongs(seed, sources, { reserveStreamMismatches: true });
  assert.deepEqual(
    opening.map((s) => [s.trackId, s.outOfGenre]),
    [
      ["yt:second", undefined],
      ["yt:third", undefined],
      ["yt:first", true],
    ],
  );
  assert.ok(rankRadioSongs(seed, sources).every((s) => !s.outOfGenre));
  assert.ok(
    rankRadioSongs(seed, sources, { reserveStreamMismatches: true, faithfulness: 4 }).every(
      (s) => !s.outOfGenre,
    ),
  );
});
