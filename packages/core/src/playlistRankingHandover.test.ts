import assert from "node:assert/strict";
import { test } from "node:test";
import {
  artistProfilesKnown,
  openPlaylistRankingKept,
  playlistRankingAsk,
  playlistRankingFixture,
  playlistRankingKept,
  playlistRankingOrder,
  playlistRecommendations,
  rankPlaylistAsk,
} from "./index.ts";

test("ranking after the handover gives the order ranking on this thread gives", () => {
  const { playlist, sources, profiles } = playlistRankingFixture({ songs: 400 });
  const direct = playlistRecommendations(playlist, sources, 20);
  assert.equal(direct.length, 20);

  const kept = JSON.parse(JSON.stringify(playlistRankingKept(sources, profiles)));
  const ask = JSON.parse(JSON.stringify(playlistRankingAsk(playlist, sources, 20)));
  const handed = rankPlaylistAsk(openPlaylistRankingKept(kept), ask);

  assert.equal(playlistRankingOrder(handed), playlistRankingOrder(direct));
});

test("the genre lookup does not cross as a closure, and crosses as its profiles", () => {
  const { playlist, sources, profiles } = playlistRankingFixture({ songs: 400 });
  assert.throws(() => structuredClone(sources), { name: "DataCloneError" });
  assert.doesNotThrow(() => structuredClone(playlistRankingKept(sources, profiles)));
  assert.doesNotThrow(() => structuredClone(playlistRankingAsk(playlist, sources, 20)));

  // Without what the lookup knows the order changes, so comparing orders does test the crossing.
  const { profileOf: _lookup, ...withoutLookup } = sources;
  assert.notEqual(
    playlistRankingOrder(playlistRecommendations(playlist, withoutLookup, 20)),
    playlistRankingOrder(playlistRecommendations(playlist, sources, 20)),
  );
  assert.equal(artistProfilesKnown(profiles)("Never Looked Up"), undefined);
});

test("kept data serves several asks without crossing again", () => {
  const { playlist, sources, profiles } = playlistRankingFixture({ songs: 400 });
  const opened = openPlaylistRankingKept(
    JSON.parse(JSON.stringify(playlistRankingKept(sources, profiles))),
  );
  for (const list of [playlist, playlist.slice(1)])
    assert.equal(
      playlistRankingOrder(rankPlaylistAsk(opened, playlistRankingAsk(list, sources, 20))),
      playlistRankingOrder(playlistRecommendations(list, sources, 20)),
    );
});

test("the graph crosses: ranking without it differs", () => {
  const { playlist, sources, profiles } = playlistRankingFixture({ songs: 400 });
  const opened = openPlaylistRankingKept(playlistRankingKept(sources, profiles));
  const handed = playlistRankingOrder(
    rankPlaylistAsk(opened, playlistRankingAsk(playlist, sources, 20)),
  );
  assert.notEqual(
    handed,
    playlistRankingOrder(playlistRecommendations(playlist, { ...sources, graph: null }, 20)),
  );
});

test("the fixture is the same on every run and has the sizes asked for", () => {
  const first = playlistRankingFixture({ songs: 2_550 });
  const second = playlistRankingFixture({ songs: 2_550 });
  assert.equal(first.sources.library.length, 2_550);
  assert.equal(playlistRankingFixture({ songs: 30_000 }).sources.library.length, 30_000);
  assert.deepEqual(first.playlist, second.playlist);
  assert.equal(
    playlistRankingOrder(playlistRecommendations(first.playlist, first.sources, 20)),
    playlistRankingOrder(playlistRecommendations(second.playlist, second.sources, 20)),
  );
});
