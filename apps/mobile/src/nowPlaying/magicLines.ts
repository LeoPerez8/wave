import type { Catalogue } from "@wave/core";
import type { MagicOpeningStatus } from "../playback/magicOpeningStatus.ts";

/** Draw without replacement. Even across two rounds the same line never follows itself. */
export function magicLines(
  text: Catalogue["playbackText"],
  phase: MagicOpeningStatus["phase"],
  title: string,
  artist: string,
  random = Math.random,
): () => string {
  const copy = phase === "search" ? text.magicSearchLines : text.magicRefineLines;
  const lines = [copy.song(title), copy.act(artist), ...copy.generic];
  let remaining: string[] = [];
  let last: string | undefined;
  return () => {
    if (!remaining.length) remaining = [...lines];
    let index = Math.floor(random() * remaining.length);
    if (remaining[index] === last) index = (index + 1) % remaining.length;
    last = remaining.splice(index, 1)[0]!;
    return last;
  };
}
