import assert from "node:assert/strict";
import { test } from "node:test";
import {
  continueMagicQueue,
  EMPTY_QUEUE,
  magicChosenPlay,
  magicDiscoveryLine,
  magicDiscoveryRates,
  mixReplayContext,
  parseMagicDiscoveries,
  parseMagicDiscoveryLine,
  parseMagicSession,
  playedByChoice,
  reduceQueue,
  startMagicQueue,
  storedMagicSession,
  withMagicDiscovery,
  type MagicDiscovery,
  type MagicDiscoveryAfter,
  type MagicSession,
  type PlayContextKind,
} from "./index.ts";

const found: MagicDiscovery = {
  trackId: "yt:invented",
  startedAt: 5,
  start: "search",
  source: "stream",
  fit: "unknown",
};
const after = (over: Partial<MagicDiscoveryAfter> = {}): MagicDiscoveryAfter => ({
  again: false,
  favorite: false,
  playlist: false,
  download: false,
  disliked: false,
  ...over,
});

test("a discovery's line reads back, and doesn't name the song", () => {
  for (const key of ["again", "favorite", "playlist", "download", "disliked"] as const) {
    const line = magicDiscoveryLine(found, after({ [key]: true }));
    assert.doesNotMatch(line, /invented/);
    const { trackId: _id, startedAt: _at, ...said } = found;
    assert.deepEqual(parseMagicDiscoveryLine(line), { ...said, ...after({ [key]: true }) });
  }
  assert.equal(parseMagicDiscoveryLine("Magic Queue play: start=home"), null);
});

test("what waits reads back, without what doesn't read", () => {
  assert.deepEqual(parseMagicDiscoveries(JSON.stringify([found, { trackId: 3 }, null])), [found]);
  for (const stored of [null, "{", "{}"]) assert.deepEqual(parseMagicDiscoveries(stored), []);
});

test("past the most that wait, the oldest leaves", () => {
  let waiting: readonly MagicDiscovery[] = [];
  for (let at = 0; at < 501; at++)
    waiting = withMagicDiscovery(waiting, { ...found, startedAt: at });
  assert.equal(waiting.length, 500);
  assert.equal(waiting[0]!.startedAt, 1);
});

test("a play is by choice unless Wave picked the song", () => {
  const trackIds = new Set(["7", "yt:invented"]);
  const chosen = (kind: string, id: string | null = "x") => playedByChoice({ kind, id }, trackIds);
  assert.equal(playedByChoice(null, trackIds), true);
  assert.equal(chosen("album"), true);
  assert.equal(chosen("song", "yt:invented"), true);
  assert.equal(chosen("song", "yt:other"), false);
  for (const kind of ["magic", "dj", "jam", "orbit", "discoverMix", "party"])
    assert.equal(chosen(kind), false, kind);
  assert.equal(playedByChoice(mixReplayContext({ kind: "magic", id: "x" }), trackIds), false);
});

test("the listener chose a queue's first song only when they started it from that song", () => {
  const seededBy = (kind: "track" | "album"): MagicSession =>
    startMagicQueue(
      { kind, id: "1", title: "Invented" },
      [{ trackId: "1", artists: [], genre: null, style: null }],
      { id: "session", random: () => 0 },
    )!.session;
  const chosen = (session: MagicSession, trackId: string, id = session.id) =>
    magicChosenPlay(session, { trackId, context: { kind: "magic", id } });
  assert.equal(chosen(seededBy("track"), "1"), true);
  assert.equal(chosen(seededBy("track"), "1", "another"), false);
  assert.equal(chosen(seededBy("track"), "2"), false);
  assert.equal(chosen(seededBy("album"), "1"), false);
});

test("what was left of a list goes on as the listener's choice under the queue continuing it", () => {
  const chosen = (kind: PlayContextKind) => {
    const state = reduceQueue(EMPTY_QUEUE, {
      type: "play",
      trackIds: ["1", "2"],
      context: { kind, id: "invented" },
    }).state;
    const { session } = startMagicQueue(
      { kind: "list", id: "invented", title: "Invented" },
      [{ trackId: "2", artists: [], genre: null, style: null }],
      { id: "session", random: () => 0 },
    )!;
    const continued: MagicSession = {
      ...parseMagicSession(JSON.parse(storedMagicSession(continueMagicQueue(session, state))))!,
      used: ["1", "2", "3"],
      picks: { "3": { at: { batch: 1, place: 1 }, fit: "fits" } },
    };
    return ["2", "3"].map((trackId) =>
      magicChosenPlay(continued, { trackId, context: { kind: "magic", id: "session" } }),
    );
  };
  for (const kind of ["album", "playlist", "ytAlbum", "ytPlaylist", "ytArtist"] as const)
    assert.deepEqual(chosen(kind), [true, false], kind);
  assert.deepEqual(chosen("discoverMix"), [false, false]);
});

test("a discovery starred and downloaded is kept once", () => {
  const report = (over: Partial<MagicDiscoveryAfter>) =>
    parseMagicDiscoveryLine(magicDiscoveryLine(found, after(over)))!;
  assert.deepEqual(
    magicDiscoveryRates([
      report({ favorite: true, download: true }),
      report({ again: true }),
      report({ disliked: true }),
      report({}),
    ]),
    { discoveries: 4, again: 0.25, kept: 0.25, disliked: 0.25 },
  );
  assert.equal(magicDiscoveryRates([]).again, null);
});
