import { ICON } from "@wave/core";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import IconSearch from "@tabler/icons-react-native/IconSearch";
import IconX from "@tabler/icons-react-native/IconX";
import { type ComponentRef, type Ref, useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { IconButton } from "@/components/IconButton";
import { RecognizeIcon } from "@/components/RecognizeIcon";
import { textStyle } from "@/components/textVariants";
import { useThemeColor } from "@/theme/useThemeColor";

/** What the owner types: Body, in ink. */
const FIELD_TEXT = textStyle("body");
/** The clear (or Recognize Song) button's touch target. */
const TARGET = CELL * 6;
/**
 * How far the clear button's target reaches past the field's trailing edge, so
 * its glyph sits on the margin as the search glyph does on the other side (as
 * Back's sits on the margin of a pushed screen).
 */
const OVERHANG = (TARGET - ICON.button.size) / 2;

type Props = {
  ref?: Ref<ComponentRef<typeof TextInput>>;
  value: string;
  onChange: (text: string) => void;
  /** The keyboard's search key. */
  onSubmit?: () => void;
  /** What the empty field says (Search's own by default). */
  placeholder?: string;
  /** What a screen reader calls the field (Search's own by default). */
  accessibilityLabel?: string;
  /** Focus it on mount (for example, when adding songs to a playlist). */
  autoFocus?: boolean;
  /** The field was laid out: it is in the window, and can take the focus. */
  onLayout?: () => void;
  /** The field took or lost the focus. */
  onFocusChange?: (focused: boolean) => void;
  /** Search's own field: a Recognize Song button holds the clear button's cell while the field is empty. */
  onRecognize?: () => void;
  /** The clear button was tapped, after the field was emptied (Search turns its filter pills off). */
  onClear?: () => void;
  /** Drawn on the tab bar's glass (Search's field, #1936): no hairline under it. */
  bare?: boolean;
};

/**
 * The search field, set like the app's other text fields: flat on the ground,
 * a row tall, over a hairline that turns teal while it has the keyboard. The
 * search glyph leads in a 32dp cell, the query reads in Body ink, and a clear
 * button's cell is kept at the end even when there is nothing to clear, so the
 * query never reflows as it appears. With [onRecognize], the empty field shows the
 * Recognize Song microphone in that cell. [bare] leaves the hairline out, for
 * the field drawn on the tab bar's glass, where the teal cursor alone shows the
 * keyboard is on it.
 */
export function SearchField({
  ref,
  value,
  onChange,
  onSubmit,
  placeholder = currentLocalisation().strings.playbackText.searchMusic,
  accessibilityLabel = currentLocalisation().strings.playbackText.searchYourLibrary,
  autoFocus = false,
  onLayout,
  onFocusChange,
  onRecognize,
  onClear,
  bare = false,
}: Props) {
  const { strings } = useLocalisation();
  const secondary = useThemeColor("secondary");
  const accent = useThemeColor("accent");
  const [focused, setFocused] = useState(false);
  return (
    <View>
      <View className="flex-row items-center" style={{ height: grid.row }}>
        <View style={{ width: grid.stateCell }}>
          <IconSearch size={ICON.button.size} color={secondary} strokeWidth={ICON.button.stroke} />
        </View>
        <TextInput
          ref={ref}
          className={`flex-1 ${FIELD_TEXT.className}`}
          style={[FIELD_TEXT.style, { height: grid.row, padding: 0, minWidth: 0 }]}

          value={value}
          onChangeText={onChange}
          onSubmitEditing={onSubmit}
          onLayout={onLayout}
          onFocus={() => {
            setFocused(true);
            onFocusChange?.(true);
          }}
          onBlur={() => {
            setFocused(false);
            onFocusChange?.(false);
          }}
          autoFocus={autoFocus}
          placeholder={placeholder}
          placeholderTextColor={secondary}
          selectionColor={accent}
          cursorColor={accent}
          returnKeyType="search"
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel={accessibilityLabel}
        />
        <View style={{ width: TARGET, height: TARGET, marginRight: -OVERHANG }}>
          {value.length > 0 ? (
            <IconButton
              icon={IconX}
              label={strings.playbackText.clearSearch}
              onPress={() => {
                onChange("");
                onClear?.();
              }}
              tone="secondary"
              size={TARGET}
              iconSize={ICON.button.size}
            />
          ) : (
            onRecognize !== undefined && (
              <IconButton
                icon={RecognizeIcon}
                label={strings.playbackText.recognizeSong}
                onPress={onRecognize}
                tone="secondary"
                size={TARGET}
                iconSize={ICON.button.size}
              />
            )
          )}
        </View>
      </View>
      {!bare && (
        <View
          className={focused ? "bg-accent" : "bg-separator"}
          style={{ height: StyleSheet.hairlineWidth }}
        />
      )}
    </View>
  );
}
