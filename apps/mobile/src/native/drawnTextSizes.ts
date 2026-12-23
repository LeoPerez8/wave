import type { DrawnTextSizes } from "@wave/core";
import { useWindowDimensions } from "react-native";

import { WaveNative } from "./waveNative";

/** The largest text read from the phone, in sp: past it Android enlarges by next to nothing. */
const LARGEST = 100;

let last: { readonly fontScale: number; readonly sizes: DrawnTextSizes } | undefined;

/** What the phone draws text at (Core's `DrawnTextSizes`) at [fontScale], read once for each. */
export const drawnTextSizes = (fontScale: number): DrawnTextSizes => {
  if (last?.fontScale !== fontScale) {
    const read = fontScale === 1 ? null : WaveNative.drawnTextSizes?.(fontScale, LARGEST);
    last = { fontScale, sizes: read ?? [0, fontScale] };
  }
  return last.sizes;
};

/** `drawnTextSizes` at the font scale now. */
export const useDrawnTextSizes = (): DrawnTextSizes =>
  drawnTextSizes(useWindowDimensions().fontScale);
