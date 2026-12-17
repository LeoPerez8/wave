import { ImageFormat, Skia } from "@shopify/react-native-skia";
import { hueRotateMatrix, recapTint, type RecapField, type RecapTint } from "@wave/core";
import { useEffect, useMemo, useState } from "react";
import { Image } from "react-native";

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
  const source = Image.resolveAssetSource(SOURCES[field]);
  if (source === undefined) throw new Error(`The ${field} field has no asset`);
  const image = Skia.Image.MakeImageFromEncoded(await Skia.Data.fromURI(source.uri));
  if (image === null) throw new Error(`The ${field} field didn't decode`);
  const width = image.width();
  const height = image.height();
  const surface = Skia.Surface.Make(width, height);
  if (surface === null) throw new Error("No surface for the Recap field");
  const paint = Skia.Paint();
  paint.setColorFilter(Skia.ColorFilter.MakeMatrix(hueRotateMatrix(rotation)));
  surface.getCanvas().drawImage(image, 0, 0, paint);
  surface.flush();
  const turned = surface.makeImageSnapshot();
  try {
    return `data:image/jpeg;base64,${turned.encodeToBase64(ImageFormat.JPEG, 92)}`;
  } finally {
    turned.dispose();
    image.dispose();
    surface.dispose();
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

/**
 * The field image turned to `tint`, once drawn: undefined until then (the
 * first time a hue shows in a run), when the field's dark ground stands in.
 * A field that fails to draw stays on that ground.
 */
export function useRecapFieldUri(tint: RecapTint): string | undefined {
  const key = keyOf(tint);
  const [arrived, setArrived] = useState<{ key: string; uri: string } | null>(null);
  const uri = drawn.get(key) ?? (arrived?.key === key ? arrived.uri : undefined);
  const { field, rotation } = tint;
  useEffect(() => {
    if (drawn.has(key)) return;
    let live = true;
    fieldUri({ field, rotation }).then(
      (next) => live && setArrived({ key, uri: next }),
      (error: unknown) => appLog("warn", "recap", `Recap field not drawn: ${String(error)}`),
    );
    return () => {
      live = false;
    };
  }, [key, field, rotation]);
  return uri;
}
