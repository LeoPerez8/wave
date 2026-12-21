import { DEFAULT_THEME, qrModules, upNext } from "@wave/core";
import { queueState } from "@/playback/Queue";
import { WaveNative } from "@/native/waveNative";
import { useEffect, useMemo } from "react";
import { Platform, View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { confirmAction } from "@/overlay/alert";
import { showToast } from "@/overlay/toast";

import { endParty, partyState, showPartyQr, type PartyOn } from "./party";
import { closePartyServer } from "./partyServer";

/** A QR code's quiet zone, in modules, as the standard asks. */
const QUIET = 4;

/**
 * The scan surface is always light, in either theme: phone cameras read dark modules on a light
 * ground best, and the quiet zone needs it.
 */
const PAPER = DEFAULT_THEME.light;

/** The QR code for [text], drawn as one path. */
function QrCode({ text, size, label }: { text: string; size: number; label: string }) {
  const matrix = useMemo(() => qrModules(text), [text]);
  if (matrix === null) return null;
  const side = matrix.length + QUIET * 2;
  let d = "";
  matrix.forEach((line, y) =>
    line.forEach((on, x) => {
      if (on) d += `M${x + QUIET} ${y + QUIET}h1v1h-1z`;
    }),
  );
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label}>
      <Svg width={size} height={size} viewBox={`0 0 ${side} ${side}`}>
        <Rect width={side} height={side} fill={PAPER.background} />
        <Path d={d} fill={PAPER.foreground} />
      </Svg>
    </View>
  );
}

/** Asks, then ends the party: waiting requests are dropped and approved songs stay. */
export const confirmEndParty = async (): Promise<void> => {
  const text = currentLocalisation().strings.party;
  const party = partyState.get();
  if (party === null) return;
  const ok = await confirmAction({
    title: text.endTitle,
    message: text.endMessage(
      party.waiting.length,
      upNext(queueState.get()).filter((entry) => party.approved.has(entry.key)).length,
    ),
    action: { label: text.end, destructive: true },
  });
  if (!ok) return;
  const summary = endParty();
  void closePartyServer();
  if (summary !== null) void showToast(text.ended(summary.requested, summary.played));
};

/**
 * Now Playing's cover while the party's QR code shows: the code on a light card the cover's size,
 * with what to do above it, the address and network under it, End and Show Cover.
 */
export function PartyQrCover({ party, size }: { party: PartyOn; size: number }) {
  useEffect(() => {
    if (Platform.OS !== "android") return;
    WaveNative.partyScreenAwake(true);
    return () => WaveNative.partyScreenAwake(false);
  }, []);
  const { strings } = useLocalisation();
  const text = strings.party;
  const network = party.network.kind === "wifi" ? text.onWifi(party.network.name) : text.onHotspot;

  // The code keeps most of the card; the words and buttons share what's left.
  const code = Math.round(size * 0.56);
  return (
    <View
      style={{
        width: size,
        height: size,
        backgroundColor: PAPER.background,
        borderRadius: CELL * 2,
        padding: CELL * 2,
        justifyContent: "space-between",
        alignItems: "center",
      }}
    >
      <Text
        variant="subheadline"
        weight={500}
        tone="none"
        numberOfLines={2}
        style={{ color: PAPER.foreground, textAlign: "center" }}
      >
        {text.qrLead}
      </Text>
      <QrCode text={party.address} size={code} label={text.qrLabel(party.address)} />
      <View className="w-full items-center">
        {/* The address in full: a guest whose camera can't read the code types it. */}
        <Text
          variant="footnote"
          tone="none"
          numberOfLines={2}
          adjustsFontSizeToFit
          style={{ color: PAPER.secondary, textAlign: "center" }}
        >
          {text.qrPlace(network, party.address)}
        </Text>
        <View className="flex-row items-center justify-center" style={{ gap: CELL * 3 }}>
          <TextButton
            label={text.end}
            tone="destructive"
            ink={PAPER.destructive}
            onPress={() => void confirmEndParty()}
          />
          <TextButton
            label={text.showCover}
            ink={PAPER.accent}
            onPress={() => showPartyQr(false)}
          />
        </View>
      </View>
    </View>
  );
}
