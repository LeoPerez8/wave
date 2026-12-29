import type { ComponentType } from "react";
import type { NativeSyntheticEvent, ViewProps } from "react-native";

export interface LiquidProps extends ViewProps {
  durationMs: number;
  interval?: number;
  sequence?: number;
  direction?: "left" | "right" | "up" | "down";
  subtle?: boolean;
  onSettled?: (event: NativeSyntheticEvent<{ sequence: number }>) => void;
}

// Non-Android renderers keep the original hierarchy and gesture owners.
export const LiquidHost: ComponentType<LiquidProps> | null = null;
