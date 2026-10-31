// #863's proof only: EXPO_PUBLIC_WAVE_WORKLET_BUNDLE=1 turns on Worklets' Bundle Mode, which needs
// the plugin's own options, so Expo's preset mustn't add it. Without the flag this is Expo's default.
module.exports = (api) => {
  const bundleMode = process.env.EXPO_PUBLIC_WAVE_WORKLET_BUNDLE === "1";
  api.cache.using(() => bundleMode);
  return bundleMode
    ? {
        presets: [["babel-preset-expo", { worklets: false, reanimated: false }]],
        plugins: [
          [
            "react-native-worklets/plugin",
            { bundleMode: true, importForwarding: { moduleNames: ["@wave/core"] } },
          ],
        ],
      }
    : { presets: ["babel-preset-expo"] };
};
