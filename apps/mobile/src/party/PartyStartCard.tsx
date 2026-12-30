import { PARTY_REQUESTS_PER_GUEST, partyCanStart } from "@wave/core";
import { useState } from "react";
import { showToast } from "@/overlay/toast";
import { View } from "react-native";

import { CELL } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { SegmentedControl } from "@/components/SegmentedControl";
import { SettingsRow } from "@/components/SettingsRow";
import { SettingsSwitch } from "@/components/SettingsSwitch";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { MotionSlot } from "@/motion/MotionSlot";
import { openOverlay } from "@/overlay/overlay";
import { useYtMusicEnabled } from "@/settings/ytMusic";

import { revealPartyQr } from "./revealPartyQr";
import { partySettings, startParty, usePartySettings } from "./party";
import { openPartyServer, usePartyNetwork } from "./partyServer";

type PerGuest = "1" | "2" | "3";

/**
 * Party Requests' start card: who can request and what they never see, Approve Each Request
 * (on by default) and how many requests a guest can have waiting. Off a Wi-Fi and the phone's
 * own hotspot, Start is off and the card says why.
 */
function PartyStartCard({ close }: { close: () => void }) {
  const { strings } = useLocalisation();
  const text = strings.party;
  const network = usePartyNetwork();
  const ytMusic = useYtMusicEnabled();
  const settings = usePartySettings();
  const [opening, setOpening] = useState(false);
  const canStart = partyCanStart(network);
  const lead =
    network.kind === "wifi"
      ? text.startOnWifi(network.name, ytMusic)
      : network.kind === "hotspot"
        ? text.startOnHotspot(ytMusic)
        : text.noWifi;
  return (
    <View style={{ gap: CELL }}>
      <View style={{ gap: CELL, paddingTop: CELL, paddingBottom: CELL }}>
        <Text accessibilityRole="header" variant="title3">
          {text.title}
        </Text>
        <MotionSlot swapKey={lead}>
          <Text variant="subheadline" tone={canStart ? "secondary" : "foreground"}>
            {lead}
          </Text>
        </MotionSlot>
        <MotionSlot>
          {canStart && (
            <Text variant="subheadline" tone="secondary">
              {text.privacy}
            </Text>
          )}
        </MotionSlot>
      </View>
      {/* Off a network the card only says why; the choices come back with a Wi-Fi or hotspot. */}
      <MotionSlot>
        {canStart && (
          <View style={{ gap: CELL }}>
            <Hairline />
            <SettingsSwitch
              label={text.approveEach}
              line={settings.approveEach ? text.approveEachOn : text.approveEachOff}
              value={settings.approveEach}
              onValueChange={(approveEach) => partySettings.set({ ...settings, approveEach })}
            />
            {/* The count's own group: its label and line over the choice, set apart from the switch. */}
            <View style={{ gap: CELL * 1.5, paddingTop: CELL, paddingBottom: CELL * 2 }}>
              <SettingsRow label={text.perGuest} line={text.perGuestLine} compact />
              <SegmentedControl<PerGuest>
                label={text.perGuest}
                fill
                segments={PARTY_REQUESTS_PER_GUEST.choices.map((count) => ({
                  id: String(count) as PerGuest,
                  label: String(count),
                }))}
                selected={String(settings.perGuest) as PerGuest}
                onSelect={(id) => partySettings.set({ ...settings, perGuest: Number(id) })}
              />
            </View>
          </View>
        )}
      </MotionSlot>
      <View className="flex-row flex-wrap items-center justify-end" style={{ columnGap: CELL * 3 }}>
        <TextButton label={text.cancel} tone="secondary" disabled={opening} onPress={close} />
        <TextButton
          label={text.start}
          variant="pill"
          disabled={!canStart || opening}
          onPress={() => {
            if (network.kind === "none" || opening) return;
            setOpening(true);
            void openPartyServer(network.address)
              .then(({ code, port }) => {
                startParty(network, code, port);
                close();
                revealPartyQr();
              })
              .catch(() => {
                setOpening(false);
                void showToast(text.startFailed);
              });
          }}
        />
      </View>
    </View>
  );
}

/** Opens the start card from the playing song's menu or Now Playing's Party Requests slot. */
export const openPartyStart = (): void => {
  openOverlay({
    label: currentLocalisation().strings.party.title,
    render: (close) => <PartyStartCard close={close} />,
  });
};
