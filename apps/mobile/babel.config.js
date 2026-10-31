// #863's proof only: EXPO_PUBLIC_WAVE_WORKLET_BUNDLE=1 turns on Worklets' Bundle Mode, which needs
// the plugin's own options, so Expo's preset mustn't add it. Without the flag this is Expo's default.
// Resolved by path: Gradle's bundle task runs Babel from elsewhere, where pnpm doesn't link the preset.
const preset = require.resolve("babel-preset-expo", {
  paths: [require.resolve("expo/package.json")],
});

module.exports = (api) => {
  const bundleMode = process.env.EXPO_PUBLIC_WAVE_WORKLET_BUNDLE === "1";
  api.cache.using(() => bundleMode);
  return bundleMode
    ? {
        presets: [[preset, { worklets: false, reanimated: false }]],
        plugins: [
          [
            require.resolve("react-native-worklets/plugin"),
            { bundleMode: true, importForwarding: { moduleNames: ["@wave/core"] } },
          ],
        ],
      }
    : { presets: [preset] };
};
