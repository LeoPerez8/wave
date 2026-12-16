/**
 * Desktop tests only: loads `NativeVisibilitySurface` with its worklets built as Metro builds
 * them and Reanimated's mappers modelled (`mappingReanimated`), on a platform whose native
 * `TabSurface` has [attributes].
 */
import { loadWithStubs, mappingReanimated, stubModule } from "../perf/renderHarness.ts";

export const loadSurface = async (
  attributes: Record<string, boolean> | null,
  platform: "android" | "web" = "android",
) => {
  Object.assign(globalThis, {
    IS_REACT_ACT_ENVIRONMENT: true,
    expo: {
      getViewConfig: () => {
        if (attributes === null) throw new Error("Method not implemented.");
        return { validAttributes: attributes, directEventTypes: {} };
      },
    },
  });
  return loadWithStubs<
    [typeof import("./NativeVisibilitySurface.tsx"), typeof import("react-native-reanimated")]
  >(
    [import.meta.resolve("./NativeVisibilitySurface.tsx"), mappingReanimated],
    {
      "react-native": stubModule(`export const Platform = { OS: ${JSON.stringify(platform)} };`),
      expo: stubModule(
        attributes === null
          ? 'export const requireNativeView = () => { throw new Error("native view"); };'
          : 'export const requireNativeView = () => "WaveTabSurface";',
      ),
      "react-native-reanimated": mappingReanimated,
    },
    { worklets: true },
  );
};
