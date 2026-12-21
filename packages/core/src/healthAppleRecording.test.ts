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
    artist: "BTS (\ubc29\ud0c4\uc18c\ub144\ub2e8)",
    title: "Move (\uc774\ub3d9)",
  };
  const hit = { ...song, title: "Move", artist: "BTS", album: "Motion - EP", durationMs: 201250 };
  assert.equal(healthAppleRecording(original, hit), true);
  assert.equal(healthAppleRecording({ ...original, title: "\uc774\ub3d9 Move" }, hit), true);
  assert.equal(
    healthAppleRecording({ ...original, title: "\uc774\ub3d9 Move (feat. Voice)" }, hit),
    false,
  );
  assert.equal(
    healthAppleRecording(
      { ...original, title: "\uc774\ub3d9 Move (feat. Voice)" },
      { ...hit, title: "Move (feat. Voice)" },
    ),
    true,
  );
  assert.equal(healthAppleRecording({ ...original, title: "Move (\uc5f0\uc8fc)" }, hit), false);
  assert.equal(
    healthAppleRecording(
      { ...original, artist: "NCT", title: "Move" },
      { ...hit, artist: "NCT U", album: "Motion" },
    ),
    true,
  );
  assert.equal(
    healthAppleRecording(
      { ...original, artist: "NCT", title: "Move" },
      { ...hit, artist: "NCT U", album: "Other" },
    ),
    false,
  );
  for (const change of [
    { artist: "BTS & Voice" },
    { artist: "Another" },
    { album: "Motion Live" },
    { album: null },
    { durationMs: 201251 },
    { title: "Move (Live)" },
    { title: "Move (Remix)" },
    { title: "Move (feat. Voice)" },
  ])
    assert.equal(healthAppleRecording(original, { ...hit, ...change }), false);
  for (const title of [
    "Move (Live)",
    "Move (\ub77c\uc774\ube0c)",
    "Move (Remix)",
    "Move (feat. Voice)",
    "Move (\uc774\ub3d9) (Live)",
  ])
    assert.equal(healthAppleRecording({ ...original, title }, hit), false);
  assert.equal(healthAppleRecording({ ...original, artist: "BTS (\uac00\ub098)" }, hit), false);
  assert.equal(
    healthAppleRecording({ ...original, artist: "Other" }, { ...hit, artist: "Other" }),
    false,
  );
  assert.equal(healthAppleRecording(original, { ...hit, title: "Move (\uac00\ub098)" }), false);
  assert.equal(
    healthAppleRecording({ ...original, artist: "NCT" }, { ...hit, artist: "NCT U" }),
    false,
  );
});
