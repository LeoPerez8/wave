/**
 * What the speed log only counts (#3390), in bounded memory: short JS blocks, short Library reads,
 * background work's slices and its jobs' runs. Each makes one line when Wave leaves the screen,
 * with the speed summary. Screens are counted by their pattern, so no line holds an id.
 */
import { createBackgroundRuns, createLineBudget, createTally, type CountedBlock } from "@wave/core";

import { SPEED_LOG } from "./speedLogMode";

const counting = SPEED_LOG === "new";
const blocks = createTally("Short JS blocks", "soon after a touch");
const reads = createTally("Short Library reads");
const slices = createTally("Background slices");
const jobs = createBackgroundRuns();
const budget = createLineBudget(() => performance.now());

export const countBlock = ({ work, screen, durationMs, nearTouch }: CountedBlock): void =>
  blocks.add(`${work} on ${screen}`, durationMs, nearTouch);

export const countRead = (operation: string, place: string, durationMs: number): void =>
  reads.add(`${operation} on ${place}`, durationMs);

/** A slice of [name]'s background work held the JS thread for [durationMs]. */
export const countSlice = (name: string, durationMs: number): void => {
  if (counting) slices.add(name, durationMs);
};

/** A background job ran: [changed] says whether anything Wave keeps or shows is different now. */
export const countJob = (name: string, changed: boolean): void => {
  if (counting) jobs.ran(name, changed);
};

/** Whether a speed line of [kind] may be written; one over the budget is counted instead. */
export const speedLineAllowed = (kind: string): boolean =>
  SPEED_LOG === "today" || (SPEED_LOG === "new" && budget.allows(kind));

/** The lines for everything counted since [since] ("14:02"); starts over. */
export const takeSpeedCounts = (since: string): string[] =>
  [blocks, reads, slices, jobs, budget].flatMap((counts) => counts.take(since) ?? []);
