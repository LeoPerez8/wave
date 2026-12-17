/**
 * The tab layout a session uses: Core's default tab mode on every platform, as on `main`.
 * `EXPO_PUBLIC_WAVE_TABS` ([configured]) opts a bundle into another, such as `ui-switch` for an
 * A/B; Android no longer defaults to `ui-switch`, which the fast-profile A/B found slower
 * (`docs/performance/2254-fast-ab.md`, #2346).
 */
export const tabModeFor = (_platform: string, configured: string | undefined) => configured;

/** Whether the native tab host shows the tabs: on Android under an opted-in `ui-switch`. */
export const usesNativeTabHost = (platform: string, uiSwitch: boolean) =>
  platform === "android" && uiSwitch;
