import { flightAt } from "./flightPath";

/** How far one step of a flight's scene is, eased over [start] to [end] of the flight. */
export const sceneStep = (progress: number, start: number, end: number): number => {
  "worklet";
  return flightAt(progress, { window: [start, end], ease: "inOut" });
};
