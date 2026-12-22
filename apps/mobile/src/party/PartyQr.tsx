import IconCopy from "@tabler/icons-react-native/IconCopy";
import IconShare from "@tabler/icons-react-native/IconShare";
import { ICON, qrModules, upNext } from "@wave/core";
import { queueState } from "@/playback/Queue";
import { WaveNative } from "@/native/waveNative";
import { useContext, useEffect, useMemo } from "react";
import { Platform, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { Press } from "@/motion/Press";
import { confirmAction } from "@/overlay/alert";

import { PartyCoverScreen, partyState, showPartyQr, type PartyOn } from "./party";
import { closePartyServer, finishParty } from "./partyServer";
import { copyPartyLink, sharePartyQr } from "./partyShare";
import { PAPER, QUIET } from "./qrImage";

/** Below this side, a narrow phone's, the card's words take the role a size down. */
const ROOMY = 300;

/** The card's side padding. */
const INSET = CELL * 1.5;

/** Share's icon and its gap, then the gaps between the last row's three actions. */
const ROW_FIXED = ICON.small.size + CELL * 0.75 + INSET * 2;

/**
 * How wide the widest language's words are, in ems of Inter 500: the lead, and the last row's three
 * labels together (`PartyQr.test.ts` measures them). The card is as big as the cover whatever the
 * system's font size, so its text grows only until these fill a line.
 */
export const LEAD_EMS = 18.2;
export const ROW_EMS = 14.9;

/** The QR code for [text], drawn as one path as large as its place, on the card's own paper. */
function QrCode({ text, label }: { text: string; label: string }) {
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
    <View accessible accessibilityRole="image" accessibilityLabel={label} className="w-full flex-1">
      <Svg width="100%" height="100%" viewBox={`0 0 ${side} ${side}`}>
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
  finishParty();
  void closePartyServer();
};

/**
 * Now Playing's cover while the party's QR code shows: a light card the cover's size with what to
 * do, the code in all the height left, the link that copies itself, then End, Show Cover and Share.
 */
export function PartyQrCover({ party, size }: { party: PartyOn; size: number }) {
  const visible = useContext(PartyCoverScreen) === "player";
  useEffect(() => {
    if (Platform.OS !== "android" || !visible) return;
    WaveNative.partyScreenAwake(true);
    return () => WaveNative.partyScreenAwake(false);
  }, [visible]);
  const { strings } = useLocalisation();
  const text = strings.party;

  const [variant, fontSize] =
    size < ROOMY ? (["footnote", 13] as const) : (["subheadline", 15] as const);
  const inner = size - INSET * 2;
  const leadGrowth = Math.max(1, inner / (LEAD_EMS * fontSize));
  const rowGrowth = Math.max(1, (inner - ROW_FIXED) / (ROW_EMS * fontSize));
  const action = {
    labelVariant: { variant, weight: 500 },
    labelProps: { maxFontSizeMultiplier: rowGrowth, numberOfLines: 1 },
  } as const;
  return (
    <View
      style={{
        width: size,
        height: size,
        backgroundColor: PAPER.background,
        borderRadius: CELL * 2,
        paddingHorizontal: INSET,
        paddingTop: CELL * 2,
        paddingBottom: CELL / 2,
        alignItems: "center",
      }}
    >
      <Text
        variant={variant}
        weight={500}
        tone="none"
        numberOfLines={2}
        maxFontSizeMultiplier={leadGrowth}
        style={{ color: PAPER.foreground, textAlign: "center" }}
      >
        {text.qrLead}
      </Text>
      <QrCode text={party.address} label={text.qrLabel(party.address)} />
      <Press
        accessibilityRole="button"
        accessibilityLabel={
          party.network.kind === "wifi"
            ? text.copyLinkOnWifi(party.network.name)
            : text.copyLinkOnHotspot
        }
        onPress={() => void copyPartyLink(party.address)}
        haptic="selection"
        depth={0.015}
        className="w-full flex-row items-center"
        style={{
          minHeight: CELL * 6,
          paddingHorizontal: INSET,
          gap: CELL,
          borderRadius: CELL * 1.5,
          backgroundColor: PAPER.fill,
        }}
      >
        <Text
          variant={variant}
          weight={500}
          tone="none"
          numberOfLines={1}
          className="flex-1"
          style={{ color: PAPER.foreground }}
        >
          {party.address.replace("http://", "")}
        </Text>
        <IconCopy size={ICON.small.size} strokeWidth={ICON.small.stroke} color={PAPER.accent} />
      </Press>
      <View className="w-full flex-row items-center justify-evenly">
        <TextButton
          {...action}
          label={text.end}
          tone="destructive"
          ink={PAPER.destructive}
          onPress={() => void confirmEndParty()}
        />
        <TextButton
          {...action}
          label={text.showCover}
          ink={PAPER.accent}
          onPress={() => showPartyQr(false)}
        />
        <TextButton
          label={strings.share.share}
          accessibilityLabel={text.shareQr}
          ink={PAPER.accent}
          onPress={() => void sharePartyQr(party.address)}
        >
          {(color) => (
            <View className="flex-row items-center" style={{ gap: CELL * 0.75 }}>
              <IconShare size={ICON.small.size} strokeWidth={ICON.small.stroke} color={color} />
              <Text
                variant={variant}
                weight={500}
                tone="none"
                {...action.labelProps}
                style={{ color }}
              >
                {strings.share.share}
              </Text>
            </View>
          )}
        </TextButton>
      </View>
    </View>
  );
}
