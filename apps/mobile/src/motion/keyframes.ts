interface Keyframe {
  readonly opacity?: number;
  readonly transform?: ({ readonly translateY: number } | { readonly scale: number })[];
}

/** A CSS animation of Reanimated's: it runs off the JS thread and makes no animated value. */
export interface KeyframeStyle {
  readonly animationName: Readonly<Record<string, Keyframe>>;
  readonly animationDuration: number;
  readonly animationTimingFunction: "ease-in-out" | "ease-out";
  readonly animationFillMode: "forwards";
}

/**
 * A style that takes a view through [frames], by percentage of [ms], and leaves it at the last one.
 * For views that only sometimes move: without it they hold nothing.
 */
export const keyframes = (
  frames: KeyframeStyle["animationName"],
  ms: number,
  ease: KeyframeStyle["animationTimingFunction"] = "ease-in-out",
): KeyframeStyle => ({
  animationName: frames,
  animationDuration: ms,
  animationTimingFunction: ease,
  animationFillMode: "forwards",
});
