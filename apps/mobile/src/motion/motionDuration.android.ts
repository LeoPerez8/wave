import { useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { makeMutable, ReduceMotion } from "react-native-reanimated";
import { WaveGlass } from "@/glass/waveGlass";

// Reanimated clocks its own frames. Android already scales native ValueAnimators.
// Keep a copy on each runtime so neither rows nor JS deadlines need a synchronous hop.
let scale = WaveGlass.animatorDurationScale();
const uiScale = makeMutable(scale);
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const reduced = () => scale === 0;
export const useReducedMotion = () => useSyncExternalStore(subscribe, reduced);

AppState.addEventListener("change", (state) => {
  if (state !== "active") return;
  const wasReduced = reduced();
  scale = WaveGlass.animatorDurationScale();
  uiScale.set(scale);
  if (wasReduced !== reduced()) for (const listener of listeners) listener();
});

export const motionDuration = (ms: number) => ms * scale;

export function layoutDuration(ms: number) {
  "worklet";
  return ms * uiScale.get();
}

// Reanimated's system flag is frozen at startup. Our duration already reflects
// the current Android setting, including a return from zero.
export function timingConfig(duration: number) {
  "worklet";
  return { duration, reduceMotion: duration ? ReduceMotion.Never : ReduceMotion.Always };
}
