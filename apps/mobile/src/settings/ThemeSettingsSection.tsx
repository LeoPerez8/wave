import { SettingsActionRow, SettingsSectionHeading } from "@/settings/SettingsPage";
import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import { Canvas, Circle, SweepGradient, vec } from "@shopify/react-native-skia";
import Animated, {
  LayoutAnimationConfig,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import IconCheck from "@tabler/icons-react-native/IconCheck";
import { useEffect } from "react";
import {
  MOTION_MS,
  isDefaultThemeState,
  themeSwatchRows,
  type CustomSwatchOption,
  type InkGroup,
  type SavedSwatchOption,
  type ThemeGroup,
  type ThemeSwatchOption,
  type ThemeSwatchRow,
  type Catalogue,
} from "@wave/core";
import { useColorScheme, View } from "react-native";

import { CELL } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { IconButton } from "@/components/IconButton";
import { pressedRect } from "@/motion/pressedRect";
import { Crossfade } from "@/motion/Crossfade";
import { MotionPresence } from "@/motion/MotionPresence";
import { enterContent, leaveContent, MotionSlot } from "@/motion/MotionSlot";
import { MotionSwap } from "@/motion/MotionSwap";
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { visibleCellTransition } from "@/motion/visibleCellTransition";
import { showAlert } from "@/overlay/alert";
import { CardHeading } from "@/overlay/CardHeading";
import { MenuChoices } from "@/overlay/MenuChoices";
import { openOverlay } from "@/overlay/overlay";
import { showToast } from "@/overlay/toast";
import { WaveNative } from "@/native/waveNative";
import { appLog } from "@/log/appLog";
import { rememberThemeTouch } from "./themeReveal";

import { HUE_STOPS, openColourPicker } from "./ColourPicker";
import { removeSavedInk, resetTheme, setSavedInk, setThemeSwatch, useThemeState } from "./theme";

const ROW_LABEL: Record<ThemeGroup, (strings: Catalogue) => string> = {
  light: (strings) => strings.settings.lightBackground,
  dark: (strings) => strings.settings.darkBackground,
  primary: (strings) => strings.settings.primary,
  secondary: (strings) => strings.settings.secondary,
};

const SWATCH = 36;
/** The check drawn inside a chosen swatch: a mark on the colour, sized to the dot, not an icon role. */
const SWATCH_CHECK = { size: CELL * 2.25, stroke: 2.5 } as const;
const TARGET = 48;

/** A swatch's colour dot, ringed and checked when it's the one in use. */
function SwatchDot({ swatch }: { swatch: { colour: string; mark: string; selected: boolean } }) {
  const reduced = useReducedMotion();
  const colour = useSharedValue(swatch.colour);
  const animatedStyle = useAnimatedStyle(() => ({ backgroundColor: colour.get() }));
  useEffect(() => {
    colour.set(
      reduced
        ? swatch.colour
        : withTiming(swatch.colour, timingConfig(motionDuration(MOTION_MS.tabSwitch))),
    );
  }, [colour, reduced, swatch.colour]);
  return (
    <Animated.View
      className={`items-center justify-center rounded-full ${
        swatch.selected ? "border-2 border-foreground" : "border border-separator"
      }`}
      style={[{ width: SWATCH, height: SWATCH }, animatedStyle]}
      onTouchStart={rememberThemeTouch}
    >
      {swatch.selected ? (
        <MotionSlot swapKey="selected">
          <IconCheck
            size={SWATCH_CHECK.size}
            strokeWidth={SWATCH_CHECK.stroke}
            color={swatch.mark}
          />
        </MotionSlot>
      ) : (
        <MotionSlot swapKey="unselected" />
      )}
    </Animated.View>
  );
}

function Swatch({ swatch, group }: { swatch: ThemeSwatchOption; group: InkGroup }) {
  return (
    <IconButton
      accessibilityRole="radio"
      accessibilityLabel={swatch.label}
      accessibilityState={{ checked: swatch.selected }}
      onPress={() => void setThemeSwatch(group, swatch.id, showAlert)}
      depth={0.04}
      className="items-center justify-center"
      style={{ width: TARGET, height: TARGET }}
    >
      <SwatchDot swatch={swatch} />
    </IconButton>
  );
}

const LOG_TAG = "ThemeSettings";

/**
 * Copies a saved colour's `#rrggbb` as its swatch shows it, toned for the mode on screen, and says
 * so (docs/spec.md, Theme, #2034).
 */
const copyHex = async (strings: Catalogue, label: string, hex: string): Promise<void> => {
  try {
    await WaveNative.writeClipboardText(label, hex.toLowerCase());
    void showToast(strings.settings.hexCopied);
  } catch (error) {
    appLog("warn", LOG_TAG, `Couldn't copy a saved colour's hex: ${String(error)}`);
    void showToast(strings.settings.couldntCopyTheHex);
  }
};

/**
 * A saved colour's long-press menu: Copy Hex, then Remove, which leaves the colours in use as
 * they are.
 */
function SavedColourMenu({
  group,
  swatch,
  label,
  close,
}: {
  group: InkGroup;
  swatch: SavedSwatchOption;
  label: string;
  close: () => void;
}) {
  const { strings } = useLocalisation();
  return (
    <>
      <CardHeading>
        <View
          className="rounded-full border border-separator"
          style={{ width: CELL * 5, height: CELL * 5, backgroundColor: swatch.colour }}
        />
        <Text numberOfLines={1} variant="body" weight={500} className="flex-1">
          {label}
        </Text>
      </CardHeading>
      <MenuChoices
        cards={[]}
        entries={[
          {
            action: "copyHex",
            label: strings.settings.copyHex,
            onPress: () => {
              close();
              void copyHex(strings, label, swatch.colour);
            },
          },
          {
            action: "removeColour",
            label: strings.settings.remove,
            onPress: () => {
              close();
              removeSavedInk(group, swatch.hex);
            },
          },
        ]}
      />
    </>
  );
}

/** A saved colour, as it applies: a tap applies it, a long press offers Copy Hex and Remove. */
function SavedSwatch({
  swatch,
  group,
  index,
}: {
  swatch: SavedSwatchOption;
  group: InkGroup;
  index: number;
}) {
  const { strings } = useLocalisation();
  const label = strings.settings.savedColour(index + 1, swatch.hex);
  return (
    <IconButton
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityHint={strings.settings.longpressToCopyOrRemoveIt}
      accessibilityState={{ checked: swatch.selected }}
      onPress={() => void setSavedInk(group, swatch.hex, showAlert)}
      onLongPress={() =>
        openOverlay({
          label,
          anchor: pressedRect(),
          render: (close) => (
            <SavedColourMenu group={group} swatch={swatch} label={label} close={close} />
          ),
        })
      }
      depth={0.04}
      className="items-center justify-center"
      style={{ width: TARGET, height: TARGET }}
    >
      <SwatchDot swatch={swatch} />
    </IconButton>
  );
}

/** The rainbow rim round a picked custom colour. */
const RIM = 4;

/**
 * The swatch that ends Light background, Dark background, Primary and
 * Secondary: a hue wheel until a colour is picked (and while a saved swatch
 * shows it), then that colour (as it applies) inside a rainbow rim. It opens
 * the colour picker on the picked colour, or else on the row's current one
 * (a background row's picker moves that into the row's range).
 */
function CustomSwatch({
  custom,
  group,
  current,
}: {
  custom: CustomSwatchOption;
  group: InkGroup;
  current: string;
}) {
  const { strings } = useLocalisation();
  const r = SWATCH / 2;
  return (
    <IconButton
      accessibilityRole="radio"
      accessibilityLabel={strings.settings.customColour}
      accessibilityHint={strings.settings.opensTheColourPicker}
      accessibilityState={{ checked: custom.selected }}
      onPress={() => openColourPicker(group, custom.picked ?? current)}
      depth={0.04}
      className="items-center justify-center"
      style={{ width: TARGET, height: TARGET }}
    >
      <View className="items-center justify-center" style={{ width: SWATCH, height: SWATCH }}>
        {/* What was picked, not the colour as drawn: Light and Dark tone it differently. */}
        <Crossfade
          opaque
          swapKey={custom.colour === null ? "wheel" : (custom.picked ?? custom.colour)}
          duration={MOTION_MS.tabSwitch}
          style={{ position: "absolute", width: SWATCH, height: SWATCH }}
        >
          <Canvas style={{ width: SWATCH, height: SWATCH }}>
            {custom.colour === null ? (
              <Circle cx={r} cy={r} r={r}>
                <SweepGradient c={vec(r, r)} colors={HUE_STOPS} />
              </Circle>
            ) : (
              <>
                <Circle cx={r} cy={r} r={r - RIM / 2} style="stroke" strokeWidth={RIM}>
                  <SweepGradient c={vec(r, r)} colors={HUE_STOPS} />
                </Circle>
                <Circle cx={r} cy={r} r={r - RIM - 1} color={custom.colour} />
              </>
            )}
          </Canvas>
        </Crossfade>
        <MotionPresence shown={custom.selected && custom.mark !== null}>
          <IconCheck
            size={SWATCH_CHECK.size}
            strokeWidth={SWATCH_CHECK.stroke}
            color={custom.mark ?? "transparent"}
          />
        </MotionPresence>
      </View>
    </IconButton>
  );
}

/**
 * One row of colours (`themeSwatchRows`, `pageTopSwatchRows`), [label] over its swatches with
 * what's chosen on the right, then its saved colours and the custom swatch, ruled off below.
 */
export function ColourRow({ row, label }: { row: ThemeSwatchRow; label: string }) {
  const { strings } = useLocalisation();
  const chosen = row.swatches.find((swatch) => swatch.selected);
  const saved = row.saved.find((swatch) => swatch.selected);
  const { custom, group } = row;
  const reduced = useReducedMotion();
  const layout = reduced ? undefined : visibleCellTransition;
  const name = custom?.selected
    ? strings.settings.custom
    : saved !== undefined
      ? strings.settings.saved
      : chosen?.label;
  return (
    <View>
      <View className="pt-3" accessibilityRole="radiogroup" accessibilityLabel={label}>
        <View className="flex-row items-baseline">
          <Text variant="body" weight={400} className="flex-1">
            {label}
          </Text>
          <MotionSwap swapKey={name} align="end">
            <Text variant="body" weight={400} tone="secondary" tabular>
              {name}
            </Text>
          </MotionSwap>
        </View>
        <View className="-mx-1.5">
          <MotionSlot>
            <View className="flex-row flex-wrap py-1">
              {row.swatches.map((swatch) => (
                <Swatch key={swatch.id} swatch={swatch} group={group} />
              ))}
              {custom !== null ? (
                <LayoutAnimationConfig skipEntering>
                  {row.saved.map((swatch, index) => (
                    <Animated.View
                      key={swatch.hex}
                      layout={layout}
                      entering={reduced ? undefined : enterContent}
                      exiting={reduced ? undefined : leaveContent}
                    >
                      <SavedSwatch swatch={swatch} group={group} index={index} />
                    </Animated.View>
                  ))}
                  <Animated.View key="custom" layout={layout}>
                    <CustomSwatch
                      custom={custom}
                      group={group}
                      current={custom.colour ?? saved?.hex ?? chosen?.colour ?? "#000000"}
                    />
                  </Animated.View>
                </LayoutAnimationConfig>
              ) : null}
            </View>
          </MotionSlot>
        </View>
      </View>
      <Hairline />
    </View>
  );
}

/**
 * Settings › Appearance › Theme: Light background, Dark background, Primary
 * and Secondary, each from its swatches, saved colours and Custom.
 */
export function ThemeSettingsSection() {
  const { strings } = useLocalisation();
  const state = useThemeState();
  const { choice } = state;
  const scheme = useColorScheme() === "dark" ? "dark" : "light";
  const rows = themeSwatchRows(choice, scheme, strings);

  return (
    <View>
      <SettingsSectionHeading>{strings.settings.theme}</SettingsSectionHeading>
      {rows.map((row) => (
        <ColourRow key={row.group} row={row} label={ROW_LABEL[row.group as ThemeGroup](strings)} />
      ))}
      <View onTouchStart={rememberThemeTouch}>
        <SettingsActionRow
          label={strings.settings.resetToDefaults}
          leadingHairline={false}
          disabled={isDefaultThemeState(state)}
          onPress={() => void resetTheme(showAlert)}
          note={strings.settings.cardsGroupsSeparatorsAndTextFollowThe}
        />
      </View>
    </View>
  );
}
