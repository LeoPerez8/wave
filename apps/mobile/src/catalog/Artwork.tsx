import IconMusic from "@tabler/icons-react-native/IconMusic";
import { RADIUS, sizedCoverUrls } from "@wave/core";
import { Image } from "expo-image";
import { useLayoutEffect, useRef, useState } from "react";
import { Image as SoftwareImage, PixelRatio, StyleSheet, View } from "react-native";

import { artworkUri } from "@wave/client/artworkUri";
import { useCapturedImage, useInCapture } from "@/share/imageCapture";
import { useThemeColor } from "@/theme/useThemeColor";

import { useSongArtwork, type CoverIdentity } from "./songArtwork";

type Props = {
  identity?: CoverIdentity | undefined;
  onReady?: ((uri: string | undefined) => void) | undefined;
  retry?: number | undefined;
  /** Cached path or artwork URI; absent for files without embedded art. */
  uri?: string | undefined;
  size: number;
  /** Corner radius, for art set inside a rounded container; square by default. */
  radius?: number | undefined;
  /** Ask for a stored online cover at the size it shows (Core's `sizedCoverUrls`). */
  sharp?: boolean | undefined;
};

/**
 * A sharper address of a cover, over the stored one: each of [addresses] in
 * turn until one loads, so a missing one uncovers nothing but the stored cover.
 */
/** The note glyph's stroke on an empty cover: decorative art, finer than any icon role. */
const PLACEHOLDER_STROKE = 1.25;

function SharpCover({ addresses, radius }: { addresses: readonly string[]; radius: number }) {
  const [failed, setFailed] = useState(0);
  const uri = addresses[failed];
  if (uri === undefined) return null;
  return (
    <Image
      source={{ uri }}
      recyclingKey={uri}
      cachePolicy="memory-disk"
      onError={() => setFailed((count) => count + 1)}
      style={[StyleSheet.absoluteFill, { borderRadius: radius }]}
      contentFit="cover"
      accessibilityIgnoresInvertColors
    />
  );
}

/** Album art, treated as a photograph: square, no frame, no rounding unless asked. */
export function Artwork({
  uri: input,
  identity,
  onReady,
  retry,
  size,
  radius = RADIUS.none,
  sharp = false,
}: Props) {
  const [tertiary, fill] = useThemeColor(["tertiary", "fill"]);
  const inCapture = useInCapture();
  const pixels = PixelRatio.getPixelSizeForLayoutSize(size);
  const given = artworkUri(input, inCapture ? "original" : pixels);
  const uri = useSongArtwork(given, identity, pixels, retry);
  const ready = useRef(onReady);
  useLayoutEffect(() => {
    ready.current = onReady;
  }, [onReady]);
  useLayoutEffect(() => {
    ready.current?.(undefined);
    // Reset readiness before loading a new image or retrying it.
    // oxlint-disable-next-line react/exhaustive-effect-dependencies
  }, [uri, retry]);
  const captured = useCapturedImage(uri);
  if (uri !== undefined && captured !== undefined) {
    // Drawn into a shared image: a bitmap the snapshot's software canvas can draw.
    return (
      <SoftwareImage
        key={JSON.stringify([uri, retry])}
        onLoad={() => onReady?.(uri)}
        source={{ uri }}
        style={{ width: size, height: size, borderRadius: radius, backgroundColor: fill }}
        resizeMode="cover"
        onLoadEnd={captured}
        accessibilityIgnoresInvertColors
      />
    );
  }
  if (uri !== undefined) {
    const sharper = sharp && !inCapture ? sizedCoverUrls(uri, pixels).slice(0, -1) : [];
    const cover = (
      <Image
        source={{ uri }}
        onLoad={() => onReady?.(uri)}
        // A medium URI may serve its original before migration. Never keep that fallback on disk.
        // Kept decoded in memory too: a recycled cell or a tab shown again draws it without
        // decoding it again (#1556). expo-image's default skips Glide's memory cache.
        cachePolicy={uri.startsWith("content://") ? "memory" : "memory-disk"}
        // List rows are recycled; the key stops the previous track's artwork flashing.
        recyclingKey={uri}
        style={{ width: size, height: size, borderRadius: radius, backgroundColor: fill }}
        contentFit="cover"
        accessibilityIgnoresInvertColors
      />
    );
    if (sharper.length === 0) return cover;
    return (
      <View style={{ width: size, height: size }}>
        {cover}
        {/* Mounted anew per cover: recycled rows don't inherit the failures of another. */}
        <SharpCover key={sharper[0]} addresses={sharper} radius={radius} />
      </View>
    );
  }
  return (
    <View
      className="items-center justify-center bg-fill"
      style={{ width: size, height: size, borderRadius: radius }}
    >
      <IconMusic size={size / 4} color={tertiary} strokeWidth={PLACEHOLDER_STROKE} />
    </View>
  );
}
