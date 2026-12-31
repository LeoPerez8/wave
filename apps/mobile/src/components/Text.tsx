import { displayNames, type AppLanguage } from "@wave/core";
import type { ComponentProps, ComponentRef, ReactNode, Ref } from "react";
import { Text as NativeText, type TextProps } from "react-native";
import { createAnimatedComponent } from "react-native-reanimated";

import { useLocalisation } from "@/localisation/localisation";
import { useDrawnTextSizes } from "@/native/drawnTextSizes";

import { useTextDensity } from "./textDensity";
import {
  isTitle,
  textStyle,
  titleLine,
  toneClass,
  type TextTone,
  type TextVariant,
  type TextWeight,
} from "./textVariants";

export type { TextTone, TextVariant } from "./textVariants";

/** What `Animated.Text` is: React Native text a Reanimated style can drive. */
const AnimatedText = createAnimatedComponent(NativeText);

interface Verbatim {
  /** Draws the words exactly as given: a song's own title, a playlist's name, or lyrics. */
  verbatim?: boolean | undefined;
}

/** [children] with the stored names of missing tags in the app's language; same value when none. */
const shownNames = (children: ReactNode, language: AppLanguage): ReactNode => {
  if (typeof children === "string") return displayNames(children, language);
  if (!Array.isArray(children)) return children;
  const shown = children.map((child: ReactNode) =>
    typeof child === "string" ? displayNames(child, language) : child,
  );
  return shown.some((child, i) => child !== children[i]) ? shown : children;
};

/** What a text element draws and says of [props]. */
const useShownWords = ({
  verbatim = false,
  children,
  accessibilityLabel,
}: Pick<TextProps, "children" | "accessibilityLabel"> & Verbatim) => {
  const { language } = useLocalisation();
  return {
    children: verbatim ? children : shownNames(children, language),
    accessibilityLabel:
      verbatim || !accessibilityLabel
        ? accessibilityLabel
        : displayNames(accessibilityLabel, language),
  };
};

/**
 * React Native's text, for words whose size and colour aren't a type role's (a share image,
 * Recap, a button's label). All of Wave's text goes through here, so an untagged song's "Unknown
 * Artist" and "Unknown Album" are translated where they are drawn, and nowhere else (#2739).
 */
export function PlainText({ verbatim, ...props }: TextProps & Verbatim) {
  const words = useShownWords({ ...props, verbatim });
  return <NativeText key={useTextDensity()} {...props} {...words} />;
}

type Props<V extends TextVariant> = Omit<TextProps, "style"> &
  Verbatim & {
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
    /** To measure where the words are. */
    ref?: Ref<ComponentRef<typeof NativeText>> | undefined;
  };

/** A title, on a line that keeps its proportion to its letters at large text (#2750). */
function TitleText({
  variant,
  animated,
  style,
  ...props
}: Omit<TextProps, "style"> & {
  variant: TextVariant;
  animated: boolean;
  style: ComponentProps<typeof AnimatedText>["style"];
}) {
  const styles = [titleLine(variant, useDrawnTextSizes()), style];
  if (animated) return <AnimatedText {...props} style={styles} />;
  return <NativeText {...props} style={styles as TextProps["style"]} />;
}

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
  verbatim,
  ...props
}: Props<V>) {
  const words = useShownWords({ ...props, verbatim });
  const density = useTextDensity();
  const set = textStyle(variant, { weight, tone, tabular });
  const classes = className === undefined ? set.className : `${set.className} ${className}`;
  const styles = style === undefined ? set.style : [set.style, style];
  // Only a title follows the font scale: rows hold most texts, and theirs need nothing of it.
  if (isTitle(variant) && props.allowFontScaling !== false)
    return (
      <TitleText
        key={density}
        {...props}
        {...words}
        variant={variant}
        animated={animated}
        className={classes}
        style={styles}
      />
    );
  if (animated)
    return <AnimatedText key={density} {...props} {...words} className={classes} style={styles} />;
  return (
    <NativeText
      key={density}
      {...props}
      {...words}
      className={classes}
      style={styles as TextProps["style"]}
    />
  );
}

/**
 * A run of words inside a `Text` (a lit word, a highlighted fragment): it keeps the line's
 * role and size, and may change only its tone; `style` adds a background, never a size.
 */
export function TextSpan({
  tone = "none",
  ...props
}: Omit<TextProps, "className"> & Verbatim & { tone?: TextTone }) {
  const className = toneClass(tone);
  return <PlainText {...props} className={className === "" ? undefined : className} />;
}
