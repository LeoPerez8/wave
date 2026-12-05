import { RADIUS } from "@wave/core";
import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import type { Catalogue } from "@wave/core";
import { StyleSheet, View } from "react-native";

import { GlassSurface } from "@/glass/Glass";

import { useGlassSettings } from "./glass";

/** The sample's backdrop; nothing else on screen has it while Touch and motion is open. */
const BACKDROP_ID = "glass-sample-backdrop";

/** The backdrop's stripes, the same in every theme so each level reads the same every time. */
const STRIPES = [
  "#FF3B30",
  "#FF9500",
  "#FFCC00",
  "#34C759",
  "#00C7BE",
  "#007AFF",
  "#5856D6",
  "#AF52DE",
  "#FF2D55",
  "#A2845E",
] as const;

/** Lines of thin and bold text across the stripes: blur softens them, refraction bends them at the card's edge. */
const LINES = [
  {
    text: (strings: Catalogue) => strings.settings.theQuickBrownFoxJumpsOverThe,
    color: "#FFFFFF",
    bold: false,
  },
  { text: "WAVE WAVE WAVE WAVE WAVE WAVE", color: "#000000", bold: true },
  {
    text: (strings: Catalogue) => strings.settings.sphinxOfBlackQuartzJudgeMyVow,
    color: "#FFFFFF",
    bold: false,
  },
  { text: "WAVE WAVE WAVE WAVE WAVE WAVE", color: "#FFFFFF", bold: true },
  {
    text: (strings: Catalogue) => strings.settings.theQuickBrownFoxJumpsOverThe,
    color: "#000000",
    bold: false,
  },
] as const;

/**
 * Settings › Touch and motion › Glass's sample: a glass card over a fixed, busy
 * backdrop, drawn with the glass settings as they change, while the app's own
 * glass waits until Touch and motion is left (`holdAppliedGlass`). Below Android 12,
 * and on a phone drawing the simple effects, the card is the opaque surface the
 * app's glass is there.
 */
export function GlassSample() {
  const { strings } = useLocalisation();
  const glass = useGlassSettings();

  return (
    <View
      className="h-44 overflow-hidden"
      style={{ borderRadius: RADIUS.overlay }}
      accessible
      accessibilityRole="image"
      accessibilityLabel={strings.settings.sampleGlassCardOverColouredStripesDrawn}
    >
      <View nativeID={BACKDROP_ID} collapsable={false} style={StyleSheet.absoluteFill}>
        <View className="flex-1 flex-row">
          {STRIPES.map((color) => (
            <View key={color} className="flex-1" style={{ backgroundColor: color }} />
          ))}
        </View>
        <View className="absolute inset-0 justify-around px-3 py-2">
          {LINES.map(({ text, color, bold }, index) => (
            <Text
              key={index}
              numberOfLines={1}
              variant={bold ? "title3" : "footnote"}
              weight={bold ? 500 : 400}
              tone="none"
              style={{ color }}
            >
              {typeof text === "string" ? text : text(strings)}
            </Text>
          ))}
        </View>
      </View>
      <View className="absolute inset-x-8 top-10 bottom-10 items-center justify-center">
        <GlassSurface backdropId={BACKDROP_ID} cornerRadius={RADIUS.overlay} glass={glass} />
        <Text variant="body" weight={600}>
          {strings.settings.glass}
        </Text>
      </View>
    </View>
  );
}
