import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, Fragment } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ GlassSurface }] = await loadWithStubs<[typeof import("./Glass.tsx")]>(
  [import.meta.resolve("./Glass.tsx")],
  {
    "react-native": stubModule(`
      export const Platform = { OS: "android", Version: 33 }, StyleSheet = {}, View = "view";
    `),
    "@/perf/perf": stubModule("export const PERF_ENABLED = false, registerPerfMeta = () => {};"),
    "@/settings/glass": stubModule(
      "export const currentGlassSettings = null, useAppliedGlassSettings = null;",
    ),
    "@/theme/useThemeColor": stubModule('export const useThemeColor = () => "#112233";'),
    "./phoneEffects": stubModule('export const usePhoneEffects = () => "full";'),
    "./waveGlass": stubModule('export const NativeGlassView = "glass", WaveGlass = {};'),
  },
);

test("release glass shares a backdrop while each surface keeps its own effects", () => {
  const surface = (blur: number, refraction: number) =>
    createElement(GlassSurface, {
      backdropId: "tabs",
      cornerRadius: 24,
      glass: { blur, refraction, tint: 50, rim: 40 },
    });
  let tree: ReactTestRenderer | undefined;
  try {
    act(() => {
      tree = create(createElement(Fragment, null, surface(24, 12), surface(30, 6)));
    });
    assert.deepEqual(
      tree!.root
        .findAllByType("glass" as never)
        .map(({ props }) => [
          props.backdropNativeId,
          props.coalesce,
          props.blurRadius,
          props.refraction,
          props.rim,
        ]),
      [
        ["tabs", true, 24, 12, 40],
        ["tabs", true, 30, 6, 40],
      ],
    );
  } finally {
    act(() => tree?.unmount());
  }
});
