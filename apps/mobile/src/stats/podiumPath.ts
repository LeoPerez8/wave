import { mix } from "@/motion/flightPath";
import { sceneStep } from "@/motion/sceneStep";

/** A box in the window, in dp. */
export interface PodiumBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** The bar's way to the top of its page: all of its light has gone by the time the flight ends. */
export const podiumBarAt = (progress: number, from: PodiumBox, to: PodiumBox, radius: number) => {
  "worklet";
  const at = sceneStep(progress, 0.05, 0.7);
  return {
    left: mix(from.left, to.left, at),
    top: mix(from.top, to.top, at),
    width: mix(from.width, to.width, at),
    height: mix(from.height, to.height, at),
    borderTopLeftRadius: mix(radius, 0, at),
    borderTopRightRadius: mix(radius, 0, at),
    opacity: 1 - sceneStep(progress, 0.66, 1),
  };
};

/** How far the [order]th of the other bars has sunk below the podium's line, of 0 to 1. */
export const podiumDropAt = (progress: number, order: number): number => {
  "worklet";
  return sceneStep(progress, 0.03 * order, 0.45 + 0.03 * order);
};

/** Shares of the flight in which the name crosses the bar's light (`FlightPart.over`). */
export const NAME_OVER_BAR = [0.2, 0.34, 0.66, 1] as const;
