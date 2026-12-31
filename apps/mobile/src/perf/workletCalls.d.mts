/**
 * Every function a worklet calls, or hands to what will, that isn't a worklet itself: on the phone
 * the UI thread can't call it, and the app crashes there. As `file: name`, [files] by path, with
 * `@wave/core/…` and `@wave/client/…` for the packages'.
 */
export const workletCalls: (files: Readonly<Record<string, string>>) => string[];
