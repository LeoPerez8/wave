import { fileUri, sizedCoverUrls } from "@wave/core";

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
  const local = cachedPath?.match(
    /^(?:file:\/\/)?\/(?:[^/]+\/)*artwork\/([0-9a-f]{40})(?:_(thumb|medium)\.jpg|\.(?:jpg|png|webp|gif|bmp|img))$/,
  );
  const served = cachedPath?.match(
    /^content:\/\/dev\.leoperez\.wave\.artwork\/(?:(thumbnail|medium)\/)?([0-9a-f]{40})$/,
  );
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

const PROVIDER_COVER =
  /^content:\/\/dev\.leoperez\.wave\.artwork\/(?:(?:thumbnail|medium)\/)?([0-9a-f]{40})$/;

/** A cover as a segment of a mosaic's URI, [half] pixels wide; undefined when the provider can't read it. */
const mosaicSegment = (cover: string | undefined, half: number): string | undefined => {
  const hash = cover?.match(PROVIDER_COVER)?.[1];
  if (hash !== undefined) return hash;
  if (cover === undefined || !/^https:\/\/[\x21-\x7e]+$/.test(cover)) return undefined;
  const addresses = sizedCoverUrls(cover, half);
  // The last of several only stands in for the sharp ones, and a mosaic is kept as it was drawn.
  const sharp = addresses.length > 1 ? addresses.slice(0, -1) : addresses;
  const encoded = btoa(sharp.join("\n"));
  return `o.${encoded.replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")}`;
};

/**
 * One image of four [covers] in a 2×2 square, shown [pixels] physical pixels wide: Android's
 * artwork provider draws it once and keeps it (`MosaicStore`). Undefined when a cover is missing or
 * isn't one the provider reads, or when it shows larger than any size it draws.
 */
export function mosaicUri(
  covers: readonly (string | undefined)[],
  pixels: number,
): string | undefined {
  const side = MOSAIC_SIDES.find((size) => size >= pixels);
  if (side === undefined || covers.length !== 4) return undefined;
  const segments = covers.map((cover) => mosaicSegment(cover, side / 2));
  if (segments.includes(undefined)) return undefined;
  return `content://dev.leoperez.wave.artwork/mosaic/${side}/${segments.join("/")}`;
}
