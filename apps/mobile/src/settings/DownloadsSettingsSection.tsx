import { useRef, useState } from "react";
import { showToast } from "@/overlay/toast";
import { View } from "react-native";
import { Hairline } from "@/catalog/Hairline";
import { SettingsSwitch } from "@/components/SettingsSwitch";
import { DisclosureSection } from "@/components/DisclosureSection";
import { useLocalisation } from "@/localisation/localisation";
import { MotionSlot } from "@/motion/MotionSlot";
import { setDownloadWifiOnly, useDownloadWifiOnly } from "./downloadWifiOnly";
import { offerQualityReplacement, useQualityOffer } from "./qualityOffers";
import { SECTION_GAP, SettingsNote, SettingsPageRow } from "./SettingsPage";

export function DownloadsSettingsSection() {
  const { strings } = useLocalisation();
  const on = useDownloadWifiOnly();
  const replacement = useQualityOffer();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [networkOpen, setNetworkOpen] = useState(false);
  const offer = () => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    void offerQualityReplacement()
      .catch(() => {
        void showToast(strings.settings.couldntFreeSpace);
      })
      .finally(() => {
        pending.current = false;
        setBusy(false);
      });
  };
  return (
    <View>
      <DisclosureSection
        accountHeader
        title={strings.settings.downloadOnlyOnWifiCompact}
        value={on ? strings.settings.downloadOnlyOnWifiOn : strings.settings.downloadOnlyOnWifiOff}
        expanded={networkOpen}
        onToggle={() => setNetworkOpen((open) => !open)}
      >
        <WifiOnlySwitch />
      </DisclosureSection>
      <MotionSlot>
        {replacement !== null && (
          <SettingsPageRow
            title={replacement.row}
            summary={replacement.summary}
            disabled={busy}
            onPress={offer}
          />
        )}
      </MotionSlot>
    </View>
  );
}

/**
 * Download only on Wi-Fi (#1502), on by default and synced: on a metered network the downloads
 * wait for Wi-Fi, and the journal starts them once an unmetered network is back.
 */
function WifiOnlySwitch() {
  const { strings } = useLocalisation();
  const on = useDownloadWifiOnly();
  return (
    <View style={{ marginTop: SECTION_GAP }}>
      <SettingsSwitch
        label={strings.settings.downloadOnlyOnWifi}
        value={on}
        onValueChange={setDownloadWifiOnly}
      />
      <Hairline />
      <SettingsNote>{strings.settings.downloadOnlyOnWifiFootnote}</SettingsNote>
    </View>
  );
}
