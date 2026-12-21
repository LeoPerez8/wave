import IconQrcode from "@tabler/icons-react-native/IconQrcode";
import { View } from "react-native";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";

import { showPartyQr, useParty } from "./party";

/**
 * Now Playing's header while a party runs: "Party · 2 requests", a pill filled with the accent
 * while any wait. A tap opens waiting requests, or switches between the cover and QR code.
 */
export function PartyPill({ ink, openQueue }: { ink?: string | undefined; openQueue: () => void }) {
  const { strings } = useLocalisation();
  const party = useParty();
  if (party === null) return null;
  const waiting = party.waiting.length > 0;
  const label = strings.party.pill(party.waiting.length);
  return (
    <TextButton
      label={label}
      variant="pill"
      selected={waiting}
      ink={waiting ? undefined : ink}
      accessibilityHint={
        waiting
          ? strings.party.queue
          : party.qrShown
            ? strings.party.showCover
            : strings.party.showQr
      }
      onPress={waiting ? openQueue : () => showPartyQr(!party.qrShown)}
    >
      {(color) => (
        <View className="flex-row items-center" style={{ gap: CELL * 0.75 }}>
          <IconQrcode size={16} color={color} strokeWidth={2} />
          <Text variant="footnote" weight={500} tone="none" numberOfLines={1} style={{ color }}>
            {label}
          </Text>
        </View>
      )}
    </TextButton>
  );
}
