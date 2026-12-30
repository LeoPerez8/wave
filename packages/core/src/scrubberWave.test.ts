import assert from "node:assert/strict";
import { test } from "node:test";

import { scrubberWavePath } from "./index.ts";

const shape = { width: 160, wavelength: 16, amplitude: 2.5 };

test("one full-width wave keeps a global phase as the color boundary moves", () => {
  const left = scrubberWavePath({ ...shape, position: 32 });
  const right = scrubberWavePath({ ...shape, position: 112 });
  assert.equal(left, right);
  assert.match(left, /^M0 2.5Q4 -2.5 8 2.5Q12 7.5 16 2.5/);
  assert.match(left, /Q156 7\.5 160 2\.5$/);
});

test("touch and speed lift affect both lobes around the playhead without moving the join", () => {
  const rest = scrubberWavePath({ ...shape, position: 80 });
  const touched = scrubberWavePath({ ...shape, position: 80, lift: 1.4 });
  const fast = scrubberWavePath({ ...shape, position: 80, lift: 8.1 });
  assert.notEqual(touched, rest);
  assert.notEqual(fast, touched);
  // The half-waves on either side share the same baseline endpoint at x = 80.
  assert.match(fast, /Q76 [^ ]+ 80 2\.5Q84 [^ ]+ 88 /);
  assert.equal(scrubberWavePath({ ...shape, position: 80, lift: 0 }), rest);
});

test("reversal moves the lift while both bar ends stay anchored", () => {
  const left = scrubberWavePath({ ...shape, position: 8, lift: 6.7 });
  const right = scrubberWavePath({ ...shape, position: 152, lift: 6.7 });
  assert.notEqual(left, right);
  assert.match(left, /^M0 [^Q]+Q4 -[^ ]+ 8 [^Q]+/);
  assert.match(right, /Q156 [^ ]+ 160 [^ ]+$/);
});

test("play and lyric pulses alter the same continuous wave on either side of its boundary", () => {
  const rest = scrubberWavePath({ ...shape, position: 0 });
  const playing = scrubberWavePath({ ...shape, position: 0, pulse: { position: 80, lift: 8 } });
  const lyric = scrubberWavePath({ ...shape, position: 80, pulse: { position: 80, lift: 8 } });
  assert.notEqual(playing, rest);
  assert.notEqual(lyric, scrubberWavePath({ ...shape, position: 80 }));
  // The pulse crosses the elapsed/remaining join continuously; no lobe is restarted there.
  assert.match(lyric, /Q76 [^ ]+ 80 2\.5Q84 [^ ]+ 88 /);
});

test("clamps the playhead at either edge and keeps a full-width path", () => {
  const start = scrubberWavePath({ ...shape, position: -10 });
  const end = scrubberWavePath({ ...shape, position: 170 });
  assert.match(start, /^M0 /);
  assert.match(end, /^M0 /);
  assert.match(start, /160 [^ ]+$/);
  assert.match(end, /160 [^ ]+$/);
});
