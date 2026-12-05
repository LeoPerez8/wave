import { SECTION_GAP, SettingsNote, SettingsSectionHeading } from "@/settings/SettingsPage";
import { qualityDirection, type QualityDirection } from "@wave/core";
import * as Effect from "effect/Effect";
import { useEffect, useState } from "react";
import { View } from "react-native";

import { Hairline } from "@/catalog/Hairline";
import { SettingsSwitch } from "@/components/SettingsSwitch";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { WaveSoulseek, soulseekErrorCode, type SoulseekSession } from "@/native/waveSoulseek";

import { cancelQualityReplacements } from "@/ytmusic/YtDownloads";

import { setBestQuality } from "./bestQuality";
import { setDownloadWifiOnly, useDownloadWifiOnly } from "./downloadWifiOnly";
import { offerQualityReplacement, useQualityOffer } from "./qualityOffers";
import { SettingsPageRow } from "./SettingsPage";

const sessionCall = <A,>(call: () => Promise<A>) =>
  Effect.runPromise(Effect.tryPromise({ try: call, catch: (cause) => cause }));

/** Why turning it on didn't work; the switch goes back off. */
const turnOnMessage = (error: unknown): string => {
  switch (soulseekErrorCode(error)) {
    case "ERR_SLSK_UNREACHABLE":
      return currentLocalisation().strings.settings.soulseeksServerIsntAnsweringTryAgainLater;
    case "ERR_SLSK_NO_ACCOUNT":
      return currentLocalisation().strings.settings.couldntMakeASoulseekAccountTryAgain;
    default:
      return currentLocalisation().strings.settings.couldntConnectToSoulseekTryAgainWhen;
  }
};

/** Offers the replacement in [direction] (`offerQualityReplacement`); a failed read offers nothing. */
const offer = (direction: QualityDirection): void => {
  void offerQualityReplacement(direction).catch(() => undefined);
};

/**
 * Settings › Downloads: Download in best quality. On, downloads come from Soulseek as MP3 320 kbps,
 * with an account the native module makes (or the phone's own); off, from YouTube Music while YT
 * Music is on. The account never reaches JS beyond the session's status. Turning it on offers to
 * replace the Library's low-quality songs, turning it off to free space by replacing its MP3
 * 320s with YouTube Music's copies; while songs are left a row offers the current direction
 * again. Either way the other direction's waiting replacements are cancelled. Then Download only
 * on Wi-Fi.
 */
export function DownloadsSettingsSection() {
  const { strings } = useLocalisation();
  const [session, setSession] = useState<SoulseekSession>({ status: "off", username: null });
  /** The value asked for while the native module turns it on or off. */
  const [asked, setAsked] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const replacement = useQualityOffer(busy ? null : qualityDirection(session.status !== "off"));

  useEffect(() => {
    let current = true;
    const subscription = WaveSoulseek.addListener("onSessionChanged", (next) => {
      if (current) setSession(next);
    });
    void sessionCall(() => WaveSoulseek.session())
      .then(
        (next) => {
          if (current) setSession(next);
        },
        () => {
          if (current)
            setMessage(
              currentLocalisation().strings.settings.couldntReadTheSettingReopenSettingsTo,
            );
        },
      )
      .finally(() => {
        if (current) setBusy(false);
      });
    return () => {
      current = false;
      subscription.remove();
    };
  }, []);

  const change = (on: boolean): void => {
    if (busy) return;
    setBusy(true);
    setAsked(on);
    setMessage(null);
    void sessionCall(() => (on ? WaveSoulseek.turnOn() : WaveSoulseek.turnOff()))
      .then(
        (next) => {
          setSession(next);
          // The switch syncs as a preference once it has moved here.
          setBestQuality(on);
          cancelQualityReplacements(on ? "downgrade" : "upgrade");
          offer(on ? "upgrade" : "downgrade");
        },
        (error: unknown) =>
          setMessage(on ? turnOnMessage(error) : strings.settings.couldntTurnItOffTryAgain),
      )
      .finally(() => {
        setBusy(false);
        setAsked(null);
      });
  };

  return (
    <View>
      <SettingsSectionHeading>{strings.settings.downloadSourceHead}</SettingsSectionHeading>
      <SettingsSwitch
        label={strings.settings.downloadInBestQuality}
        value={asked ?? session.status !== "off"}
        disabled={busy}
        onValueChange={change}
      />
      <Hairline />
      {replacement !== null && asked === null && (
        <SettingsPageRow
          title={replacement.row}
          summary={replacement.summary}
          onPress={() => offer(replacement.direction)}
        />
      )}
      <SettingsNote>{strings.settings.bestQualityIsMP3320KbpsFrom}</SettingsNote>
      {message !== null && <SettingsNote accessibilityLiveRegion="polite">{message}</SettingsNote>}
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
