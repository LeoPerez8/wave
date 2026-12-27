import { artworkUri, mosaicUri } from "@wave/client/artworkUri";
import { RADIUS } from "@wave/core";
import { Platform } from "react-native";

import { Mosaic } from "@/catalog/Mosaic";
import { MENU_COVER, MenuArtwork } from "./MenuArtwork";

/** Use the same pictures as the heading, asking the provider for its largest mosaic. */
export function MenuMosaic({
  title,
  paths,
  path,
}: {
  title: string;
  paths: readonly string[];
  path?: string | null | undefined;
}) {
  const uri =
    paths.length < 4
      ? artworkUri(path ?? paths[0], "original")
      : Platform.OS === "android"
        ? mosaicUri(paths, 1536)
        : undefined;
  return (
    <MenuArtwork title={title} path={path} uri={uri}>
      <Mosaic
        paths={paths.length === 0 && path ? [path] : paths}
        size={MENU_COVER}
        radius={RADIUS.badge}
      />
    </MenuArtwork>
  );
}
