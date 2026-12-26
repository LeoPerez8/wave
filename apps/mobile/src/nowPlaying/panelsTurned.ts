import type { NowPlayingScreen } from "@wave/core";
import { useCallback, useRef, useState } from "react";

/** What fills the player's space above the controls. The Queue and Related are screens of their own. */
export type NowPlayingView = "player" | "lyrics";

let turns = 0;

/**
 * Counts each time Now Playing turned to another of its panels (the player, Lyrics, the Queue,
 * Related): work that ends in a card asks it before and after, as `cardsSoFar`. It counts as the
 * turn is asked for, ahead of its render.
 */
export const panelsSoFar = (): number => turns;

/** Now Playing goes from the screen [before] to [after]. */
export const screenTurned = (before: NowPlayingScreen, after: NowPlayingScreen): void => {
  if (before !== after) turns++;
};

/** The view the player's page shows, and what turns it to another. */
export const useNowPlayingView = (): readonly [NowPlayingView, (view: NowPlayingView) => void] => {
  const [view, setView] = useState<NowPlayingView>("player");
  // As of the last turn, ahead of the render.
  const latest = useRef(view);
  const show = useCallback((next: NowPlayingView) => {
    if (next === latest.current) return;
    latest.current = next;
    turns++;
    setView(next);
  }, []);
  return [view, show];
};
