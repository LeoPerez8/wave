import assert from "node:assert/strict";
import test from "node:test";
import {
  completeMagicRadioBatchSteps,
  finishSteps,
  magicArtistKey,
  startMagicQueue,
  ytTrackId,
} from "@wave/core";
import { mobileBatchTransitions } from "./magicQueueTransitions.ts";

test("a replacement during sliced selection uses the current stream tail and Library candidates", () => {
  const song = (trackId: string) => ({
    trackId,
    artists: [magicArtistKey(trackId)],
    genre: null,
    style: null,
    source: "library" as const,
    song: null,
    radio: null,
    score: 1,
  });
  const session = startMagicQueue({ kind: "track", id: "1", title: "Seed" }, [song("1")], {
    id: "s",
    random: () => 0,
    ytShare: 0,
  })!.session;
  const high = { energy: 1, acousticness: 0 },
    low = { energy: 0, acousticness: 1 };
  const stream = ytTrackId("abcdefghijk");
  let tail = "1";
  const data = {
    playableMagic: [song("1")],
    previousFound: [song(stream)],
    moodFeatures: new Map([["abcdefghijk", low]]),
    libraryMoodFeatures: new Map([
      ["1", high],
      ["2", high],
      ["3", low],
    ]),
  };
  const select = () =>
    completeMagicRadioBatchSteps(session, [song("2"), song("3")], [], undefined, undefined, () =>
      mobileBatchTransitions(tail, false, 3, data, () => undefined),
    );
  const pending = select();
  assert.equal(pending.next().done, false);
  tail = stream;
  assert.deepEqual(finishSteps(pending).trackIds, ["3", "2"]);
  tail = "1";
  assert.deepEqual(finishSteps(select()).trackIds, ["2", "3"]);
  tail = "unknown";
  assert.deepEqual(finishSteps(select()).trackIds, ["2", "3"]);
});
