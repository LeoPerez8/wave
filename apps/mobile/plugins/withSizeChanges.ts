import { withAndroidManifest, type ConfigPlugin } from "expo/config-plugins";

import { handleSizeChanges } from "./sizeChanges.ts";

/** Prebuild keeps Wave's screen through a new text or display size. */
export const withSizeChanges: ConfigPlugin = (config) =>
  withAndroidManifest(config, (mod) => {
    mod.modResults = handleSizeChanges(mod.modResults);
    return mod;
  });
