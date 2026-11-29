import { withMainApplication, type ConfigPlugin } from "expo/config-plugins";

import { overrideReactNativeFlags } from "./reactNativeFlags.ts";

/**
 * React Native flags Wave turns on over the stable release level (#1612,
 * docs/performance/1612-text-layout-art-experiment.md says what each was measured to do).
 */
export const REACT_NATIVE_FLAGS: Readonly<Record<string, boolean>> = {
  enablePreparedTextLayout: true,
  useTraitHiddenOnAndroid: true,
};

/** Prebuild: sets [REACT_NATIVE_FLAGS] in MainApplication.kt, right after React Native loads. */
export const withReactNativeFlags: ConfigPlugin = (config) =>
  withMainApplication(config, (mod) => {
    if (mod.modResults.language !== "kt")
      throw new Error("withReactNativeFlags edits a Kotlin MainApplication only");
    mod.modResults.contents = overrideReactNativeFlags(mod.modResults.contents, REACT_NATIVE_FLAGS);
    return mod;
  });
