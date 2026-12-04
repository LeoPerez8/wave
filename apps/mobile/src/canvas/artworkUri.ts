import {
  artworkUri as nativeArtworkUri,
  type ArtworkSize,
  type ArtworkSource,
} from "../../../../packages/client/src/artworkUri.ts";

export type { ArtworkSize, ArtworkSource };

/** The canvas's virtual cached files are served by its own dev server. */
export const artworkUri = (
  input: ArtworkSource | string | null | undefined,
  size: ArtworkSize | number = "thumbnail",
): string | undefined => {
  const uri = nativeArtworkUri(input, size);
  return uri?.startsWith("canvas-artwork:")
    ? new URL(`/canvas/artwork/${uri.slice("canvas-artwork:".length)}`, location.origin).href
    : uri;
};
