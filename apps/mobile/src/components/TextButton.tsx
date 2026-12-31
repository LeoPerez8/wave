import { fullRadius } from "@wave/core";
import type { ComponentProps, ReactNode } from "react";
import { StyleSheet, type TextProps } from "react-native";

import { CELL } from "@/catalog/grid";
import { MotionSwap, MotionTint } from "@/motion/MotionSwap";
import { Press } from "@/motion/Press";
import { useThemeColor } from "@/theme/useThemeColor";

import { PlainText } from "./Text";
import { textStyle } from "./textVariants";
import { textButtonAppearance, type ButtonTone, type TextButtonVariant } from "./buttonAppearance";

export type TextButtonProps = Omit<ComponentProps<typeof Press>, "children"> & {
  onPress: NonNullable<ComponentProps<typeof Press>["onPress"]>;
  label: string;
  tone?: ButtonTone;
  variant?: TextButtonVariant;
  selected?: boolean;
  labelProps?: TextProps & { className?: string };
  /**
   * The label's type role and weight, instead of a hand-set class; `labelProps.className` then
   * adds layout only. Left out, the label is Body (500, or 400/600 for a segment).
   */
  labelVariant?: LabelVariant;
  /** The label's ink in place of the tone's, for a ground the theme doesn't know (Now Playing's top). */
  ink?: string | undefined;
  /** Custom content for a choice row or card, retaining the shared press. */
  children?: ReactNode | ((color: string) => ReactNode);
};

/** The roles a text button's label takes, with a weight each allows. */
export type LabelVariant =
  | { variant: "body"; weight?: 400 | 500 | 600 }
  | { variant: "subheadline"; weight?: 400 | 500 }
  | { variant: "footnote"; weight?: 400 | 500 };

/** A text button's least size each way, the touch target; a pill is rounded to it. */
const TARGET = 48;

/** The label's role when left out: Body 500. */
const BODY_LABEL = textStyle("body", { weight: 500, tone: "none" });

const MENU_INSET = { paddingHorizontal: CELL * 1.5, marginHorizontal: -CELL * 1.5 } as const;

/** The side a changing label keeps to: the one it is set to. */
const labelAlign = (props: TextButtonProps["labelProps"]): "start" | "center" | "end" => {
  const set = StyleSheet.flatten(props?.style)?.textAlign;
  if (set === "center" || props?.className?.includes("text-center")) return "center";
  return set === "right" || props?.className?.includes("text-right") ? "end" : "start";
};

/** Text actions and pills, every one pressing through Press. */
export function TextButton({
  label,
  onPress,
  tone = "accent",
  variant = "text",
  selected = false,
  disabled = false,
  opensMenu = false,
  haptic = "selection",
  depth,
  labelProps,
  labelVariant,
  ink,
  children,
  accessibilityRole = "button",
  accessibilityState,
  style,
  className = "",
  ...press
}: TextButtonProps) {
  const look = textButtonAppearance({ variant, tone, disabled, selected });
  const [themed, background] = useThemeColor([look.color, look.background ?? "fill"]);
  const color = !disabled && ink !== undefined ? ink : themed;
  const baseStyle = [
    { minHeight: TARGET, minWidth: TARGET, justifyContent: "center" as const },
    opensMenu && MENU_INSET,
    variant !== "text" && {
      borderRadius: fullRadius(TARGET),
      paddingHorizontal: CELL * 1.5,
      backgroundColor: background,
    },
    style,
  ];
  const role =
    labelVariant === undefined
      ? undefined
      : textStyle(labelVariant.variant, { weight: labelVariant.weight ?? 500, tone: "none" });
  // What the ink stands for, not its colour: a new theme repaints every button at once.
  const content = (typeof children === "function" ? children(color) : children) ?? (
    <MotionSwap
      swapKey={`${label} ${!disabled && ink !== undefined ? "ink" : look.color}`}
      shape={label}
      align={labelAlign(labelProps)}
      hug
    >
      <PlainText
        {...labelProps}
        className={
          role !== undefined
            ? `${role.className} ${labelProps?.className ?? ""}`
            : (labelProps?.className ?? BODY_LABEL.className)
        }
        style={[role?.style, { color }, labelProps?.style]}
      >
        {label}
      </PlainText>
    </MotionSwap>
  );
  const state = {
    disabled,
    ...(variant === "pill" ? { selected } : {}),
    ...accessibilityState,
  };
  return (
    <Press
      {...press}
      accessibilityRole={accessibilityRole}
      accessibilityState={state}
      disabled={disabled}
      onPress={onPress}
      opensMenu={opensMenu}
      haptic={haptic}
      depth={depth}
      className={`justify-center ${className}`}
      style={baseStyle}
    >
      {variant !== "text" && (
        <MotionTint
          color={background}
          swapKey={look.background ?? "none"}
          radius={fullRadius(TARGET)}
        />
      )}
      {content}
    </Press>
  );
}
