import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import { View } from "react-native";

import { CatalogLine } from "@/catalog/CatalogLine";
import { SettingsSwitch } from "@/components/SettingsSwitch";
import { Hairline } from "@/catalog/Hairline";
import { SettingsPageRow } from "@/settings/SettingsPage";
import { WaveNative } from "@/native/waveNative";
import { setOfferCopiedLinks, useOfferCopiedLinksSetting } from "./offerCopiedLinks";
import { openAppLinkSettings, useSongLinkSetup } from "./songLinkHandling";

/**
 * Settings › Accounts › Song links: whether a song or playlist link tapped in
 * another app opens Wave (all, some or none of its hosts), a row per app that
 * still opens its own links, which opens that app's Open by default page, and
 * the row that opens Android's Open by default page for Wave; then Offer copied links, whether
 * coming back to Wave with a song link copied offers to open it.
 */
export function SongLinksSettingsSection() {
  const { strings } = useLocalisation();
  const setup = useSongLinkSetup();
  if (setup === null) return null;
  return (
    <View>
      <CatalogLine className="mb-2">{strings.settings.songLinks}</CatalogLine>
      <Hairline />
      {setup.turnOff.map((step) => (
        <SettingsPageRow
          key={step.service}
          title={step.button}
          summary={step.step}
          onPress={() => openAppLinkSettings(step.packageName)}
        />
      ))}
      <SettingsPageRow
        title={strings.settings.openSongLinksInWave}
        summary={null}
        onPress={() => void WaveNative.openLinkSettings?.()}
      />
      <Text variant="footnote" tone="secondary" className="mt-2">
        {setup.line}
      </Text>
      <OfferCopiedLinks />
    </View>
  );
}

/** Offer copied links, with the line under it; not on an APK built before the clip's description read. */
function OfferCopiedLinks() {
  const { strings } = useLocalisation();
  const on = useOfferCopiedLinksSetting();
  if (WaveNative.readClipHint === undefined) return null;
  return (
    <View className="mt-4">
      <Hairline />
      <SettingsSwitch
        label={strings.settings.offerCopiedLinks}
        value={on}
        onValueChange={setOfferCopiedLinks}
      />
      <Hairline />
      <Text variant="footnote" tone="secondary" className="mt-2">
        {strings.settings.offerCopiedLinksLine}
      </Text>
    </View>
  );
}
