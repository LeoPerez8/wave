import IconPlayerPlayFilled from "@tabler/icons-react-native/IconPlayerPlayFilled";
import IconPlayerTrackNextFilled from "@tabler/icons-react-native/IconPlayerTrackNextFilled";
import IconPlus from "@tabler/icons-react-native/IconPlus";
import IconStarFilled from "@tabler/icons-react-native/IconStarFilled";
import IconWorld from "@tabler/icons-react-native/IconWorld";
import {
  ICON,
  LOOK_SAMPLE_COVER,
  type LookSample,
  RADIUS,
  fullRadius,
  lookSample,
  lookStoredSettings,
  pageTopCustomColour,
  readAppearance,
  readGlassSettings,
  readLookSnapshot,
  readPageGradient,
  readThemeChoice,
  themeFor,
} from "@wave/core";
import { Fragment, memo } from "react";
import { StyleSheet, useColorScheme, View } from "react-native";
import Svg, {
  Circle,
  Defs,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from "react-native-svg";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import { MotionPresence } from "@/motion/MotionPresence";
import { useThemeColor } from "@/theme/useThemeColor";

/** A card's mini screen at its full size, in dp. */
export const LOOK_SCREEN = { width: CELL * 14, height: CELL * 20 } as const;

/** How far the sample's progress has played: a fixed share, the same on every card. */
const PLAYED = "39%";

/** The sample cover's side on the full-size card, in dp. */
const COVER = CELL * 8.5;

/** What a Look's sample draws, from its snapshot alone: its mode's colours (else the scheme shown), Colour at the Top and glass. */
const lookPicture = (snapshot: string, shown: "light" | "dark") => {
  // Saved colours are left out of the picture, so whose they are doesn't matter.
  const stored = lookStoredSettings(readLookSnapshot(snapshot), null);
  const appearance = stored.appearance === undefined ? "system" : readAppearance(stored.appearance);
  const scheme = appearance === "system" ? shown : appearance;
  const choice = readThemeChoice(stored.theme ?? null);
  return lookSample({
    colours: themeFor(choice)[scheme],
    nowPlayingColours: stored.nowPlayingColours === "on",
    gradient: readPageGradient(stored.pageGradient ?? null),
    topColour: pageTopCustomColour(choice, scheme),
    glass: readGlassSettings(stored.glass ?? null),
  });
};

/** The fixed sample cover (Core's `LOOK_SAMPLE_COVER`), one static drawing, the same on every card. */
const SampleCover = memo(function SampleCover({ size }: { size: number }) {
  const { stops, sun, hill } = LOOK_SAMPLE_COVER;
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <Defs>
        <LinearGradient id="cover" x1="0" y1="0" x2="1" y2="1">
          {stops.map((colour, index) => (
            <Stop key={colour} offset={index / (stops.length - 1)} stopColor={colour} />
          ))}
        </LinearGradient>
      </Defs>
      <Rect width="100" height="100" fill="url(#cover)" />
      <Circle cx="56" cy="60" r="22" fill={sun} opacity={0.8} />
      <Path d="M0 74 Q22 58 42 70 T80 66 T100 62 V100 H0 Z" fill={hill} />
    </Svg>
  );
});

/** The controls' pill height on the full-size card, in dp. */
const PILL = CELL * 3.25;

/**
 * The sample song at the card's full size: the cover, the title in the Look's ink with the star
 * in its secondary, the progress and the controls in its primary on its pill.
 */
function SampleSong({ sample, title }: { sample: LookSample; title: string }) {
  const glyph = { size: ICON.caption.size, strokeWidth: ICON.caption.stroke };
  return (
    <View style={{ position: "absolute", top: CELL * 2.5, left: CELL * 1.5, right: CELL * 1.5 }}>
      <View className="self-center overflow-hidden" style={{ borderRadius: RADIUS.row }}>
        <SampleCover size={COVER} />
      </View>
      <View className="flex-row items-center" style={{ marginTop: CELL, gap: CELL / 2 }}>
        {/* An illustration at a fixed size: the card's name and lines below scale instead. */}
        <Text
          variant="caption"
          weight={600}
          tone="none"
          numberOfLines={1}
          allowFontScaling={false}
          className="flex-1"
          style={{ color: sample.title }}
        >
          {title}
        </Text>
        <IconStarFilled {...glyph} color={sample.star} />
      </View>
      <View
        className="overflow-hidden rounded-full"
        style={{ marginTop: CELL * 0.625, height: 3, backgroundColor: sample.panel }}
      >
        <View style={{ width: PLAYED, height: "100%", backgroundColor: sample.controls }} />
      </View>
      <View
        className="flex-row items-center justify-evenly"
        style={{
          marginTop: CELL,
          height: PILL,
          borderRadius: fullRadius(PILL),
          backgroundColor: sample.panel,
        }}
      >
        {sample.rim > 0 ? (
          <View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              {
                borderRadius: fullRadius(PILL),
                borderWidth: 1,
                borderColor: sample.title,
                opacity: sample.rim,
              },
            ]}
          />
        ) : null}
        <IconPlus {...glyph} color={sample.controls} />
        <IconPlayerPlayFilled {...glyph} color={sample.controls} />
        <IconPlayerTrackNextFilled {...glyph} color={sample.controls} />
      </View>
    </View>
  );
}

/**
 * A Look's card picture (#2376): one fixed sample song, with the fixed sample cover, drawn in the
 * Look from its snapshot alone. Its ground with Colour at the Top over it; under the cover the
 * sample title in its ink and the star in its secondary; the progress and the controls in its
 * primary, on a pill of its surface at its glass tint with its Rim as a hairline. One static
 * drawing: no player, no live glass. Your Looks, Community Looks, their menus, the Save and
 * Publish sheets and the preview bar use it.
 *
 * [width] scales it (the full card by default); [ring] outlines it (the Look previewed);
 * [badge] puts the published globe in its top corner; [plus] marks the Current card.
 */
export function LookScreen({
  snapshot,
  width = LOOK_SCREEN.width,
  ring = false,
  badge = false,
  plus = false,
}: {
  snapshot: string;
  width?: number;
  ring?: boolean;
  badge?: boolean;
  plus?: boolean;
}) {
  const shown = useColorScheme() === "dark" ? "dark" : "light";
  const { strings } = useLocalisation();
  const sample = lookPicture(snapshot, shown);
  const [accent, onAccent] = useThemeColor(["accent", "on-accent"]);
  const k = width / LOOK_SCREEN.width;
  const height = LOOK_SCREEN.height * k;
  return (
    <View
      className={`overflow-hidden ${plus ? "border border-dashed border-tertiary" : "border border-separator"}`}
      style={{
        width,
        height,
        borderRadius: RADIUS.choice * k,
        backgroundColor: sample.ground,
      }}
      importantForAccessibility="no-hide-descendants"
    >
      {sample.top !== null ? (
        <Svg width={width} height={height * 0.45} style={{ position: "absolute", top: 0, left: 0 }}>
          <Defs>
            <LinearGradient id="top" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={sample.top} stopOpacity={0.7} />
              <Stop offset="1" stopColor={sample.top} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#top)" />
        </Svg>
      ) : null}
      {sample.playerCorners !== null ? (
        <Svg width={width} height={height * 0.55} style={{ position: "absolute", top: 0, left: 0 }}>
          {sample.playerCorners.map((colour, index) => (
            <Fragment key={index}>
              <Defs>
                <RadialGradient
                  id={`corner${index}`}
                  cx={index === 0 ? "0%" : "100%"}
                  cy="0%"
                  rx="90%"
                  ry="100%"
                >
                  <Stop offset="0" stopColor={colour} stopOpacity={0.85} />
                  <Stop offset="1" stopColor={colour} stopOpacity={0} />
                </RadialGradient>
              </Defs>
              <Rect width="100%" height="100%" fill={`url(#corner${index})`} />
            </Fragment>
          ))}
        </Svg>
      ) : null}
      {/* Drawn at the card's full size and scaled as one, so the sample keeps its proportions. */}
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: LOOK_SCREEN.width,
          height: LOOK_SCREEN.height,
          transform: [{ scale: k }],
          transformOrigin: "top left",
        }}
      >
        <SampleSong sample={sample} title={strings.looks.sampleTitle} />
      </View>
      <MotionPresence shown={badge} style={{ position: "absolute", top: 4 * k, right: 4 * k }}>
        <View
          className="items-center justify-center rounded-full"
          style={{
            width: 18 * k,
            height: 18 * k,
            backgroundColor: "rgba(0,0,0,0.45)",
          }}
        >
          <IconWorld
            size={ICON.caption.size * k}
            strokeWidth={ICON.caption.stroke}
            color="#ffffff"
          />
        </View>
      </MotionPresence>
      {plus ? (
        <View
          className="items-center justify-center rounded-full"
          style={{
            position: "absolute",
            left: (width - 40 * k) / 2,
            top: (height - 40 * k) / 2,
            width: 40 * k,
            height: 40 * k,
            backgroundColor: accent,
          }}
        >
          <IconPlus size={ICON.menu.size * k} strokeWidth={ICON.button.stroke} color={onAccent} />
        </View>
      ) : null}
      {/* Over the hairline, so a card taking or losing it keeps its size. */}
      <MotionPresence shown={ring} fades style={{ position: "absolute", top: -1, left: -1 }}>
        <View
          pointerEvents="none"
          className="border-2 border-foreground"
          style={{ width, height, borderRadius: RADIUS.choice * k }}
        />
      </MotionPresence>
    </View>
  );
}
