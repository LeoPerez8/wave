import { SELECTION_OPACITY, withOpacity } from "@wave/core";
import type { ComponentRef, Ref } from "react";
import { TextInput, useWindowDimensions, type TextInputProps } from "react-native";

import { useThemeColor } from "@/theme/useThemeColor";

/**
 * Every text field in Wave: React Native's, in the theme's colours. Selected text keeps its own
 * ink, so the highlight under it is a translucent accent. The caret and handles are solid.
 */
export function TextField(
  props: Omit<
    TextInputProps,
    | "selectionColor"
    | "selectionHandleColor"
    | "cursorColor"
    | "placeholderTextColor"
    | "maxFontSizeMultiplier"
  > & { ref?: Ref<ComponentRef<typeof TextInput>> | undefined },
) {
  const [accent, secondary] = useThemeColor(["accent", "secondary"]);
  const { fontScale } = useWindowDimensions();
  return (
    <TextInput
      {...props}
      // Android tells a new text size only to views on screen, so a field under another page kept
      // the old one (#2834). A changed limit makes React Native size the field again; always above
      // the scale, it limits nothing.
      maxFontSizeMultiplier={1 + fontScale}
      placeholderTextColor={secondary}
      selectionColor={withOpacity(accent, SELECTION_OPACITY)}
      selectionHandleColor={accent}
      cursorColor={accent}
    />
  );
}
