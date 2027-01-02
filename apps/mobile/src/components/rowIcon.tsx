import type { ComponentType, ReactElement } from "react";
import type { ColorValue } from "react-native";
import { Path, Svg } from "react-native-svg";

import { NativeRowIcon, rowIconInk } from "@/native/RowIcon";

type IconProps = { size?: number; color?: string; strokeWidth?: number };

interface Drawing {
  readonly paths: readonly string[];
  readonly filled: boolean;
}
type Shape = { d?: unknown; fill?: ColorValue; stroke?: ColorValue; strokeLinecap?: string };

/** Any colour no icon sets for itself. */
const INK = "#010203";

/**
 * What [Icon] asks react-native-svg to draw, read once from what it renders (Tabler keeps its
 * paths to itself), or null for anything but plain paths in one ink on Tabler's 24-unit box.
 */
const drawingOf = (Icon: ComponentType<IconProps>): Drawing | null => {
  const render = (Icon as { render?: (props: IconProps, ref: null) => ReactElement }).render;
  if (typeof render !== "function") return null;
  const svg = render({ color: INK }, null) as ReactElement<{
    viewBox?: string;
    children?: (ReactElement<Shape> | undefined)[];
  }>;
  if (svg.type !== Svg || svg.props.viewBox !== "0 0 24 24") return null;
  const shapes = (svg.props.children ?? []).filter((child) => child != null);
  const filled = shapes[0]?.props.fill === INK;
  const plain = shapes.every(
    ({ type, props }) =>
      type === Path &&
      typeof props.d === "string" &&
      (filled
        ? props.fill === INK && props.stroke === "none"
        : props.stroke === INK && props.fill === "none" && props.strokeLinecap === "round"),
  );
  return shapes.length > 0 && plain
    ? { paths: shapes.map(({ props }) => props.d as string), filled }
    : null;
};

/**
 * [Icon] for a list's rows (#3487): the same drawing in one native view, painted once for every
 * row with its size and colour, where react-native-svg mounts three or more views an icon and
 * paints each into a bitmap of its own. Without the view it is
 * [Icon] itself. Call it once per icon, outside components.
 */
export function rowIcon(Icon: ComponentType<IconProps>): ComponentType<IconProps> {
  if (NativeRowIcon === null) return Icon;
  const Native = NativeRowIcon;
  let drawing: Drawing | null | undefined;
  return function RowIcon({ size = 24, color = "#000000", strokeWidth = 2 }: IconProps) {
    if (drawing === undefined) drawing = drawingOf(Icon);
    if (drawing === null) return <Icon size={size} color={color} strokeWidth={strokeWidth} />;
    // react-native-svg cuts a size to whole dp.
    const side = Math.trunc(size);
    return (
      <Native
        paths={drawing.paths}
        stroke={drawing.filled ? 0 : strokeWidth}
        ink={rowIconInk(color)}
        style={{ width: side, height: side }}
      />
    );
  };
}
