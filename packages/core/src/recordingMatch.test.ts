import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  creditAliases,
  isSameFullCredit,
  isSameRecording,
  recordingVersionMarkers,
  type RecordingMatchSide,
} from "./index.ts";

// Synthetic songs; none comes from a real Library.
const song: RecordingMatchSide = {
  title: "Noite de Vidro",
  credit: "MC Aurora",
  album: "Vidro",
  durationMs: 180_000,
};
const track = (overrides: Partial<RecordingMatchSide> = {}): RecordingMatchSide => ({
  ...song,
  credit: "Aurora",
  album: "Vidro (Deluxe)",
  ...overrides,
});

describe("isSameRecording", () => {
  test("matches a credit alias: MC X, Mc X and DJ X are X", () => {
    assert.equal(isSameRecording(song, track()), true);
    assert.equal(isSameRecording({ ...song, credit: "Mc Aurora" }, track()), true);
    assert.equal(isSameRecording({ ...song, credit: "DJ Aurora" }, track()), true);
    assert.equal(isSameRecording(song, track({ credit: "Boreal" })), false);
  });

  test("matches the credited artists in any order and split any way", () => {
    const credits = [
      "Aurora & Boreal",
      "Boreal, Aurora",
      "Boreal x MC Aurora",
      "Boreal feat. Aurora",
    ];
    for (const credit of credits)
      assert.equal(isSameRecording({ ...song, credit }, track({ credit: "Aurora" })), true, credit);
    assert.equal(isSameRecording({ ...song, credit: "Boreal & Cometa" }, track()), false);
  });

  test("keeps a band name that holds a separator whole", () => {
    const duo = { ...song, credit: "Sol & Lua" };
    assert.equal(isSameRecording(duo, track({ credit: "Sol & Lua" })), true);
    assert.equal(creditAliases("Sol & Lua").includes("sollua"), true);
  });

  test("compares titles without accents, producer, video and guest notes", () => {
    for (const title of [
      "Noite De Vidro (Prod. Fulano)",
      "Noite de Vidro (Official Music Video)",
      "Noite de Vidro (Clipe Oficial)",
      "Noite de Vidro Part. Boreal",
      "Noite de Vidro (Part. Boreal)",
      "Noite de Vidro feat. Boreal",
      "Nóite de Vídro",
      "MC Aurora - Noite de Vidro",
      "Noite de Vidro - MC Aurora",
    ])
      assert.equal(isSameRecording({ ...song, title }, track()), true, title);
    assert.equal(isSameRecording({ ...song, title: "Noite de Prata" }, track()), false);
  });

  test("never matches another version of the recording", () => {
    for (const title of [
      "Noite de Vidro (Live)",
      "Noite de Vidro - Ao Vivo",
      "Noite de Vidro (Remix)",
      "Noite de Vidro (Sped Up)",
      "Noite de Vidro - Slowed + Reverb",
      "Noite de Vidro (Acoustic)",
      "Noite de Vidro (Instrumental)",
      "Noite de Vidro (A Cappella)",
      "Noite de Vidro (Karaoke Version)",
      "Noite de Vidro (Cover)",
      "Noite de Vidro (Demo)",
      "Noite de Vidro (Piano Version)",
    ]) {
      assert.equal(isSameRecording(song, track({ title })), false, title);
      assert.equal(isSameRecording({ ...song, title }, track()), false, title);
      assert.equal(isSameRecording({ ...song, title }, track({ title })), true, title);
    }
  });

  test("never matches a track on a live or remix album to a studio song", () => {
    assert.equal(isSameRecording(song, track({ album: "Ao Vivo em Lisboa" })), false);
    assert.equal(isSameRecording(song, track({ album: "Remixes" })), false);
    assert.equal(isSameRecording(song, track({ album: "Noite de Vidro - Single" })), true);
  });

  test("a remaster or album version is the same recording", () => {
    for (const title of ["Noite de Vidro (Remastered 2011)", "Noite de Vidro - Album Version"])
      assert.equal(isSameRecording(song, track({ title })), true, title);
  });

  test("needs both lengths, within 3 s, even for a full-credit match", () => {
    const sameCredit = track({ credit: "MC Aurora" });
    assert.equal(isSameRecording(song, { ...sameCredit, durationMs: 183_000 }), true);
    assert.equal(isSameRecording(song, { ...sameCredit, durationMs: 184_000 }), false);
    assert.equal(isSameRecording(song, { ...sameCredit, durationMs: 176_000 }), false);
    assert.equal(isSameRecording({ ...song, durationMs: 0 }, sameCredit), false);
    assert.equal(isSameRecording(song, { ...sameCredit, durationMs: 0 }), false);
  });
});

describe("isSameFullCredit", () => {
  test("is the same artists in any order, aliases included", () => {
    assert.equal(isSameFullCredit("MC Aurora & Boreal", "Boreal, Aurora"), true);
    assert.equal(isSameFullCredit("Aurora & Boreal", "Aurora"), false);
  });
});

describe("recordingVersionMarkers", () => {
  test("reads the title and the album, a named version too", () => {
    assert.deepEqual(recordingVersionMarkers("Song (Live)", "Remixes"), ["live", "remix"]);
    assert.deepEqual(recordingVersionMarkers("Song (Someone's Version)", null), [
      "someones version",
    ]);
    assert.deepEqual(recordingVersionMarkers("Song", "Cover Me"), []);
    assert.deepEqual(recordingVersionMarkers("Song (Remastered)", "Song - EP"), []);
  });
});
