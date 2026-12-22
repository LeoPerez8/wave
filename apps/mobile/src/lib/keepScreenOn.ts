/**
 * Keeps the phone's screen on while anyone asks for it (Party Requests' QR code, Karaoke). The
 * window has one flag for the whole app, so the holders are counted here and it goes off only
 * when the last one lets go. Outside Wave nobody holds it: the flag is set again on the way back,
 * on a new window too if Android made one meanwhile.
 */
import { useEffect } from "react";
import { AppState, Platform } from "react-native";

import { WaveNative } from "@/native/waveNative";

let holders = 0;
let on = false;

const apply = (): void => {
  const next = holders > 0 && AppState.currentState !== "background";
  if (next === on) return;
  on = next;
  WaveNative.partyScreenAwake(next);
};

if (Platform.OS === "android") AppState.addEventListener("change", apply);

/** Holds the screen on until the returned function is called. */
export const keepScreenOn = (): (() => void) => {
  if (Platform.OS !== "android") return () => {};
  let held = true;
  holders++;
  apply();
  return () => {
    if (!held) return;
    held = false;
    holders--;
    apply();
  };
};

/** Holds the screen on while [active], until the component leaves or is hidden. */
export const useKeepScreenOn = (active: boolean): void => {
  useEffect(() => (active ? keepScreenOn() : undefined), [active]);
};
