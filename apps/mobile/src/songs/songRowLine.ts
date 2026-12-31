import { CELL } from "@/catalog/grid";

/** The room between a song row's cells. */
export const ROW_GAP = CELL * 1.5;

/** The line a song row lays its cells on, [height] tall: whatever lines up with one uses it too. */
export const songRowLine = (height: number) => ({
  className: "flex-row items-center",
  style: { height, gap: ROW_GAP },
});
