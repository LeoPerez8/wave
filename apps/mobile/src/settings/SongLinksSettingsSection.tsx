import { useLocalisation } from "@/localisation/localisation";
import { ICON } from "@wave/core";
import { useState } from "react";
import { View } from "react-native";

import { SettingsSwitch } from "@/components/SettingsSwitch";
import { Hairline } from "@/catalog/Hairline";
import {
  SECTION_GAP,
  SettingsPageRow,
  SettingsSectionHeading,
  SettingsNote,
} from "@/settings/SettingsPage";
import { WaveNative } from "@/native/waveNative";
import { DisclosureSection } from "@/components/DisclosureSection";
import IconLink from "@tabler/icons-react-native/IconLink";
import { useThemeColor } from "@/theme/useThemeColor";
import { AccountServiceMark } from "./AccountServiceMark";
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
  const [expanded, setExpanded] = useState(false);
  const secondary = useThemeColor("secondary");
  if (setup === null) return null;
  return (
    <DisclosureSection
      title={strings.settings.songLinks}
      accountHeader
      leading={
        <AccountServiceMark>
          <IconLink size={ICON.small.size} color={secondary} strokeWidth={ICON.small.stroke} />
        </AccountServiceMark>
      }
      detail={strings.settings.accountPurposeSongLinks}
      value={strings.settings.songLinksStatus[setup.handling]}
      expanded={expanded}
      onToggle={() => setExpanded((open) => !open)}
    >
      <View>
        {setup.turnOff.map((step) => (
          <SettingsPageRow
            key={step.service}
            title={step.button}
            summary={step.step}
            wrapSummary
            onPress={() => openAppLinkSettings(step.packageName)}
          />
        ))}
        <SettingsPageRow
          title={strings.settings.openSongLinksInWave}
          summary={null}
          onPress={() => void WaveNative.openLinkSettings?.()}
        />
        <SettingsNote>{setup.line}</SettingsNote>
        <OfferCopiedLinks />
      </View>
    </DisclosureSection>
  );
}

/** Offer copied links, with the line under it; not on an APK built before the clip's description read. */
function OfferCopiedLinks() {
  const { strings } = useLocalisation();
  const on = useOfferCopiedLinksSetting();
  if (WaveNative.readClipHint === undefined) return null;
  return (
    <View style={{ marginTop: SECTION_GAP }}>
      <SettingsSectionHeading>{strings.settings.copiedLinksHead}</SettingsSectionHeading>
      <SettingsSwitch
        label={strings.settings.offerCopiedLinks}
        value={on}
        onValueChange={setOfferCopiedLinks}
      />
      <Hairline />
      <SettingsNote>{strings.settings.offerCopiedLinksLine}</SettingsNote>
    </View>
  );
}
