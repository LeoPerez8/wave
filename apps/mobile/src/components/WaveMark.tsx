import { logoIconPaths, type LogoIconPaths } from "@wave/core";
import { useEffect } from "react";
import {
  createAnimatedComponent,
  useAnimatedProps,
  type SharedValue,
} from "react-native-reanimated";
import Svg, { Path, type PathProps } from "react-native-svg";

/** A flow of the waves: each slides one period left between caps that stay put, and back. */
export interface WaveFlow {
  /**
   * How far through the flow the waves are, 0..1, read on the UI thread
   * (Core's `logoIconPaths` `phase`).
   */
  readonly phase: SharedValue<number>;
  /**
   * True while the waves follow [phase]; false while the flow is about to
   * start: the logo stands still and its frames are drawn ahead, off the
   * render that starts it.
   */
  readonly running: boolean;
}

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
   * The waves' flow, while one runs or is about to (Home's title hint, a Listening now line);
   * absent: the still logo.
   */
  readonly flow?: WaveFlow | undefined;
};

const AnimatedPath = createAnimatedComponent(Path);

/**
 * Frames of a flow drawn ahead, evenly through its phase: steps of a hundredth
 * of a period move a Home-sized wave a fifth of a dp, finer than a frame shows.
 */
const FLOW_FRAMES = 100;

type FlowFrames = { readonly top: readonly string[]; readonly bottom: readonly string[] };

/**
 * Flows' frames by size: Home's title waves and Other orbits' Listening now waves (#2134) can
 * flow at once at their own sizes, and each size's waves share theirs. A few sizes at most (a
 * font scale change brings new ones), the oldest dropped first.
 */
const kept = new Map<number, FlowFrames>();
const KEPT_SIZES = 4;

const flowFrames = (size: number): FlowFrames => {
  const before = kept.get(size);
  if (before !== undefined) return before;
  const drawn = Array.from({ length: FLOW_FRAMES }, (_, i) =>
    logoIconPaths({ size, inset: 0, phase: i / FLOW_FRAMES }),
  );
  const frames = {
    top: drawn.map((frame) => frame.top),
    bottom: drawn.map((frame) => frame.bottom),
  };
  if (kept.size >= KEPT_SIZES) kept.delete(kept.keys().next().value!);
  kept.set(size, frames);
  return frames;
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
export function WaveMark({ size, colour, bottom = colour, height = size, flow }: Props) {
  const paths: LogoIconPaths = logoIconPaths({ size, inset: 0 });
  const soon = flow !== undefined && !flow.running;
  // Drawn ahead while the flow waits to start, after this render; never for the still logo.
  useEffect(() => {
    if (soon) flowFrames(size);
  }, [soon, size]);
  const phase = flow?.running === true ? flow.phase : undefined;
  const frames = phase === undefined ? undefined : flowFrames(size);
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
