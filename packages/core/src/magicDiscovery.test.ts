import assert from "node:assert/strict";
import { test } from "node:test";
import {
  magicDiscoveryLine,
  magicDiscoveryRates,
  mixReplayContext,
  parseMagicDiscoveries,
  parseMagicDiscoveryLine,
  playedByChoice,
  withMagicDiscovery,
  type MagicDiscovery,
  type MagicDiscoveryAfter,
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
  const chosen = (kind: string, id: string | null = "x", opened = false) =>
    playedByChoice({ kind, id }, { trackIds, opened });
  assert.equal(playedByChoice(null, { trackIds, opened: false }), true);
  assert.equal(chosen("album"), true);
  assert.equal(chosen("song", "yt:invented"), true);
  assert.equal(chosen("song", "yt:other"), false);
  assert.equal(chosen("magic", "x", true), true);
  for (const kind of ["magic", "dj", "jam", "orbit", "discoverMix", "party"])
    assert.equal(chosen(kind), false, kind);
  const replay = mixReplayContext({ kind: "magic", id: "x" });
  assert.equal(playedByChoice(replay, { trackIds, opened: true }), false);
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
