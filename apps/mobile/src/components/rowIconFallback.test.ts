import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// #3487: an app updated over the air on an older binary lacks the native view. Its rows keep
// Tabler's own icon, with no component around it.
test("without the native view a row's icon is Tabler's", async () => {
  Object.assign(globalThis, { expo: { getViewConfig: () => null } });
  const [{ rowIcon }] = await loadWithStubs<[{ rowIcon: (icon: unknown) => unknown }]>(
    [import.meta.resolve("./rowIcon.tsx")],
    {
      "react-native": stubModule(`
        export const Platform = { OS: "android" };
        export const processColor = colour => colour;
      `),
      "react-native-svg": stubModule(`export const Svg = "Svg", Path = "Path";`),
      expo: stubModule(`export const requireNativeView = () => { throw new Error("no view"); };`),
    },
  );
  const Icon = () => null;
  assert.equal(rowIcon(Icon), Icon);
});
