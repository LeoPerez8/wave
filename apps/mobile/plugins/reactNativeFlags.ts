/**
 * React Native feature flags Wave sets in the generated MainApplication.kt (#1612).
 * `withReactNativeFlags.ts` applies them at prebuild, since the android folder isn't checked in.
 *
 * `loadReactNative(this)` sets React Native's flags for the release level (stable) itself, and a
 * second `override` throws, so Wave replaces them right after it with
 * `dangerouslyForceOverride`: the stable defaults plus Wave's flags. It returns the flags read
 * before the swap, which keep their old value; the log names them, and nothing should be there.
 */

const BEGIN = "    // @generated begin wave-react-native-flags (plugins/reactNativeFlags.ts)";
const END = "    // @generated end wave-react-native-flags";
const LOAD = "loadReactNative(this)";
const IDENTIFIER = /^[a-z][A-Za-z0-9]*$/;

const block = (flags: Readonly<Record<string, boolean>>): string[] => [
  BEGIN,
  "    com.facebook.react.internal.featureflags.ReactNativeFeatureFlags.dangerouslyForceOverride(",
  "      object : com.facebook.react.internal.featureflags.ReactNativeNewArchitectureFeatureFlagsDefaults() {",
  ...Object.entries(flags).map(
    ([name, value]) => `        override fun ${name}(): Boolean = ${value}`,
  ),
  "      },",
  "    )?.let { read -> android.util.Log.w(\"WaveFlags\", \"Read before Wave's override: $read\") }",
  END,
];

/** Puts [flags] into MainApplication.kt after React Native loads; replaces an earlier run's. */
export const overrideReactNativeFlags = (
  mainApplication: string,
  flags: Readonly<Record<string, boolean>>,
): string => {
  const bad = Object.keys(flags).find((name) => !IDENTIFIER.test(name));
  if (bad !== undefined) throw new Error(`"${bad}" isn't a React Native feature flag name`);
  const all = mainApplication.split("\n");
  const begin = all.indexOf(BEGIN);
  const end = all.indexOf(END);
  const lines = begin === -1 || end < begin ? all : [...all.slice(0, begin), ...all.slice(end + 1)];
  const load = lines.findIndex((line) => line.trim() === LOAD);
  if (load === -1)
    throw new Error(`MainApplication.kt has no \`${LOAD}\` line to set React Native's flags after`);
  if (Object.keys(flags).length === 0) return lines.join("\n");
  return [...lines.slice(0, load + 1), ...block(flags), ...lines.slice(load + 1)].join("\n");
};
