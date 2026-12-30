const PLAY = [
  [12, 6, 24, 13, 24, 35, 12, 42],
  [24, 13, 42, 24, 42, 24, 24, 35],
] as const;

const PAUSE = [
  [11, 7, 19, 7, 19, 41, 11, 41],
  [29, 7, 37, 7, 37, 41, 29, 41],
] as const;

/** The two glyph polygons, interpolated so playback can reverse mid-morph without a snap. */
export const playPausePolygons = (progress: number): readonly [string, string] => {
  "worklet";
  const amount = Math.min(1, Math.max(0, progress));
  return PLAY.map((polygon, index) =>
    polygon
      .map((point, at) => point + (PAUSE[index]![at]! - point) * amount)
      .reduce<string[]>((points, point, at) => {
        if (at % 2 === 0) points.push(String(point));
        else points[points.length - 1] += `,${point}`;
        return points;
      }, [])
      .join(" "),
  ) as [string, string];
};

/**
 * Both pieces as one SVG path. Drawn as two paths, each piece softens its own edge and the
 * background shows through where they meet in the play triangle. A path also interpolates reliably
 * on Android, where animating Polygon.points is inconsistent.
 */
export const playPausePath = (progress: number): string => {
  "worklet";
  return playPausePolygons(progress)
    .map((polygon) => {
      const points = polygon.split(" ").map((point) => point.replace(",", " "));
      return `M${points.join("L")}Z`;
    })
    .join("");
};
