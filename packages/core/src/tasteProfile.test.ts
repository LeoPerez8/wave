import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  isCountedPlay,
  magicArtistKey,
  jamPlayContext,
  orbitPlayContext,
  magicYtSong,
  mixReplayContext,
  tasteLearned,
  tasteLeavesOut,
  tasteProfile,
  tasteProfileSteps,
  ytTrackId,
  type MagicSong,
  type TasteHistory,
} from "./index.ts";

const DAY = 24 * 60 * 60 * 1000;
const NOW = 1_000 * DAY;

const song = (trackId: string, artist: string, genre: string | null = "rock"): MagicSong => ({
  trackId,
  artists: [magicArtistKey(artist)],
  genre,
  style: null,
});

const NONE: TasteHistory = { plays: [], favorites: [], downloads: [] };

const played = (trackId: string, at: number) =>
  ({ trackId, startedAt: at, listenedMs: 200_000, endReason: "completed" }) as const;
const skipped = (trackId: string, at: number, listenedMs = 5_000) =>
  ({ trackId, startedAt: at, listenedMs, endReason: "skipped" }) as const;

describe("A taste profile", () => {
  const songs = new Map(
    ["fav", "down", "full", "skip", "late", "none"].map((id) => [id, song(id, `Artist ${id}`)]),
  );
  const songOf = (trackId: string) => songs.get(trackId);

  test("weighs a favorite above a download above a song played to the end, a quick skip as negative", () => {
    const profile = tasteProfile(
      {
        plays: [played("full", NOW), skipped("skip", NOW), skipped("late", NOW, 45_000)],
        favorites: [{ trackId: "fav", changedAt: NOW }],
        downloads: [{ trackId: "down", downloadedAt: NOW }],
      },
      songOf,
      NOW,
    );
    const score = (id: string) => profile.songs.get(id) ?? 0;
    assert.ok(score("fav") > score("down"));
    assert.ok(score("down") > score("full"));
    assert.ok(score("full") > 0);
    assert.ok(score("skip") < 0);
    // Skipped after the first 30 s, or never played: nothing either way.
    assert.equal(score("late"), 0);
    assert.equal(score("none"), 0);
    assert.equal(tasteProfile(NONE, songOf, NOW).songs.size, 0);
  });

  test("halves a signal's weight every 30 days from when it happened", () => {
    const scoreOf = (history: Partial<TasteHistory>, id: string) =>
      tasteProfile({ ...NONE, ...history }, songOf, NOW).songs.get(id) ?? 0;
    const fresh = scoreOf({ favorites: [{ trackId: "fav", changedAt: NOW }] }, "fav");
    assert.equal(
      scoreOf({ favorites: [{ trackId: "fav", changedAt: NOW - 30 * DAY }] }, "fav"),
      fresh / 2,
    );
    assert.equal(
      scoreOf({ favorites: [{ trackId: "fav", changedAt: NOW - 60 * DAY }] }, "fav"),
      fresh / 4,
    );
    const freshPlay = scoreOf({ plays: [played("full", NOW)] }, "full");
    assert.equal(scoreOf({ plays: [played("full", NOW - 30 * DAY)] }, "full"), freshPlay / 2);
    const freshDownload = scoreOf({ downloads: [{ trackId: "down", downloadedAt: NOW }] }, "down");
    assert.equal(
      scoreOf({ downloads: [{ trackId: "down", downloadedAt: NOW - 30 * DAY }] }, "down"),
      freshDownload / 2,
    );
    // Signals add up: two plays a month apart weigh one and a half fresh ones.
    assert.equal(
      scoreOf({ plays: [played("full", NOW), played("full", NOW - 30 * DAY)] }, "full"),
      freshPlay * 1.5,
    );
  });

  test("adds up its songs' scores for each of their artists and their genre family", () => {
    const byGenre = new Map<string, MagicSong>([
      ["a1", song("a1", "Daft Punk", "Electronic")],
      ["a2", song("a2", "Daft Punk", "electronic")],
      [
        "duet",
        {
          trackId: "duet",
          artists: [magicArtistKey("Daft Punk"), magicArtistKey("Pharrell")],
          genre: "Pop",
          style: null,
        },
      ],
      ["untagged", song("untagged", "Pharrell", null)],
    ]);
    const profile = tasteProfile(
      {
        plays: [played("a1", NOW), played("duet", NOW), skipped("untagged", NOW)],
        favorites: [{ trackId: "a2", changedAt: NOW }],
        downloads: [],
      },
      (id) => byGenre.get(id),
      NOW,
    );
    const songScore = (id: string) => profile.songs.get(id) ?? 0;
    assert.equal(
      profile.artists.get(magicArtistKey("Daft Punk")),
      songScore("a1") + songScore("a2") + songScore("duet"),
    );
    assert.equal(
      profile.artists.get(magicArtistKey("Pharrell")),
      songScore("duet") + songScore("untagged"),
    );
    // Genre families compare without case.
    assert.equal(profile.genres.get("electronic"), songScore("a1") + songScore("a2"));
    assert.equal(profile.genres.get("pop"), songScore("duet"));
    assert.equal(profile.genres.size, 2);
  });

  test("learns a signal as it comes as if it were in the history", () => {
    const history: TasteHistory = { ...NONE, plays: [played("full", NOW - 10 * DAY)] };
    const before = tasteProfile(history, songOf, NOW - 5 * DAY);
    const fav = songs.get("fav");
    assert.ok(fav !== undefined);
    const learned = tasteLearned(before, { kind: "favorite", song: fav, at: NOW - 5 * DAY });
    const derived = tasteProfile(
      { ...history, favorites: [{ trackId: "fav", changedAt: NOW - 5 * DAY }] },
      songOf,
      NOW - 5 * DAY,
    );
    assert.deepEqual(learned, derived);
    // The profile it learned from stays as it was.
    assert.equal(before.songs.get("fav"), undefined);
  });

  test("a streamed song's plays weigh as a Library song's, learned or derived again", () => {
    const streamed = magicYtSong(
      { trackId: ytTrackId("v-airbag"), artists: ["Radiohead", "Guest"] },
      () => null,
    );
    const songsOf = (trackId: string) =>
      trackId === streamed.trackId ? streamed : songs.get(trackId);
    const history: TasteHistory = { ...NONE, plays: [played("full", NOW - 10 * DAY)] };
    const before = tasteProfile(history, songsOf, NOW);
    const learned = [
      { kind: "playedThrough", at: NOW - DAY },
      { kind: "skip", at: NOW - 40 * DAY },
    ].reduce(
      (profile, signal) =>
        tasteLearned(profile, {
          kind: signal.kind as "playedThrough" | "skip",
          song: streamed,
          at: signal.at,
        }),
      before,
    );
    const derived = tasteProfile(
      {
        ...history,
        plays: [
          ...history.plays,
          played(streamed.trackId, NOW - DAY),
          skipped(streamed.trackId, NOW - 40 * DAY),
        ],
      },
      songsOf,
      NOW,
    );
    assert.deepEqual(learned, derived);
    assert.ok(derived.songs.get(streamed.trackId)! > 0);
    assert.equal(
      derived.artists.get(magicArtistKey("Radiohead")),
      derived.songs.get(streamed.trackId),
    );
  });
});

const derive = (steps: Generator<void, ReturnType<typeof tasteProfile>>) => {
  for (;;) {
    const next = steps.next();
    if (next.done === true) return next.value;
  }
};

describe("Plays of someone else's orbit", () => {
  const songs = new Map([
    ["mine", song("mine", "Mine")],
    ["theirs", song("theirs", "Theirs", "jazz")],
  ]);
  const songOf = (trackId: string) => songs.get(trackId);
  const theirs = { ...played("theirs", NOW), context: orbitPlayContext("account-2") };
  const history: TasteHistory = {
    ...NONE,
    plays: [{ ...played("mine", NOW), context: { kind: "album", id: "1" } }, theirs],
  };

  test("stay out of the owner's taste profile", () => {
    for (const profile of [
      tasteProfile(history, songOf, NOW),
      derive(tasteProfileSteps(history, songOf, NOW)),
    ]) {
      assert.deepEqual([...profile.songs.keys()], ["mine"]);
      assert.equal(profile.artists.has(magicArtistKey("Theirs")), false);
      assert.equal(profile.genres.has("jazz"), false);
    }
  });

  test("count as plays, by whose orbit they played", () => {
    assert.deepEqual(orbitPlayContext("account-2"), { kind: "orbit", id: "account-2" });
    assert.equal(isCountedPlay({ ...theirs, durationMs: 200_000 }), true);
  });
});

describe("Plays of a Jam", () => {
  const songs = new Map([
    ["mine", song("mine", "Mine")],
    ["jammed", song("jammed", "Jammed", "jazz")],
  ]);
  const songOf = (trackId: string) => songs.get(trackId);
  const jammed = { ...played("jammed", NOW), context: jamPlayContext(["account-2", "account-3"]) };
  const history: TasteHistory = {
    ...NONE,
    plays: [{ ...played("mine", NOW), context: { kind: "album", id: "1" } }, jammed],
  };

  test("leave the owner's taste profile untouched, even with the owner in the Jam", () => {
    for (const profile of [
      tasteProfile(history, songOf, NOW),
      derive(tasteProfileSteps(history, songOf, NOW)),
    ]) {
      assert.deepEqual([...profile.songs.keys()], ["mine"]);
      assert.equal(profile.artists.has(magicArtistKey("Jammed")), false);
      assert.equal(profile.genres.has("jazz"), false);
    }
  });

  test("count as plays, under the Jam's accounts", () => {
    assert.deepEqual(jamPlayContext(["account-2", "account-3"]), {
      kind: "jam",
      id: "account-2,account-3",
    });
    assert.equal(isCountedPlay({ ...jammed, durationMs: 200_000 }), true);
  });
});

describe("Plays of a Jam or someone else's orbit played again from Recently played", () => {
  const songs = new Map([
    ["mine", song("mine", "Mine")],
    ["jammed", song("jammed", "Jammed", "jazz")],
    ["theirs", song("theirs", "Theirs", "funk")],
  ]);
  const songOf = (trackId: string) => songs.get(trackId);
  const history: TasteHistory = {
    ...NONE,
    plays: [
      { ...played("mine", NOW), context: mixReplayContext({ kind: "dj", id: "7" }) },
      {
        ...played("jammed", NOW),
        context: mixReplayContext(jamPlayContext(["account-2", "account-3"])),
      },
      { ...played("theirs", NOW), context: mixReplayContext(orbitPlayContext("account-2")) },
    ],
  };

  test("stay out of the owner's taste profile, like the first time", () => {
    for (const profile of [
      tasteProfile(history, songOf, NOW),
      derive(tasteProfileSteps(history, songOf, NOW)),
    ]) {
      assert.deepEqual([...profile.songs.keys()], ["mine"]);
      assert.equal(profile.genres.has("jazz"), false);
      assert.equal(profile.genres.has("funk"), false);
    }
  });

  test("while a replay of the owner's own mix still teaches it", () => {
    assert.equal(tasteLeavesOut({ kind: "party" }), true);
    assert.equal(tasteLeavesOut(mixReplayContext({ kind: "magic", id: "9" })), false);
    assert.equal(tasteLeavesOut(mixReplayContext(orbitPlayContext("account-2"))), true);
    assert.equal(tasteLeavesOut(mixReplayContext(jamPlayContext(["account-2"]))), true);
  });
});
