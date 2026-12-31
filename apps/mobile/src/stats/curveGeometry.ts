import type { StatsListeningChart } from "@wave/core";

export const CURVE_HEIGHT = 128;

/** Midpoint controls keep the curve inside its neighbours, including zero days. */
export function curveGeometry(chart: Pick<StatsListeningChart, "bars">, width: number) {
  const peak = Math.max(1, ...chart.bars.map((b) => b.value));
  const pitch = width / chart.bars.length;
  const points = chart.bars.map(({ value }, i) => ({
    x: (i + 0.5) * pitch,
    y: CURVE_HEIGHT - 8 - (value / peak) * (CURVE_HEIGHT - 16),
  }));
  const first = points[0]!;
  let line = "M" + first.x + " " + first.y;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1]!,
      next = points[i]!,
      mid = (prev.x + next.x) / 2;
    line += " C" + mid + " " + prev.y + " " + mid + " " + next.y + " " + next.x + " " + next.y;
  }
  return { line, fill: line + " V" + CURVE_HEIGHT + " H" + first.x + " Z", points };
}
