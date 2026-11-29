import { requireNativeView } from "expo";
import type { ComponentType, ReactNode, Ref } from "react";
import type { ViewProps } from "react-native";

/** What JS tells the box when it hears a press the box may not have seen (WavePressView.kt). */
export interface NativePressHandle {
  /** JS's press-in, with its touch event's timestamp; ignored for a touch the box showed. */
  pressIn(stamp: number): Promise<void>;
  /** JS's press-out, with its touch event's timestamp. */
  release(stamp: number): Promise<void>;
}

export interface NativePressProps extends ViewProps {
  /** How far a full press sinks (0.04 = 4 %). */
  readonly depth: number;
  /** Looks pressed without a touch of its own, with the press's timing. */
  readonly highlighted: boolean;
  /** Only dims, with no sink. */
  readonly reduceMotion: boolean;
  /** A disabled press doesn't move. */
  readonly pressEnabled: boolean;
  readonly children?: ReactNode;
  readonly ref?: Ref<NativePressHandle>;
}

/**
 * The box around every `Press` that sinks and dims it on the UI thread from the finger down,
 * whatever JS is doing (#1610, see WavePressView.kt).
 */
export const NativePress: ComponentType<NativePressProps> = requireNativeView<NativePressProps>(
  "WaveGlass",
  "WavePress",
);
