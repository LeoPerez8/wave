import { createElement } from "react";
import { createAnimatedComponent } from "react-native-reanimated";
import Svg, {
  Circle,
  ClipPath,
  Defs,
  G,
  Path,
  Rect,
  type CircleProps,
  type PathProps,
  type RectProps,
} from "react-native-svg";

const AnimatedPath = createAnimatedComponent(Path);
const AnimatedCircle = createAnimatedComponent(Circle);
const AnimatedRect = createAnimatedComponent(Rect);

/** Resting width shared by the scrubber line and its network ghost. */
export const SCRUBBER_BAR_WIDTH = 2;

/** ViewBox height for the bounded crest, stroke edge and marker. */
export const scrubberWaveHeight = (
  amplitude: number,
  touchLift: number,
  speedLift: number,
  pulseLift: number,
  strokeWidth: number,
  minimumHeight: number,
): number =>
  Math.max(
    Math.ceil(2 * (amplitude + touchLift + speedLift + pulseLift) + strokeWidth),
    minimumHeight,
  );

type ScrubberWaveLayersProps = {
  width: number;
  height: number;
  centre: number;
  overhang: number;
  waveProps: Partial<PathProps>;
  clipProps: Partial<RectProps>;
  ghostProps: Partial<PathProps>;
  dotProps: Partial<CircleProps>;
  accent: string;
  tertiary: string;
  android?: boolean;
  elapsedWaveProps?: Partial<PathProps>;
};

/** Wave, elapsed clip, ghost and marker use one centred coordinate frame. */
export function ScrubberWaveLayers({
  width,
  height,
  centre,
  overhang,
  waveProps,
  clipProps,
  ghostProps,
  dotProps,
  accent,
  tertiary,
  android = false,
  elapsedWaveProps,
}: ScrubberWaveLayersProps) {
  return createElement(
    Svg,
    {
      width: width + overhang * 2,
      height,
      pointerEvents: "none",
      style: { marginHorizontal: -overhang },
    },
    createElement(
      G,
      { transform: `translate(${overhang} ${centre})` },
      createElement(AnimatedPath, {
        animatedProps: waveProps,
        stroke: tertiary,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        fill: "none",
      }),
      android
        ? createElement(AnimatedPath, {
            animatedProps: elapsedWaveProps,
            stroke: accent,
            strokeLinecap: "round",
            strokeLinejoin: "round",
            fill: "none",
          })
        : null,
      android
        ? null
        : createElement(
            Defs,
            null,
            createElement(
              ClipPath,
              { id: "scrubber-elapsed" },
              createElement(AnimatedRect, {
                animatedProps: clipProps,
              }),
            ),
          ),
      android
        ? null
        : createElement(AnimatedPath, {
            animatedProps: elapsedWaveProps ?? waveProps,
            clipPath: "url(#scrubber-elapsed)",
            stroke: accent,
            strokeLinecap: "round",
            strokeLinejoin: "round",
            fill: "none",
          }),
      createElement(AnimatedPath, {
        animatedProps: ghostProps,
        stroke: accent,
        strokeWidth: SCRUBBER_BAR_WIDTH,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        fill: "none",
      }),
      createElement(AnimatedCircle, { animatedProps: dotProps, cy: 0, fill: accent }),
    ),
  );
}
