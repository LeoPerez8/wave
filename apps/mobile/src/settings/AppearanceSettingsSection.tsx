import { SettingsSectionHeading, SettingsNote } from "@/settings/SettingsPage";
import { useLocalisation } from "@/localisation/localisation";
import { APPEARANCES } from "@wave/core";
import { View } from "react-native";

import { Hairline } from "@/catalog/Hairline";
import { SettingsSwitch } from "@/components/SettingsSwitch";

import { setAppearance, useAppearance } from "./appearance";
import { ChoiceRow } from "./ChoiceRow";
import { setPageGradient, usePageGradient } from "./pageGradient";

/**
 * Settings › Appearance's first section: follow Android's light or dark setting, or keep to one,
 * and whether pages take a tint at their top. Its first section is headed Mode, so every section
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
        <SettingsSectionHeading>{strings.settings.appearancePagesHead}</SettingsSectionHeading>
        <SettingsSwitch
          label={strings.settings.colourAtTheTopOfPages}
          value={pageGradient}
          onValueChange={setPageGradient}
        />
        <Hairline />
        <SettingsNote>{strings.settings.aSubtleTintFadesInAtTheTop}</SettingsNote>
      </View>
    </View>
  );
}
