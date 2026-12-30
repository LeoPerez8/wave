import type { ComponentType } from "react";
import type { NativeSyntheticEvent, ViewProps } from "react-native";

/** The crossfade a change goes with: the view keeps its clock and turns on its beat. */
export interface LiquidMix {
  readonly fade: number;
  /** When it began, on Android's uptime clock. */
  readonly startedAt: number;
  readonly lengthMs: number;
  readonly beatInMs: number | null;
  readonly periodMs: number | null;
}

export interface LiquidProps extends ViewProps {
  durationMs: number;
  direct?: boolean;
  dragAmount?: number;
  dragSpeed?: number;
  dragFocus?: number;
  interval?: number;
  sequence?: number;
  direction?: "left" | "right" | "up" | "down";
  subtle?: boolean;
  mix?: LiquidMix | undefined;
  /** Playback stands still, and a mix's change with it. */
  held?: boolean;
  onSettled?: (event: NativeSyntheticEvent<{ sequence: number }>) => void;
}

// Non-Android renderers keep the original hierarchy and gesture owners.
export const LiquidHost: ComponentType<LiquidProps> | null = null;
