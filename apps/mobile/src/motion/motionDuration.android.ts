import { AppState } from "react-native";
import { makeMutable } from "react-native-reanimated";
import { WaveGlass } from "@/glass/waveGlass";

// Reanimated clocks its own frames. Android already scales native ValueAnimators.
// Keep a copy on each runtime so neither rows nor JS deadlines need a synchronous hop.
let scale = WaveGlass.animatorDurationScale();
const uiScale = makeMutable(scale);
AppState.addEventListener("change", (state) => {
  if (state !== "active") return;
  scale = WaveGlass.animatorDurationScale();
  uiScale.set(scale);
});

export const motionDuration = (ms: number) => ms * scale;

export function layoutDuration(ms: number) {
  "worklet";
  return ms * uiScale.get();
}
