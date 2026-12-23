import { SELECTION_OPACITY, withOpacity } from "@wave/core";
import type { ComponentRef, Ref } from "react";
import { TextInput, type TextInputProps } from "react-native";

import { useThemeColor } from "@/theme/useThemeColor";

/**
 * Every text field in Wave: React Native's, in the theme's colours. Selected text keeps its own
 * ink, so the highlight under it is a translucent accent. The caret and handles are solid.
 */
export function TextField(
  props: Omit<
    TextInputProps,
    "selectionColor" | "selectionHandleColor" | "cursorColor" | "placeholderTextColor"
  > & { ref?: Ref<ComponentRef<typeof TextInput>> | undefined },
) {
  const [accent, secondary] = useThemeColor(["accent", "secondary"]);
  return (
    <TextInput
      {...props}
      placeholderTextColor={secondary}
      selectionColor={withOpacity(accent, SELECTION_OPACITY)}
      selectionHandleColor={accent}
      cursorColor={accent}
    />
  );
}
