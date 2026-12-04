import type { ComponentProps, ReactNode } from "react";
import { Text, type TextProps } from "react-native";

import { CELL } from "@/catalog/grid";
import { Press } from "@/motion/Press";
import { useThemeColor } from "@/theme/useThemeColor";

import { textButtonAppearance, type ButtonTone, type TextButtonVariant } from "./buttonAppearance";

export type TextButtonProps = Omit<ComponentProps<typeof Press>, "children"> & {
  onPress: NonNullable<ComponentProps<typeof Press>["onPress"]>;
  label: string;
  tone?: ButtonTone;
  variant?: TextButtonVariant;
  selected?: boolean;
  labelProps?: TextProps & { className?: string };
  /** Custom content for a choice row or card, retaining the shared press. */
  children?: ReactNode | ((color: string) => ReactNode);
};

const MENU_INSET = { paddingHorizontal: CELL * 1.5, marginHorizontal: -CELL * 1.5 } as const;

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
  children,
  accessibilityRole = "button",
  accessibilityState,
  style,
  className = "",
  ...press
}: TextButtonProps) {
  const look = textButtonAppearance({ variant, tone, disabled, selected });
  const [color, background] = useThemeColor([look.color, look.background ?? "fill"]);
  const baseStyle = [
    { minHeight: 48, minWidth: 48, justifyContent: "center" as const },
    opensMenu && MENU_INSET,
    variant === "pill" && {
      borderRadius: 24,
      paddingHorizontal: CELL * 1.5,
      backgroundColor: background,
    },
    style,
  ];
  const content = (typeof children === "function" ? children(color) : children) ?? (
    <Text
      {...labelProps}
      className={labelProps?.className ?? "font-sans text-body font-medium"}
      style={[{ color }, labelProps?.style]}
    >
      {label}
    </Text>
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
      {content}
    </Press>
  );
}
