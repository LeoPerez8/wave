// Web canvas: react-native-web's style preprocess, plus what React Native 0.80+ takes that
// react-native-web 0.21 doesn't: `backgroundImage` as an array of gradient objects.
import * as original from "react-native-web/dist/exports/StyleSheet/preprocess";

export * from "react-native-web/dist/exports/StyleSheet/preprocess";

const gradientCss = (layer) => {
  if (typeof layer === "string") return layer;
  const stops = (layer.colorStops ?? [])
    .map(({ color, positions }) => [color, ...(positions ?? [])].join(" "))
    .join(", ");
  if (layer.type === "radial-gradient") {
    const length = (value) => (typeof value === "number" ? `${value}px` : value);
    const size =
      typeof layer.size === "object"
        ? [length(layer.size.x), length(layer.size.y)].join(" ")
        : layer.size;
    const position = Object.entries(layer.position ?? {})
      .map(([edge, value]) => `${edge} ${length(value)}`)
      .join(" ");
    const shape = [layer.shape, size].filter(Boolean).join(" ");
    const geometry = [shape, position && `at ${position}`].filter(Boolean).join(" ");
    return `radial-gradient(${geometry ? `${geometry}, ` : ""}${stops})`;
  }
  return `linear-gradient(${layer.direction ? `${layer.direction}, ` : ""}${stops})`;
};

export const preprocess = (style, options) => {
  const image = style?.backgroundImage;
  const next = Array.isArray(image)
    ? { ...style, backgroundImage: image.map(gradientCss).join(", ") }
    : style;
  return original.preprocess(next, options);
};

export default preprocess;
