import assert from "node:assert/strict";
import { test } from "node:test";
import {
  completeMagicRadioBatch,
  continueMagicQueue,
  djArtistTile,
  formatLogEntry,
  EMPTY_QUEUE,
  MAGIC_QUEUE_CONTEXT,
  MAGIC_STARTS,
  magicArtistKey,
  magicOpenedBy,
  magicPicksFollowing,
  magicPlay,
  magicPlayLine,
  magicArtistNumber,
  magicPlaySummary,
  magicPlayTags,
  magicRecommendation,
  magicStandInHeld,
  magicStandInPlaced,
  magicTurnedDownLine,
  parseMagicPlayLine,
  parseMagicTurnedDownLine,
  parseMagicSession,
  rankRadioSongs,
  recordedPlayContext,
  reduceQueue,
  startDjQueue,
  startMagicQueue,
  startStreamedMagicQueue,
  storedMagicSession,
  type MagicPlayReport,
  type MagicSession,
  type MagicSong,
  type PlayEnd,
  type QueueCommand,
} from "./index.ts";

const song = (trackId: string, genre: string | null = null): MagicSong => ({
  trackId,
  title: `Invented ${trackId}`,
  artists: [magicArtistKey("Seed Artist")],
  genre,
  style: null,
});

const INVENTED_STREAM = {
  videoId: "invented",
  title: "Invented",
  artists: ["Someone"],
  album: null,
  durationMs: 1,
  artworkUrl: null,
  explicit: false,
};

const started = (
  startedFrom: MagicSession["startedFrom"] = "menu",
  first = song("1", "hiphop"),
): MagicSession =>
  startMagicQueue({ kind: "track", id: "1", title: "Invented 1" }, [first], {
    id: "session",
    random: () => 0,
    ...(startedFrom === undefined ? {} : { startedFrom }),
    radio: { artists: ["Seed Artist"], profile: new Map([["hiphop", 1]]) },
  })!.session;

/** [session] with a batch of [library], ranked against its seed. */
const withBatch = (session: MagicSession, library: readonly MagicSong[]): MagicSession =>
  completeMagicRadioBatch(
    session,
    rankRadioSongs(
      { artists: ["Seed Artist"], profile: new Map([["hiphop", 1]]) },
      { pages: [], library },
    ),
    [],
  ).session;

const restarted = (session: MagicSession): MagicSession =>
  parseMagicSession(JSON.parse(storedMagicSession(session)))!;

const playOf = (session: MagicSession, trackId: string) => ({
  trackId,
  context: recordedPlayContext({ kind: MAGIC_QUEUE_CONTEXT, id: session.id }, session),
});

const end = (
  listenedMs: number,
  endReason: PlayEnd["play"]["endReason"],
  byNext = false,
): PlayEnd => ({
  byNext,
  play: {
    ...playOf(started(), "1"),
    startedAt: 0,
    listenedMs,
    durationMs: 200_000,
    endReason,
    counted: listenedMs > 15_000,
    source: "phone",
  },
});

const first = { start: "home", at: "first", source: "file", fit: "fits" } as const;

const report = (over: Partial<MagicPlayReport> = {}): MagicPlayReport => ({
  ...first,
  isNew: false,
  ending: "completed",
  seconds: 200,
  ...over,
});

test("a play's line says where the queue started, the song's place and how it ended", () => {
  assert.equal(
    magicPlayLine(
      {
        start: "search",
        at: { batch: 2, place: 3 },
        source: "stream",
        fit: "differs",
      },
      true,
      end(12_900, "skipped", true),
    ),
    "Magic Queue play: start=search batch=2 place=3 source=stream new=yes genre=differs end=early-skip heard=12s",
  );
});

test("a line reads back from the log for every start, place, fit and ending", () => {
  const ends: [PlayEnd, MagicPlayReport["ending"]][] = [
    [end(200_000, "completed"), "completed"],
    [end(9_000, "skipped", true), "early-skip"],
    [end(90_000, "skipped", true), "late-skip"],
    [end(9_000, "skipped"), "left"],
    [end(9_000, "stopped"), "stopped"],
    [end(9_000, "interrupted"), "interrupted"],
  ];
  for (const start of [...MAGIC_STARTS, "unknown"] as const)
    for (const at of ["first", "stand-in", { batch: 12, place: 10 }] as const)
      for (const fit of ["fits", "differs", "unknown"] as const)
        for (const [ended, ending] of ends) {
          const play = { start, at, source: "stream", fit } as const;
          const entry = formatLogEntry({
            at: 0,
            level: "info",
            tag: "MagicQueue",
            message: magicPlayLine(play, true, ended),
          });
          assert.deepEqual(parseMagicPlayLine(entry), {
            ...play,
            isNew: true,
            ending,
            seconds: ended.play.listenedMs / 1000,
          });
        }
  assert.equal(parseMagicPlayLine("Magic Queue first batch: 90ms (9 songs appended)"), null);
  assert.equal(parseMagicPlayLine("Magic Queue play: start=nowhere place=first"), null);
});

test("a pick weighed by the genre beside its tag says so, through a restart and as the first song", () => {
  const library = [
    { ...song("2", "hiphop"), beside: "confirmed" as const },
    { ...song("3", "pop"), hint: "hiphop", beside: "probable" as const },
    song("4", "hiphop"),
  ];
  const session = restarted(withBatch(started(), library));
  const besideOf = (id: string) => {
    const play = magicPlay(session, playOf(session, id))!;
    const line = magicPlayLine(play, false, end(200_000, "completed"));
    const { isNew: _new, ending: _ending, seconds: _seconds, ...read } = parseMagicPlayLine(line)!;
    assert.deepEqual(read, play);
    return [play.fit, play.beside ?? null, / beside=\w+ /.exec(line)?.[0].trim() ?? null];
  };
  assert.deepEqual(["2", "3", "4"].map(besideOf), [
    ["fits", "confirmed", "beside=confirmed"],
    ["fits", "probable", "beside=probable"],
    ["fits", null, null],
  ]);
  assert.equal(magicPlay(magicOpenedBy(session, "2"), playOf(session, "2"))?.beside, "confirmed");
  const seeded = started("menu", { ...song("1", "hiphop"), beside: "confirmed" });
  assert.equal(magicPlay(seeded, playOf(seeded, "1"))?.beside, "confirmed");
});

test("plays explain the genre decision and New music target after restart", () => {
  const session = restarted(
    withBatch({ ...started(), ytShare: 0.2 }, [
      { ...song("2", "rock"), style: "heavy", beside: "confirmed" },
    ]),
  );
  const play = magicPlay(session, playOf(session, "2"))!;
  const line = magicPlayLine(play, false, end(12_000, "skipped", true));
  assert.match(line, /seed=hiphop seedStyle=unknown family=rock style=heavy hint=unknown/);
  assert.match(line, /target=20 radio=0 reserve=yes/);
  assert.deepEqual(parseMagicPlayLine(line)?.decision, play.decision);
  assert.equal(parseMagicPlayLine(line)?.ending, "early-skip");
});

test("a stream identified by its artist keeps its radio position without the radio id", () => {
  const songs = rankRadioSongs(
    { artists: ["Seed Artist"], profile: new Map([["hiphop", 1]]) },
    {
      pages: [{ id: "private-radio", artists: [], songs: [{ ...INVENTED_STREAM, albumId: null }] }],
      library: [],
      profileOf: () => new Map([["hiphop", 1]]),
    },
  );
  const session = restarted(completeMagicRadioBatch(started(), songs, []).session);
  const play = magicPlay(session, playOf(session, "yt:invented"))!;
  const line = magicPlayLine(play, true, end(200_000, "completed"));
  assert.match(line, /family=hiphop .*radio=1 reserve=no artistGenre=yes/);
  assert.doesNotMatch(line, /private-radio|invented|Someone/i);
  assert.deepEqual(parseMagicPlayLine(line)?.decision, play.decision);
});

test("free-form tags never enter a play log", () => {
  const session = restarted(
    withBatch({ ...started(), seedProfile: { privateartist: 1 }, seedStyle: "privateartist" }, [
      { ...song("2", "privateartist"), style: "privateartist", hint: "privateartist" },
    ]),
  );
  const play = magicPlay(session, playOf(session, "2"))!;
  const line = magicPlayLine(play, false, end(200_000, "completed"));
  assert.doesNotMatch(line, /privateartist/);
  assert.match(line, /seed=other seedStyle=other family=other style=other hint=other/);
});

test("Next at 29 s is an early skip and at 31 s isn't", () => {
  const ending = (ms: number) =>
    parseMagicPlayLine(magicPlayLine(first, false, end(ms, "skipped", true)))?.ending;
  assert.equal(ending(29_000), "early-skip");
  assert.equal(ending(29_999), "early-skip");
  assert.equal(ending(31_000), "late-skip");
});

test("the session places its first song and each batch's songs, through a restart", () => {
  const library = [song("2", "hiphop"), song("3", "pop"), song("4")];
  const session = restarted(withBatch(started("search"), library));
  assert.deepEqual(magicPlay(session, playOf(session, "1")), {
    start: "search",
    at: "first",
    source: "file",
    fit: "fits",
    decision: {
      seed: "hiphop",
      seedStyle: "unknown",
      family: "hiphop",
      style: "unknown",
      hint: "unknown",
      target: 50,
      radio: 0,
      reserve: false,
      artistGenre: false,
    },
  });
  const places = ["2", "3", "4"].map((id) => magicPlay(session, playOf(session, id)));
  assert.deepEqual(
    places.map((play) => play?.fit),
    ["fits", "differs", "unknown"],
  );
  assert.deepEqual(new Set(places.map((play) => JSON.stringify(play?.at))).size, 3);
  assert.ok(places.every((play) => typeof play?.at === "object" && play.at.batch === 1));

  const later = withBatch(session, [song("5", "hiphop")]);
  assert.deepEqual(magicPlay(later, playOf(later, "5"))?.at, { batch: 2, place: 1 });
});

test("a streamed song says so, and its unknown genre too", () => {
  const { session } = startStreamedMagicQueue(INVENTED_STREAM, {
    id: "session",
    startedFrom: "home",
  });
  assert.deepEqual(magicPlay(session, playOf(session, "yt:invented")), {
    start: "home",
    at: "first",
    source: "stream",
    fit: "unknown",
  });
});

test("a streamed seed that plays from its file is still the first song", () => {
  const { session } = startStreamedMagicQueue(INVENTED_STREAM, {
    id: "session",
    startedFrom: "search",
    firstTrackId: "7",
  });
  assert.equal(magicPlay(session, playOf(session, "7"))?.at, "first");
});

test("a song added by hand, or played from another queue, has no place", () => {
  const session = withBatch(started(), [song("2")]);
  assert.equal(magicPlay(session, { trackId: "2", context: null }), null);
  assert.equal(magicPlay(session, { trackId: "2", context: { kind: "party", id: null } }), null);
  assert.equal(magicPlay(session, { trackId: "2", context: { kind: "album", id: "1" } }), null);
  assert.equal(magicPlay(session, playOf({ ...session, id: "other" }, "2")), null);
});

test("Continue Queue places its batches, not the songs of the queue it continues", () => {
  const queue = reduceQueue(EMPTY_QUEUE, {
    type: "play",
    trackIds: ["1", "9"],
    context: { kind: "album", id: "1" },
  }).state;
  const session = withBatch(continueMagicQueue(started("continue"), queue), [song("2")]);
  assert.equal(magicPlay(session, playOf(session, "1")), null);
  assert.equal(magicPlay(session, playOf(session, "9")), null);
  assert.deepEqual(magicPlay(session, playOf(session, "2")), {
    start: "continue",
    at: { batch: 1, place: 1 },
    source: "file",
    fit: "unknown",
    decision: {
      seed: "hiphop",
      seedStyle: "unknown",
      family: "unknown",
      style: "unknown",
      hint: "unknown",
      target: 50,
      radio: 0,
      reserve: false,
      artistGenre: false,
    },
  });
});

test("a Library song that stands in for a late batch says so", () => {
  const session = restarted(magicStandInHeld(withBatch(started(), [song("2")]), ["2", "3"]));
  for (const id of ["2", "3"])
    assert.equal(magicPlay(session, playOf(session, id))?.at, "stand-in");
});

test("a stand-in has its place before it's queued, and the session holds it as queued only after", () => {
  const session = withBatch(started(), [song("2")]);
  const placed = magicStandInPlaced(session, ["3"]);
  assert.equal(magicPlay(placed, playOf(placed, "3"))?.at, "stand-in");
  const { picks: _placed, ...rest } = placed;
  const { picks: _picks, ...before } = session;
  assert.deepEqual(rest, before);
});

test("a queue that opens on a batch's song calls it the first, and the rest keep their places", () => {
  const dj = startDjQueue([djArtistTile("Seed Artist")!], { id: "dj" })!;
  const batch = withBatch(dj, [song("2"), song("3")]);
  const opening = batch.used.find((id) => magicPlay(batch, playOf(batch, id)) !== null)!;
  const other = opening === "2" ? "3" : "2";
  const session = restarted(magicOpenedBy(batch, opening));
  assert.equal(magicPlay(session, playOf(session, opening))?.at, "first");
  assert.deepEqual(magicPlay(session, playOf(session, other))?.at, { batch: 1, place: 2 });
});

test("a pick keeps its place under the track its song goes on as", () => {
  const session = withBatch(started(), [song("2"), song("3")]);
  const queue = reduceQueue(EMPTY_QUEUE, {
    type: "play",
    trackIds: ["1", "2", "3"],
    context: { kind: MAGIC_QUEUE_CONTEXT, id: session.id },
  }).state;
  const swaps: QueueCommand[] = [
    { type: "filesStreamed", becomes: new Map([["2", "yt:two"]]) },
    { type: "streamPlaying", trackId: "2", becomes: "yt:two" },
    { type: "settled", trackId: "2", becomes: "yt:two" },
    { type: "jumpTo", key: "2", becomes: "yt:two" },
  ];
  for (const command of swaps) {
    const followed = restarted(magicPicksFollowing(session, queue, command));
    const place = magicPlay(session, playOf(session, "2"))?.at;
    assert.deepEqual(magicPlay(followed, playOf(followed, "yt:two"))?.at, place, command.type);
    // An Undo can bring the song back as it was.
    assert.deepEqual(magicPlay(followed, playOf(followed, "2"))?.at, place, command.type);
  }
  const others: QueueCommand[] = [
    { type: "next" },
    { type: "settled", trackId: "2", becomes: null },
    { type: "filesStreamed", becomes: new Map([["9", "yt:nine"]]) },
  ];
  for (const command of others)
    assert.equal(magicPicksFollowing(session, queue, command), session, command.type);
});

test("a DJ session names its start, and its opening song is the first", () => {
  const dj = startDjQueue([djArtistTile("Seed Artist")!], { id: "dj" })!;
  const session = restarted({ ...dj, used: ["1"] });
  assert.deepEqual(magicPlay(session, playOf(session, "1")), {
    start: "dj",
    at: "first",
    source: "file",
    fit: "unknown",
  });
});

test("a session saved before starts were kept, or with one this Wave doesn't know, logs as unknown", () => {
  const { startedFrom: _from, picks: _picks, ...older } = started();
  for (const saved of [older, { ...older, startedFrom: "somewhere", picks: { 1: { at: 4 } } }]) {
    const session = withBatch(parseMagicSession(JSON.parse(JSON.stringify(saved)))!, [song("2")]);
    assert.equal(magicPlay(session, playOf(session, "1"))?.start, "unknown");
    assert.equal(magicPlay(session, playOf(session, "2"))?.start, "unknown");
  }
});

test("a line holds no title, artist or id", () => {
  const session = withBatch(started(), [song("4815162342", "pop")]);
  const line = magicPlayLine(
    magicPlay(session, playOf(session, "4815162342"))!,
    true,
    end(200_000, "completed"),
  );
  assert.doesNotMatch(line, /Invented|Seed Artist|4815162342|session/i);
});

test("the summary rates the recommendations, and the first songs apart by start", () => {
  const summary = magicPlaySummary([
    report({ ending: "early-skip" }),
    report({ start: "search", isNew: true }),
    report({ start: "search" }),
    report({ start: "search", at: { batch: 1, place: 2 }, isNew: true }),
    report({
      start: "search",
      at: { batch: 2, place: 2 },
      fit: "differs",
      beside: "confirmed",
      ending: "early-skip",
    }),
    // Heard to the end but not new, and new but not heard to the end: no discovery.
    report({ start: "search", at: { batch: 1, place: 10 }, fit: "unknown" }),
    report({ at: "stand-in", fit: "unknown", isNew: true, ending: "late-skip" }),
  ]);
  assert.deepEqual(summary.total, { plays: 4, earlySkip: 0.25, discovery: 0.25 });
  assert.deepEqual(summary.byStart, [
    { name: "home", plays: 1, earlySkip: 0, discovery: 0 },
    { name: "search", plays: 3, earlySkip: 1 / 3, discovery: 1 / 3 },
  ]);
  assert.deepEqual(summary.firstByStart, [
    { name: "home", plays: 1, earlySkip: 1, discovery: 0 },
    { name: "search", plays: 2, earlySkip: 0, discovery: 0.5 },
  ]);
  assert.deepEqual(summary.byPlace, [
    { name: "place 2", plays: 2, earlySkip: 0.5, discovery: 0.5 },
    { name: "place 10", plays: 1, earlySkip: 0, discovery: 0 },
    { name: "stand-in", plays: 1, earlySkip: 0, discovery: 0 },
  ]);
  // Only the songs a batch ranked: a stand-in isn't weighed.
  assert.deepEqual(summary.byGenreFit, [
    { name: "fits", plays: 1, earlySkip: 0, discovery: 1 },
    { name: "differs", plays: 1, earlySkip: 1, discovery: 0 },
    { name: "unknown", plays: 1, earlySkip: 0, discovery: 0 },
  ]);
  assert.deepEqual(summary.byBesideTag, [
    { name: "confirmed", plays: 1, earlySkip: 1, discovery: 0 },
    { name: "none", plays: 2, earlySkip: 0, discovery: 0.5 },
  ]);
});

test("a log without plays gives no rate", () => {
  assert.deepEqual(magicPlaySummary([]), {
    total: { plays: 0, earlySkip: null, discovery: null },
    byStart: [],
    byPlace: [],
    byGenreFit: [],
    byBesideTag: [],
    firstByStart: [],
    picks: { heardOut: null, newSongs: null, newHeardOut: null, newArtists: null, disliked: 0 },
    sessions: { sessions: 0, songs: null, skipRuns: null, artistsPer10: null },
  });
});

test("a line's session tag and artist number read back, and name neither", () => {
  const session = started();
  const line = magicPlayLine(magicPlay(session, playOf(session, "1"))!, true, end(9, "completed"), {
    queue: "00c0ffee",
    artist: { number: 12, isNew: true },
    disliked: true,
  });
  const { queue, artist, newArtist, disliked } = parseMagicPlayLine(line)!;
  assert.deepEqual([queue, artist, newArtist, disliked], ["00c0ffee", 12, true, true]);
});

test("a session keeps one random tag, and numbers its artists as they come", () => {
  const tags = magicPlayTags(null, "one", () => 0.5);
  assert.equal(tags.queue, "80000000");
  assert.equal(magicPlayTags(null, "one", () => 0).queue, "00000000");
  const first = magicArtistNumber(tags, "a");
  const second = magicArtistNumber(first.tags, "b");
  assert.deepEqual([first.number, second.number], [1, 2]);
  assert.equal(magicArtistNumber(second.tags, "a").number, 1);
  assert.equal(
    magicPlayTags(second.tags, "one", () => 0),
    second.tags,
  );
  assert.deepEqual(
    magicPlayTags(second.tags, "two", () => 0),
    { session: "two", queue: "00000000", artists: [] },
  );
});

test("a line from before the tags still reads", () => {
  const old =
    "Magic Queue play: start=home batch=1 place=2 source=file new=no genre=fits end=completed heard=9s";
  assert.deepEqual(parseMagicPlayLine(old), {
    start: "home",
    at: { batch: 1, place: 2 },
    source: "file",
    fit: "fits",
    isNew: false,
    ending: "completed",
    seconds: 9,
  });
});

test("a recommendation turned down reads back, and a first song isn't one", () => {
  const session = withBatch(started(), [song("2", "hiphop")]);
  const picked = magicRecommendation(session, "2")!;
  for (const how of ["removed", "disliked"] as const)
    assert.equal(parseMagicTurnedDownLine(magicTurnedDownLine(picked, how)), how);
  assert.equal(magicRecommendation(magicOpenedBy(session, "2"), "2"), null);
  assert.equal(magicRecommendation(session, "3"), null);
});

test("the summary says how new songs and sessions went, from recommendations alone", () => {
  const at = { batch: 1, place: 1 } as const;
  const skip = { at, ending: "early-skip" } as const;
  const { picks, sessions } = magicPlaySummary([
    report({ isNew: true, ending: "early-skip", queue: "a" }),
    report({ at, isNew: true, queue: "a", artist: 1, newArtist: true }),
    report({ at, queue: "a", artist: 1, newArtist: false }),
    report({ ...skip, isNew: true, queue: "b", artist: 1, newArtist: false }),
    report({ ...skip, queue: "b", artist: 2, newArtist: false, disliked: true }),
    // Another session's play between them breaks no run.
    report({ at, queue: "a" }),
    report({ ...skip, queue: "b" }),
    // From before the tags: in no session.
    report({ at }),
  ]);
  assert.deepEqual(picks, {
    heardOut: 4 / 7,
    newSongs: 2 / 7,
    newHeardOut: 0.5,
    newArtists: 0.25,
    disliked: 1,
  });
  assert.deepEqual(sessions, { sessions: 2, songs: 1.5, skipRuns: 0.5, artistsPer10: 7.5 });
});
