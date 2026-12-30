import { useLocalisation } from "@/localisation/localisation";
import { ICON } from "@wave/core";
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
import IconLink from "@tabler/icons-react-native/IconLink";
import { useThemeColor } from "@/theme/useThemeColor";
import { MotionRow, MotionRows } from "@/motion/MotionRows";
import { AccountDisclosure, AccountServiceMark, type AccountToggle } from "./AccountServiceMark";
import { setOfferCopiedLinks, useOfferCopiedLinksSetting } from "./offerCopiedLinks";
import { openAppLinkSettings, useSongLinkSetup } from "./songLinkHandling";

/**
 * Settings › Accounts › Song links: whether a song or playlist link tapped in
 * another app opens Wave (all, some or none of its hosts), a row per app that
 * still opens its own links, which opens that app's Open by default page, and
 * the row that opens Android's Open by default page for Wave; then Offer copied links, whether
 * coming back to Wave with a song link copied offers to open it.
 */
export function SongLinksSettingsSection(toggle: AccountToggle) {
  const { strings } = useLocalisation();
  const setup = useSongLinkSetup();
  const secondary = useThemeColor("secondary");
  if (setup === null) return null;
  return (
    <AccountDisclosure
      {...toggle}
      title={strings.settings.songLinks}
      leading={
        <AccountServiceMark>
          <IconLink size={ICON.small.size} color={secondary} strokeWidth={ICON.small.stroke} />
        </AccountServiceMark>
      }
      detail={strings.settings.accountPurposeSongLinks}
      value={strings.settings.songLinksStatus[setup.handling]}
    >
      <MotionRows>
        {setup.turnOff.map((step) => (
          <MotionRow key={step.service}>
            <SettingsPageRow
              title={step.button}
              summary={step.step}
              wrapSummary
              onPress={() => openAppLinkSettings(step.packageName)}
            />
          </MotionRow>
        ))}
        <MotionRow>
          <SettingsPageRow
            title={strings.settings.openSongLinksInWave}
            summary={null}
            onPress={() => void WaveNative.openLinkSettings?.()}
          />
          <SettingsNote>{setup.line}</SettingsNote>
          <OfferCopiedLinks />
        </MotionRow>
      </MotionRows>
    </AccountDisclosure>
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
