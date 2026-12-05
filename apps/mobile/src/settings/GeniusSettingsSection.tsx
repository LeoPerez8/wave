import { SettingsSectionHeading, SettingsNote } from "@/settings/SettingsPage";
import { useLocalisation } from "@/localisation/localisation";
import { View } from "react-native";

import { Hairline } from "@/catalog/Hairline";
import { SettingsSwitch } from "@/components/SettingsSwitch";

import { setGeniusInsightsEnabled, useGeniusInsightsEnabled } from "./genius";

/** Settings › Lyrics and tags › Genius: the switch for every Genius request. */
export function GeniusSettingsSection() {
  const { strings } = useLocalisation();
  const enabled = useGeniusInsightsEnabled();

  return (
    <View>
      <SettingsSectionHeading>Genius</SettingsSectionHeading>
      <SettingsSwitch
        label={strings.settings.geniusInsights}
        value={enabled}
        onValueChange={setGeniusInsightsEnabled}
      />
      <Hairline />
      <SettingsNote>{strings.settings.openingLyricsOnASongWithLyrics}</SettingsNote>
    </View>
  );
}
