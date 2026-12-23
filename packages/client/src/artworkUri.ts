import { fileUri } from "@wave/core";

export type ArtworkSize = "thumbnail" | "medium" | "original";

/** Cached paths and an optional remote fallback. Photos take precedence over album covers. */
export interface ArtworkSource {
  readonly thumbPath?: string | null | undefined;
  readonly mediumPath?: string | null | undefined;
  readonly artworkPath?: string | null | undefined;
  readonly imageUrl?: string | null | undefined;
  readonly photo?:
    | {
        readonly thumbPath?: string | null | undefined;
        readonly path?: string | null | undefined;
      }
    | null
    | undefined;
}

/** A cover kept on the device: its original, or a size made from it. Not a playlist's own image. */
const KEPT_COVER =
  /^(?:file:\/\/)?\/(?:[^/]+\/)*artwork\/([0-9a-f]{40})(?:_(thumb|medium)\.jpg|\.(?:jpg|png|webp|gif|bmp|img))$/;
/** The same cover as the artwork provider serves it. */
const SERVED_COVER =
  /^content:\/\/dev\.leoperez\.wave\.artwork\/(?:(thumbnail|medium)\/)?([0-9a-f]{40})$/;

/** The size covering a display's long side in physical pixels. */
const artworkSize = (pixels: number): ArtworkSize =>
  pixels <= 300 ? "thumbnail" : pixels <= 640 ? "medium" : "original";

/**
 * One URI for rows, tiles and full-size art; undefined asks the view for its placeholder.
 * Numbers are physical pixels. A string can be a cached path or an existing URI.
 */
export function artworkUri(
  input: ArtworkSource | string | null | undefined,
  size: ArtworkSize | number = "thumbnail",
): string | undefined {
  if (input == null) return undefined;
  const source = typeof input === "string" ? { artworkPath: input } : input;
  const requested = typeof size === "number" ? artworkSize(size) : size;
  const cachedPath = source.artworkPath ?? source.thumbPath;
  // A playlist's own image is a pair of files, `<hash>_thumb.jpg` and `<hash>.jpg`, and has no medium.
  const playlistImage = cachedPath?.match(
    /^((?:file:\/\/)?\/(?:[^/]+\/)*artwork\/playlists\/[0-9a-f]{40})(?:_thumb)?\.jpg$/,
  );
  if (playlistImage != null)
    return fileUri(`${playlistImage[1]}${requested === "thumbnail" ? "_thumb" : ""}.jpg`);
  // Only embedded artwork uses derived sizes. Photos keep their own files.
  const local = cachedPath?.match(KEPT_COVER);
  const served = cachedPath?.match(SERVED_COVER);
  const hash = local?.[1] ?? served?.[2];
  const sameLocalSize =
    local !== null &&
    local !== undefined &&
    ((requested === "thumbnail" && local[2] === "thumb") ||
      (requested === "medium" && local[2] === "medium"));
  const sized = sameLocalSize
    ? cachedPath
    : hash === undefined
      ? undefined
      : `content://dev.leoperez.wave.artwork/${requested === "original" ? "" : requested + "/"}${hash}`;
  const original =
    local?.[2] !== undefined || (served !== null && served !== undefined)
      ? sized
      : source.artworkPath;
  const path =
    requested === "thumbnail"
      ? (source.thumbPath ?? sized ?? source.mediumPath ?? original)
      : requested === "medium"
        ? (source.mediumPath ?? sized ?? original)
        : original;
  const photo =
    requested === "thumbnail"
      ? (source.photo?.thumbPath ?? source.photo?.path)
      : source.photo?.path;
  return fileUri(photo ?? path ?? source.imageUrl);
}

/** The sizes the provider draws a mosaic at (`ArtworkUris.MOSAIC_SIDES` in Kotlin), in pixels. */
const MOSAIC_SIDES = [192, 384, 768, 1536];

/**
 * One image of four [covers] in a 2×2 square, shown [pixels] physical pixels wide: Android's
 * artwork provider draws it once and keeps it (`MosaicStore`). Undefined unless all four are kept
 * on the device, or when it shows larger than any size the provider draws.
 */
export function mosaicUri(
  covers: readonly (string | undefined)[],
  pixels: number,
): string | undefined {
  const side = MOSAIC_SIDES.find((size) => size >= pixels);
  const hashes = covers.flatMap(
    (cover) => cover?.match(KEPT_COVER)?.[1] ?? cover?.match(SERVED_COVER)?.[2] ?? [],
  );
  if (side === undefined || covers.length !== 4 || hashes.length !== 4) return undefined;
  return `content://dev.leoperez.wave.artwork/mosaic/${side}/${hashes.join("/")}`;
}
