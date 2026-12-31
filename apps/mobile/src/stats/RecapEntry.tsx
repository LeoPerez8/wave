import {
  RADIUS,
  RECAP_FIELD_GROUND,
  recapEntryField,
  recapId,
  recapTileLines,
  recapTitle,
  type RecapPeriod,
  withOpacity,
} from "@wave/core";
import { useEffect, useState } from "react";
import { Image, ScrollView, useWindowDimensions, View } from "react-native";

import { PlainText } from "@/components/Text";
import { StagedSections } from "@/components/StagedSections";
import { titleLine } from "@/components/textVariants";
import { useDrawnTextSizes } from "@/native/drawnTextSizes";
import { CELL, grid } from "@/catalog/grid";
import { scheduleWhenFree } from "@/lib/backgroundWorkTurns";
import { useTransitionOver } from "@/lib/useTransitionOver";
import { openRecap } from "@/library/routes";
import { useLocalisation } from "@/localisation/localisation";
import { Press } from "@/motion/Press";

import { prepareRecap } from "./preparedRecap";
import { recapCardHeight } from "./recapAnnouncement";
import { useRecapFieldSource, useRecapTint } from "./recapFields";
import { useRecapFlight } from "./recapFlight";

/** A month's square tile; a year's spans two of them and the gap between. */
const TILE = CELL * 18;
const TILE_GAP = CELL * 1.5;
/** The ink's quieter lines (kind, ready line, year, Tap to watch), as the posters' secondary lines. */
const QUIET = 0.86;
/** The scrim's darkness at the foot, fading out by 62% of the height. */
const SCRIM = 0.82;

/** How a box crops its field: the field's width over the box's, and where its band sits. */
interface Crop {
  readonly zoom: number;
  readonly x: number;
  readonly y: number;
}

const SQUARE_CROP: Crop = { zoom: 2.4, x: 0.35, y: 0.12 };
const WIDE_CROP: Crop = { zoom: 1.5, x: 0.2, y: 0.18 };
const BANNER_CROP: Crop = { zoom: 1.25, x: 0.3, y: 0.1 };

/**
 * A Recap's field (its posters' ground, turned to the theme) cropped to a
 * `width` × `height` box around its iridescent band, darkened at the foot
 * where the ink sits.
 */
function FieldCrop({
  kind,
  width,
  height,
  crop,
}: {
  kind: RecapPeriod["kind"];
  width: number;
  height: number;
  crop: Crop;
}) {
  const source = useRecapFieldSource(useRecapTint(recapEntryField(kind)));
  const fieldWidth = width * crop.zoom;
  const fieldHeight = (fieldWidth * 16) / 9;
  return (
    <View
      pointerEvents="none"
      style={{ position: "absolute", inset: 0, backgroundColor: RECAP_FIELD_GROUND }}
    >
      {source !== undefined && width > 0 && (
        <Image
          source={source}
          accessible={false}
          resizeMode="stretch"
          style={{
            position: "absolute",
            width: fieldWidth,
            height: fieldHeight,
            left: -(fieldWidth - width) * crop.x,
            top: -(fieldHeight - height) * crop.y,
          }}
        />
      )}
      <View
        style={{
          position: "absolute",
          inset: 0,
          backgroundImage: [
            {
              type: "linear-gradient",
              direction: "to top",
              colorStops: [
                { color: withOpacity(RECAP_FIELD_GROUND, SCRIM), positions: ["0%"] },
                { color: withOpacity(RECAP_FIELD_GROUND, 0), positions: ["62%"] },
              ],
            },
          ],
        }}
      />
    </View>
  );
}

/**
 * Home's card for a new Recap (Core's `recapToAnnounce`), shown until it's
 * dismissed: a banner on the Recap's field with the month (or year) large, in the
 * field's pastel ink. Tapping it plays its stories.
 */
export function RecapCard({ period, onDismiss }: { period: RecapPeriod; onDismiss: () => void }) {
  const { strings } = useLocalisation();
  const { fontScale } = useWindowDimensions();
  const { ink } = useRecapTint(recapEntryField(period.kind));
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [headline = "", ...rest] = recapTileLines(period, strings);
  const face = {
    art: (
      <FieldCrop kind={period.kind} width={size.width} height={size.height} crop={BANNER_CROP} />
    ),
    words: (
      <View style={{ flex: 1, justifyContent: "flex-end", padding: CELL * 2 }}>
        <ReadyLine period={period} ink={ink} />
        <Headline ink={ink}>{headline}</Headline>
        <CardFoot rest={rest.join(" ")} ink={ink} />
      </View>
    ),
  };
  const { card, away, fly } = useRecapFlight(period, face);
  useEffect(() => scheduleWhenFree(() => prepareRecap(period), "Recap ahead of its tap"), [period]);
  const open = () => {
    fly();
    openRecap(period);
  };
  return (
    <View ref={card} collapsable={false} style={{ opacity: away ? 0 : 1 }}>
      <Press
        accessibilityRole="button"
        accessibilityLabel={`${strings.recap.ready[period.kind]}: ${recapTitle(period, strings)}`}
        accessibilityActions={[
          { name: "activate" },
          { name: "dismiss", label: strings.imports.dismiss },
        ]}
        onAccessibilityAction={({ nativeEvent }) => {
          if (nativeEvent.actionName === "dismiss") onDismiss();
          if (nativeEvent.actionName === "activate") open();
        }}
        onPress={open}
        haptic="selection"
        onLayout={({ nativeEvent }) =>
          setSize({ width: nativeEvent.layout.width, height: nativeEvent.layout.height })
        }
        style={{
          borderRadius: RADIUS.recap,
          overflow: "hidden",
          justifyContent: "flex-end",
          padding: CELL * 2,
          minHeight: recapCardHeight(fontScale),
        }}
      >
        {face.art}
        <ReadyLine period={period} ink={ink} />
        <Headline ink={ink}>{headline}</Headline>
        <CardFoot rest={rest.join(" ")} ink={ink} />
      </Press>
    </View>
  );
}

function Headline({ ink, children }: { ink: string; children: string }) {
  const sizes = useDrawnTextSizes();
  return (
    <PlainText
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.6}
      className="self-start font-sans text-index font-bold text-on-recap"
      style={[titleLine("index", sizes), { color: ink, letterSpacing: -1, marginTop: CELL / 2 }]}
    >
      {children}
    </PlainText>
  );
}

function ReadyLine({ period, ink }: { period: RecapPeriod; ink: string }) {
  return (
    <PlainText
      className="font-sans text-footnote font-medium text-on-recap"
      style={{ color: ink, opacity: QUIET }}
    >
      {useLocalisation().strings.recap.ready[period.kind]}
    </PlainText>
  );
}

function CardFoot({ rest, ink }: { rest: string; ink: string }) {
  const { strings } = useLocalisation();
  const sizes = useDrawnTextSizes();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "flex-end",
        justifyContent: "space-between",
        gap: CELL * 2,
      }}
    >
      <PlainText
        className="font-sans text-title3 font-bold text-on-recap"
        style={[titleLine("title3", sizes), { color: ink, opacity: QUIET }]}
      >
        {rest}
      </PlainText>
      <PlainText
        className="font-sans text-footnote font-medium text-on-recap shrink"
        style={{ color: ink, opacity: QUIET, textAlign: "right" }}
      >
        {strings.recap.tapToWatch}
      </PlainText>
    </View>
  );
}

/**
 * Stats' Recaps row: a tile for every Recap, newest first (each year ahead of
 * its months), scrolling sideways to the screen's edges. Each tile crops its
 * field: a year's spans two columns, a month's is square. Tapping one plays its
 * stories. The page comes with the tiles in sight, and the others follow it.
 */
export function RecapsRow({ recaps }: { recaps: readonly RecapPeriod[] }) {
  const { fontScale, width } = useWindowDimensions();
  const arrived = useTransitionOver();
  // Keep full month names readable as system type grows, on the catalog's cell grid.
  const side = Math.ceil((TILE * Math.max(1, fontScale)) / CELL) * CELL;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ marginHorizontal: -grid.margin }}
      contentContainerStyle={{ paddingHorizontal: grid.margin, gap: TILE_GAP }}
    >
      <StagedSections
        name="RecapsRow"
        estimate={side}
        gap={TILE_GAP}
        viewport={width}
        waitFor={arrived}
      >
        {recaps.map((period) => (
          <RecapTile key={recapId(period)} period={period} side={side} />
        ))}
      </StagedSections>
    </ScrollView>
  );
}

function RecapTile({ period, side }: { period: RecapPeriod; side: number }) {
  const { strings } = useLocalisation();
  const sizes = useDrawnTextSizes();
  const { ink } = useRecapTint(recapEntryField(period.kind));
  const year = period.kind === "year";
  const width = year ? side * 2 + TILE_GAP : side;
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={strings.recap.tileLabel(period)}
      onPress={() => openRecap(period)}
      haptic="selection"
      style={{
        borderRadius: RADIUS.recap,
        overflow: "hidden",
        justifyContent: "flex-end",
        width,
        minHeight: side,
        padding: CELL * 1.5,
      }}
    >
      <FieldCrop
        kind={period.kind}
        width={width}
        height={side}
        crop={year ? WIDE_CROP : SQUARE_CROP}
      />
      <PlainText
        className="font-sans text-footnote font-medium text-on-recap"
        style={{ color: ink, opacity: QUIET }}
      >
        {strings.recap.kinds[period.kind]}
      </PlainText>
      <PlainText
        className="font-sans text-title3 font-bold text-on-recap"
        style={[titleLine("title3", sizes), { color: ink, marginTop: 2 }]}
      >
        {recapTileLines(period, strings).join("\n")}
      </PlainText>
    </Press>
  );
}
