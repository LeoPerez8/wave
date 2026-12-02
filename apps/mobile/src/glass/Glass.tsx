import { glassLayers, glassTintAlpha, type GlassSettings } from "@wave/core";
import { Platform, StyleSheet, View } from "react-native";

import { useAppliedGlassSettings } from "@/settings/glass";
import { useThemeColor } from "@/theme/useThemeColor";

import { glassProbe } from "./glassProbe";
import { usePhoneEffects } from "./phoneEffects";
import { NativeGlassView } from "./waveGlass";

/**
 * The glass technique for the tab bar, mini player and overlay cards (see
 * docs/glass-spike.md): technique A, a live RenderEffect blur of the views
 * behind plus an AGSL edge refraction and specular rim, all on the RenderThread.
 * Blur, refraction, tint and rim come from Settings (`@/settings/glass`), as
 * applied: Settings › Appearance holds them while it's open, and its sample
 * card draws the settings as they change (`GlassSurface`). Refraction 0 is the
 * blur + tint + rim fallback. Below API 33 the native view drops the
 * refraction shader by itself. A perf build launched with a glass probe drops
 * the layers the probe names (Core `glassLayers`, issue #316). A phone whose
 * frame times measured weak (`./phoneEffects`, #1357) draws the opaque surface
 * old Android draws, recording no backdrop (#1491), until the owner turns Full
 * glass on (#1538), which redraws every glass at once.
 */

type Props = {
  /**
   * `nativeID` of the view the glass shows through; it must not contain the glass. Null records
   * no backdrop: the menu host's idle, hidden shell (#1648).
   */
  backdropId: string | null;
  cornerRadius: number;
};

/** RenderEffect blur arrived in Android 12 (API 31); below it glass is an opaque surface. */
const CAN_BLUR = Platform.OS !== "android" || Number(Platform.Version) >= 31;

/** A glass layer drawn with [glass], filling its parent; put the parent's content after it. */
export function GlassSurface({
  backdropId,
  cornerRadius,
  glass,
}: Props & { glass: GlassSettings }) {
  const surface = useThemeColor("surface");
  const layers = glassLayers(glass, glassProbe(), usePhoneEffects());
  if (!CAN_BLUR || layers.opaque) {
    return (
      <View
        pointerEvents="none"
        className="bg-surface"
        style={[StyleSheet.absoluteFill, { borderRadius: cornerRadius }]}
      />
    );
  }
  return (
    <NativeGlassView
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      backdropNativeId={layers.backdrop && backdropId !== null ? backdropId : null}
      blurRadius={layers.blur}
      refraction={layers.refraction}
      cornerRadius={cornerRadius}
      tintColor={surface.startsWith("#") ? `${surface}${glassTintAlpha(glass.tint)}` : surface}
      rim={glass.rim}
      coalesce={layers.coalesce}
    />
  );
}

/** The app's glass layer filling its parent; put the parent's content after it. */
export function Glass(props: Props) {
  return <GlassSurface {...props} glass={useAppliedGlassSettings()} />;
}
