import { contrastRatio, type OverlayRect } from "@wave/core";

import { mix } from "@/motion/flightPath";
import { sceneStep } from "@/motion/sceneStep";

/** The part of a bar its neighbours leave showing, in the window. */
export interface PodiumFace {
  readonly rect: OverlayRect;
  /** Its top corners: square where a taller neighbour covers it. */
  readonly corners: { readonly left: number; readonly right: number };
}

/** The bar reaches down over its name first, then carries it to the title. */
const TAKES_NAME = [0, 0.12] as const;
export const CARRIES = [0.12, 0.72] as const;
const TURNS = [0.2, 0.62] as const;
const LEAVES = [0.72, 0.92] as const;
/** Half the time the name takes from one ink to the other, as a share of the flight. */
const INK_TURN = 0.012;
/** The room the bar keeps round the words it carries, in dp. */
const ROOM = 8;
const UNDER = 4;

/**
 * The tapped bar as a card on its way to the [title]: its foot goes down past its [name], so the
 * two are always one over the other, and it closes round the title's line.
 */
export const podiumCardAt = (
  progress: number,
  { rect, corners }: PodiumFace,
  name: OverlayRect | undefined,
  title: OverlayRect,
  radius: number,
) => {
  "worklet";
  const at = sceneStep(progress, CARRIES[0], CARRIES[1]);
  const takes = sceneStep(progress, TAKES_NAME[0], TAKES_NAME[1]);
  const foot = name === undefined ? rect.bottom : mix(rect.bottom, name.bottom + UNDER, takes);
  const top = mix(rect.top, title.top, at);
  const left = mix(rect.left, title.left - ROOM, at);
  return {
    left,
    top,
    width: mix(rect.right, title.right + ROOM, at) - left,
    height: mix(foot, title.bottom, at) - top,
    borderTopLeftRadius: mix(corners.left, radius, at),
    borderTopRightRadius: mix(corners.right, radius, at),
    borderBottomLeftRadius: mix(0, radius, at),
    borderBottomRightRadius: mix(0, radius, at),
    opacity: 1 - sceneStep(progress, LEAVES[0], LEAVES[1]),
  };
};

/** How far the card's colour has gone from the bar's to the page's ground. */
export const podiumGroundAt = (progress: number): number => {
  "worklet";
  return sceneStep(progress, TURNS[0], TURNS[1]);
};

/**
 * When the name wears the bar's [ink] (`FlightPart.over`): from the bar's reaching it until the
 * page's [foreground] reads as well on the card, whose colour is going from [fill] to [background].
 */
export const podiumInkUntil = ({
  fill,
  background,
  ink,
  foreground,
}: {
  fill: string;
  background: string;
  ink: string;
  foreground: string;
}): readonly [number, number, number, number] => {
  const light = (colour: string) => contrastRatio(colour, "#000000");
  const [from, to] = [light(fill), light(background)];
  // Both inks have the same contrast on this one. Colours mix in linear light, and so does this.
  const even = Math.sqrt(light(ink) * light(foreground));
  const share = Math.max(0, Math.min(1, from === to ? 0 : (even - from) / (to - from)));
  // `sceneStep` undone.
  const eased = share < 0.5 ? Math.cbrt(share / 4) : 1 - Math.cbrt(2 - 2 * share) / 2;
  const turn = Math.max(TAKES_NAME[1] + INK_TURN, mix(TURNS[0], TURNS[1], eased));
  return [TAKES_NAME[0], TAKES_NAME[1], turn - INK_TURN, turn + INK_TURN];
};

/** The name's own weight as it turns into the title's: how much of it is still drawn. */
export const podiumWeightAt = (progress: number): number => {
  "worklet";
  return 1 - sceneStep(progress, CARRIES[0], CARRIES[1]) ** 2;
};
