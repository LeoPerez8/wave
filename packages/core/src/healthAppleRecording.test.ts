import assert from "node:assert/strict";
import { test } from "node:test";
import { healthAppleSearchQueries, healthAppleRecording } from "./index.ts";
const song = {
  title: "Move (feat. Voice)",
  artist: "Band (\ubc34\ub4dc)",
  album: "Motion",
  durationMs: 201000,
};
test("Health starts with the short query then tries distinct whole and bilingual terms", () => {
  assert.deepEqual(healthAppleSearchQueries(song), [
    { title: "Move", artist: "Band (\ubc34\ub4dc)" },
    { title: "Move (feat. Voice)", artist: "Band (\ubc34\ub4dc)" },
    { title: "Move", artist: "Band" },
  ]);
  assert.deepEqual(healthAppleSearchQueries({ ...song, title: "Move (Live)", artist: "Band" }), [
    { title: "Move (Live)", artist: "Band" },
  ]);
});

test("Bilingual matches need the same release, a verified artist and an especially close duration", () => {
  const original = {
    ...song,
    artist: "Wanna One (\uc6cc\ub108\uc6d0)",
    title: "Light (\ucf1c\uc918)",
  };
  const hit = {
    ...song,
    title: "Light",
    artist: "Wanna One",
    album: "Motion - EP",
    durationMs: 201250,
  };
  for (const annotation of ["\ub3c5\uc8fc", "\ud569\uc8fc", "\uc9c0\ubbfc", "\ud65c\ud65c"]) {
    assert.equal(
      healthAppleRecording({ ...original, title: "Light (" + annotation + ")" }, hit),
      false,
    );
    assert.equal(healthAppleRecording({ ...original, title: annotation + " Light" }, hit), false);
  }
  assert.equal(
    healthAppleRecording(
      { ...original, artist: "BTS (\ubc29\ud0c4\uc18c\ub144\ub2e8)" },
      { ...hit, artist: "BTS" },
    ),
    false,
  );
  assert.equal(healthAppleRecording(original, hit), true);
  assert.equal(healthAppleRecording({ ...original, title: "\ucf1c\uc918 Light" }, hit), true);
  assert.equal(
    healthAppleRecording({ ...original, title: "\ucf1c\uc918 Light (feat. Voice)" }, hit),
    false,
  );
  assert.equal(
    healthAppleRecording(
      { ...original, title: "\ucf1c\uc918 Light (feat. Voice)" },
      { ...hit, title: "Light (feat. Voice)" },
    ),
    true,
  );
  assert.equal(healthAppleRecording({ ...original, title: "Light (\uc5f0\uc8fc)" }, hit), false);
  assert.equal(
    healthAppleRecording(
      { ...original, artist: "NCT", title: "Light" },
      { ...hit, artist: "NCT U", album: "Motion" },
    ),
    true,
  );
  assert.equal(
    healthAppleRecording(
      { ...original, artist: "NCT", title: "Light" },
      { ...hit, artist: "NCT U", album: "Other" },
    ),
    false,
  );
  for (const change of [
    { artist: "Wanna One & Voice" },
    { artist: "Another" },
    { album: "Motion Live" },
    { album: null },
    { durationMs: 201251 },
    { title: "Light (Live)" },
    { title: "Light (Remix)" },
    { title: "Light (feat. Voice)" },
  ])
    assert.equal(healthAppleRecording(original, { ...hit, ...change }), false);
  for (const title of [
    "Light (Live)",
    "Light (\ub77c\uc774\ube0c)",
    "Light (Remix)",
    "Light (feat. Voice)",
    "Light (\ucf1c\uc918) (Live)",
  ])
    assert.equal(healthAppleRecording({ ...original, title }, hit), false);
  assert.equal(healthAppleRecording({ ...original, artist: "BTS (\uac00\ub098)" }, hit), false);
  assert.equal(
    healthAppleRecording({ ...original, artist: "Other" }, { ...hit, artist: "Other" }),
    false,
  );
  assert.equal(healthAppleRecording(original, { ...hit, title: "Light (\uac00\ub098)" }), false);
  assert.equal(
    healthAppleRecording({ ...original, artist: "NCT" }, { ...hit, artist: "NCT U" }),
    false,
  );
});
