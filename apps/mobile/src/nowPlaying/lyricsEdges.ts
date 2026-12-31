import { CELL } from "@/catalog/grid";

/** How deep the lyrics fade at their top and bottom: the room they leave under their last line. */
const DEPTH = CELL * 6;

/** How far a line past an edge, or on it, lets that edge fade. */
const clear = (inside: number, past: number): number => {
  "worklet";
  return Math.round(Math.max(0, Math.min(DEPTH, past >= 0 ? past : inside)));
};

/**
 * How deep the lyrics fade at each edge, in dp, scrolled to [offset] in a view [height] tall: the
 * start of the lyrics shows whole, and a fade stops short of the [sung] line.
 */
export const lyricsEdges = (
  offset: number,
  height: number,
  sung: { readonly top: number; readonly bottom: number } | null,
): { readonly start: number; readonly end: number } => {
  "worklet";
  const start = Math.max(0, Math.min(DEPTH, offset));
  if (sung === null) return { start: Math.round(start), end: DEPTH };
  const foot = offset + height;
  return {
    start: Math.min(Math.round(start), clear(sung.top - offset, offset - sung.bottom)),
    end: clear(foot - sung.bottom, sung.top - foot),
  };
};
