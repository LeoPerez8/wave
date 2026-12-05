import { SettingsSectionHeading, SettingsNote } from "@/settings/SettingsPage";
import { useLocalisation } from "@/localisation/localisation";
import { APPEARANCES, PAGE_GRADIENT_MODES } from "@wave/core";
import { View } from "react-native";

import { setAppearance, useAppearance } from "./appearance";
import { ChoiceRow } from "./ChoiceRow";
import { setPageGradient, usePageGradient } from "./pageGradient";

/**
 * Settings › Appearance's first section: follow Android's light or dark setting, or keep to one,
 * and where pages take a tint at their top from, if anywhere. Its first section is headed Mode, so every section
 * on the page has a heading and none repeats the page's title.
 */
export function AppearanceSettingsSection() {
  const { strings } = useLocalisation();
  const appearance = useAppearance();
  const pageGradient = usePageGradient();
  return (
    <View>
      <SettingsSectionHeading>{strings.settings.appearanceModeHead}</SettingsSectionHeading>
      <View accessibilityRole="radiogroup" accessibilityLabel={strings.settings.appearance}>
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
        <SettingsNote>{strings.settings.aSubtleTintFadesInAtTheTop}</SettingsNote>
      </View>
    </View>
  );
}
