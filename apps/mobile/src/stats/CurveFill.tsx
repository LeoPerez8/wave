import { Defs, LinearGradient, Path, Stop } from "react-native-svg";

/** The shade under a listening curve, inside its `Svg`. */
export function CurveFill({ id, path, colour }: { id: string; path: string; colour: string }) {
  return (
    <>
      <Defs>
        <LinearGradient id={id} x1="0%" y1="0%" x2="0%" y2="100%">
          <Stop offset="0%" stopColor={colour} stopOpacity={0.3} />
          <Stop offset="100%" stopColor={colour} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Path d={path} fill={`url(#${id})`} />
    </>
  );
}
