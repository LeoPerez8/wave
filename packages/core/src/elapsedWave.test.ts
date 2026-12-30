import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { elapsedWavePath, scrubberWavePath } from "./index.ts";

describe("elapsedWavePath", () => {
  test("at 0:00 there is no wave: the line is entirely flat", () => {
    assert.equal(elapsedWavePath({ length: 0, wavelength: 8, amplitude: 2 }), "");
  });

  test("a playhead on a whole number of half-waves draws the underline's wave up to it, ending on the centre line", () => {
    // Same shape as wavePath: centre at y = amplitude, crest first.
    assert.equal(elapsedWavePath({ length: 8, wavelength: 8, amplitude: 2 }), "M0 2Q2 -2 4 2T8 2");
  });

  test("between half-waves, the last one is a smaller copy that lands on the centre line exactly at the playhead", () => {
    // Third half-wave (a crest), half grown: half as wide and half as tall.
    assert.equal(
      elapsedWavePath({ length: 10, wavelength: 8, amplitude: 2 }),
      "M0 2Q2 -2 4 2T8 2Q9 0 10 2",
    );
  });

  test("a growing trough bends down, continuing the wave's alternation", () => {
    assert.equal(
      elapsedWavePath({ length: 6, wavelength: 8, amplitude: 2 }),
      "M0 2Q2 -2 4 2Q5 4 6 2",
    );
  });

  test("a playhead short of the first half-wave draws just that small crest", () => {
    assert.equal(elapsedWavePath({ length: 1, wavelength: 8, amplitude: 2 }), "M0 2Q0.5 1 1 2");
  });

  test("earlier half-waves stay put as the playhead moves on: the wave is still", () => {
    for (const length of [13, 15]) {
      assert.ok(
        elapsedWavePath({ length, wavelength: 8, amplitude: 2 }).startsWith(
          "M0 2Q2 -2 4 2T8 2T12 2",
        ),
      );
    }
  });
});

test("a drag raises the wave next to the dot, keeping the far end still and the join centred", () => {
  const shape = { length: 127, wavelength: 16, amplitude: 2.5 };
  const d = elapsedWavePath({ ...shape, lift: 8.1 });
  assert.ok(d.startsWith("M0 2.5Q4 -2.5 8 2.5T16 2.5"));
  // The crest or trough 19 dp behind the dot reaches 10.6 dp at full speed.
  assert.match(d, /Q108 23.7 112 2.5/);
  assert.match(d, /Q123.5 [\d.]+ 127 2.5$/);
});

test("a short pulse rises at its destination while the rest of the elapsed wave stays still", () => {
  const shape = { length: 144, wavelength: 16, amplitude: 2.5 };
  const still = elapsedWavePath(shape);
  const pulsing = elapsedWavePath({
    ...shape,
    pulse: { position: 80, lift: 8 },
  });
  assert.notEqual(pulsing, still);
  assert.ok(pulsing.startsWith("M0 2.5Q4 -2.5 8 2.5T16 2.5T24 2.5"));
  assert.match(pulsing, /Q76 22\.5\d+ 80 2\.5/);
});

test("the scrubber pulse can broaden its traveling crest while the default reach stays local", () => {
  const shape = { width: 400, position: 0, wavelength: 16, amplitude: 2.5 };
  const narrow = scrubberWavePath({ ...shape, pulse: { position: 100, lift: 8 } });
  const broad = scrubberWavePath({
    ...shape,
    pulse: { position: 100, lift: 8, reach: shape.width * 0.105 },
  });
  assert.notEqual(broad, narrow);
  const narrowControl = Number(narrow.match(/Q132 ([-\d.]+) 136/)?.[1]);
  const broadControl = Number(broad.match(/Q132 ([-\d.]+) 136/)?.[1]);
  assert.ok(Math.abs(broadControl) > Math.abs(narrowControl));
});
