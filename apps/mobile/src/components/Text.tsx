import type { ComponentProps } from "react";
import { Text as NativeText, type TextProps } from "react-native";
import { createAnimatedComponent } from "react-native-reanimated";

import { textStyle, type TextTone, type TextVariant, type TextWeight } from "./textVariants";

export type { TextTone, TextVariant } from "./textVariants";

/** What `Animated.Text` is: React Native text a Reanimated style can drive. */
const AnimatedText = createAnimatedComponent(NativeText);

type Props<V extends TextVariant> = Omit<TextProps, "style"> & {
  /** The type role (DESIGN.md › Typography): its size, weight and tracking. */
  variant: V;
  /** One of the weights DESIGN.md gives the role; its own when left out. */
  weight?: TextWeight<V>;
  /** The semantic colour, `foreground` when left out; `none` when `style` colours it. */
  tone?: TextTone;
  /** Tabular figures, for numbers that line up. */
  tabular?: boolean;
  /** Layout only (flex, margins, alignment): the variant owns size, weight and colour. */
  className?: string;
  style?: ComponentProps<typeof AnimatedText>["style"];
  /** Draws an animated text, for a style Reanimated drives (the playing title's colour). */
  animated?: boolean;
};

/**
 * Text set in one of Wave's type roles and semantic tones. It scales with the
 * system font size, as React Native text does.
 */
export function Text<V extends TextVariant>({
  variant,
  weight,
  tone,
  tabular,
  className,
  style,
  animated = false,
  ...props
}: Props<V>) {
  const set = textStyle(variant, { weight, tone, tabular });
  const classes = className === undefined ? set.className : `${set.className} ${className}`;
  const styles = style === undefined ? set.style : [set.style, style];
  if (animated) return <AnimatedText {...props} className={classes} style={styles} />;
  return <NativeText {...props} className={classes} style={styles as TextProps["style"]} />;
}
