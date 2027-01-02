/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  magicArtistKey,
  jamPlayContext,
  orbitPlayContext,
  tasteProfile,
  tasteLearned,
  ytTrackId,
  type MagicSong,
  type TasteHistory,
} from "@wave/core";
import * as Effect from "effect/Effect";
import { runTestPromise } from "../lib/steppedTesting.ts";
import { capGentleSteps } from "../lib/stepped.ts";

import { makeLiveTaste } from "./liveTaste.ts";

// These tests count turns; on a fast clock time alone wouldn't end a slice (#1579).
capGentleSteps(512);

const NOW = 1_000_000_000;

const songOf = (trackId: string): MagicSong => ({
  trackId,
  artists: [magicArtistKey(`artist of ${trackId}`)],
  genre: "rock",
  style: null,
});

const NO_HISTORY: TasteHistory = { plays: [], favorites: [], downloads: [] };

/**
 * A live taste profile over [history] (read each time it's derived), whose
 * songs are each their own artist's.
 */
const liveTaste = (history: () => TasteHistory = () => NO_HISTORY) => {
  let hold: Promise<void> = Promise.resolve();
  const derive = (snapshotTaken: (history: TasteHistory) => void) =>
    Effect.suspend(() => {
      const read = history();
      snapshotTaken(read);
      const profile = tasteProfile(read, songOf, NOW);
      return Effect.promise(() => hold).pipe(Effect.as(profile));
    });
  const live = makeLiveTaste({
    derive: derive(() => {}),
    deriveWithSnapshot: derive,
    songsOf: (trackIds) => Effect.succeed(trackIds.map(songOf)),
  });
  return {
    live,
    /** Holds every derivation until the returned function is called. */
    holdDerivation: () => {
      let release: (() => void) | undefined;
      hold = new Promise((resolve) => {
        release = resolve;
      });
      return () => release?.();
    },
  };
};

const songScore = async (live: ReturnType<typeof makeLiveTaste<never>>, trackId: string) =>
  (await runTestPromise(live.profile))?.songs.get(trackId) ?? 0;

const playedThrough = (trackId: string) => ({
  trackId,
  startedAt: NOW,
  listenedMs: 200_000,
  endReason: "completed" as const,
});

describe("The live taste profile", () => {
  test("learns a play end, a streamed song's as a Library song's", async () => {
    const { live } = liveTaste();
    await runTestPromise(live.profile);
    const streamed = ytTrackId("abc");
    await runTestPromise(live.played(playedThrough("7")));
    await runTestPromise(live.played(playedThrough(streamed)));
    assert.equal(await songScore(live, "7"), 1);
    assert.equal(await songScore(live, streamed), 1);
  });

  test("leaves out a play of someone else's orbit, as the history does", async () => {
    const { live } = liveTaste();
    await runTestPromise(live.profile);
    await runTestPromise(
      live.played({ ...playedThrough("7"), context: orbitPlayContext("acc-marina") }),
    );
    await runTestPromise(
      live.played({ ...playedThrough("8"), context: { kind: "album", id: "1" } }),
    );
    assert.equal(await songScore(live, "7"), 0);
    assert.equal(await songScore(live, "8"), 1);
  });

  test("leaves out a play of a Jam, as the history does", async () => {
    const { live } = liveTaste();
    await runTestPromise(live.profile);
    await runTestPromise(
      live.played({ ...playedThrough("7"), context: jamPlayContext(["acc-marina", "acc-caio"]) }),
    );
    assert.equal(await songScore(live, "7"), 0);
  });

  test("guest requests do not teach the live profile", async () => {
    const { live } = liveTaste();
    await runTestPromise(live.profile);
    await runTestPromise(
      live.played({ ...playedThrough("7"), context: { kind: "party", id: null } }),
    );
    assert.equal(await songScore(live, "7"), 0);
  });

  test("a streamed play is in the history: derived again, it counts once", async () => {
    const streamed = ytTrackId("abc");
    let history = NO_HISTORY;
    const { live, holdDerivation } = liveTaste(() => history);
    await runTestPromise(live.profile);
    await runTestPromise(live.played(playedThrough(streamed)));
    history = { ...NO_HISTORY, plays: [playedThrough(streamed)] };
    live.invalidate();
    assert.equal(await songScore(live, streamed), 1);
    // One that comes while a derivation reads a history that has it counts once too.
    live.invalidate();
    const release = holdDerivation();
    const again = runTestPromise(live.profile);
    const later = { ...playedThrough(streamed), startedAt: NOW + 1 };
    history = { ...NO_HISTORY, plays: [playedThrough(streamed), later] };
    await runTestPromise(live.played(later));
    release();
    assert.equal((await again)?.songs.get(streamed), 2);
  });

  test("a streamed play before the profile was first asked for is left to the history", async () => {
    const { live } = liveTaste();
    await runTestPromise(live.played(playedThrough(ytTrackId("abc"))));
    assert.equal(await songScore(live, ytTrackId("abc")), 0);
  });

  test("a signal that comes while the profile is being derived counts once it is", async () => {
    const { live, holdDerivation } = liveTaste();
    const release = holdDerivation();
    const first = runTestPromise(live.profile);
    await runTestPromise(live.played(playedThrough("7")));
    await runTestPromise(live.marked("favorite", ["8"], NOW));
    release();
    assert.equal((await first)?.songs.get("7"), 1);
    assert.equal(await songScore(live, "8"), 3);
  });

  test("a signal before the profile was first asked for is left to the history", async () => {
    const { live } = liveTaste();
    await runTestPromise(live.played(playedThrough("7")));
    assert.equal(await songScore(live, "7"), 0);
  });

  test("unstarring a song takes its favorite back at once", async () => {
    let history: TasteHistory = { ...NO_HISTORY, favorites: [{ trackId: "7", starredAt: NOW }] };
    const { live } = liveTaste(() => history);
    assert.equal(await songScore(live, "7"), 3);
    history = NO_HISTORY;
    live.unstarred();
    assert.equal(await songScore(live, "7"), 0);
  });

  test("an unstar while the profile is being derived isn't lost", async () => {
    let history: TasteHistory = { ...NO_HISTORY, favorites: [{ trackId: "7", starredAt: NOW }] };
    const { live, holdDerivation } = liveTaste(() => history);
    const release = holdDerivation();
    const first = runTestPromise(live.profile);
    history = NO_HISTORY;
    live.unstarred();
    release();
    assert.equal((await first)?.songs.get("7") ?? 0, 0);
    assert.equal(await songScore(live, "7"), 0);
  });

  test("keeps a YT Music song's star and download", async () => {
    const { live } = liveTaste();
    await runTestPromise(live.profile);
    const streamed = ytTrackId("abc");
    await runTestPromise(live.marked("favorite", [streamed], NOW));
    await runTestPromise(live.marked("download", [streamed], NOW));
    assert.equal(await songScore(live, streamed), 5);
  });

  test("a streamed favorite on record counts once after the profile is derived again", async () => {
    const streamed = ytTrackId("starred-stream");
    let history: TasteHistory = NO_HISTORY;
    const { live } = liveTaste(() => history);
    await runTestPromise(live.profile);
    await runTestPromise(live.marked("favorite", [streamed], NOW));
    history = { ...NO_HISTORY, favorites: [{ trackId: streamed, starredAt: NOW }] };
    live.invalidate();
    const score = await songScore(live, streamed);
    assert.equal(score, 3);
    assert.equal(score, await songScore(liveTaste(() => history).live, streamed));
  });

  test("a streamed download with no record still counts after the profile is derived again", async () => {
    const streamed = ytTrackId("downloaded-stream");
    let history: TasteHistory = NO_HISTORY;
    const { live } = liveTaste(() => history);
    await runTestPromise(live.profile);
    await runTestPromise(live.marked("favorite", [streamed], NOW));
    await runTestPromise(live.marked("download", [streamed], NOW));
    history = { ...NO_HISTORY, favorites: [{ trackId: streamed, starredAt: NOW }] };
    live.invalidate();
    assert.equal(await songScore(live, streamed), 5);
  });
});

test("cancelling a cold profile preserves streamed signals for the next shared request", async () => {
  let finish: (() => void) | undefined;
  const read = Effect.callback<ReturnType<typeof tasteProfile>>((resume) => {
    finish = () => resume(Effect.succeed(tasteProfile(NO_HISTORY, songOf, NOW)));
  });
  const live = makeLiveTaste({ derive: read, songsOf: (ids) => Effect.succeed(ids.map(songOf)) });
  const controller = new AbortController();
  const first = runTestPromise(live.profile, { signal: controller.signal });
  await runTestPromise(live.marked("favorite", [ytTrackId("held")], NOW));
  controller.abort();
  await assert.rejects(first);
  const second = runTestPromise(live.profile);
  finish!();
  assert.equal((await second)?.songs.get(ytTrackId("held")), 3);
});

test("pending streamed and Library signals retain their arrival order in the complete profile", async () => {
  let finish: (() => void) | undefined;
  const base = tasteProfile(NO_HISTORY, songOf, NOW);
  const live = makeLiveTaste({
    derive: Effect.callback<typeof base>((resume) => {
      finish = () => resume(Effect.succeed(base));
    }),
    songsOf: (ids) => Effect.succeed(ids.map(songOf)),
  });
  const request = runTestPromise(live.profile);
  const ids = [ytTrackId("first"), "7", ytTrackId("last")];
  for (const id of ids) await runTestPromise(live.marked("favorite", [id], NOW));
  finish!();
  const expected = ids.reduce(
    (profile, id) => tasteLearned(profile, { kind: "favorite", song: songOf(id), at: NOW }),
    base,
  );
  const actual = await request;
  assert.deepEqual([...actual!.songs], [...expected.songs]);
  assert.deepEqual([...actual!.artists], [...expected.artists]);
  assert.deepEqual([...actual!.genres], [...expected.genres]);
});

test("cold live-profile snapshot reconciliation yields over history even with pending signals", async () => {
  const history: TasteHistory = {
    ...NO_HISTORY,
    plays: Array.from({ length: 2000 }, () => playedThrough("7")),
  };
  let finish: (() => void) | undefined;
  let turns = 0;
  const read = (snapshot: (history: TasteHistory) => void) =>
    Effect.callback<ReturnType<typeof tasteProfile>>((resume) => {
      finish = () => {
        snapshot(history);
        resume(Effect.succeed(tasteProfile(history, songOf, NOW)));
      };
    });
  const live = makeLiveTaste({
    derive: read(() => {}),
    deriveWithSnapshot: read,
    songsOf: (ids) => Effect.succeed(ids.map(songOf)),
    between: Effect.sync(() => {
      turns++;
    }),
  });
  const first = runTestPromise(live.profile);
  await runTestPromise(live.played(playedThrough("7")));
  await runTestPromise(live.marked("favorite", [ytTrackId("new")], NOW));
  finish!();
  assert.equal((await first)?.songs.get("7"), 2000);
  assert.ok(turns >= 4, "history membership work must pause at the canonical operation cap");
});

test("streamed signals during Home's Library walk and across metadata invalidation remain learned", async () => {
  const { live } = liveTaste();
  const id = ytTrackId("during-library-mapping");
  await runTestPromise(live.marked("favorite", [id], NOW));
  assert.equal(await songScore(live, id), 3);
  live.invalidate();
  assert.equal(await songScore(live, id), 3);
  live.unstarred([id]);
  assert.equal(await songScore(live, id), 0);
});

test("due Home and mixes keep one live profile; a later history snapshot counts each signal once", async () => {
  let history: TasteHistory = NO_HISTORY;
  let takeSnapshot: (() => void) | undefined;
  let reads = 0;
  const read = (snapshotTaken: (history: TasteHistory) => void) =>
    Effect.callback<ReturnType<typeof tasteProfile>>((resume) => {
      reads++;
      takeSnapshot = () => {
        const profile = tasteProfile(history, songOf, NOW);
        snapshotTaken(history);
        resume(Effect.succeed(profile));
      };
    });
  const live = makeLiveTaste({
    derive: read(() => {}),
    deriveWithSnapshot: read,
    songsOf: (ids) => Effect.succeed(ids.map(songOf)),
  });
  const first = runTestPromise(live.profileUsing(read));
  // Came while the derivation waited for its turn, and are in the history it then reads.
  history = {
    ...NO_HISTORY,
    plays: [playedThrough("8")],
    favorites: [{ trackId: "7", starredAt: NOW }],
  };
  await runTestPromise(live.marked("favorite", ["7"], NOW));
  await runTestPromise(live.played(playedThrough("8")));
  // A star announced before its write landed: not in the history read.
  await runTestPromise(live.marked("favorite", ["9"], NOW));
  await runTestPromise(live.marked("favorite", [ytTrackId("streamed")], NOW));
  takeSnapshot!();
  const firstProfile = await first;
  assert.equal(firstProfile?.songs.get("7"), 3);
  assert.equal(firstProfile?.songs.get("8"), 1);
  assert.equal(firstProfile?.songs.get("9"), 3);
  assert.equal(firstProfile?.songs.get(ytTrackId("streamed")), 3);
  // After the snapshot, a signal is learned on top of it.
  const second = await runTestPromise(live.profile);
  assert.equal(second?.songs.get("7"), 3);
  assert.equal(reads, 1);
  await runTestPromise(live.marked("download", ["7"], NOW));
  assert.equal((await runTestPromise(live.profileUsing(read)))?.songs.get("7"), 5);
  assert.equal(reads, 1);
});

test("metadata changing during every derivation can't keep the profile from coming: the third answers, unkept", async () => {
  let derivations = 0;
  let invalidating = 3;
  const live = makeLiveTaste({
    derive: Effect.suspend(() => {
      derivations++;
      // A scan batch landing while each derivation runs.
      if (invalidating-- > 0) live.invalidate();
      return Effect.succeed(tasteProfile(NO_HISTORY, songOf, NOW));
    }),
    songsOf: (ids) => Effect.succeed(ids.map(songOf)),
  });
  assert.notEqual(await runTestPromise(live.profile), null);
  assert.equal(derivations, 3, "bounded, not one more per change");
  // An answer changed meanwhile isn't the shared one: the next ask derives again.
  await runTestPromise(live.profile);
  assert.equal(derivations, 4);
  await runTestPromise(live.profile);
  assert.equal(derivations, 4);
});

describe("A dislike in the live taste profile", () => {
  const artistScore = async (live: ReturnType<typeof makeLiveTaste<never>>, trackId: string) =>
    (await runTestPromise(live.profile))?.artists.get(magicArtistKey(`artist of ${trackId}`)) ?? 0;
  const dislikedAt = (trackId: string): TasteHistory => ({
    ...NO_HISTORY,
    dislikes: [{ trackId, dislikedAt: NOW }],
  });

  test("counts against the song's artists the moment it's set, a streamed song's too", async () => {
    const { live } = liveTaste();
    await runTestPromise(live.profile);
    const streamed = ytTrackId("abc");
    await runTestPromise(live.disliked([songOf("7"), songOf(streamed)], NOW));
    assert.equal(await artistScore(live, "7"), -3);
    assert.equal(await artistScore(live, streamed), -3);
  });

  test("is on record: derived again, it counts once", async () => {
    const streamed = ytTrackId("abc");
    let history = NO_HISTORY;
    const { live } = liveTaste(() => history);
    await runTestPromise(live.profile);
    await runTestPromise(live.disliked([songOf(streamed)], NOW));
    history = dislikedAt(streamed);
    live.invalidate();
    assert.equal(await artistScore(live, streamed), -3);
  });

  test("set while the profile is being derived, it counts once, in the history read or not", async () => {
    for (const landed of [true, false]) {
      let takeSnapshot: (() => void) | undefined;
      const read = (snapshotTaken: (history: TasteHistory) => void) =>
        Effect.callback<ReturnType<typeof tasteProfile>>((resume) => {
          takeSnapshot = () => {
            const history = landed ? dislikedAt("7") : NO_HISTORY;
            snapshotTaken(history);
            resume(Effect.succeed(tasteProfile(history, songOf, NOW)));
          };
        });
      const live = makeLiveTaste({
        derive: read(() => {}),
        deriveWithSnapshot: read,
        songsOf: (ids) => Effect.succeed(ids.map(songOf)),
      });
      const first = runTestPromise(live.profile);
      await runTestPromise(live.disliked([songOf("7")], NOW));
      takeSnapshot!();
      await first;
      assert.equal(await artistScore(live, "7"), -3, String(landed));
    }
  });

  test("set before the profile was first asked for is left to the history", async () => {
    const { live } = liveTaste(() => dislikedAt("7"));
    await runTestPromise(live.disliked([songOf("7")], NOW));
    assert.equal(await artistScore(live, "7"), -3);
  });

  test("removed, it no longer counts", async () => {
    let history = dislikedAt("7");
    const { live } = liveTaste(() => history);
    assert.equal(await artistScore(live, "7"), -3);
    history = NO_HISTORY;
    live.undisliked(["7"]);
    assert.equal(await artistScore(live, "7"), 0);
  });

  test("removed while the profile is being derived, it isn't learned after all", async () => {
    const { live, holdDerivation } = liveTaste();
    const release = holdDerivation();
    const first = runTestPromise(live.profile);
    await runTestPromise(live.disliked([songOf("7"), songOf("8")], NOW));
    live.undisliked(["7"]);
    release();
    await first;
    assert.equal(await artistScore(live, "7"), 0);
    assert.equal(await artistScore(live, "8"), -3);
  });
});

describe("Plays removed from Listening History", () => {
  test("the profile is derived again from the plays that stay", async () => {
    let history: TasteHistory = {
      ...NO_HISTORY,
      plays: [{ ...playedThrough("7"), context: null }] as unknown as TasteHistory["plays"],
    };
    const { live } = liveTaste(() => history);
    const before = await songScore(live, "7");
    assert.ok(before > 0);
    history = NO_HISTORY;
    live.playsEdited();
    assert.equal(await songScore(live, "7"), 0);
    // A play that ended before the first ask, then removed, leaves nothing behind either.
    await runTestPromise(live.played(playedThrough("8")));
    assert.ok((await songScore(live, "8")) > 0);
    live.playsEdited();
    assert.equal(await songScore(live, "8"), 0);
  });

  test("removed while the profile is being derived, a play isn't learned after all", async () => {
    const { live, holdDerivation } = liveTaste();
    const release = holdDerivation();
    const first = runTestPromise(live.profile);
    await runTestPromise(live.played(playedThrough("7")));
    // A streamed song's star is on no record: it stays.
    await runTestPromise(live.marked("favorite", [ytTrackId("abc")], NOW));
    live.playsEdited();
    release();
    await first;
    assert.equal(await songScore(live, "7"), 0);
    assert.ok((await songScore(live, ytTrackId("abc"))) > 0);
  });

  test("the profile is out of date from the edit until it is derived again, not from a scan", async () => {
    const { live } = liveTaste();
    assert.equal(live.outdated(), false);
    await runTestPromise(live.profile);
    live.invalidate();
    assert.equal(live.outdated(), false);
    for (const edit of [live.playsEdited, live.unstarred]) {
      edit();
      assert.equal(live.outdated(), true);
      await runTestPromise(live.profile);
      assert.equal(live.outdated(), false);
    }
  });

  test("however many edits come during a derivation, its answer holds none of the plays removed", async () => {
    const plays = (ids: readonly string[]) =>
      ids.map((id) => ({
        ...playedThrough(id),
        context: null,
      })) as unknown as TasteHistory["plays"];
    let left = ["1", "2", "3", "4", "5"];
    let derived = 0;
    const live = makeLiveTaste({
      derive: Effect.suspend(() => {
        derived += 1;
        const profile = tasteProfile({ ...NO_HISTORY, plays: plays(left) }, songOf, NOW);
        // Another play is removed while this history is being weighed.
        if (left.length > 1) {
          left = left.slice(1);
          live.playsEdited();
        }
        return Effect.succeed(profile);
      }),
      songsOf: (trackIds) => Effect.succeed(trackIds.map(songOf)),
    });
    const answer = (await runTestPromise(live.profile))!;
    assert.deepEqual([...answer.songs.keys()], ["5"]);
    assert.equal(derived, 5);
    assert.equal(live.peek(), answer);
  });
});
