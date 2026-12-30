import Svg, { Path } from "react-native-svg";
import { useThemeColor } from "@/theme/useThemeColor";

const BAR_HEIGHT = 29;

/** Decorative bars, never an admission code. */
export function Barcode({ color }: { color: string }) {
  return (
    <Svg
      width="100%"
      height={BAR_HEIGHT}
      viewBox={`0 0 92 ${BAR_HEIGHT}`}
      preserveAspectRatio="none"
    >
      <Path
        stroke={color}
        strokeOpacity={0.84}
        strokeWidth={BAR_HEIGHT}
        d="M0 14.5h2m2 0h1m2 0h3m1 0h1m2 0h2m3 0h1m1 0h4m2 0h1m3 0h2m2 0h1m1 0h3m3 0h1m2 0h3m1 0h2m2 0h1m3 0h4m2 0h1m2 0h1m2 0h2m2 0h3m2 0h1m1 0h3m2 0h1m2 0h3"
      />
    </Svg>
  );
}

const holes = Array.from(
  { length: 12 },
  (_, i) => `M0 ${8 + i * 16}a3 3 0 1 0 6 0a3 3 0 1 0 -6 0`,
).join(" ");
export function Perforation({ at }: { at: number }) {
  const color = useThemeColor("background");
  return (
    <Svg
      pointerEvents="none"
      style={{ position: "absolute", left: at - 3, top: 0 }}
      width={6}
      height="100%"
      viewBox="0 0 6 192"
      preserveAspectRatio="none"
    >
      <Path fill={color} d={holes} />
    </Svg>
  );
}
