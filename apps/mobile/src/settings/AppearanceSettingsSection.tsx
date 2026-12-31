import { SettingsSwitch } from "@/components/SettingsSwitch";
import { SettingsSectionHeading, SettingsNote } from "@/settings/SettingsPage";
import { useLocalisation } from "@/localisation/localisation";
import { MotionSlot } from "@/motion/MotionSlot";
import { APPEARANCES, PAGE_GRADIENT_MODES, pageTopSwatchRows, type PageTopGroup } from "@wave/core";
import { View } from "react-native";

import { setAppearance, useAppearance } from "./appearance";
import { ChoiceRow } from "./ChoiceRow";
import { rememberThemeTouch } from "./themeReveal";
import {
  setNowPlayingColours,
  setPageGradient,
  useNowPlayingColours,
  usePageGradient,
} from "./pageGradient";
import { useThemeChoice } from "./theme";
import { ColourRow } from "./ThemeSettingsSection";

/**
 * Settings › Appearance's first section: follow Android's light or dark setting, or keep to one,
 * and where pages take a tint at their top from, if anywhere: with Custom colour, a Light mode and
 * a Dark mode row of colours under the choices (#1866). Its first section is headed Mode, so every section
 * on the page has a heading and none repeats the page's title.
 */
export function AppearanceSettingsSection() {
  const { strings } = useLocalisation();
  const appearance = useAppearance();
  const pageGradient = usePageGradient();
  const albumColour = useNowPlayingColours();
  return (
    <View>
      <SettingsSectionHeading>{strings.settings.appearanceModeHead}</SettingsSectionHeading>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={strings.settings.appearance}
        onTouchStart={rememberThemeTouch}
      >
        {APPEARANCES.map(({ id }) => (
          <ChoiceRow
            key={id}
            label={strings.settings.appearances[id]}
            chosen={id === appearance}
            onPress={() => setAppearance(id)}
          />
        ))}
      </View>
      <SettingsNote>{strings.settings.systemFollowsAndroidsLightOrDarkSetting}</SettingsNote>
      <View className="mt-10">
        <SettingsSectionHeading>{strings.settings.colourAtTheTopOfPages}</SettingsSectionHeading>
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel={strings.settings.colourAtTheTopOfPages}
        >
          {PAGE_GRADIENT_MODES.map((mode) => (
            <ChoiceRow
              key={mode}
              label={strings.settings.pageGradientModes[mode]}
              chosen={mode === pageGradient}
              onPress={() => setPageGradient(mode)}
            />
          ))}
        </View>
        <MotionSlot>{pageGradient === "custom" ? <PageTopColourRows /> : null}</MotionSlot>
        <SettingsNote>{strings.settings.aSubtleTintFadesInAtTheTop}</SettingsNote>
      </View>
      <View className="mt-10">
        <SettingsSectionHeading>{strings.settings.layoutPages.nowPlaying}</SettingsSectionHeading>
        <SettingsSwitch
          label={strings.settings.useAlbumColours}
          value={albumColour}
          onValueChange={setNowPlayingColours}
        />
      </View>
    </View>
  );
}

/** The colour pages without a cover of their own take in each mode, with Custom colour chosen. */
function PageTopColourRows() {
  const { strings } = useLocalisation();
  const choice = useThemeChoice();
  return (
    <View>
      {pageTopSwatchRows(choice, strings).map((row) => (
        <ColourRow
          key={row.group}
          row={row}
          label={strings.settings.pageTopRows[row.group as PageTopGroup]}
        />
      ))}
    </View>
  );
}
