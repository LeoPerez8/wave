import IconQrcode from "@tabler/icons-react-native/IconQrcode";
import { MOTION_MS } from "@wave/core";
import type { ReactNode } from "react";
import { View } from "react-native";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";
import { Crossfade } from "@/motion/Crossfade";
import { MotionSwap } from "@/motion/MotionSwap";

import { showPartyQr, useParty } from "./party";
import { revealPartyQr } from "./revealPartyQr";

/** Without a party it takes no part in the header's row. */
const AWAY = { position: "absolute" } as const;

/**
 * Now Playing's header while a party runs: "Party · 2 requests", a pill filled with the accent
 * while any wait. A tap opens waiting requests, or switches between the cover and QR code. The QR
 * is on the cover, so with Queue or Lyrics [showing] it brings the QR into view.
 */
export function PartyPill({
  ink,
  showing,
  openQueue,
}: {
  ink?: string | undefined;
  showing: "cover" | "lyrics" | "queue";
  openQueue: () => void;
}) {
  const { strings } = useLocalisation();
  const party = useParty();
  const presence = (pill: ReactNode) => (
    <Crossfade
      swapKey={party === null ? "none" : "party"}
      duration={MOTION_MS.tabSwitch}
      style={party === null ? AWAY : undefined}
    >
      {pill}
    </Crossfade>
  );
  if (party === null) return presence(null);
  const waiting = party.waiting.length > 0;
  const label = strings.party.pill(party.waiting.length);
  // The requests are on the Queue: there, the pill has only the QR to show.
  const opensQueue = waiting && showing !== "queue";
  const hidesQr = showing === "cover" && party.qrShown;
  return presence(
    <TextButton
      label={label}
      variant="pill"
      selected={waiting}
      ink={waiting ? undefined : ink}
      accessibilityHint={
        opensQueue ? strings.party.queue : hidesQr ? strings.party.showCover : strings.party.showQr
      }
      onPress={opensQueue ? openQueue : hidesQr ? () => showPartyQr(false) : revealPartyQr}
    >
      {(color) => (
        <MotionSwap swapKey={`${label} ${waiting}`} align="center" hug>
          <View className="flex-row items-center" style={{ gap: CELL * 0.75 }}>
            <IconQrcode size={16} color={color} strokeWidth={2} />
            <Text variant="footnote" weight={500} tone="none" numberOfLines={1} style={{ color }}>
              {label}
            </Text>
          </View>
        </MotionSwap>
      )}
    </TextButton>,
  );
}
