import { createContext, useContext, type ReactNode } from "react";
import { View } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";

import { CELL } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { Text } from "@/components/Text";
import { BODY_SIZE } from "@/components/textVariants";

import { HeldPart } from "./HeldPart";
import { useSheetDrag } from "./sheetDrag";

/**
 * Whether the card being drawn names its item in a heading. A menu's sheet
 * always does, as it may cover the row it came from. A floating card does
 * only when nothing highlighted says what it is about (Core
 * `cardShowsHeading`): the overlay host settles it as the card opens.
 */
export const CardHeadingContext = createContext(true);

/**
 * A menu card's heading, the item it acts on (artwork, title, subtitle in a
 * row), ruled off from the entries below. A menu's sheet always draws it, and
 * dragging it down closes the sheet as its grabber does. A floating card
 * opened from a highlighted row, tile or button starts straight at its
 * entries; `always` keeps a heading that says more than the highlight does
 * (a Library entry's song count).
 */
export function CardHeading({
  children,
  always = false,
}: {
  children: ReactNode;
  always?: boolean;
}) {
  const shown = useContext(CardHeadingContext);
  const drag = useSheetDrag();
  if (!shown && !always) return null;
  const row = (
    <View className="flex-row items-center" style={{ paddingBottom: CELL * 1.5, gap: CELL * 1.5 }}>
      {children}
    </View>
  );
  return (
    <>
      {drag === null ? row : <GestureDetector gesture={drag}>{row}</GestureDetector>}
      <Hairline />
    </>
  );
}

/**
 * A heading's words beside its artwork: the item's title in Body 500 ink over
 * its subtitle in Body graphite, one line each.
 */
export function CardHeadingLines({
  title,
  subtitle,
  verbatim,
}: {
  title: string;
  subtitle?: string;
  /** The title is drawn as given: a playlist's name or a song's own title. */
  verbatim?: boolean | undefined;
}) {
  return (
    <View className="flex-1">
      <HeldPart part="title" text={title} size={BODY_SIZE}>
        <Text verbatim={verbatim} variant="body" weight={500} numberOfLines={1}>
          {title}
        </Text>
      </HeldPart>
      {subtitle !== undefined && (
        <HeldPart part="line" text={subtitle} size={BODY_SIZE}>
          <Text variant="body" tone="secondary" numberOfLines={1}>
            {subtitle}
          </Text>
        </HeldPart>
      )}
    </View>
  );
}
