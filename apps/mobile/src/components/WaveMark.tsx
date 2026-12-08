import { LOGO_WAVES, logoIconPaths, logoWaveY, type LogoWave } from "@wave/core";
import Svg, { Path } from "react-native-svg";

type Props = {
  /** The logo's width, round caps included, in dp. */
  readonly size: number;
  /** The waves' colour; the top wave's when [bottom] is given. */
  readonly colour: string;
  /** The bottom wave's colour, when it differs from the top one's. */
  readonly bottom?: string;
  /** The drawing's height, the waves centred in it; a [size] square by default. */
  readonly height?: number;
  /** Canvas prototype: how far through one flow, 0..1 (0 and 1 are the still logo). */
  readonly phase?: number;
};

// Canvas prototype only: each wave flows left by phase * period between fixed caps.
const flowing = (size: number, wave: LogoWave, phase: number): string => {
  const scale = size / (2 + LOGO_WAVES.stroke);
  const steps = 64;
  let d = "";
  for (let i = 0; i <= steps; i++) {
    const x = -1 + (2 * i) / steps;
    const y = logoWaveY(wave, x + phase * LOGO_WAVES.period);
    d += `${i === 0 ? "M" : "L"}${(size / 2 + x * scale).toFixed(3)} ${(size / 2 + y * scale).toFixed(3)}`;
  }
  return d;
};

/** Wave's logo: its two waves stroked in [colour], or in [colour] over [bottom]. */
export function WaveMark({ size, colour, bottom = colour, height = size, phase = 0 }: Props) {
  const still = logoIconPaths({ size, inset: 0 });
  const paths =
    phase === 0
      ? still
      : {
          top: flowing(size, "top", phase),
          bottom: flowing(size, "bottom", phase),
          stroke: still.stroke,
        };
  return (
    <Svg width={size} height={height} viewBox={`0 ${(size - height) / 2} ${size} ${height}`}>
      <Path
        d={paths.top}
        stroke={colour}
        strokeWidth={paths.stroke}
        strokeLinecap="round"
        fill="none"
      />
      <Path
        d={paths.bottom}
        stroke={bottom}
        strokeWidth={paths.stroke}
        strokeLinecap="round"
        fill="none"
      />
    </Svg>
  );
}
