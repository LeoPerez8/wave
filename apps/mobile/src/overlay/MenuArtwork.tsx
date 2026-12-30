import { artworkUri } from "@wave/client/artworkUri";
import { RADIUS, type ArtworkPalette } from "@wave/core";
import type { ReactNode } from "react";
import { Platform, View } from "react-native";

import { ArtistImage, type ArtistImageSource } from "@/catalog/ArtistImage";
import { useArtistPhoto } from "@/library/artistPhotos";
import { Artwork } from "@/catalog/Artwork";
import { openCoverViewer } from "@/catalog/CoverViewer";
import { CELL } from "@/catalog/grid";
import { useLocalisation } from "@/localisation/localisation";
import { Press } from "@/motion/Press";
import { useCoverPalette } from "@/pageGradient/coverPalette";
import { useThemeColor } from "@/theme/useThemeColor";

import { HeldPart } from "./HeldPart";

/** The heading keeps the same footprint as the sheet expands. */
export const MENU_COVER = 44;

/** A wash behind the grabber and heading that fades out before the list. */
function CoverWash({ path, palette }: { path: string | null; palette: ArtworkPalette | null }) {
  const kept = useCoverPalette(path);
  const fallback = useThemeColor("accent");
  const colors = palette ?? kept;
  const tint =
    colors?.vibrant ??
    colors?.dominant ??
    colors?.muted ??
    colors?.darkVibrant ??
    colors?.lightVibrant ??
    colors?.darkMuted ??
    colors?.lightMuted ??
    fallback;
  const gradient = `linear-gradient(to bottom, ${tint} 0%, transparent 100%)`;
  return (
    <View
      pointerEvents="none"
      style={{
        position: "absolute",
        top: -CELL * 6,
        left: -CELL * 3,
        right: -CELL * 3,
        height: CELL * 20,
        opacity: 0.19,
        ...(Platform.OS === "web"
          ? { backgroundImage: gradient }
          : { experimental_backgroundImage: gradient }),
      }}
    />
  );
}

/** Match the portrait's image priority, leaving an artist's initials inert. */
export function MenuArtistPortrait({ artist }: { artist: ArtistImageSource }) {
  const photo = useArtistPhoto(artist.name);
  const uri = artist.placeholder ? undefined : artworkUri({ ...artist, photo }, "original");
  return (
    <MenuArtwork
      title={artist.name}
      uri={uri}
      path={artist.placeholder ? null : (photo?.path ?? artist.artworkPath)}
    >
      <ArtistImage artist={artist} size={MENU_COVER} />
    </MenuArtwork>
  );
}

/** The full-screen viewer stacks above the sheet, preserving its height and scroll position. */
export function MenuArtwork({
  title,
  uri,
  path,
  palette,
  children,
}: {
  title: string;
  uri: string | undefined;
  /** The original artwork path indexes its saved colours. */
  path?: string | null | undefined;
  palette?: ArtworkPalette | null | undefined;
  children?: ReactNode;
}) {
  const { library } = useLocalisation().strings;
  const cover = (
    <HeldPart part="cover" radius={RADIUS.row}>
      {children ?? <Artwork uri={uri} size={MENU_COVER} radius={RADIUS.row} />}
    </HeldPart>
  );
  return (
    <>
      <CoverWash path={path ?? null} palette={palette ?? null} />
      {uri === undefined ? (
        cover
      ) : (
        <Press
          accessibilityRole="button"
          accessibilityLabel={library.viewCover(title)}
          hitSlop={2}
          onPress={({ currentTarget }) =>
            openCoverViewer({
              title,
              uri,
              pageSide: MENU_COVER,
              tapToClose: true,
              from: typeof currentTarget === "number" ? null : currentTarget,
            })
          }
        >
          {cover}
        </Press>
      )}
    </>
  );
}
