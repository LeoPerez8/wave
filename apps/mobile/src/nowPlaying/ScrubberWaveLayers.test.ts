import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { ghostWaveFrame, scrubberWavePath } from "@wave/core";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ ScrubberWaveLayers, scrubberWaveHeight }] = await loadWithStubs<
  [typeof import("./ScrubberWaveLayers.tsx")]
>([import.meta.resolve("./ScrubberWaveLayers.tsx")], {
  "react-native-svg": stubModule(`
    export default "svg";
    export const Circle = "circle", ClipPath = "clipPath", Defs = "defs", G = "group", Path = "path", Rect = "rect";
  `),
  "react-native-reanimated": stubModule(
    `export const createAnimatedComponent = component => component;`,
  ),
});

test("elapsed and remaining strokes share the centred wave, clip frame and marker axis", () => {
  let renderer!: ReactTestRenderer;
  const d = scrubberWavePath({
    width: 160,
    position: 74,
    wavelength: 16,
    amplitude: 2.5,
    lift: 8.1,
    pulse: { position: 79.3, lift: 8 },
  });
  const ghost = ghostWaveFrame({
    from: 74,
    to: 160,
    phase: 0.7,
    wavelength: 16,
    amplitude: 2.5,
  });
  act(() => {
    renderer = create(
      createElement(ScrubberWaveLayers, {
        width: 160,
        height: 72,
        centre: 36,
        overhang: 17,
        waveProps: { d, strokeWidth: 4 },
        clipProps: { x: 0, y: -36, width: 74, height: 72 },
        ghostProps: { d: ghost.d, strokeOpacity: ghost.opacity },
        dotProps: { cx: 74, r: 8 },
        accent: "teal",
        tertiary: "pewter",
      }),
    );
  });

  const group = renderer.root.findByType("group" as never);
  assert.equal(group.props.transform, "translate(17 36)");

  const waves = renderer.root
    .findAllByType("path" as never)
    .filter((path) => path.props.animatedProps?.d === d);
  assert.equal(
    waves.length,
    2,
    "one elapsed stroke and one remaining stroke use the same rendered path",
  );
  assert.deepEqual(
    waves.map((path) => path.props.stroke),
    ["pewter", "teal"],
  );
  assert.ok(
    waves.every((path) => path.props.transform === undefined),
    "neither stroke is independently shifted",
  );

  const clip = renderer.root.findByType("clipPath" as never);
  assert.equal(clip.props.id, "scrubber-elapsed");
  const bounds = renderer.root.findByType("rect" as never).props.animatedProps;
  assert.deepEqual(bounds, { x: 0, y: -36, width: 74, height: 72 });

  const marker = renderer.root.findByType("circle" as never);
  assert.equal(marker.props.cy, 0, "the marker sits on the same local horizontal axis");
  assert.equal(marker.props.animatedProps.cx, 74, "the marker follows the clip edge");
  assert.match(d, /^M0 0/, "the full-width path uses the marker's local baseline");
  assert.match(ghost.d, /^M74\.0 0\.00L/, "the ghost starts on that same baseline");

  const overlay = renderer.root
    .findAllByType("path" as never)
    .find((path) => path.props.animatedProps?.d === ghost.d);
  assert.ok(overlay, "the ghost overlay is rendered as its own path");
  assert.equal(overlay.props.stroke, "teal", "the overlay uses the accent above the quiet wave");
  assert.equal(overlay.props.strokeWidth, 2, "the ghost keeps the scrubber's resting bar width");
  assert.equal(overlay.props.animatedProps.strokeOpacity, ghost.opacity);
  assert.ok(
    Number(ghost.d.match(/^M([\d.]+)/)?.[1]) >= 74,
    "the moving overlay stays on the unplayed side of the playhead",
  );
});

test("a fast-drag plus pulse wave fits inside its allocated height", () => {
  const height = scrubberWaveHeight(2.5, 1.4, 6.7, 8, 4, 18);
  const centre = height / 2;
  const amplitude = 2.5;
  const maximumTouchAndSpeedLift = 8.1;
  const pulseLift = 8;
  const pathExtremum = amplitude + maximumTouchAndSpeedLift + pulseLift;
  const strokeSlack = 4 / 2;

  assert.ok(
    centre >= pathExtremum + strokeSlack,
    "the lower edge includes the real crest and half the stroke width",
  );
  assert.ok(
    height - centre >= pathExtremum + strokeSlack,
    "the upper edge includes the real trough and half the stroke width",
  );
  assert.equal(height, 42, "the path does not reserve control-point distance as visible height");
});

test("Android draws independently bounded elapsed and remaining paths without an SVG clip", () => {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(
      createElement(ScrubberWaveLayers, {
        width: 160,
        height: 42,
        centre: 21,
        overhang: 17,
        android: true,
        waveProps: { d: "M74 0Q80 5 86 0", strokeWidth: 4 },
        elapsedWaveProps: { d: "M0 0Q37 5 74 2", strokeWidth: 4 },
        clipProps: { x: 0, y: -21, width: 74, height: 42 },
        ghostProps: { d: "", strokeOpacity: 0 },
        dotProps: { cx: 74, r: 8 },
        accent: "teal",
        tertiary: "pewter",
      }),
    );
  });

  assert.equal(renderer.root.findAllByType("clipPath" as never).length, 0);
  const waves = renderer.root.findAllByType("path" as never);
  assert.deepEqual(
    waves.slice(0, 2).map((path) => path.props.stroke),
    ["pewter", "teal"],
  );
  assert.equal(waves[0]?.props.animatedProps.d, "M74 0Q80 5 86 0");
  assert.equal(waves[1]?.props.animatedProps.d, "M0 0Q37 5 74 2");
  assert.equal(renderer.root.findByType("circle" as never).props.animatedProps.cx, 74);
});
