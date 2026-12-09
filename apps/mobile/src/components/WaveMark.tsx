import { logoIconPaths, type LogoIconPaths } from "@wave/core";
import { useMemo } from "react";
import {
  createAnimatedComponent,
  useAnimatedProps,
  type SharedValue,
} from "react-native-reanimated";
import Svg, { Path, type PathProps } from "react-native-svg";

type Props = {
  /** The logo's width, round caps included, in dp. */
  readonly size: number;
  /** The waves' colour; the top wave's when [bottom] is given. */
  readonly colour: string;
  /** The bottom wave's colour, when it differs from the top one's. */
  readonly bottom?: string;
  /** The drawing's height, the waves centred in it; a [size] square by default. */
  readonly height?: number;
  /**
   * How far through one flow the waves are, 0..1, read on the UI thread: each
   * wave slides that much of a period left between caps that stay put
   * (Core's `logoIconPaths`). Absent: the still logo.
   */
  readonly phase?: SharedValue<number> | undefined;
};

const AnimatedPath = createAnimatedComponent(Path);

/**
 * Frames of a flow drawn ahead, evenly through its phase: steps of a hundredth
 * of a period move a Home-sized wave a fifth of a dp, finer than a frame shows.
 */
const FLOW_FRAMES = 100;

type FlowFrames = { readonly top: readonly string[]; readonly bottom: readonly string[] };

const flowFrames = (size: number): FlowFrames => {
  const frames = Array.from({ length: FLOW_FRAMES }, (_, i) =>
    logoIconPaths({ size, inset: 0, phase: i / FLOW_FRAMES }),
  );
  return { top: frames.map((frame) => frame.top), bottom: frames.map((frame) => frame.bottom) };
};

/** A wave whose path follows [phase] through [frames] on the UI thread. */
function FlowingWave({
  frames,
  phase,
  ...props
}: { frames: readonly string[]; phase: SharedValue<number> } & PathProps) {
  const animatedProps = useAnimatedProps(() => {
    const i = Math.round(phase.get() * FLOW_FRAMES) % FLOW_FRAMES;
    return { d: frames[i < 0 ? i + FLOW_FRAMES : i] };
  });
  return <AnimatedPath {...props} animatedProps={animatedProps} />;
}

/** Wave's logo: its two waves stroked in [colour], or in [colour] over [bottom]. */
export function WaveMark({ size, colour, bottom = colour, height = size, phase }: Props) {
  const paths: LogoIconPaths = logoIconPaths({ size, inset: 0 });
  // Drawn only while the waves flow, so the still logo costs nothing more.
  const flowing = phase !== undefined;
  const frames = useMemo(() => (flowing ? flowFrames(size) : undefined), [flowing, size]);
  const wave = (which: "top" | "bottom", stroke: string) =>
    frames === undefined || phase === undefined ? (
      <Path
        d={paths[which]}
        stroke={stroke}
        strokeWidth={paths.stroke}
        strokeLinecap="round"
        fill="none"
      />
    ) : (
      <FlowingWave
        frames={frames[which]}
        phase={phase}
        d={paths[which]}
        stroke={stroke}
        strokeWidth={paths.stroke}
        strokeLinecap="round"
        fill="none"
      />
    );
  return (
    <Svg width={size} height={height} viewBox={`0 ${(size - height) / 2} ${size} ${height}`}>
      {wave("top", colour)}
      {wave("bottom", bottom)}
    </Svg>
  );
}
