/// <reference types="node" />
// The launch splash leaves natively, as Android hands it to the app, so the
// timing is mirrored in Kotlin (`LaunchLogoExit.kt`, which has Core's cases as
// JVM tests). This fails when its numbers drift from Core's `LAUNCH_LOGO`, the
// source the splash's moving logo is built from too.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

import { LAUNCH_LOGO, launchLogoWaves, LOGO_WAVES, MOTION_MS } from "@wave/core";

const constants = (file: string) => {
  const kotlin = readFileSync(
    new URL(
      `../../modules/wave-native/android/src/main/java/expo/modules/wavenative/launch/${file}`,
      import.meta.url,
    ),
    "utf8",
  );
  return (name: string): number => {
    const match = new RegExp(`const val ${name} = (-?[\\d_.]+)[Lf]`).exec(kotlin);
    assert.ok(match, `${file} declares ${name}`);
    return Number(match[1]!.replaceAll("_", ""));
  };
};

describe("LaunchLogoExit.kt", () => {
  test("keeps the native fade duration in step with Core", () => {
    assert.equal(constants("LaunchLogoExit.kt")("FADE_MS"), LAUNCH_LOGO.fadeMs);
  });
});

describe("OpeningWave.kt", () => {
  test("starts from the logo the splash draws", () => {
    const constant = constants("OpeningWave.kt");
    assert.equal(constant("DURATION_MS"), MOTION_MS.openingWave);
    assert.equal(constant("CYCLE_MS"), LAUNCH_LOGO.cycleMs);
    assert.equal(constant("ANDROID_12_MOTION_MS"), LAUNCH_LOGO.android12MotionMs);
    assert.equal(constant("STROKE"), LOGO_WAVES.stroke);
    assert.equal(constant("AMPLITUDE"), LOGO_WAVES.amplitude);
    assert.equal(constant("PERIOD"), LOGO_WAVES.period);
    assert.equal(constant("GAP"), LOGO_WAVES.gap);
    assert.equal(constant("CREST_TOP"), LOGO_WAVES.crestX.top);
    assert.equal(constant("CREST_BOTTOM"), LOGO_WAVES.crestX.bottom);
    const scale = launchLogoWaves().top.stroke / LOGO_WAVES.stroke;
    assert.ok(Math.abs(constant("LOGO_SCALE") - scale) < 0.01, `the logo's scale is ${scale}`);
    assert.equal(constants("OpeningWaveMotion.kt")("ICON_DP"), LAUNCH_LOGO.size);
  });
});
