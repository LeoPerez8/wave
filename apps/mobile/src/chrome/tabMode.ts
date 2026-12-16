/**
 * The tab layout a session uses: Android defaults to `ui-switch`, and `EXPO_PUBLIC_WAVE_TABS`
 * ([configured]) can still select another for controlled comparisons. Other platforms keep
 * Core's default tab mode.
 */
export const tabModeFor = (platform: string, configured: string | undefined) =>
  configured ?? (platform === "android" ? "ui-switch" : undefined);

/** Whether the native tab host shows the tabs: on Android under `ui-switch`. */
export const usesNativeTabHost = (platform: string, uiSwitch: boolean) =>
  platform === "android" && uiSwitch;
