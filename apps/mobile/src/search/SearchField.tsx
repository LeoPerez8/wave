import { ICON } from "@wave/core";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import IconX from "@tabler/icons-react-native/IconX";
import { type ComponentRef, type Ref, useEffect, useRef, useState } from "react";
import { StyleSheet, type TextInput, View } from "react-native";
import Animated, {
  Easing,
  interpolate,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { MOTION_MS } from "@wave/core";

import { CELL, grid } from "@/catalog/grid";
import { IconButton } from "@/components/IconButton";
import { RecognizeIcon } from "@/components/RecognizeIcon";
import { TextField } from "@/components/TextField";
import { Crossfade } from "@/motion/Crossfade";
import { FlightEnd, useFlightAway, useFlightProgress } from "@/motion/FlightLayer";
import type { Measurable } from "@/motion/measureRect";
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { textStyle } from "@/components/textVariants";
import { countTyping } from "@/lib/interactionCounts";
import { RECOGNIZE_FLIGHT, RECOGNIZE_PART } from "@/recognize/RecognizeGrowth";
import { useThemeColor } from "@/theme/useThemeColor";

import { ArtistCompletion, type Completions } from "./ArtistCompletion";
import { FieldGlyph } from "./glyphFlight";
import { useTypedText } from "./useTypedText";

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
const FOCUS_EASE = Easing.out(Easing.cubic);

/** The underline draws behind the arriving glyph, then the placeholder shows. */
const LINE_WINDOW = [0.5, 0.95];
const WORDS_WINDOW = [0.7, 1];

const styles = StyleSheet.create({
  glyph: { alignSelf: "flex-start" },
  line: { height: StyleSheet.hairlineWidth, transformOrigin: "right" },
  words: { flex: 1 },
  unseen: { color: "transparent" },
});

/** The button was tapped: where it and the field are, for the bars that grow from it. */
type OnRecognize = (from: { button: Measurable | null; field: Measurable | null }) => void;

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
  onRecognize?: OnRecognize;
  /** The clear button was tapped, after the field was emptied (Search turns its filter pills off). */
  onClear?: () => void;
  /** Search's own field: the flight that brings its glyph, with the underline drawn behind it. */
  glyphFlight?: string;
  /** Search's own field: the artist whose name it offers to complete. */
  completions?: Completions;
};

/**
 * The search field, set like the app's other text fields: flat on the ground,
 * a row tall, over a hairline that turns teal while it has the keyboard. The
 * search glyph leads in a 32dp cell, the query reads in Body ink, and a clear
 * button's cell is kept at the end even when there is nothing to clear, so the
 * query never reflows as it appears. With [onRecognize], the empty field shows the
 * Recognize Song microphone in that cell.
 */
export function SearchField({
  ref,
  value: given,
  onChange: onType,
  onSubmit,
  placeholder = currentLocalisation().strings.playbackText.searchMusic,
  accessibilityLabel = currentLocalisation().strings.playbackText.searchYourLibrary,
  autoFocus = false,
  onLayout,
  onFocusChange,
  onRecognize,
  onClear,
  glyphFlight = "",
  completions,
}: Props) {
  const [value, onChange] = useTypedText(given, onType);
  const row = useRef<ComponentRef<typeof View>>(null);
  const caret = useRef({ text: value, end: value.length });
  const [caretInside, setCaretInside] = useState(false);
  const { strings } = useLocalisation();
  const [separator, accent] = useThemeColor(["separator", "accent"]);
  const [focused, setFocused] = useState(false);
  const reduced = useReducedMotion();
  const focus = useSharedValue(focused ? 1 : 0);
  useEffect(() => {
    focus.set(
      withTiming(focused ? 1 : 0, {
        ...timingConfig(reduced ? 0 : motionDuration(MOTION_MS.tabSwitch)),
        easing: FOCUS_EASE,
      }),
    );
  }, [focus, focused, reduced]);
  const arrival = useFlightProgress(glyphFlight, 1, true);
  const line = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(focus.get(), [0, 1], [separator, accent]),
    transform: [{ scaleX: interpolate(arrival.get(), LINE_WINDOW, [0, 1], "clamp") }],
  }));
  const empty = value === "";
  const words = useAnimatedStyle(() => ({
    opacity: empty ? interpolate(arrival.get(), WORDS_WINDOW, [0, 1], "clamp") : 1,
  }));
  const input = (unseen: boolean) => (
    <TextField
      ref={ref}
      className={FIELD_TEXT.className}
      style={[
        FIELD_TEXT.style,
        { height: grid.row, padding: 0, minWidth: 0 },
        unseen && styles.unseen,
      ]}
      value={value}
      onChangeText={(text) => {
        countTyping();
        caret.current.text = text;
        // Android may say where the caret is before what was typed or deleted.
        if (caret.current.end >= text.length) setCaretInside(false);
        onChange(text);
      }}
      onSelectionChange={
        completions === undefined
          ? undefined
          : ({ nativeEvent: { selection } }) => {
              caret.current.end = selection.end;
              setCaretInside(
                selection.start !== selection.end || selection.end < caret.current.text.length,
              );
            }
      }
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
      returnKeyType="search"
      autoCapitalize="none"
      autoCorrect={false}
      accessibilityLabel={accessibilityLabel}
    />
  );
  return (
    <View>
      <View
        ref={row}
        collapsable={false}
        className="flex-row items-center"
        style={{ height: grid.row }}
      >
        <View style={{ width: grid.stateCell }}>
          <FlightEnd flight={glyphFlight} part="glyph" style={styles.glyph}>
            <FieldGlyph />
          </FlightEnd>
        </View>
        <Animated.View style={[styles.words, words]}>
          {completions === undefined ? (
            input(false)
          ) : (
            <ArtistCompletion
              typed={value}
              completions={completions}
              ready={focused && !caretInside}
              onTake={(name) => {
                caret.current = { text: name, end: name.length };
                onChange(name);
              }}
            >
              {input}
            </ArtistCompletion>
          )}
        </Animated.View>
        <View style={{ width: TARGET, height: TARGET, marginRight: -OVERHANG }}>
          <Crossfade
            swapKey={value.length > 0 ? "clear" : onRecognize === undefined ? "empty" : "recognize"}
            duration={MOTION_MS.searchCrossfade}
            style={StyleSheet.absoluteFill}
          >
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
            ) : onRecognize !== undefined ? (
              <RecognizeButton onPress={(button) => onRecognize({ button, field: row.current })} />
            ) : null}
          </Crossfade>
        </View>
      </View>
      <Animated.View style={[styles.line, line]} />
    </View>
  );
}

/** Recognize Song's button, away while its bars are on their way to the card and back. */
function RecognizeButton({ onPress }: { onPress: (button: Measurable | null) => void }) {
  const { strings } = useLocalisation();
  const cell = useRef<ComponentRef<typeof View>>(null);
  const away = useFlightAway(RECOGNIZE_FLIGHT, RECOGNIZE_PART, "from");
  return (
    <View ref={cell} collapsable={false} style={{ opacity: away ? 0 : 1 }}>
      <IconButton
        icon={RecognizeIcon}
        label={strings.playbackText.recognizeSong}
        onPress={() => onPress(cell.current)}
        tone="secondary"
        size={TARGET}
        iconSize={ICON.button.size}
      />
    </View>
  );
}
