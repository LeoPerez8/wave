import Svg, { Path } from "react-native-svg";

type Props = { size?: number; color?: string; strokeWidth?: number };

/**
 * Recognize Song's glyph: five audio bars, symmetric, growing towards the middle. On
 * Tabler's 24dp grid with rounded strokes; the tile and the app icon shortcut draw the
 * same path (`plugins/shareShortcut.ts`).
 */
export function RecognizeIcon({ size = 24, color = "currentColor", strokeWidth = 2 }: Props) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <Path d="M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4" />
    </Svg>
  );
}
