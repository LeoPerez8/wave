import { artistInitial, fullRadius } from "@wave/core";
import IconUser from "@tabler/icons-react-native/IconUser";
import { Image } from "expo-image";
import { Image as SoftwareImage, PixelRatio, View } from "react-native";

import { artworkUri } from "@wave/client/artworkUri";
import { Text } from "@/components/Text";
import { useArtistPhoto } from "@/library/artistPhotos";
import { useCapturedImage, useInCapture } from "@/share/imageCapture";
import { useThemeColor } from "@/theme/useThemeColor";

/** What an artist image needs: the artist's name and image (see `ArtistRow`). */
export interface ArtistImageSource {
  readonly name: string;
  readonly thumbPath: string | null;
  readonly artworkPath: string | null;
  /** An image online (a YouTube Music artist's), shown when there's no file. */
  readonly imageUrl?: string | null | undefined;
  /** A disabled online entry must show its placeholder even when a photo is cached. */
  readonly placeholder?: boolean | undefined;
}

type Props = {
  artist: ArtistImageSource;
  size: number;
  /** Full-size image (the artist page); rows and menus use the thumbnail. */
  large?: boolean;
};

/**
 * An artist, as a circle (the one round image in the catalog, so artists read
 * apart from albums): their downloaded photo, else their album-artwork image,
 * else their initial on a tinted field.
 */
export function ArtistImage({ artist, size, large = false }: Props) {
  const fill = useThemeColor("fill");
  const photo = useArtistPhoto(artist.name);
  const inCapture = useInCapture();
  const uri = artist.placeholder
    ? undefined
    : artworkUri(
        { ...artist, photo },
        inCapture ? "original" : large ? PixelRatio.getPixelSizeForLayoutSize(size) : "thumbnail",
      );
  const circle = { width: size, height: size, borderRadius: fullRadius(size) };
  const captured = useCapturedImage(uri);
  if (uri !== undefined && captured !== undefined) {
    // Drawn into a shared image: a bitmap the snapshot's software canvas can draw.
    return (
      <SoftwareImage
        source={{ uri }}
        style={[circle, { backgroundColor: fill }]}
        resizeMode="cover"
        onLoadEnd={captured}
        accessibilityIgnoresInvertColors
      />
    );
  }
  if (uri !== undefined) {
    return (
      <Image
        source={{ uri }}
        // Medium URIs fall back to originals while the one-time migration is pending.
        // Kept decoded in memory too: a recycled cell or a tab shown again draws it without
        // decoding it again (#1556). expo-image's default skips Glide's memory cache.
        cachePolicy={uri.startsWith("content://") ? "memory" : "memory-disk"}
        // List rows are recycled; the key stops the previous artist's image flashing.
        recyclingKey={uri}
        style={[circle, { backgroundColor: fill }]}
        contentFit="cover"
        accessibilityIgnoresInvertColors
      />
    );
  }
  return <ArtistMonogram name={artist.name} size={size} variant={large ? "title1" : "body"} />;
}

/** The person glyph's stroke on an empty circle: decorative art, finer than any icon role. */
const MONOGRAM_STROKE = 1.25;

/**
 * An artist circle with no picture: their initial uses the circle's type role, or a person
 * glyph when the name has no letter. It doesn't follow the system font size.
 */
export function ArtistMonogram({
  name,
  size,
  variant = "body",
}: {
  name: string;
  size: number;
  variant?: "body" | "title1";
}) {
  const secondary = useThemeColor("secondary");
  const initial = artistInitial(name);
  return (
    <View
      className="items-center justify-center overflow-hidden bg-fill"
      style={{ width: size, height: size, borderRadius: fullRadius(size) }}
    >
      {initial === "" ? (
        <IconUser size={size / 3} color={secondary} strokeWidth={MONOGRAM_STROKE} />
      ) : (
        <Text
          variant={variant}
          weight={variant === "title1" ? 300 : 400}
          tone="secondary"
          allowFontScaling={false}
        >
          {initial}
        </Text>
      )}
    </View>
  );
}
