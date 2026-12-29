import { requireNativeView } from "expo";
import type { LiquidProps } from "./LiquidHost";

export const LiquidHost = requireNativeView<LiquidProps>("WaveGlass", "WaveLiquid");
