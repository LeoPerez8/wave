import { easeOutExpo } from "@/motion/easeOutExpo";
import { Text } from "@/components/Text";
import { TextField } from "@/components/TextField";
import { textStyle } from "@/components/textVariants";
import { currentLocalisation } from "@/localisation/localisation";
import { useLocalisation } from "@/localisation/localisation";
import {
  Canvas,
  Circle,
  LinearGradient,
  RoundedRect,
  SweepGradient,
  vec,
} from "@shopify/react-native-skia";
import {
  colourPickerLayout,
  colourPickerMarkers,
  colourPickerTarget,
  customInkPreview,
  hexToHsv,
  hsvToHex,
  inkSaveState,
  pageTopTint,
  DARK_BACKGROUND_PICKER_RANGE,
  LIGHT_BACKGROUND_PICKER_RANGE,
  MOTION_MS,
  pickColour,
  type ColourPickerPreview,
  type ColourPickerTarget,
  type ColourPickerRange,
  type CustomInkPreview,
  type Hsv,
  type InkGroup,
  type Catalogue,
  type PageTopGroup,
  type PageTopTint,
} from "@wave/core";
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import {
  useDerivedValue,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

import { SettingsSectionHeading } from "@/settings/SettingsPage";
import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { TextButton } from "@/components/TextButton";
import { makeExternalStore, type ExternalStore } from "@wave/client/externalStore";
import { appLog } from "@/log/appLog";
import { motionDuration, timingConfig } from "@/motion/motionDuration";
import { MotionSlot } from "@/motion/MotionSlot";
import { MotionSwap } from "@/motion/MotionSwap";
import { WaveNative } from "@/native/waveNative";
import { showAlert } from "@/overlay/alert";
import { showToast } from "@/overlay/toast";
import { CardEntries } from "@/overlay/CardEntries";
import { presentOverlay } from "@/overlay/overlay";

import {
  cancelCustomInk,
  previewCustomInk,
  saveCustomInk,
  setCustomInk,
  useThemeChoice,
} from "./theme";
import {
  nearestTurn,
  pastedColour,
  pickerColour,
  pickerStart,
  shadeOverlayEnd,
  typedColour,
  type TypedColourError,
} from "./colourPickerColour";

/** Hex as typed, `#rrggbb` or `#rgb`: the field keeps it as it is. */
const PLAIN_HEX = /^\s*#?([\da-f]{3}|[\da-f]{6})\s*$/i;
/** Room in the field for `rgba(255, 255, 255, 0.5)` pasted from the keyboard. */
const TYPED_MAX = 32;

/** The hex field types in the Title 3 role, as the "#" before it. */
const HEX_TEXT = textStyle("title3");

/** The hue wheel's colours, red round to red, for Skia's sweep gradient (clockwise from 3 o'clock). */
export const HUE_STOPS = [
  "#ff0000",
  "#ffff00",
  "#00ff00",
  "#00ffff",
  "#0000ff",
  "#ff00ff",
  "#ff0000",
];

const TITLE: Record<InkGroup, (strings: Catalogue) => string> = {
  light: (strings) => strings.settings.lightBackground,
  dark: (strings) => strings.settings.darkBackground,
  primary: (strings) => strings.settings.primaryColour,
  secondary: (strings) => strings.settings.secondaryColour,
  topLight: (strings) => strings.settings.pageTopPickerTitles.topLight,
  topDark: (strings) => strings.settings.pageTopPickerTitles.topDark,
};

/** The picker never grows wider than this, however wide the card. */
const MAX_SIZE = CELL * 32;
/** How far a screen reader's increment or decrement turns the hue. */
const HUE_STEP = 15;

/**
 * Opens the colour picker for Light background, Dark background, Primary or
 * Secondary on `initial` (`#rrggbb`); a background row's picker opens on the
 * nearest colour its range takes.
 * The picker follows the finger; the app recolours once it rests or lifts.
 * Paste picks the colour on the clipboard (#2035).
 * Save adds the colour to the row's saved colours and leaves the picker
 * open; Done keeps the colour (asking first when that switches the launcher
 * icon); Cancel, Back or a tap outside puts the colours back.
 */
export const openColourPicker = (group: InkGroup, opened: string): void => {
  const initial = pickerStart(group, opened);
  // The colour the app last took (at rest, on lift, typed or stepped): the samples show it.
  const applied = makeExternalStore(initial);
  const preview = previewCustomInk(group, applied.set);
  void presentOverlay<string | null>({
    label: TITLE[group](currentLocalisation().strings),
    align: "top",
    dismissed: null,
    render: (finish) => (
      <ColourPickerCard
        group={group}
        initial={initial}
        preview={preview}
        applied={applied}
        finish={finish}
      />
    ),
  }).then((hex) => (hex === null ? cancelCustomInk() : setCustomInk(group, hex, showAlert)));
};

/**
 * The card around the picker. A drag re-renders only the picker's own parts
 * (`ColourFields`: the markers and the hex); the Light and Dark samples and
 * the note follow the colour the app takes (`AppliedSamples`), and the card
 * itself only when the hex turns valid or not.
 */
function ColourPickerCard({
  group,
  initial,
  preview,
  applied,
  finish,
}: {
  group: InkGroup;
  initial: string;
  preview: ColourPickerPreview;
  applied: ExternalStore<string>;
  finish: (hex: string | null) => void;
}) {
  const { strings } = useLocalisation();
  // What Done keeps: the fields' colour, null while the hex typed isn't one the row takes.
  const entered = useRef<string | null>(initial);
  const [error, setError] = useState<TypedColourError | null>(null);
  const valid = error === null;
  const onColour = (hex: string | null, why: TypedColourError | null = null) => {
    entered.current = hex;
    setError(hex === null ? why : null);
  };
  // Each Paste's colour, a new object every time so the same colour pasted twice shows again.
  const [pastes] = useState(() => makeExternalStore<{ readonly hex: string } | null>(null));

  return (
    <>
      <SettingsSectionHeading>{TITLE[group](strings)}</SettingsSectionHeading>
      <CardEntries>
        <ColourFields
          group={group}
          initial={initial}
          preview={preview}
          onColour={onColour}
          pastes={pastes}
        />
        <AppliedSamples group={group} applied={applied} error={error} />
      </CardEntries>
      <View className="flex-row justify-end" style={{ gap: CELL * 3 }}>
        <TextButton label={strings.settings.cancel} onPress={() => finish(null)} />
        <TextButton
          label={strings.settings.paste}
          accessibilityHint={strings.settings.usesTheColourYouCopied}
          onPress={() => void pasteColour(group, (hex) => pastes.set({ hex }))}
        />
        <SaveButton group={group} applied={applied} valid={valid} entered={entered} />
        <TextButton
          label={strings.settings.done}
          disabled={!valid}
          onPress={() => {
            if (entered.current !== null) finish(entered.current);
          }}
        />
      </View>
      <SaveNote group={group} applied={applied} valid={valid} />
    </>
  );
}

const LOG_TAG = "ColourPicker";

/**
 * Paste: reads the clipboard, only now since Android notes each read, and hands its colour to
 * [show] (`pastedColour`: moved into a background row's range); says so when there's none.
 */
const pasteColour = async (group: InkGroup, show: (hex: string) => void): Promise<void> => {
  let text: string | null = null;
  try {
    text = await WaveNative.readClipboardText();
  } catch (error) {
    appLog("warn", LOG_TAG, `Couldn't read the clipboard: ${String(error)}`);
  }
  const hex = text === null ? null : pastedColour(group, text);
  if (hex === null) void showToast(currentLocalisation().strings.settings.noColourCopied);
  else show(hex);
};

/** What Save would do with the colour the app shows (Core's `inkSaveState`). */
const useSaveState = (group: InkGroup, applied: ExternalStore<string>, valid: boolean) => {
  const choice = useThemeChoice();
  const hex = useSyncExternalStore(applied.subscribe, applied.get);
  return valid ? inkSaveState(choice, group, hex) : "invalid";
};

/**
 * Save: adds the picker's colour to the row's saved colours without applying
 * it. Off while the colour isn't one, is saved already or the row holds four.
 */
function SaveButton({
  group,
  applied,
  valid,
  entered,
}: {
  group: InkGroup;
  applied: ExternalStore<string>;
  valid: boolean;
  entered: { readonly current: string | null };
}) {
  const { strings } = useLocalisation();
  const state = useSaveState(group, applied, valid);
  return (
    <TextButton
      label={strings.settings.save}
      accessibilityHint={strings.settings.addsThisColourToTheSavedColours}
      disabled={state !== "ready"}
      onPress={() => {
        if (entered.current !== null) saveCustomInk(group, entered.current);
      }}
    />
  );
}

/** The line under the actions when Save is off for a saved colour or a full row. */
function SaveNote({
  group,
  applied,
  valid,
}: {
  group: InkGroup;
  applied: ExternalStore<string>;
  valid: boolean;
}) {
  const { strings } = useLocalisation();
  const state = useSaveState(group, applied, valid);
  const note =
    state === "full"
      ? strings.settings.fourColoursAreSavedToSaveThis
      : state === "saved"
        ? strings.settings.thisColourIsSaved
        : null;
  return (
    <MotionSlot swapKey={note ?? "none"}>
      {note === null ? null : (
        <Text
          accessibilityLiveRegion="polite"
          variant="footnote"
          tone="secondary"
          className="text-right"
          style={{ paddingTop: CELL }}
        >
          {note}
        </Text>
      )}
    </MotionSlot>
  );
}

/**
 * The hue ring and shade square, and the hex field: what follows the finger.
 * Each colour shown goes to [onColour] (null, with why, for a hex the row doesn't take); the
 * fields show each colour [pastes] gets as if it were typed.
 */
function ColourFields({
  group,
  initial,
  preview,
  onColour,
  pastes,
}: {
  group: InkGroup;
  initial: string;
  preview: ColourPickerPreview;
  onColour: (hex: string | null, why?: TypedColourError) => void;
  pastes: ExternalStore<{ readonly hex: string } | null>;
}) {
  const { strings } = useLocalisation();
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(initial));
  const [text, setText] = useState(initial.slice(1));
  const hex = pickerColour(group, hsv);
  // Each colour that comes without a finger on the picker, which its markers glide to.
  const [jumps, setJumps] = useState(0);
  const jump = () => setJumps((count) => count + 1);

  /** Shows `next` in the picker ([typed] when it came from the field); the app's recolour is up to `preview`. */
  const show = (next: Hsv, typed?: string) => {
    const colour = typed ?? pickerColour(group, next);
    setHsv(next);
    if (typed === undefined) setText(colour.slice(1));
    onColour(colour);
    return colour;
  };

  const drag = (next: Hsv) => preview.drag(show(next));

  const step = (next: Hsv) => {
    jump();
    preview.pick(show(next));
  };

  const typed = (value: string) => {
    const entered = typedColour(group, value);
    // rgb() or #rrggbbaa, pasted from the keyboard, reads back as the hex it gave.
    setText(entered.hex !== null && !PLAIN_HEX.test(value) ? entered.hex.slice(1) : value);
    if (entered.hex === null) onColour(null, entered.error);
    else if (entered.hex !== hex) {
      jump();
      preview.pick(show(hexToHsv(entered.hex), entered.hex));
    } else onColour(entered.hex);
  };

  // A Paste shows its colour as typing would.
  const onPaste = useEffectEvent(() => {
    const pasted = pastes.get();
    if (pasted === null) return;
    setText(pasted.hex.slice(1));
    if (pasted.hex !== hex) {
      jump();
      preview.pick(show(hexToHsv(pasted.hex), pasted.hex));
    } else onColour(pasted.hex);
  });
  useEffect(() => pastes.subscribe(onPaste), [pastes]);

  return (
    <>
      <HueAndShade
        hsv={hsv}
        jumps={jumps}
        range={
          group === "light"
            ? LIGHT_BACKGROUND_PICKER_RANGE
            : group === "dark"
              ? DARK_BACKGROUND_PICKER_RANGE
              : undefined
        }
        onDrag={drag}
        onLift={preview.lift}
        onStep={step}
      />
      <View className="flex-row items-center" style={{ height: grid.row }}>
        <Text variant="title3" tone="secondary">
          #
        </Text>
        <TextField
          value={text}
          onChangeText={typed}
          maxLength={TYPED_MAX}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="done"
          accessibilityLabel={strings.settings.hexColour}
          placeholder={strings.settings.hexPlaceholder}
          className={`flex-1 ${HEX_TEXT.className}`}
          style={[HEX_TEXT.style, { padding: 0, marginLeft: CELL / 2 }]}
        />
      </View>
    </>
  );
}

/**
 * The colour as the app took it ([applied]) in Light and Dark (a background
 * row: in its own mode only), and the note under them: saying what's wrong
 * while the hex typed has an [error], else saying when the colour was
 * adjusted to read on a background.
 */
function AppliedSamples({
  group,
  applied,
  error,
}: {
  group: InkGroup;
  applied: ExternalStore<string>;
  error: TypedColourError | null;
}) {
  const { strings } = useLocalisation();
  const choice = useThemeChoice();
  const hex = useSyncExternalStore(applied.subscribe, applied.get);
  const applies = useMemo(() => customInkPreview(choice, group, hex), [choice, group, hex]);
  const top = useMemo(
    () =>
      group === "topLight" || group === "topDark"
        ? pageTopTint(choice, group === "topLight" ? "light" : "dark", hex)
        : null,
    [choice, group, hex],
  );
  const note =
    error === "format"
      ? strings.settings.enterA3Or6digitHexColour
      : error === "range"
        ? group === "light"
          ? strings.settings.lightBackgroundRangeError
          : strings.settings.darkBackgroundRangeError
        : top === null &&
            (applies.light.adjusted ||
              (group !== "light" && group !== "dark" && applies.dark.adjusted))
          ? strings.settings.adjustedColour(applies.light.adjusted, applies.dark.adjusted)
          : "";
  return (
    <>
      {top !== null ? (
        <View className="flex-row flex-wrap" style={{ gap: CELL, paddingBottom: CELL }}>
          <TopOfPageSample
            label={strings.settings.pageTopRows[group as PageTopGroup]}
            hex={hex}
            tint={top}
          />
        </View>
      ) : group === "light" ? (
        <View className="flex-row flex-wrap" style={{ gap: CELL, paddingBottom: CELL }}>
          <AppliesAs label={strings.settings.lightBackground} preview={applies.light} />
        </View>
      ) : group === "dark" ? (
        <View className="flex-row flex-wrap" style={{ gap: CELL, paddingBottom: CELL }}>
          <AppliesAs label={strings.settings.darkBackground} preview={applies.dark} />
        </View>
      ) : (
        <View className="flex-row flex-wrap" style={{ gap: CELL, paddingBottom: CELL }}>
          <AppliesAs label={strings.settings.light} preview={applies.light} />
          <AppliesAs label={strings.settings.dark} preview={applies.dark} />
        </View>
      )}
      <Hairline />
      {/* The line is reserved so the actions don't jump when the note appears. */}
      <MotionSwap swapKey={note} wraps>
        <Text
          accessibilityLiveRegion="polite"
          variant="footnote"
          tone="secondary"
          style={{ minHeight: CELL * 6, paddingTop: CELL * 1.5 }}
        >
          {note}
        </Text>
      </MotionSwap>
    </>
  );
}

/**
 * A row under Custom colour (Colour at the Top of Pages): a pill in the tint the colour gives at
 * the very top of a page in that mode (Core's `pageTopTint`), with a dot of the colour as picked
 * and the mode named in that mode's text colour.
 */
function TopOfPageSample({ label, hex, tint }: { label: string; hex: string; tint: PageTopTint }) {
  const { strings } = useLocalisation();
  return (
    <View
      accessible
      accessibilityLabel={strings.settings.colourMode(label, hex)}
      className="flex-row items-center rounded-full border border-separator"
      style={{
        backgroundColor: tint.tint,
        paddingHorizontal: CELL,
        height: CELL * 4,
        gap: CELL / 2,
      }}
    >
      <View
        className="rounded-full"
        style={{ width: CELL * 1.5, height: CELL * 1.5, backgroundColor: hex }}
      />
      <Text variant="footnote" weight={500} tone="none" style={{ color: tint.ink }}>
        {label}
      </Text>
    </View>
  );
}

/** The colour as it will apply in one mode, on that mode's background. */
function AppliesAs({ label, preview }: { label: string; preview: CustomInkPreview }) {
  const { strings } = useLocalisation();
  return (
    <View
      accessible
      accessibilityLabel={strings.settings.colourMode(label, preview.colour)}
      className="flex-row items-center rounded-full border border-separator"
      style={{
        backgroundColor: preview.ground,
        paddingHorizontal: CELL,
        height: CELL * 4,
        gap: CELL / 2,
      }}
    >
      <View
        className="rounded-full"
        style={{ width: CELL * 1.5, height: CELL * 1.5, backgroundColor: preview.colour }}
      />
      <Text variant="footnote" weight={500} tone="none" style={{ color: preview.colour }}>
        {label}
      </Text>
    </View>
  );
}

/**
 * The picker's two markers: right under the finger as it drags, and gliding to a colour that came
 * another way ([jumps] counts those), the hue's along its ring.
 */
const useMarkers = (
  hue: number,
  square: { readonly x: number; readonly y: number },
  { centre, ringRadius }: { readonly centre: number; readonly ringRadius: number },
  jumps: number,
) => {
  const turn = useSharedValue(hue);
  const across = useSharedValue(square.x);
  const down = useSharedValue(square.y);
  const last = useRef({ turn: hue, jumps });
  useLayoutEffect(() => {
    const glides = last.current.jumps !== jumps;
    const next = nearestTurn(last.current.turn, hue);
    last.current = { turn: next, jumps };
    const timing = {
      ...timingConfig(motionDuration(MOTION_MS.skipIn)),
      easing: easeOutExpo,
    };
    const go = (value: SharedValue<number>, to: number) =>
      value.set(glides ? withTiming(to, timing) : to);
    go(turn, next);
    go(across, square.x);
    go(down, square.y);
  }, [hue, square.x, square.y, jumps, turn, across, down]);
  const ringX = useDerivedValue(
    () => centre + ringRadius * Math.cos((turn.get() * Math.PI) / 180),
    [centre, ringRadius],
  );
  const ringY = useDerivedValue(
    () => centre + ringRadius * Math.sin((turn.get() * Math.PI) / 180),
    [centre, ringRadius],
  );
  return { ring: { x: ringX, y: ringY }, square: { x: across, y: down } };
};

/**
 * The hue ring around the saturation and brightness square, drawn with Skia:
 * drag either (`onDrag` on each move, `onLift` when the finger leaves), or
 * step the hue with a screen reader (`onStep`).
 */
function HueAndShade({
  hsv,
  jumps,
  range,
  onDrag,
  onLift,
  onStep,
}: {
  hsv: Hsv;
  jumps: number;
  range?: ColourPickerRange;
  onDrag: (next: Hsv) => void;
  onLift: () => void;
  onStep: (next: Hsv) => void;
}) {
  const { strings } = useLocalisation();
  const [size, setSize] = useState(0);
  const layout = colourPickerLayout(size);
  // A drag keeps to the part it started on, even when it strays off it.
  const target = useRef<ColourPickerTarget | null>(null);

  const pan = usePanGesture({
    runOnJS: true,
    minDistance: 0,
    onActivate: (event) => {
      target.current = colourPickerTarget(layout, event.x, event.y);
      if (target.current !== null)
        onDrag(pickColour(layout, target.current, event.x, event.y, hsv, range));
    },
    onUpdate: (event) => {
      if (target.current !== null)
        onDrag(pickColour(layout, target.current, event.x, event.y, hsv, range));
    },
    onFinalize: () => {
      target.current = null;
      onLift();
    },
  });

  const { centre, ringRadius, ringWidth, square } = layout;
  const markers = useMarkers(hsv.h, colourPickerMarkers(layout, hsv, range).square, layout, jumps);
  const hue = hsvToHex({ h: hsv.h, s: 1, v: 1 });
  const squareHue = hsvToHex({
    h: hsv.h,
    s: range?.maxSaturation ?? 1,
    v: range?.maxValue ?? 1,
  });
  const lowTint = hsvToHex({
    h: hsv.h,
    s: range?.minSaturation ?? 0,
    v: range?.maxValue ?? 1,
  });
  const marker = ringWidth / 2;

  return (
    <View
      onLayout={(event) => setSize(Math.min(MAX_SIZE, event.nativeEvent.layout.width))}
      className="items-center"
      style={{ paddingVertical: CELL }}
    >
      <GestureDetector gesture={pan}>
        <View
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={strings.settings.hue}
          accessibilityHint={strings.settings.dragTheRingForTheHueAnd}
          accessibilityValue={{ text: strings.settings.hueDegrees(Math.round(hsv.h)) }}
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
          onAccessibilityAction={(event) =>
            onStep({
              ...hsv,
              h:
                (hsv.h +
                  (event.nativeEvent.actionName === "increment" ? HUE_STEP : -HUE_STEP) +
                  360) %
                360,
            })
          }
          style={{ width: size, height: size }}
        >
          {size > 0 ? (
            <Canvas style={{ width: size, height: size }}>
              <Circle cx={centre} cy={centre} r={ringRadius} style="stroke" strokeWidth={ringWidth}>
                <SweepGradient c={vec(centre, centre)} colors={HUE_STOPS} />
              </Circle>
              <RoundedRect
                x={square.left}
                y={square.top}
                width={square.side}
                height={square.side}
                r={CELL}
                color={squareHue}
              />
              <RoundedRect
                x={square.left}
                y={square.top}
                width={square.side}
                height={square.side}
                r={CELL}
              >
                <LinearGradient
                  start={vec(square.left, 0)}
                  end={vec(square.left + square.side, 0)}
                  colors={[`${lowTint}ff`, "#ffffff00"]}
                />
              </RoundedRect>
              <RoundedRect
                x={square.left}
                y={square.top}
                width={square.side}
                height={square.side}
                r={CELL}
              >
                <LinearGradient
                  start={vec(0, square.top)}
                  end={vec(0, square.top + square.side)}
                  colors={["#00000000", shadeOverlayEnd(range)]}
                />
              </RoundedRect>
              <Marker x={markers.ring.x} y={markers.ring.y} r={marker} colour={hue} />
              <Marker x={markers.square.x} y={markers.square.y} r={marker} colour={hsvToHex(hsv)} />
            </Canvas>
          ) : null}
        </View>
      </GestureDetector>
    </View>
  );
}

/** A picker handle: the colour it points at in a white ring, edged dark so it shows on white too. */
function Marker({
  x,
  y,
  r,
  colour,
}: {
  x: SharedValue<number>;
  y: SharedValue<number>;
  r: number;
  colour: string;
}) {
  return (
    <>
      <Circle cx={x} cy={y} r={r + 1} color="#00000059" />
      <Circle cx={x} cy={y} r={r} color="#ffffff" />
      <Circle cx={x} cy={y} r={r - 3} color={colour} />
    </>
  );
}
