import IconPlus from "@tabler/icons-react-native/IconPlus";
import IconWorld from "@tabler/icons-react-native/IconWorld";
import {
  ICON,
  RADIUS,
  glassLayers,
  glassTintAlpha,
  lookStoredSettings,
  pageTopCustomColour,
  readAppearance,
  readGlassSettings,
  readLookSnapshot,
  readPageGradient,
  readThemeChoice,
  themeFor,
} from "@wave/core";
import { useId } from "react";
import { Platform, StyleSheet, useColorScheme, View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

import { CELL } from "@/catalog/grid";
import { glassProbe } from "@/glass/glassProbe";
import { usePhoneEffects } from "@/glass/phoneEffects";
import { NativeGlassView } from "@/glass/waveGlass";
import { useThemeColor } from "@/theme/useThemeColor";

/** A card's mini screen at its full size, in dp. */
export const LOOK_SCREEN = { width: CELL * 14, height: CELL * 20 } as const;

/** The phone width the mini screen stands for, so the Look's blur shrinks with it. */
const PHONE_WIDTH = 384;

/** RenderEffect blur arrived in Android 12 (API 31); below it the bar is its tint and rim alone. */
const CAN_BLUR = Platform.OS !== "android" || Number(Platform.Version) >= 31;

/** What a Look's mini screen draws, from its snapshot alone: its mode's colours (else the scheme shown), Colour at the Top and glass. */
const lookPicture = (snapshot: string, shown: "light" | "dark") => {
  // Saved colours are left out of the picture, so whose they are doesn't matter.
  const stored = lookStoredSettings(readLookSnapshot(snapshot), null);
  const appearance = stored.appearance === undefined ? "system" : readAppearance(stored.appearance);
  const scheme = appearance === "system" ? shown : appearance;
  const choice = readThemeChoice(stored.theme ?? null);
  return {
    colours: themeFor(choice)[scheme],
    gradient: readPageGradient(stored.pageGradient ?? null),
    topColour: pageTopCustomColour(choice, scheme),
    glass: readGlassSettings(stored.glass ?? null),
  };
};

/** [hex] at [alpha] (two hex digits); a colour that isn't `#rrggbb` stays as it is. */
const withAlpha = (hex: string, alpha: string): string =>
  /^#[0-9a-f]{6}$/i.test(hex) ? `${hex}${alpha}` : hex;

/**
 * A Look's mini screen, drawn from its snapshot alone: its ground with Colour at the Top over it,
 * a card in its surface, ink and secondary, and at the bottom a glass bar in its Blur, Tint and
 * Rim, holding its primary and highlight. Behind the bar, a small cover in its primary and three
 * text lines in its ink and secondary show past the bar's ends, so the glass reads. It draws no
 * other colour. Your Looks, Community Looks and the preview use it (#1836).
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
  const { colours, gradient, glass, topColour } = lookPicture(snapshot, shown);
  const [accent, onAccent] = useThemeColor(["accent", "on-accent"]);
  const layers = glassLayers(glass, glassProbe(), usePhoneEffects());
  const backdrop = `look-screen-${useId()}`;
  const k = width / LOOK_SCREEN.width;
  const height = LOOK_SCREEN.height * k;
  const blur = Math.round(layers.blur * (LOOK_SCREEN.width / PHONE_WIDTH) * k);
  // Cover colours come from the song playing: drawn as the primary into the highlight.
  const top =
    gradient === "off"
      ? null
      : gradient === "cover"
        ? colours.highlight
        : (topColour ?? colours.accent);
  const bar = { left: 10 * k, right: 34 * k, bottom: 10 * k, height: 34 * k };
  const tint = withAlpha(colours.surface, glassTintAlpha(glass.tint));
  return (
    <View
      className={`overflow-hidden ${ring ? "border-2 border-foreground" : plus ? "border border-dashed border-tertiary" : "border border-separator"}`}
      style={{
        width,
        height,
        borderRadius: RADIUS.choice * k,
        backgroundColor: colours.background,
      }}
      importantForAccessibility="no-hide-descendants"
    >
      {top !== null ? (
        <Svg width={width} height={height * 0.45} style={{ position: "absolute", top: 0, left: 0 }}>
          <Defs>
            <LinearGradient id="top" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={top} stopOpacity={0.7} />
              <Stop offset="1" stopColor={top} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#top)" />
        </Svg>
      ) : null}
      <View
        nativeID={backdrop}
        collapsable={false}
        pointerEvents="none"
        style={StyleSheet.absoluteFill}
      >
        <View
          style={{
            position: "absolute",
            top: 34 * k,
            left: 10 * k,
            right: 10 * k,
            height: 44 * k,
            borderRadius: RADIUS.tile * k,
            backgroundColor: colours.surface,
            padding: CELL * k,
            gap: 5 * k,
          }}
        >
          <View
            className="rounded-full"
            style={{ height: CELL * k, width: "70%", backgroundColor: colours.foreground }}
          />
          <View
            className="rounded-full"
            style={{ height: CELL * k, width: "45%", backgroundColor: colours.secondary }}
          />
        </View>
        {/* What the glass bar lies over: a cover on the left, text lines past its right end. */}
        <View
          className="flex-row items-center"
          style={{
            position: "absolute",
            left: 5 * k,
            right: 7 * k,
            bottom: 6 * k,
            height: 44 * k,
            gap: 7 * k,
          }}
        >
          <View
            style={{
              width: 30 * k,
              height: 30 * k,
              borderRadius: RADIUS.tile * k,
              backgroundColor: withAlpha(colours.accent, "99"),
            }}
          />
          <View className="flex-1" style={{ gap: 6 * k }}>
            {[
              { width: "90%", colour: withAlpha(colours.foreground, "80") },
              { width: "60%", colour: colours.secondary },
              { width: "75%", colour: withAlpha(colours.foreground, "80") },
            ].map(({ width: lineWidth, colour }) => (
              <View
                key={lineWidth}
                className="rounded-full"
                style={{ height: 5 * k, width: lineWidth as `${number}%`, backgroundColor: colour }}
              />
            ))}
          </View>
        </View>
      </View>
      <View
        className="flex-row items-center"
        style={{
          position: "absolute",
          ...bar,
          borderRadius: bar.height / 2,
          paddingHorizontal: CELL * k,
          gap: 6 * k,
        }}
      >
        {CAN_BLUR && !layers.opaque ? (
          <NativeGlassView
            pointerEvents="none"
            style={StyleSheet.absoluteFill}
            backdropNativeId={layers.backdrop ? backdrop : null}
            coalesce={layers.coalesce}
            blurRadius={blur}
            refraction={0}
            cornerRadius={bar.height / 2}
            tintColor={tint}
            rim={0}
          />
        ) : (
          <View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              { borderRadius: bar.height / 2, backgroundColor: tint },
            ]}
          />
        )}
        {glass.rim > 0 ? (
          // The rim as a hairline in the Look's ink, stronger as Rim goes up.
          <View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              {
                borderRadius: bar.height / 2,
                borderWidth: 1,
                borderColor: colours.foreground,
                opacity: Math.min(1, glass.rim / 200) * 0.6,
              },
            ]}
          />
        ) : null}
        <View
          className="rounded-full"
          style={{ width: 17 * k, height: 17 * k, backgroundColor: colours.accent }}
        />
        <View
          className="rounded-full"
          style={{ width: 17 * k, height: 17 * k, backgroundColor: colours.highlight }}
        />
      </View>
      {badge ? (
        <View
          className="items-center justify-center rounded-full"
          style={{
            position: "absolute",
            top: 8 * k,
            right: 8 * k,
            width: 22 * k,
            height: 22 * k,
            backgroundColor: "rgba(0,0,0,0.45)",
          }}
        >
          <IconWorld
            size={ICON.caption.size * k}
            strokeWidth={ICON.caption.stroke}
            color="#ffffff"
          />
        </View>
      ) : null}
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
    </View>
  );
}
