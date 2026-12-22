import { ImageFormat, Skia } from "@shopify/react-native-skia";
import { DEFAULT_THEME, qrModules } from "@wave/core";

/** A QR code's quiet zone, in modules, as the standard asks. */
export const QUIET = 4;

/**
 * The scan surface is always light, in either theme: phone cameras read dark modules on a light
 * ground best, and the quiet zone needs it.
 */
export const PAPER = DEFAULT_THEME.light;

/**
 * A module's side in the shared image. The party's address takes 41 modules with the quiet zone,
 * so the image is 984 px wide: chat apps send it at its own size, and a preview a third of it
 * still gives a camera 8 px a module.
 */
const MODULE_PX = 24;

/** The QR code for [text] with its quiet zone, as a base64 PNG. */
export const qrPng = (text: string): string => {
  const matrix = qrModules(text);
  if (matrix === null) throw new Error("The text is too long for a QR code");
  const side = (matrix.length + QUIET * 2) * MODULE_PX;
  const surface = Skia.Surface.Make(side, side);
  if (surface === null) throw new Error("No surface for the QR code");
  const paint = Skia.Paint();
  try {
    paint.setColor(Skia.Color(PAPER.foreground));
    paint.setAntiAlias(false);
    const canvas = surface.getCanvas();
    canvas.clear(Skia.Color(PAPER.background));
    matrix.forEach((line, y) =>
      line.forEach((on, x) => {
        if (!on) return;
        const [left, top] = [(x + QUIET) * MODULE_PX, (y + QUIET) * MODULE_PX];
        canvas.drawRect(Skia.XYWHRect(left, top, MODULE_PX, MODULE_PX), paint);
      }),
    );
    surface.flush();
    const image = surface.makeImageSnapshot();
    try {
      return image.encodeToBase64(ImageFormat.PNG);
    } finally {
      image.dispose();
    }
  } finally {
    paint.dispose();
    surface.dispose();
  }
};
