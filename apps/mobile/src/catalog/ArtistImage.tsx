import { artistInitial } from "@wave/core";
import IconUser from "@tabler/icons-react-native/IconUser";
import { Image } from "expo-image";
import { Image as SoftwareImage, PixelRatio, Text, View } from "react-native";

import { artworkUri } from "@wave/client/artworkUri";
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
  const secondary = useThemeColor("secondary");
  const fill = useThemeColor("fill");
  const photo = useArtistPhoto(artist.name);
  const inCapture = useInCapture();
  const uri = artist.placeholder
    ? undefined
    : artworkUri(
        { ...artist, photo },
        inCapture ? "original" : large ? PixelRatio.getPixelSizeForLayoutSize(size) : "thumbnail",
      );
  const circle = { width: size, height: size, borderRadius: size / 2 };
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
  const initial = artistInitial(artist.name);
  return (
    <View className="items-center justify-center overflow-hidden bg-fill" style={circle}>
      {initial === "" ? (
        <IconUser size={size / 3} color={secondary} strokeWidth={1.25} />
      ) : (
        <Text
          className="font-sans font-light text-secondary"
          style={{ fontSize: size * 0.42, lineHeight: size * 0.52 }}
          allowFontScaling={false}
        >
          {initial}
        </Text>
      )}
    </View>
  );
}
