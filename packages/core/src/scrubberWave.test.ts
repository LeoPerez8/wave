import assert from "node:assert/strict";
import { test } from "node:test";

import { scrubberWavePath, scrubberWaveSegments } from "./index.ts";

const shape = { width: 160, wavelength: 16, amplitude: 2.5 };

test("one full-width wave keeps a global phase as the color boundary moves", () => {
  const left = scrubberWavePath({ ...shape, position: 32 });
  const right = scrubberWavePath({ ...shape, position: 112 });
  assert.equal(left, right);
  assert.match(left, /^M0 0Q4 -5 8 0Q12 5 16 0/);
  assert.match(left, /Q156 5 160 0$/);
});

test("touch and speed lift affect both lobes around the playhead without moving the join", () => {
  const rest = scrubberWavePath({ ...shape, position: 80 });
  const touched = scrubberWavePath({ ...shape, position: 80, lift: 1.4 });
  const fast = scrubberWavePath({ ...shape, position: 80, lift: 8.1 });
  assert.notEqual(touched, rest);
  assert.notEqual(fast, touched);
  // The half-waves on either side share the same baseline endpoint at x = 80.
  assert.match(fast, /Q76 [^ ]+ 80 0Q84 [^ ]+ 88 0/);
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
  assert.match(lyric, /Q76 [^ ]+ 80 0Q84 [^ ]+ 88 0/);
});

test("fractional endpoints and combined drag and pulse stay within the true crest", () => {
  const d = scrubberWavePath({
    width: 157.3,
    position: 78.4,
    wavelength: 16,
    amplitude: 2.5,
    lift: 8.1,
    pulse: { position: 78.4, lift: 8 },
  });
  assert.match(d, /^M0 0/);
  assert.match(d, /157\.3 /);

  let y = 0;
  let maximum = 0;
  for (const [, , controlText, , endText] of d.matchAll(
    /Q(-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+)/g,
  )) {
    const control = Number(controlText);
    const end = Number(endText);
    maximum = Math.max(maximum, Math.abs(y), Math.abs(end));
    const denominator = y - 2 * control + end;
    const extremum = denominator === 0 ? -1 : (y - control) / denominator;
    if (extremum > 0 && extremum < 1) {
      const t = extremum;
      const at = (1 - t) ** 2 * y + 2 * (1 - t) * t * control + t ** 2 * end;
      maximum = Math.max(maximum, Math.abs(at));
    }
    y = end;
  }
  assert.ok(maximum <= 18.6, `actual quadratic crest ${maximum} stays within 18.6 dp`);
});

test("clamps the playhead at either edge and keeps a full-width path", () => {
  const start = scrubberWavePath({ ...shape, position: -10 });
  const end = scrubberWavePath({ ...shape, position: 170 });
  assert.match(start, /^M0 /);
  assert.match(end, /^M0 /);
  assert.match(start, /160 [^ ]+$/);
  assert.match(end, /160 [^ ]+$/);
});

test("bounded elapsed and remaining paths meet at the moving playhead without a clip", () => {
  const { elapsed, remaining } = scrubberWaveSegments({
    width: 160,
    position: 74.25,
    wavelength: 16,
    amplitude: 2.5,
    lift: 8.1,
    pulse: { position: 80, lift: 8 },
  });
  assert.match(elapsed, /^M0 0/);
  assert.match(elapsed, /74\.25 /);
  assert.match(remaining, /^M74\.25 /);
  assert.match(remaining, /160 /);
  const endpoint = elapsed.match(/([\d.]+) (-?[\d.]+)$/);
  assert.deepEqual(remaining.match(/^M([\d.]+) (-?[\d.]+)/)?.slice(1), endpoint?.slice(1));
});

test("unknown duration can show a quiet full wave without elapsed progress", () => {
  const { elapsed, remaining } = scrubberWaveSegments({ ...shape, position: 0 });
  assert.equal(elapsed, "");
  assert.match(remaining, /^M0 0/);
  assert.match(remaining, /160 /);
});

test("resting split paths preserve elapsed progress at the playhead", () => {
  const { elapsed, remaining } = scrubberWaveSegments({ ...shape, position: 74.25 });
  assert.match(elapsed, /^M0 0/);
  assert.match(elapsed, /74\.25 /);
  assert.match(remaining, /^M74\.25 /);
  assert.match(remaining, /160 /);
});
