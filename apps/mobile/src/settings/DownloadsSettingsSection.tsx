import { useRef, useState } from "react";
import { showToast } from "@/overlay/toast";
import { View } from "react-native";
import { Hairline } from "@/catalog/Hairline";
import { SettingsSwitch } from "@/components/SettingsSwitch";
import { useLocalisation } from "@/localisation/localisation";
import { setDownloadWifiOnly, useDownloadWifiOnly } from "./downloadWifiOnly";
import { offerQualityReplacement, useQualityOffer } from "./qualityOffers";
import { SECTION_GAP, SettingsNote, SettingsSectionHeading, SettingsPageRow } from "./SettingsPage";

export function DownloadsSettingsSection() {
  const { strings } = useLocalisation();
  const replacement = useQualityOffer();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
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
      {replacement !== null && (
        <SettingsPageRow
          title={replacement.row}
          summary={replacement.summary}
          disabled={busy}
          onPress={offer}
        />
      )}
      <WifiOnlySwitch />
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
      <SettingsSectionHeading>{strings.settings.downloadNetworkHead}</SettingsSectionHeading>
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
