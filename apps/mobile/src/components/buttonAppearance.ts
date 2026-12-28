import { ICON } from "@wave/core";

import type { ThemeColor } from "../theme/useThemeColor.ts";

export type ButtonTone =
  "accent" | "primary" | "on-glass" | "destructive" | "secondary" | "highlight";
export type ButtonHaptic = "selection" | "impact";

const INK = {
  accent: "accent",
  primary: "foreground",
  "on-glass": "foreground",
  destructive: "destructive",
  secondary: "secondary",
  highlight: "highlight",
} as const satisfies Record<ButtonTone, ThemeColor>;

export type IconButtonAppearance = {
  size?: number;
  iconSize?: number;
  strokeWidth?: number;
  tone?: ButtonTone;
  disabled?: boolean;
  disabledTone?: ThemeColor;
  haptic?: ButtonHaptic;
  depth?: number;
};

/** Defaults match the original icon button; overrides preserve existing controls. */
export function iconButtonAppearance({
  size = 48,
  iconSize = ICON.button.size,
  strokeWidth = ICON.button.stroke,
  tone = "accent",
  disabled = false,
  disabledTone = "tertiary",
  haptic = "selection",
  depth = 0.1,
}: IconButtonAppearance = {}) {
  return { color: disabled ? disabledTone : INK[tone], size, iconSize, strokeWidth, haptic, depth };
}

export type TextButtonVariant = "text" | "pill" | "primary";

export function textButtonAppearance({
  variant = "text",
  tone = "accent",
  disabled = false,
  selected = false,
}: {
  variant?: TextButtonVariant;
  tone?: ButtonTone;
  disabled?: boolean;
  selected?: boolean;
} = {}): { color: ThemeColor; background: ThemeColor | null } {
  if (variant === "primary")
    return disabled
      ? { color: "secondary", background: "fill" }
      : { color: "on-accent", background: "accent" };
  return {
    color: disabled
      ? "secondary"
      : variant === "pill" && selected && tone !== "secondary"
        ? "on-accent"
        : variant === "pill" && tone === "secondary" && selected
          ? "foreground"
          : INK[tone],
    background: (variant === "pill" && tone !== "secondary" && selected
      ? "accent"
      : variant === "pill"
        ? "fill"
        : null) as ThemeColor | null,
  };
}
