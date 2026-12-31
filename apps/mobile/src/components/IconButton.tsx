import { withOpacity } from "@wave/core";
import type { ComponentProps, ComponentType, ReactNode } from "react";
import type { TextProps } from "react-native";

import { MotionGlyph } from "@/motion/MotionGlyph";
import { MotionSwap } from "@/motion/MotionSwap";
import { Press } from "@/motion/Press";
import { useThemeColor } from "@/theme/useThemeColor";

import { PlainText } from "./Text";
import { textStyle } from "./textVariants";
import { iconButtonAppearance, type IconButtonAppearance } from "./buttonAppearance";

/** A caption's role when left out: Body. */
const BODY_CAPTION = textStyle("body", { tone: "none" });

const CAPTION_SHRINKS = { flexShrink: 1 } as const;

type IconProps = { size?: number; color?: string; strokeWidth?: number };
export type IconButtonProps = Omit<ComponentProps<typeof Press>, "children"> &
  IconButtonAppearance & {
    onPress: NonNullable<ComponentProps<typeof Press>["onPress"]>;
    icon?: ComponentType<IconProps>;
    /** Spoken label; captions can supply it when there is visible text. */
    label?: string;
    busy?: boolean;
    caption?: string;
    captionProps?: TextProps & { className?: string };
    /** The caption's type role, instead of a hand-set class; `captionProps.className` then adds layout only. */
    captionVariant?: "body" | "footnote";
    layout?: "vertical" | "horizontal";
    /** A wash of the glyph ink, used by buttons inside glass cards. */
    fillOpacity?: number;
    /** The glyph's ink in place of the tone's, for a ground the theme doesn't know (Now Playing's top). */
    ink?: string | undefined;
    /** A custom face, such as a theme swatch or an animated glyph. */
    children?: ReactNode | ((color: string) => ReactNode);
    /** Renders the icon face with its resolved ink while preserving regular children semantics. */
    renderIcon?: ((color: string) => ReactNode) | undefined;
  };

/**
 * A shared icon target, with optional caption and the usual press/menu
 * feedback. Disabled, it ignores taps but keeps a long press it has (a Now
 * Playing slot's, which starts edit mode).
 */
export function IconButton({
  icon: Icon,
  label,
  caption,
  captionProps,
  captionVariant,
  layout = "vertical",
  fillOpacity,
  ink,
  children,
  renderIcon,
  size,
  iconSize,
  strokeWidth,
  tone,
  disabled = false,
  disabledTone,
  haptic,
  depth,
  busy,
  accessibilityRole = "button",
  accessibilityLabel = label ?? caption,
  accessibilityState,
  className = "",
  style,
  onPress,
  ...press
}: IconButtonProps) {
  const holds = disabled && press.onLongPress != null;
  const look = iconButtonAppearance({
    size,
    iconSize,
    strokeWidth,
    tone,
    disabled,
    disabledTone,
    haptic,
    depth,
  });
  const themed = useThemeColor(look.color);
  // A disabled button keeps its disabled tone, so it still looks off.
  const color = !disabled && ink !== undefined ? ink : themed;
  // What the ink stands for, not its colour: a new theme repaints every button at once.
  const inkKey = !disabled && ink !== undefined ? "ink" : look.color;
  return (
    <Press
      {...press}
      onPress={disabled ? undefined : onPress}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{
        disabled,
        ...(busy === undefined ? {} : { busy }),
        ...accessibilityState,
      }}
      disabled={disabled && !holds}
      haptic={disabled ? undefined : look.haptic}
      depth={look.depth}
      className={`items-center justify-center ${layout === "horizontal" ? "flex-row" : ""} ${className}`}
      style={[
        { width: look.size, height: look.size },
        fillOpacity !== undefined && { backgroundColor: withOpacity(color, fillOpacity) },
        style,
      ]}
    >
      {renderIcon?.(color) ??
        (typeof children === "function" ? children(color) : children) ??
        (Icon && (
          <MotionGlyph
            icon={Icon}
            size={look.iconSize}
            color={color}
            swapKey={inkKey}
            strokeWidth={look.strokeWidth}
          />
        ))}
      {caption !== undefined && (
        <MotionSwap
          swapKey={`${caption} ${inkKey}`}
          shape={caption}
          align={layout === "horizontal" ? "start" : "center"}
          hug
          style={layout === "horizontal" ? CAPTION_SHRINKS : undefined}
        >
          <PlainText
            {...captionProps}
            className={
              captionVariant !== undefined
                ? `${textStyle(captionVariant, { tone: "none" }).className} ${captionProps?.className ?? ""}`
                : (captionProps?.className ?? BODY_CAPTION.className)
            }
            style={[
              captionVariant !== undefined && textStyle(captionVariant, { tone: "none" }).style,
              { color },
              captionProps?.style,
            ]}
          >
            {caption}
          </PlainText>
        </MotionSwap>
      )}
    </Press>
  );
}
