import { ImageFormat, loadData, Skia } from "@shopify/react-native-skia";
import {
  hueRotateMatrix,
  recapTint,
  recapPosterTint,
  type RecapField,
  type RecapTint,
} from "@wave/core";
import { useEffect, useMemo, useState } from "react";

import { appLog } from "@/log/appLog";
import { useThemeColor } from "@/theme/useThemeColor";

// Rasterized from the approved poster's grain and interference pattern once,
// so paging and software capture don't have to run the pixel shader.
const SOURCES: Readonly<Record<RecapField, number>> = {
  summary: require("./recap-summary.jpg") as number,
  artist: require("./recap-artist.jpg") as number,
  album: require("./recap-album.jpg") as number,
};

/** A field turned to a hue, as a JPEG data URI, kept for the app's run. */
const drawn = new Map<string, string>();
/** The three fields under two themes: a theme change keeps the last one's until it's drawn again. */
const KEPT = 6;
const drawing = new Map<string, Promise<string>>();

const keyOf = ({ field, rotation }: Pick<RecapTint, "field" | "rotation">) =>
  `${field}:${rotation}`;

/**
 * Draws the field once with its hue turned (Core's `hueRotateMatrix`) on a
 * raster surface, as a still image: React Native's `Image` shows it, so a
 * shared poster's software capture draws it like any other image.
 */
const draw = async ({
  field,
  rotation,
}: Pick<RecapTint, "field" | "rotation">): Promise<string> => {
  // Skia resolves the bundled asset on the phone and on the canvas alike.
  const image = await loadData(SOURCES[field], (data) => Skia.Image.MakeImageFromEncoded(data));
  if (image === null) throw new Error(`The ${field} field didn't decode`);
  try {
    const surface = Skia.Surface.Make(image.width(), image.height());
    if (surface === null) throw new Error("No surface for the Recap field");
    const filter = Skia.ColorFilter.MakeMatrix(hueRotateMatrix(rotation));
    const paint = Skia.Paint();
    try {
      paint.setColorFilter(filter);
      surface.getCanvas().drawImage(image, 0, 0, paint);
      surface.flush();
      const turned = surface.makeImageSnapshot();
      try {
        return `data:image/jpeg;base64,${turned.encodeToBase64(ImageFormat.JPEG, 92)}`;
      } finally {
        turned.dispose();
      }
    } finally {
      paint.dispose();
      filter.dispose();
      surface.dispose();
    }
  } finally {
    image.dispose();
  }
};

const fieldUri = (tint: Pick<RecapTint, "field" | "rotation">): Promise<string> => {
  const key = keyOf(tint);
  const done = drawn.get(key);
  if (done !== undefined) return Promise.resolve(done);
  let pending = drawing.get(key);
  if (pending === undefined) {
    pending = draw(tint).then((uri) => {
      drawn.set(key, uri);
      for (const old of drawn.keys()) {
        if (drawn.size <= KEPT) break;
        drawn.delete(old);
      }
      return uri;
    });
    pending.finally(() => drawing.delete(key)).catch(() => {});
    drawing.set(key, pending);
  }
  return pending;
};

/** A Recap field's colours under the theme on screen (Core's `recapTint`). */
export function useRecapTint(field: RecapField): RecapTint {
  const accent = useThemeColor("accent");
  const highlight = useThemeColor("highlight");
  return useMemo(() => recapTint(field, { accent, highlight }), [field, accent, highlight]);
}

export function useRecapPosterTint(index: number): RecapTint {
  const [accent, highlight] = useThemeColor(["accent", "highlight"]);
  return useMemo(() => recapPosterTint(index, { accent, highlight }), [index, accent, highlight]);
}

/** A field being drawn, drawn (its URI) or failed: the dark ground stays then. */
export type RecapFieldImage =
  | { readonly state: "drawing" }
  | { readonly state: "drawn"; readonly source: number | { uri: string } }
  | { readonly state: "failed" };

const DRAWING: RecapFieldImage = { state: "drawing" };

/**
 * The field image turned to `tint`: drawing the first time a hue shows in a
 * run, when the field's dark ground stands in, then drawn; failed stays on
 * that ground.
 */
export function useRecapFieldImage(tint: RecapTint): RecapFieldImage {
  const key = keyOf(tint);
  const [settled, setSettled] = useState<{ key: string; image: RecapFieldImage } | null>(null);
  const cached = drawn.get(key);
  const image: RecapFieldImage =
    settled?.key === key
      ? settled.image
      : cached !== undefined
        ? { state: "drawn", source: { uri: cached } }
        : DRAWING;
  const { field, rotation } = tint;
  useEffect(() => {
    // Untinted artwork already has its final pixels in the bundled JPEG.
    if (rotation === 0) return;
    let live = true;
    // Resolves at once from the cache too, so the URI stays held if the cache later drops it.
    fieldUri({ field, rotation }).then(
      (uri) => live && setSettled({ key, image: { state: "drawn", source: { uri } } }),
      (error: unknown) => {
        appLog("warn", "recap", `Recap field not drawn: ${String(error)}`);
        if (live) setSettled({ key, image: { state: "failed" } });
      },
    );
    return () => {
      live = false;
    };
  }, [key, field, rotation]);
  return rotation === 0 ? { state: "drawn", source: SOURCES[field] } : image;
}

export function useRecapFieldSource(tint: RecapTint) {
  const image = useRecapFieldImage(tint);
  return image.state === "drawn" ? image.source : undefined;
}
