/**
 * How smooth each scroll was (#2874): the time it lost to late frames, for each second a list moved,
 * so short and long scrolls compare, and so do 60 and 120 Hz screens. Native code times the frames
 * of anything that moves and doesn't know why it moved; JS knows when a finger began to drag, and on
 * which screen. They meet here, only when the speed summary is written.
 */

/** The numbers native code keeps for each run (`ScrollRuns.kt`), after a first one for those it lost. */
const FIELDS = 5;
/** Drags kept between two summaries; the newest write over the oldest. */
const KEPT = 256;
/** JS hears a drag this much after the list began to move, at most, unless it was blocked. */
const HEARD_MS = 300;
/** A drag heard this long after its run ended still began it: JS was blocked meanwhile. */
const BLOCKED_MS = 1000;
/** A finger may rest this long in the middle of a scroll. */
const REST_MS = 3000;
/** Less movement than this says nothing about smoothness. */
const LEAST_MS = 100;

/** One scroll: a drag and the fling after it. */
export interface ScrollTiming {
  readonly screen: string;
  /** Null when too little of it was seen moving: unmeasured, never smooth. */
  readonly lostMsPerSecond: number | null;
  readonly longestGapMs: number;
}

export interface ScrollDrags {
  /** A finger began to scroll at [at] on [screen], a route's pattern or a surface's name. */
  readonly began: (at: number, screen: string) => void;
  /**
   * Each drag since the last call, with what [runs] say of it, and starts over. Movement no finger
   * began (lyrics following the song) belongs to no drag and is left out.
   */
  readonly take: (runs: ArrayLike<number>) => readonly ScrollTiming[];
}

export const createScrollDrags = (): ScrollDrags => {
  const times = new Float64Array(KEPT);
  const screens: string[] = [];
  let count = 0;
  return {
    began: (at, screen) => {
      times[count % KEPT] = at;
      screens[count % KEPT] = screen;
      count++;
    },
    take: (runs) => {
      const kept = Math.min(count, KEPT);
      const drags = Array.from({ length: kept }, (_, i) => {
        const slot = (count - kept + i) % KEPT;
        const at = times[slot]!;
        return { at, screen: screens[slot]!, movedTo: at, moving: 0, lost: 0, longest: 0 };
      });
      count = 0;
      let next = 0;
      for (let i = 1; i + FIELDS <= runs.length; i += FIELDS) {
        const start = runs[i]!;
        const moving = runs[i + 1]!;
        while (next < drags.length && drags[next]!.at <= start + HEARD_MS) next++;
        let drag = drags[next - 1];
        if (drag === undefined || start - drag.movedTo > REST_MS) {
          drag = drags[next];
          if (drag === undefined || drag.at > start + moving + BLOCKED_MS) continue;
        }
        drag.movedTo = Math.max(drag.movedTo, start + moving);
        drag.moving += moving;
        drag.lost += runs[i + 2]!;
        drag.longest = Math.max(drag.longest, runs[i + 3]!);
      }
      return drags.map(({ screen, moving, lost, longest }) => ({
        screen,
        lostMsPerSecond: moving < LEAST_MS ? null : (lost * 1000) / moving,
        longestGapMs: longest,
      }));
    },
  };
};
