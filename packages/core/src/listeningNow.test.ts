import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  collaborationAnswer,
  isCollaborationRequest,
  joinArtists,
  LISTENING_SHOWN_MS,
  listeningStart,
  listeningStartCall,
  listeningWindowStart,
  parseListeningStart,
  recordingKey,
  sendsListeningStarts,
  type ListeningStart,
  type PublicOrbitSeed,
} from "./index.ts";

const LIBRARY_SEED: PublicOrbitSeed = {
  source: "library",
  song: {
    id: 7,
    title: "Teardrop",
    artist: "Massive Attack",
    album: "Mezzanine",
    durationMs: 330_000,
    discNumber: 1,
    trackNumber: 3,
  },
};

const STREAM_SEED: PublicOrbitSeed = {
  source: "stream",
  song: {
    videoId: "u7K72X4eo_s",
    title: "Angel",
    artists: ["Massive Attack", "Horace Andy"],
    album: "Mezzanine",
    durationMs: 380_000,
  },
};

const START: ListeningStart = {
  recordingKey: "mezzanine massive attack teardrop 1 3",
  videoId: null,
  title: "Teardrop",
  credit: "Massive Attack",
  album: "Mezzanine",
  durationMs: 330_000,
};

describe("Listening now: the start a phone sends", () => {
  test("goes out only while signed in, with the profile public and its notice seen", () => {
    const on = { signedIn: true, publicProfile: true, noticeSeen: true };
    assert.equal(sendsListeningStarts(on), true);
    for (const over of [{ signedIn: false }, { publicProfile: false }, { noticeSeen: false }])
      assert.equal(sendsListeningStarts({ ...on, ...over }), false, JSON.stringify(over));
  });

  test("names a Library song by its stored recording key and video", () => {
    const track = { recordingKey: "stored key", videoId: "abc", albumArtist: "Massive Attack" };
    assert.deepEqual(listeningStart(LIBRARY_SEED, track), {
      recordingKey: "stored key",
      videoId: "abc",
      title: "Teardrop",
      credit: "Massive Attack",
      album: "Mezzanine",
      durationMs: 330_000,
    });
  });

  test("names a streamed song by the key its tags make, with its video and joined artists", () => {
    const start = listeningStart(STREAM_SEED, undefined);
    assert.deepEqual(start, {
      recordingKey: recordingKey({
        title: "Angel",
        album: "Mezzanine",
        albumArtist: joinArtists(["Massive Attack", "Horace Andy"]),
        discNumber: null,
        trackNumber: null,
      }),
      videoId: "u7K72X4eo_s",
      title: "Angel",
      credit: joinArtists(["Massive Attack", "Horace Andy"]),
      album: "Mezzanine",
      durationMs: 380_000,
    });
  });

  test("sends nothing for a Library song the Library hasn't keyed yet, or doesn't hold", () => {
    assert.equal(
      listeningStart(LIBRARY_SEED, { recordingKey: null, videoId: null, albumArtist: "" }),
      null,
    );
    assert.equal(listeningStart(LIBRARY_SEED, undefined), null);
  });

  test("cuts long text, so the service never refuses what the phone builds", () => {
    const long = "x".repeat(300);
    const start = listeningStart(
      { source: "stream", song: { ...STREAM_SEED.song, title: long, album: long } },
      undefined,
    );
    assert.ok(start !== null);
    assert.equal(start.title.length, 200);
    assert.equal(start.album?.length, 200);
    assert.deepEqual(parseListeningStart(JSON.parse(JSON.stringify(start))), start);
  });

  test("an album the file has no tag for goes as none", () => {
    const seed: PublicOrbitSeed = {
      source: "library",
      song: { ...LIBRARY_SEED.song, album: "Unknown Album" },
    };
    const start = listeningStart(seed, { recordingKey: "k", videoId: null, albumArtist: "" });
    assert.equal(start?.album, null);
  });
});

describe("Listening now: the service's check", () => {
  test("takes a start, leaving out what it doesn't hold", () => {
    assert.deepEqual(parseListeningStart({ ...START, extra: 1 }), START);
    assert.deepEqual(parseListeningStart({ ...START, album: null, durationMs: null }), {
      ...START,
      album: null,
      durationMs: null,
    });
  });

  test("refuses fields past the orbit summary's limits or of the wrong shape", () => {
    for (const [why, value] of [
      ["not an object", [START]],
      ["no key", { ...START, recordingKey: "" }],
      ["a key past 1000", { ...START, recordingKey: "k".repeat(1001) }],
      ["a video past 1000", { ...START, videoId: "v".repeat(1001) }],
      ["an empty video", { ...START, videoId: "" }],
      ["a title past 200", { ...START, title: "t".repeat(201) }],
      ["a credit past 200", { ...START, credit: "c".repeat(201) }],
      ["an album past 200", { ...START, album: "a".repeat(201) }],
      ["no title", { ...START, title: undefined }],
      ["a negative length", { ...START, durationMs: -1 }],
      ["a length that isn't one", { ...START, durationMs: "3 min" }],
    ] as const)
      assert.equal(parseListeningStart(value), null, why);
  });

  test("goes up as one POST the phone's check lets through, read as done when it's taken", () => {
    const call = listeningStartCall(START);
    assert.deepEqual(call.request, {
      method: "POST",
      path: "/v1/listening",
      body: JSON.stringify(START),
    });
    assert.ok(isCollaborationRequest("POST", "/v1/listening"));
    assert.ok(isCollaborationRequest("GET", "/v1/listening"));
    for (const [method, path] of [
      ["PUT", "/v1/listening"],
      ["DELETE", "/v1/listening"],
      ["GET", "/v1/listening?account=a"],
    ] as const)
      assert.equal(isCollaborationRequest(method, path), false, `${method} ${path}`);
    assert.deepEqual(collaborationAnswer(call, 204, ""), { type: "done", value: null });
    assert.deepEqual(collaborationAnswer(call, 403, '{"error":"private"}'), {
      type: "failed",
      status: 403,
    });
  });

  test("serves starts from the last hour, by the service's clock", () => {
    assert.equal(LISTENING_SHOWN_MS, 3_600_000);
    assert.equal(listeningWindowStart(10_000_000), 10_000_000 - 3_600_000);
  });
});
