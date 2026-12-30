import { createElement } from "react";
import { createAnimatedComponent } from "react-native-reanimated";
import Svg, { Circle, G, Path, type CircleProps, type PathProps } from "react-native-svg";

const AnimatedPath = createAnimatedComponent(Path);
const AnimatedCircle = createAnimatedComponent(Circle);

const LINE = { strokeLinecap: "round", strokeLinejoin: "round", fill: "none" } as const;

/** The remaining line, the elapsed wave and the dot, in one frame centred on the line. */
export function ScrubberWaveLayers({
  width,
  height,
  overhang,
  remainingProps,
  elapsedProps,
  dotProps,
  accent,
  tertiary,
}: {
  width: number;
  height: number;
  overhang: number;
  remainingProps: Partial<PathProps>;
  elapsedProps: Partial<PathProps>;
  dotProps: Partial<CircleProps>;
  accent: string;
  tertiary: string;
}) {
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
      { transform: `translate(${overhang} ${height / 2})` },
      createElement(AnimatedPath, { ...LINE, animatedProps: remainingProps, stroke: tertiary }),
      createElement(AnimatedPath, { ...LINE, animatedProps: elapsedProps, stroke: accent }),
      createElement(AnimatedCircle, { animatedProps: dotProps, cy: 0, fill: accent }),
    ),
  );
}
